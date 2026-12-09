import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useToast } from '../components/Toast/context'
import { addCard, findDuplicates } from '../db/cards'
import { db } from '../db/db'
import { createBackup, importBackup, parseBackup } from '../lib/io/backup'
import { cardsToCsv, parseCsv } from '../lib/io/csv'
import { dateStamp, downloadText } from '../lib/io/download'
import { getPersistState, getUsage, requestPersist, type PersistState } from '../lib/storage'
import styles from './Page.module.css'

type Message = { kind: 'info' | 'error'; text: string } | null

export function DataPage() {
  const toast = useToast()
  const counts = useLiveQuery(async () => ({ cards: await db.cards.count(), logs: await db.reviewLogs.count() }), [])
  const [jsonMode, setJsonMode] = useState<'merge' | 'replace'>('merge')
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)
  const jsonInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const [persist, setPersist] = useState<PersistState | null>(null)
  const [usage, setUsage] = useState<number | null>(null)

  useEffect(() => {
    void getPersistState().then(setPersist)
    void getUsage().then(setUsage)
  }, [])

  const askPersist = async () => {
    const r = await requestPersist()
    setPersist(r)
    if (r === 'persisted') toast('データを消されにくくする設定が有効になりました')
    else if (r === 'not-persisted') toast('ブラウザに許可されませんでした。下の説明を参考にしてください', 'error')
  }

  const exportJson = async () => {
    const backup = await createBackup(db)
    downloadText(`toeic-flashcards-backup-${dateStamp()}.json`, JSON.stringify(backup, null, 2), 'application/json')
    toast(`${backup.cards.length} 語をバックアップしました`)
  }

  const exportCsv = async () => {
    const cards = await db.cards.orderBy('createdAt').toArray()
    downloadText(`toeic-flashcards-${dateStamp()}.csv`, cardsToCsv(cards), 'text/csv;charset=utf-8')
    toast(`${cards.length} 語をCSVで書き出しました`)
  }

  const importJson = async (file: File) => {
    const parsed = parseBackup(await file.text())
    if (!parsed.ok) {
      setMessage({ kind: 'error', text: parsed.message })
      return
    }
    if (
      jsonMode === 'replace' &&
      !window.confirm(
        `現在のデータ（${counts?.cards ?? 0} 語と学習履歴）をすべて削除し、バックアップの ${parsed.data.cards.length} 語に置き換えます。よろしいですか？`,
      )
    ) {
      return
    }
    const r = await importBackup(db, parsed.data, jsonMode)
    setMessage({
      kind: 'info',
      text:
        jsonMode === 'replace'
          ? `${r.added} 語と学習履歴 ${r.logsAdded} 件を読み込みました。`
          : `追加 ${r.added} 語・更新 ${r.updated} 語・変更なし ${r.skipped} 語、学習履歴 ${r.logsAdded} 件を追加しました。`,
    })
  }

  const importCsv = async (file: File) => {
    const parsed = parseCsv(await file.text())
    if (!parsed.ok) {
      setMessage({ kind: 'error', text: parsed.message })
      return
    }
    let added = 0
    const skipped: string[] = []
    for (const row of parsed.rows) {
      if ((await findDuplicates(row.word)).length > 0) {
        skipped.push(row.word)
        continue
      }
      await addCard(row)
      added++
    }
    setMessage({
      kind: 'info',
      text:
        `${added} 語を追加しました（新規カードとして学習を始めます）。` +
        (skipped.length
          ? ` 登録済みの ${skipped.length} 語は飛ばしました: ${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? ' ほか' : ''}`
          : ''),
    })
  }

  const handleFile = async (file: File | undefined, fn: (f: File) => Promise<void>) => {
    if (!file) return
    setBusy(true)
    setMessage(null)
    try {
      await fn(file)
    } catch (e) {
      setMessage({ kind: 'error', text: `読み込みに失敗しました: ${String(e)}` })
    } finally {
      setBusy(false)
      if (jsonInput.current) jsonInput.current.value = ''
      if (csvInput.current) csvInput.current.value = ''
    }
  }

  return (
    <div className={styles.page}>
      <h1>データの書き出し・読み込み</h1>
      <p className="muted">
        データはこのブラウザの中（IndexedDB）にだけ保存されています。ブラウザのデータを消すと失われるので、定期的にJSONでバックアップしてください。
        {counts && (
          <>
            <br />
            現在: {counts.cards} 語・学習履歴 {counts.logs} 件
          </>
        )}
      </p>

      <section className={`panel ${styles.section}`}>
        <h2>データの保存状態</h2>
        {persist === 'persisted' && (
          <p className={styles.persistOk}>
            ✓ 保存の永続化が有効です。空き容量が少なくなっても、ブラウザがこのアプリのデータを自動で消すことはありません。
          </p>
        )}
        {persist === 'not-persisted' && (
          <>
            <p>
              保存の永続化はまだ有効ではありません。空き容量が少なくなったときなどに、ブラウザがデータを消すことがあります。
            </p>
            <div className="row">
              <button type="button" className="btn btn-primary" onClick={() => void askPersist()}>
                データを消されにくくする
              </button>
            </div>
            <p className="muted small">
              Chrome・Edge は、ブックマークやインストール（ホーム画面への追加）をしたり、よく使ったりすると許可されやすくなります。
              iPhone では「共有 → ホーム画面に追加」から使うと、しばらく開かなくてもデータが消されなくなります。
            </p>
          </>
        )}
        {persist === 'unsupported' && (
          <p className="muted">このブラウザは保存の永続化に対応していません。定期的にJSONでバックアップしてください。</p>
        )}
        {usage !== null && <p className="muted small">このアプリの使用容量: 約 {formatBytes(usage)}</p>}
        <p className="muted small">どの設定でも、ブラウザの「閲覧データを削除」を実行するとデータは消えます。大事なデータはJSONでもバックアップしてください。</p>
      </section>

      {message && (
        <div className={`alert ${message.kind === 'error' ? 'alert-error' : 'alert-info'} ${styles.message}`} role="status">
          {message.text}
        </div>
      )}

      <section className={`panel ${styles.section}`}>
        <h2>JSON（完全バックアップ）</h2>
        <p className="muted small">単語・学習の進み具合（SRSの状態）・学習履歴をすべて含みます。別のPCやスマホへの移行にも使えます。</p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => void exportJson()}>
            JSONで書き出す
          </button>
        </div>
        <div className={styles.importBox}>
          <div className={styles.radios}>
            <label className="checkbox">
              <input type="radio" name="jsonMode" checked={jsonMode === 'merge'} onChange={() => setJsonMode('merge')} />
              追加・統合する（同じカードは更新日時が新しい方を残す）
            </label>
            <label className="checkbox">
              <input type="radio" name="jsonMode" checked={jsonMode === 'replace'} onChange={() => setJsonMode('replace')} />
              すべて置き換える（今のデータは削除）
            </label>
          </div>
          <input
            ref={jsonInput}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            id="json-file"
            onChange={(e) => void handleFile(e.target.files?.[0], importJson)}
          />
          <label htmlFor="json-file" className={`btn ${busy ? styles.disabled : ''}`}>
            JSONを読み込む…
          </label>
        </div>
      </section>

      <section className={`panel ${styles.section}`}>
        <h2>CSV（Anki などへの移行用）</h2>
        <p className="muted small">
          列: word, meaningJa, partOfSpeech, pronunciation, example, exampleJa, collocations, synonyms, tags, note, source, backHtml。
          リストは「; 」区切り、コロケーションと類義語は「英語 = 日本語」の形です。
          Anki では word を「表面」、backHtml を「裏面」に割り当てると、そのまま使えます（「HTMLを許可」をオン）。
        </p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => void exportCsv()}>
            CSVで書き出す
          </button>
          <input
            ref={csvInput}
            type="file"
            accept=".csv,text/csv"
            className="visually-hidden"
            id="csv-file"
            onChange={(e) => void handleFile(e.target.files?.[0], importCsv)}
          />
          <label htmlFor="csv-file" className={`btn ${busy ? styles.disabled : ''}`}>
            CSVを読み込む…
          </label>
        </div>
        <p className="muted small">CSVの読み込みでは学習の進み具合は引き継がれず、新規カードとして追加されます。登録済みの見出し語は飛ばします。</p>
      </section>
    </div>
  )
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
