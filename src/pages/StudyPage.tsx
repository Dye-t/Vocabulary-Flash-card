import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCardDialog } from '../components/CardDialog/context'
import { CardView } from '../components/CardView/CardView'
import { SpeakButton } from '../components/SpeakButton'
import { db } from '../db/db'
import { modKeyLabel, usePageHotkeys } from '../hooks/useHotkeys'
import { useNow } from '../hooks/useNow'
import { useSettings } from '../hooks/useSettings'
import { useStudySession, type SessionStats } from '../hooks/useStudySession'
import { endOfStudyDay, startOfStudyDay } from '../lib/dayBoundary'
import { activeDirections, buildTodayQueue, countNewIntroduced, type QueueItem } from '../lib/queue'
import { speak, stopSpeaking } from '../lib/speech'
import { formatInterval, GRADE_LABELS, GRADES, previewDue, Rating, type Grade } from '../lib/srs'
import type { Card, Settings } from '../types'
import styles from './StudyPage.module.css'

export function StudyPage() {
  const [settings] = useSettings()
  const session = useStudySession(settings)
  const { openAdd, openEdit } = useCardDialog()

  const currentId = session.current?.cardId
  const loaded = useLiveQuery(
    async () => (currentId ? { id: currentId, card: (await db.cards.get(currentId)) ?? null } : undefined),
    [currentId],
  )
  // 別のカードの読み込み結果が残っている間は「読み込み中」として扱う
  const fresh = loaded && loaded.id === currentId ? loaded : undefined
  const currentCard = fresh?.card ?? undefined
  const deleted = fresh !== undefined && fresh.card === null

  const { phase, skip } = session
  useEffect(() => {
    // 学習中にカードが削除されたら飛ばす
    if (phase === 'studying' && deleted) skip()
  }, [phase, deleted, skip])

  // ---- 自動読み上げ ----
  const spokenKey = useRef('')
  const direction = session.current?.direction
  const { flipped } = session
  useEffect(() => {
    if (!settings.autoSpeak || !currentCard || !direction) return
    // 英→日は表を出したとき、日→英は答えを見たときに読む
    const shouldSpeak = direction === 'enJa' ? !flipped : flipped
    const key = `${currentCard.id}:${direction}:${flipped}`
    if (shouldSpeak && spokenKey.current !== key) {
      spokenKey.current = key
      speak(currentCard.word, settings.speechRate)
    }
  }, [settings.autoSpeak, settings.speechRate, currentCard, direction, flipped])

  useEffect(() => () => stopSpeaking(), [])

  // ---- キーボード ----
  usePageHotkeys((e) => {
    const key = e.key.toLowerCase()
    if (session.phase === 'overview' || session.phase === 'done') {
      if (e.key === ' ' || e.key === 'Enter') {
        // ボタンにフォーカスがあるときはボタン側の動作に任せる
        if ((e.target as HTMLElement).tagName === 'BUTTON') return
        e.preventDefault()
        if (session.phase === 'overview') void session.start()
        else session.backToOverview()
      }
      return
    }
    if (key === 'z') {
      e.preventDefault()
      void session.undo()
      return
    }
    if (!currentCard) return
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!session.flipped) session.setFlipped(true)
    } else if (['1', '2', '3', '4'].includes(e.key) && session.flipped) {
      e.preventDefault()
      void session.answer(Number(e.key) as Grade, currentCard)
    } else if (key === 'p') {
      e.preventDefault()
      speak(currentCard.word, settings.speechRate)
    } else if (key === 'e') {
      e.preventDefault()
      openEdit(currentCard.id)
    }
  })

  if (session.phase === 'overview') {
    return <Overview settings={settings} onStart={() => void session.start()} onAdd={() => openAdd()} />
  }
  if (session.phase === 'done') {
    return <Result stats={session.stats} onBack={session.backToOverview} canUndo={session.canUndo} onUndo={() => void session.undo()} />
  }

  return (
    <div className={styles.study}>
      <div className={styles.toolbar}>
        <span className={styles.remaining}>
          残り <strong>{session.remaining}</strong>
        </span>
        <span className={`muted small ${styles.stats}`}>
          完了 {session.stats.reviewed}・Again {session.stats.byGrade[Rating.Again]}
        </span>
        <span className="spacer" />
        <button type="button" className="btn btn-sm btn-ghost" disabled={!session.canUndo} onClick={() => void session.undo()} title="直前の評価を取り消す（Z）">
          ↶ 取り消し <kbd className="pc-only">Z</kbd>
        </button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={!currentCard} onClick={() => currentCard && openEdit(currentCard.id)} title="このカードを編集（E）">
          ✎ 編集 <kbd className="pc-only">E</kbd>
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={session.finish}>
          終了
        </button>
      </div>

      {currentCard && session.current ? (
        <>
          <Flashcard
            card={currentCard}
            item={session.current}
            flipped={session.flipped}
            showDirection={settings.enableJaEn}
            onFlip={() => session.setFlipped(true)}
          />
          <RatingBar
            key={`${session.current.cardId}:${session.current.direction}:${session.flipped}`}
            card={currentCard}
            item={session.current}
            flipped={session.flipped}
            onFlip={() => session.setFlipped(true)}
            onRate={(g) => void session.answer(g, currentCard)}
          />
        </>
      ) : (
        <div className={styles.cardLoading}>
          <span className="spinner" />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

function Flashcard({
  card,
  item,
  flipped,
  showDirection,
  onFlip,
}: {
  card: Card
  item: QueueItem
  flipped: boolean
  showDirection: boolean
  onFlip: () => void
}) {
  const isEnJa = item.direction === 'enJa'
  return (
    <div
      className={`${styles.card} ${flipped ? styles.flipped : styles.front}`}
      onClick={flipped ? undefined : onFlip}
      role={flipped ? undefined : 'button'}
      tabIndex={flipped ? undefined : -1}
      aria-label={flipped ? undefined : 'タップして答えを見る'}
    >
      {showDirection && <span className={styles.direction}>{isEnJa ? '英 → 日' : '日 → 英'}</span>}
      {flipped ? (
        <div className={styles.back}>
          <CardView card={card} speakHint="P" />
        </div>
      ) : isEnJa ? (
        <div className={styles.face}>
          <div className={styles.faceWordRow}>
            <h2 className={`${styles.faceWord} en`} lang="en">
              {card.word}
            </h2>
          </div>
          <div className={styles.faceSub}>
            {card.pronunciation && <span className="en muted">{card.pronunciation}</span>}
            <SpeakButton text={card.word} hint="P" />
          </div>
        </div>
      ) : (
        <div className={styles.face}>
          <div className={styles.faceHint}>英語で言うと？</div>
          <div className={styles.faceMeanings}>{card.meaningJa.join('、')}</div>
          {card.partOfSpeech && <div className="muted">{card.partOfSpeech}</div>}
        </div>
      )}
      {!flipped && (
        <div className={styles.tapHint}>
          <span className="pc-only">
            <kbd>Space</kbd> で答えを見る
          </span>
          <span className={styles.touchOnly}>タップで答えを見る</span>
        </div>
      )}
    </div>
  )
}

function RatingBar({
  card,
  item,
  flipped,
  onFlip,
  onRate,
}: {
  card: Card
  item: QueueItem
  flipped: boolean
  onFlip: () => void
  onRate: (g: Grade) => void
}) {
  const srs = card.srs[item.direction]
  // めくった時点の時刻で次回の間隔を計算する（key でカードごとに作り直される）
  const [now] = useState(() => Date.now())
  const preview = useMemo(() => (flipped ? previewDue(srs, now) : null), [flipped, srs, now])

  if (!flipped || !preview) {
    return (
      <div className={styles.ratingBar}>
        <button type="button" className={`btn btn-primary btn-lg ${styles.showAnswer}`} onClick={onFlip}>
          答えを見る <kbd className="pc-only">Space</kbd>
        </button>
      </div>
    )
  }
  return (
    <div className={`${styles.ratingBar} ${styles.ratingGrid}`}>
      {GRADES.map((g) => (
        <button
          key={g}
          type="button"
          className={`${styles.rate} ${styles[`rate${g}`]}`}
          onClick={() => onRate(g)}
        >
          <span className={styles.rateInterval}>{formatInterval(preview[g] - now)}</span>
          <span className={styles.rateLabel}>{GRADE_LABELS[g].en}</span>
          <span className={styles.rateJa}>
            {GRADE_LABELS[g].ja} <kbd className="pc-only">{g}</kbd>
          </span>
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------

function Overview({ settings, onStart, onAdd }: { settings: Settings; onStart: () => void; onAdd: () => void }) {
  const now = useNow()
  const dayStart = startOfStudyDay(now, settings.dayStartHour).getTime()
  const data = useLiveQuery(async () => {
    const [cards, logs] = await Promise.all([
      db.cards.toArray(),
      db.reviewLogs.where('reviewedAt').aboveOrEqual(dayStart).toArray(),
    ])
    return { cards, logs }
  }, [dayStart])

  if (!data) return null
  const { cards, logs } = data

  if (cards.length === 0) {
    return (
      <div className={`panel ${styles.overview}`}>
        <h1>ようこそ</h1>
        <p>まだ単語が登録されていません。TOEIC の学習中に出会った分からない単語を追加しましょう。</p>
        <p className="muted small pc-only">
          どの画面からでも <kbd>{modKeyLabel}</kbd>+<kbd>K</kbd> で追加できます。
        </p>
        <button type="button" className="btn btn-primary btn-lg" onClick={onAdd}>
          ＋ 最初の単語を追加
        </button>
      </div>
    )
  }

  const today = buildTodayQueue(cards, {
    now,
    dayStartHour: settings.dayStartHour,
    newCardsPerDay: settings.newCardsPerDay,
    enableJaEn: settings.enableJaEn,
    newIntroducedToday: countNewIntroduced(logs, now, settings.dayStartHour),
  })
  const total = today.reviews.length + today.learning.length + today.newItems.length
  const end = endOfStudyDay(now, settings.dayStartHour).getTime()
  const dirs = activeDirections(settings.enableJaEn)
  const upcoming = cards
    .flatMap((c) => dirs.map((d) => c.srs[d]))
    .filter((s) => s.reps > 0 && s.due >= end)
    .map((s) => s.due)
  const nextDue = upcoming.length ? Math.min(...upcoming) : null

  return (
    <div className={`panel ${styles.overview}`}>
      <h1>今日の学習</h1>
      <div className={styles.counts}>
        <Count label="復習" value={today.reviews.length} color="var(--easy)" />
        <Count label="学習中" value={today.learning.length} color="var(--hard)" />
        <Count label="新規" value={today.newItems.length} color="var(--good)" />
      </div>
      {total > 0 ? (
        <>
          <button type="button" className="btn btn-primary btn-lg" onClick={onStart} autoFocus>
            学習を開始 <kbd className="pc-only">Space</kbd>
          </button>
        </>
      ) : (
        <div className={styles.allDone}>
          <p>🎉 今日の学習はすべて完了しました。</p>
          {nextDue && (
            <p className="muted small">次の復習: {new Date(nextDue).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })}</p>
          )}
        </div>
      )}
      <p className="muted small">
        登録 {cards.length} 語・今日の評価 {logs.length} 回・新規は1日 {settings.newCardsPerDay} 枚まで
        {settings.enableJaEn ? '・日→英あり' : ''}
      </p>
    </div>
  )
}

function Count({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className={styles.count}>
      <span className={styles.countValue} style={{ color }}>
        {value}
      </span>
      <span className={styles.countLabel}>{label}</span>
    </div>
  )
}

function Result({
  stats,
  onBack,
  canUndo,
  onUndo,
}: {
  stats: SessionStats
  onBack: () => void
  canUndo: boolean
  onUndo: () => void
}) {
  return (
    <div className={`panel ${styles.overview}`}>
      <h1>おつかれさまでした</h1>
      <div className={styles.counts}>
        <Count label="復習した枚数" value={stats.reviewed} color="var(--accent)" />
        <Count label="Again の数" value={stats.byGrade[Rating.Again]} color="var(--again)" />
      </div>
      {stats.reviewed > 0 && (
        <ul className={styles.breakdown}>
          {GRADES.map((g) => (
            <li key={g}>
              <span className={styles[`dot${g}`]} />
              {GRADE_LABELS[g].en}: {stats.byGrade[g]}
            </li>
          ))}
        </ul>
      )}
      {stats.againCards > 0 && <p className="muted small">Again を押した単語: {stats.againCards} 語</p>}
      <div className="row">
        <button type="button" className="btn btn-primary btn-lg" onClick={onBack} autoFocus>
          戻る
        </button>
        {canUndo && (
          <button type="button" className="btn" onClick={onUndo}>
            ↶ 最後の評価を取り消す
          </button>
        )}
      </div>
    </div>
  )
}
