import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useNavigate } from 'react-router'
import {
  addCard,
  contentOf,
  deleteCard,
  emptyContent,
  findDuplicates,
  normalizeWord,
  parseTags,
  updateCardContent,
} from '../../db/cards'
import { db } from '../../db/db'
import { useSettings } from '../../hooks/useSettings'
import { modKeyLabel } from '../../hooks/useHotkeys'
import { completeWord, GeminiError, type GeminiErrorKind } from '../../lib/gemini'
import { saveSettings } from '../../lib/settings'
import { requestPersist } from '../../lib/storage'
import type { Card, CardContent, Collocation, Synonym } from '../../types'
import { CardView } from '../CardView/CardView'
import { useToast } from '../Toast/context'
import type { DialogTarget } from './context'
import { PairEditor } from './PairEditor'
import styles from './CardDialog.module.css'

/** フォームの状態。訳は1行1つ、タグはテキストで持つ */
interface FormState {
  word: string
  meaningsText: string
  partOfSpeech: string
  pronunciation: string
  example: string
  exampleJa: string
  collocations: Collocation[]
  synonyms: Synonym[]
  tagsText: string
  note: string
  source: string
}

function toForm(c: CardContent): FormState {
  return {
    word: c.word,
    meaningsText: c.meaningJa.join('\n'),
    partOfSpeech: c.partOfSpeech,
    pronunciation: c.pronunciation,
    example: c.example,
    exampleJa: c.exampleJa,
    collocations: c.collocations,
    synonyms: c.synonyms,
    tagsText: c.tags.join(', '),
    note: c.note,
    source: c.source,
  }
}

function toContent(f: FormState): CardContent {
  return {
    word: f.word.trim(),
    meaningJa: f.meaningsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    partOfSpeech: f.partOfSpeech.trim(),
    pronunciation: f.pronunciation.trim(),
    example: f.example.trim(),
    exampleJa: f.exampleJa.trim(),
    collocations: f.collocations.filter((c) => c.phrase.trim()),
    synonyms: f.synonyms.filter((s) => s.word.trim()),
    tags: parseTags(f.tagsText),
    note: f.note,
    source: f.source.trim(),
  }
}

/** 未保存の確認に使う比較用の文字列（見出し語は除く） */
function snapshot(f: FormState): string {
  const { word: _word, ...rest } = f
  return JSON.stringify(rest)
}

type AiState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; message: string }
  | { status: 'error'; message: string; kind?: GeminiErrorKind }

const dupKey = (cards: Card[]) => cards.map((c) => c.id).join(',')

interface Props {
  target: DialogTarget
  onClose: () => void
  onSwitch: (t: DialogTarget) => void
}

export function CardDialog({ target, onClose, onSwitch }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const wordRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const pointerDownOnBackdrop = useRef(false)
  const navigate = useNavigate()
  const toast = useToast()
  const [settings] = useSettings()

  const editingId = target.mode === 'edit' ? target.cardId : undefined
  const [form, setForm] = useState<FormState | null>(() =>
    target.mode === 'add'
      ? toForm({ ...emptyContent(), word: target.initialWord ?? '', source: settings.lastSource })
      : null,
  )
  const initialRef = useRef<string>(form ? snapshot(form) : '')
  const [ai, setAi] = useState<AiState>({ status: 'idle' })
  const [dups, setDups] = useState<Card[]>([])
  const [ackedDupKey, setAckedDupKey] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const visibleDups = form?.word.trim() ? dups : []
  const dupBlocking = visibleDups.length > 0 && ackedDupKey !== dupKey(visibleDups)

  // ---- 開く / 閉じる ----
  useEffect(() => {
    const d = dialogRef.current
    if (d && !d.open) d.showModal()
    return () => {
      abortRef.current?.abort()
      d?.close()
    }
  }, [])

  // 編集時はカードを読み込む
  useEffect(() => {
    if (target.mode !== 'edit') return
    let alive = true
    db.cards.get(target.cardId).then((card) => {
      if (!alive) return
      if (!card) {
        toast('カードが見つかりませんでした', 'error')
        onClose()
        return
      }
      const f = toForm(contentOf(card))
      initialRef.current = snapshot(f)
      setForm(f)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (form && target.mode === 'add') wordRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form === null])

  // 見出し語を打っただけなら確認なしで閉じてよい。訳など他の項目を入力・AI補完した後だけ確認する
  const isDirty = () => form !== null && snapshot(form) !== initialRef.current

  const requestClose = () => {
    if (isDirty() && !window.confirm('入力した内容は保存されていません。閉じてもよいですか？')) return
    onClose()
  }

  // ---- 重複チェック（入力が止まってから） ----
  const word = form?.word ?? ''
  useEffect(() => {
    if (!word.trim()) return
    const t = setTimeout(() => {
      findDuplicates(word, { excludeId: editingId }).then(setDups)
    }, 250)
    return () => clearTimeout(t)
  }, [word, editingId])

  // ---- 候補（タグ・出典） ----
  const suggestions = useLiveQuery(async () => {
    const cards = await db.cards.toArray()
    const tagCount = new Map<string, number>()
    const sources = new Set<string>()
    for (const c of cards) {
      c.tags.forEach((t) => tagCount.set(t, (tagCount.get(t) ?? 0) + 1))
      if (c.source) sources.add(c.source)
    }
    return {
      tags: [...tagCount.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t),
      sources: [...sources].sort(),
    }
  }, [])

  const content = useMemo(() => (form ? toContent(form) : emptyContent()), [form])

  if (!form) {
    return (
      <dialog ref={dialogRef} className={styles.dialog} onCancel={onClose}>
        <div className={styles.loading}>
          <span className="spinner" /> 読み込み中…
        </div>
      </dialog>
    )
  }

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f))
    setFormError('')
  }

  // ---- AI 補完 ----
  const runAi = async (force = false) => {
    const input = form.word.trim()
    if (!input) {
      wordRef.current?.focus()
      return
    }
    // 既に登録済みなら、API を呼ぶ前に確認する（無駄な呼び出しを減らす）
    const found = await findDuplicates(input, { excludeId: editingId })
    setDups(found)
    if (!force && found.length > 0 && ackedDupKey !== dupKey(found)) return

    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac
    setAi({ status: 'loading' })
    try {
      const r = await completeWord(input, { apiKey: settings.apiKey, model: settings.model, signal: ac.signal })
      setForm((f) =>
        f
          ? {
              ...f,
              word: r.word,
              meaningsText: r.meaningJa.join('\n'),
              partOfSpeech: r.partOfSpeech,
              pronunciation: r.pronunciation,
              example: r.example,
              exampleJa: r.exampleJa,
              collocations: r.collocations,
              synonyms: r.synonyms,
            }
          : f,
      )
      const changed = normalizeWord(r.word) !== normalizeWord(input)
      setAi({
        status: 'success',
        message: changed
          ? `「${input}」を見出し語「${r.word}」に直しました。内容を確認して保存してください。`
          : 'AIで補完しました。内容を確認して、必要なら修正してから保存してください。',
      })
    } catch (e) {
      if (ac.signal.aborted) return
      if (e instanceof GeminiError) setAi({ status: 'error', message: e.message, kind: e.kind })
      else setAi({ status: 'error', message: `予期しないエラーが発生しました: ${String(e)}` })
    }
  }

  // ---- 保存・削除 ----
  const save = async () => {
    if (saving) return
    const c = toContent(form)
    if (!c.word) {
      setFormError('見出し語を入力してください。')
      wordRef.current?.focus()
      return
    }
    if (c.meaningJa.length === 0) {
      setFormError('日本語訳を1つ以上入力してください。')
      return
    }
    const found = await findDuplicates(c.word, { excludeId: editingId })
    setDups(found)
    if (found.length > 0 && ackedDupKey !== dupKey(found)) {
      setFormError('同じ見出し語のカードがあります。上の案内から「既存カードを開く」か「別カードとして追加」を選んでください。')
      return
    }
    setSaving(true)
    try {
      if (editingId) {
        await updateCardContent(editingId, c)
        toast(`「${c.word}」を更新しました`)
      } else {
        await addCard(c)
        // データを消されにくくするよう、ブラウザに保存の永続化を求める（許可済みなら何もしない）
        void requestPersist()
        if (c.source !== settings.lastSource) saveSettings({ lastSource: c.source })
        toast(`「${c.word}」を追加しました`)
      }
      onClose()
    } catch (e) {
      setFormError(`保存に失敗しました: ${String(e)}`)
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!editingId) return
    if (!window.confirm(`「${form.word}」を削除しますか？学習履歴も削除され、元に戻せません。`)) return
    await deleteCard(editingId)
    toast(`「${form.word}」を削除しました`)
    onClose()
  }

  const openExisting = (id: string) => {
    if (isDirty() && !window.confirm('入力中の内容を破棄して、既存のカードを開きますか？')) return
    onSwitch({ mode: 'edit', cardId: id })
  }

  const goSettings = () => {
    if (isDirty() && !window.confirm('入力中の内容を破棄して、設定画面を開きますか？')) return
    onClose()
    navigate('/settings')
  }

  // ---- イベント ----
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void save()
    }
  }

  const onBackdropDown = (e: MouseEvent) => {
    pointerDownOnBackdrop.current = e.target === dialogRef.current
  }
  const onBackdropClick = (e: MouseEvent) => {
    if (e.target === dialogRef.current && pointerDownOnBackdrop.current) requestClose()
  }

  const addTag = (t: string) => {
    const tags = parseTags(form.tagsText)
    if (!tags.includes(t)) set('tagsText', [...tags, t].join(', '))
  }
  const currentTags = parseTags(form.tagsText)
  const tagSuggestions = (suggestions?.tags ?? []).filter((t) => !currentTags.includes(t)).slice(0, 12)
  const aiLoading = ai.status === 'loading'
  const settingsKinds: GeminiErrorKind[] = ['no-key', 'no-model', 'auth', 'model-not-found']
  const retryKinds: GeminiErrorKind[] = ['rate-limit', 'overloaded', 'network', 'timeout', 'bad-response', 'http']

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="card-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        requestClose()
      }}
      onMouseDown={onBackdropDown}
      onClick={onBackdropClick}
      onKeyDown={onKeyDown}
    >
      <header className={styles.header}>
        <h2 id="card-dialog-title">{editingId ? 'カードを編集' : '単語を追加'}</h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="閉じる" onClick={requestClose}>
          ✕
        </button>
      </header>

      <div className={styles.body}>
        <div className={styles.editor}>
          <div className="field">
            <label htmlFor="cd-word">英単語・熟語</label>
            <div className={styles.wordRow}>
              <input
                id="cd-word"
                ref={wordRef}
                className={`input en ${styles.wordInput}`}
                value={form.word}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="例: negotiated"
                onChange={(e) => set('word', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void runAi()
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void runAi()}
                disabled={aiLoading || !form.word.trim()}
              >
                {aiLoading ? <span className="spinner" /> : '✨'} AIで補完
              </button>
            </div>
            <span className="field-hint pc-only">
              <kbd>Enter</kbd> でAI補完。活用形（negotiated など）は原形に直ります。
            </span>
          </div>

          {dupBlocking && (
            <div className={`alert alert-warn ${styles.notice}`}>
              <div>
                「<span className="en">{visibleDups[0].word}</span>」は既に登録されています
                {visibleDups[0].meaningJa.length > 0 && <>（{visibleDups[0].meaningJa.slice(0, 2).join('、')}）</>}
                {visibleDups.length > 1 && `ほか${visibleDups.length - 1}件`}。
              </div>
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={() => openExisting(visibleDups[0].id)}>
                  既存カードを開く
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAckedDupKey(dupKey(visibleDups))}>
                  別カードとして追加する
                </button>
              </div>
            </div>
          )}

          {ai.status === 'loading' && (
            <div className={`alert alert-info ${styles.notice}`}>
              <span>
                <span className="spinner" /> AIが訳・例文などを作成しています…
              </span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => {
                abortRef.current?.abort()
                setAi({ status: 'idle' })
              }}>
                中止
              </button>
            </div>
          )}
          {ai.status === 'success' && <div className={`alert alert-info ${styles.notice}`}>{ai.message}</div>}
          {ai.status === 'error' && (
            <div className={`alert alert-error ${styles.notice}`} role="alert">
              <div>{ai.message}</div>
              <div className="small">下の欄に手入力して保存することもできます。</div>
              <div className="row">
                {ai.kind && settingsKinds.includes(ai.kind) && (
                  <button type="button" className="btn btn-sm" onClick={goSettings}>
                    設定を開く
                  </button>
                )}
                {ai.kind && retryKinds.includes(ai.kind) && (
                  <button type="button" className="btn btn-sm" onClick={() => void runAi(true)}>
                    再試行
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="cd-meanings">日本語訳（1行に1つ・よく使う順）</label>
            <textarea
              id="cd-meanings"
              className="textarea"
              rows={3}
              value={form.meaningsText}
              onChange={(e) => set('meaningsText', e.target.value)}
            />
          </div>

          <div className={styles.twoCols}>
            <div className="field">
              <label htmlFor="cd-pos">品詞</label>
              <input
                id="cd-pos"
                className="input"
                list="cd-pos-list"
                value={form.partOfSpeech}
                onChange={(e) => set('partOfSpeech', e.target.value)}
              />
              <datalist id="cd-pos-list">
                {['名詞', '動詞', '形容詞', '副詞', '前置詞', '接続詞', '句動詞', '熟語'].map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="cd-ipa">発音記号</label>
              <input
                id="cd-ipa"
                className="input en"
                value={form.pronunciation}
                placeholder="/nɪˈɡoʊʃieɪt/"
                onChange={(e) => set('pronunciation', e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="cd-example">例文</label>
            <textarea
              id="cd-example"
              className="textarea en"
              rows={2}
              value={form.example}
              onChange={(e) => set('example', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cd-exampleJa">例文の和訳</label>
            <textarea
              id="cd-exampleJa"
              className="textarea"
              rows={2}
              value={form.exampleJa}
              onChange={(e) => set('exampleJa', e.target.value)}
            />
          </div>

          <PairEditor
            label="コロケーション"
            items={form.collocations.map((c) => [c.phrase, c.meaningJa] as [string, string])}
            placeholders={['negotiate a contract', '契約を交渉する']}
            onChange={(items) => set('collocations', items.map(([phrase, meaningJa]) => ({ phrase, meaningJa })))}
          />
          <PairEditor
            label="類義語（ニュアンスの違い）"
            items={form.synonyms.map((s) => [s.word, s.nuanceJa] as [string, string])}
            placeholders={['bargain', '値段の駆け引きに重点がある']}
            onChange={(items) => set('synonyms', items.map(([word, nuanceJa]) => ({ word, nuanceJa })))}
          />

          <div className="field">
            <label htmlFor="cd-tags">タグ（カンマ・空白区切り）</label>
            <input
              id="cd-tags"
              className="input"
              value={form.tagsText}
              placeholder="例: Part5, 経理"
              onChange={(e) => set('tagsText', e.target.value)}
            />
            {tagSuggestions.length > 0 && (
              <div className={styles.chips}>
                {tagSuggestions.map((t) => (
                  <button key={t} type="button" className={`tag ${styles.chip}`} onClick={() => addTag(t)}>
                    + {t}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="cd-source">出会った場所</label>
            <input
              id="cd-source"
              className="input"
              list="cd-source-list"
              value={form.source}
              placeholder="例: 公式問題集 Part5"
              onChange={(e) => set('source', e.target.value)}
            />
            <datalist id="cd-source-list">
              {(suggestions?.sources ?? []).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>

          <div className="field">
            <label htmlFor="cd-note">メモ</label>
            <textarea
              id="cd-note"
              className="textarea"
              rows={2}
              value={form.note}
              onChange={(e) => set('note', e.target.value)}
            />
          </div>
        </div>

        <aside className={styles.preview} aria-label="プレビュー">
          <div className={styles.previewLabel}>プレビュー（学習画面の裏面）</div>
          <CardView card={content} />
        </aside>
      </div>

      <footer className={styles.footer}>
        {formError && (
          <div className={`alert alert-error ${styles.footerError}`} role="alert">
            {formError}
          </div>
        )}
        {editingId && (
          <button type="button" className="btn btn-danger" onClick={() => void remove()}>
            削除
          </button>
        )}
        <span className="spacer" />
        <span className="muted small pc-only">
          <kbd>{modKeyLabel}</kbd>+<kbd>Enter</kbd> で保存
        </span>
        <button type="button" className="btn" onClick={requestClose}>
          キャンセル
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
          {editingId ? '更新' : '保存'}
        </button>
      </footer>
    </dialog>
  )
}
