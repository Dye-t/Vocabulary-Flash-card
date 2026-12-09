import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { useCardDialog } from '../components/CardDialog/context'
import { SpeakButton } from '../components/SpeakButton'
import { useToast } from '../components/Toast/context'
import { deleteCard, nextReviewAt } from '../db/cards'
import { db } from '../db/db'
import { modKeyLabel, usePageHotkeys } from '../hooks/useHotkeys'
import { useNow } from '../hooks/useNow'
import { useSettings } from '../hooks/useSettings'
import { startOfStudyDay } from '../lib/dayBoundary'
import type { Card } from '../types'
import styles from './ListPage.module.css'

type SortKey = 'created-desc' | 'created-asc' | 'next-asc' | 'word-asc'

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'created-desc', label: '追加日（新しい順）' },
  { key: 'created-asc', label: '追加日（古い順）' },
  { key: 'next-asc', label: '次回の復習日（近い順）' },
  { key: 'word-asc', label: '見出し語（A→Z）' },
]

export function ListPage() {
  const [settings] = useSettings()
  const { openAdd, openEdit } = useCardDialog()
  const toast = useToast()
  const cards = useLiveQuery(() => db.cards.toArray(), [])
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [sort, setSort] = useState<SortKey>('created-desc')
  const searchRef = useRef<HTMLInputElement>(null)
  const now = useNow()

  usePageHotkeys((e) => {
    if (e.key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    }
  })

  const tags = useMemo(() => {
    const m = new Map<string, number>()
    cards?.forEach((c) => c.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)))
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [cards])

  const rows = useMemo(() => {
    if (!cards) return []
    const q = query.trim().toLowerCase()
    const filtered = cards.filter((c) => {
      if (tag && !c.tags.includes(tag)) return false
      if (!q) return true
      return [c.word, ...c.meaningJa, c.example, c.exampleJa, c.note, c.source, ...c.tags]
        .join('\n')
        .toLowerCase()
        .includes(q)
    })
    const withNext = filtered.map((c) => ({ card: c, next: nextReviewAt(c, settings.enableJaEn) }))
    withNext.sort((a, b) => {
      switch (sort) {
        case 'created-asc':
          return a.card.createdAt - b.card.createdAt
        case 'created-desc':
          return b.card.createdAt - a.card.createdAt
        case 'word-asc':
          return a.card.word.localeCompare(b.card.word, 'en', { sensitivity: 'base' })
        case 'next-asc':
          // 未学習は最後
          if (a.next === null && b.next === null) return a.card.createdAt - b.card.createdAt
          if (a.next === null) return 1
          if (b.next === null) return -1
          return a.next - b.next
      }
    })
    return withNext
  }, [cards, query, tag, sort, settings.enableJaEn])

  const remove = async (c: Card) => {
    if (!window.confirm(`「${c.word}」を削除しますか？学習履歴も削除され、元に戻せません。`)) return
    await deleteCard(c.id)
    toast(`「${c.word}」を削除しました`)
  }

  if (!cards) return null

  return (
    <div>
      <div className={styles.head}>
        <h1>
          単語一覧 <span className="muted small">{rows.length === cards.length ? `${cards.length} 語` : `${rows.length} / ${cards.length} 語`}</span>
        </h1>
      </div>

      <div className={styles.filters}>
        <input
          ref={searchRef}
          className={`input ${styles.search}`}
          type="search"
          placeholder="検索（単語・訳・例文・メモ）  /"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="検索"
        />
        <select className="select" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="タグで絞り込み">
          <option value="">すべてのタグ</option>
          {tags.map(([t, n]) => (
            <option key={t} value={t}>
              #{t} ({n})
            </option>
          ))}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="並べ替え">
          {SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {cards.length === 0 ? (
        <div className={`panel ${styles.empty}`}>
          <p>まだ単語がありません。</p>
          <button type="button" className="btn btn-primary" onClick={() => openAdd()}>
            ＋ 単語を追加 <kbd className="pc-only">{modKeyLabel}+K</kbd>
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className={`panel ${styles.empty}`}>
          <p>条件に合う単語がありません。</p>
          {query.trim() && (
            <button type="button" className="btn" onClick={() => openAdd(query.trim())}>
              「{query.trim()}」を追加する
            </button>
          )}
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>見出し語</th>
                <th>訳</th>
                <th className={styles.colTags}>タグ</th>
                <th className={styles.colDate}>追加日</th>
                <th className={styles.colDate}>次回の復習</th>
                <th aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ card: c, next }) => (
                <tr key={c.id} onClick={() => openEdit(c.id)} className={styles.row}>
                  <td className={styles.colWord}>
                    <div className={styles.wordCell}>
                      <span className="en" lang="en">
                        {c.word}
                      </span>
                      <SpeakButton text={c.word} className={styles.speak} />
                    </div>
                    {c.partOfSpeech && <span className={styles.pos}>{c.partOfSpeech}</span>}
                  </td>
                  <td className={styles.colMeaning}>{c.meaningJa.slice(0, 3).join('、')}</td>
                  <td className={styles.colTags}>
                    <div className={styles.tagList}>
                      {c.tags.map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`tag ${styles.tagBtn}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            setTag(t)
                          }}
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className={`${styles.colDate} muted`}>{formatDate(c.createdAt)}</td>
                  <td className={styles.colDate}>
                    <NextReview next={next} dayStartHour={settings.dayStartHour} now={now} />
                  </td>
                  <td className={styles.colActions}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={(e) => {
                        e.stopPropagation()
                        openEdit(c.id)
                      }}
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-danger"
                      onClick={(e) => {
                        e.stopPropagation()
                        void remove(c)
                      }}
                    >
                      削除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function formatDate(t: number): string {
  return new Date(t).toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function NextReview({ next, dayStartHour, now }: { next: number | null; dayStartHour: number; now: number }) {
  if (next === null) return <span className={styles.badgeNew}>未学習</span>
  const today = startOfStudyDay(now, dayStartHour).getTime()
  const target = startOfStudyDay(next, dayStartHour).getTime()
  const days = Math.round((target - today) / 86_400_000)
  if (days < 0) return <span className={styles.badgeDue}>期限切れ（{-days}日前）</span>
  if (days === 0) return <span className={styles.badgeDue}>今日</span>
  if (days === 1) return <span>明日</span>
  return (
    <span title={formatDate(next)}>
      {days}日後 <span className="muted small">{new Date(next).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}</span>
    </span>
  )
}
