import { useCallback, useRef, useState } from 'react'
import { recordReview, undoReview } from '../db/cards'
import { db } from '../db/db'
import { startOfStudyDay } from '../lib/dayBoundary'
import {
  buildTodayQueue,
  countNewIntroduced,
  pickNext,
  requeueAfterAnswer,
  sessionFromToday,
  type QueueItem,
  type SessionQueue,
} from '../lib/queue'
import { GRADES, Rating, reviewSrs, type Grade } from '../lib/srs'
import type { Card, Settings, SrsState } from '../types'

export type Phase = 'overview' | 'studying' | 'done'

export interface SessionStats {
  reviewed: number
  byGrade: Record<Grade, number>
  /** 1回以上 Again を押した単語の数 */
  againCards: number
}

interface HistoryEntry {
  item: QueueItem
  prevSrs: SrsState
  logId: number
  queueBefore: SessionQueue
  statsBefore: SessionStats
  againSetBefore: Set<string>
}

const emptyStats = (): SessionStats => ({
  reviewed: 0,
  byGrade: Object.fromEntries(GRADES.map((g) => [g, 0])) as Record<Grade, number>,
  againCards: 0,
})

export function useStudySession(settings: Settings) {
  const [phase, setPhase] = useState<Phase>('overview')
  const [queue, setQueue] = useState<SessionQueue>({ main: [], learning: [] })
  const [current, setCurrent] = useState<QueueItem | null>(null)
  const [flipped, setFlipped] = useState(false)
  const [stats, setStats] = useState<SessionStats>(emptyStats)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const againSet = useRef(new Set<string>())
  const busy = useRef(false)

  const advance = useCallback((q: SessionQueue, lastCardId?: string) => {
    const r = pickNext(q, Date.now(), lastCardId)
    setFlipped(false)
    if (!r) {
      setQueue(q)
      setCurrent(null)
      setPhase('done')
      return
    }
    setQueue(r.queue)
    setCurrent(r.item)
    setPhase('studying')
  }, [])

  const start = useCallback(async () => {
    const now = Date.now()
    const start = startOfStudyDay(now, settings.dayStartHour).getTime()
    const [cards, logs] = await Promise.all([
      db.cards.toArray(),
      db.reviewLogs.where('reviewedAt').aboveOrEqual(start).toArray(),
    ])
    const today = buildTodayQueue(cards, {
      now,
      dayStartHour: settings.dayStartHour,
      newCardsPerDay: settings.newCardsPerDay,
      enableJaEn: settings.enableJaEn,
      newIntroducedToday: countNewIntroduced(logs, now, settings.dayStartHour),
    })
    setStats(emptyStats())
    setHistory([])
    againSet.current = new Set()
    advance(sessionFromToday(today))
  }, [advance, settings.dayStartHour, settings.newCardsPerDay, settings.enableJaEn])

  const answer = useCallback(
    async (grade: Grade, card: Card) => {
      if (!current || busy.current || card.id !== current.cardId) return
      busy.current = true
      try {
        const now = Date.now()
        const prev = card.srs[current.direction]
        const next = reviewSrs(prev, grade, now)
        const logId = await recordReview(
          card,
          current.direction,
          { rating: grade, reviewedAt: now, prevState: prev.state },
          next,
        )
        const againBefore = new Set(againSet.current)
        if (grade === Rating.Again) againSet.current.add(card.id)
        setHistory((h) => [
          ...h.slice(-99),
          { item: current, prevSrs: prev, logId, queueBefore: queue, statsBefore: stats, againSetBefore: againBefore },
        ])
        setStats((s) => ({
          reviewed: s.reviewed + 1,
          byGrade: { ...s.byGrade, [grade]: s.byGrade[grade] + 1 },
          againCards: againSet.current.size,
        }))
        advance(requeueAfterAnswer(queue, current, next, now, settings.dayStartHour), current.cardId)
      } finally {
        busy.current = false
      }
    },
    [advance, current, queue, stats, settings.dayStartHour],
  )

  const undo = useCallback(async () => {
    const h = history.at(-1)
    if (!h || busy.current) return
    busy.current = true
    try {
      await undoReview(h.item.cardId, h.item.direction, h.prevSrs, h.logId)
      setHistory((xs) => xs.slice(0, -1))
      setQueue(h.queueBefore)
      setCurrent(h.item)
      setFlipped(false)
      setStats(h.statsBefore)
      againSet.current = h.againSetBefore
      setPhase('studying')
    } finally {
      busy.current = false
    }
  }, [history])

  /** カードが削除された等で出せないときに飛ばす */
  const skip = useCallback(() => {
    advance(queue, current?.cardId)
  }, [advance, queue, current])

  const finish = useCallback(() => {
    setCurrent(null)
    setPhase('done')
  }, [])

  const backToOverview = useCallback(() => {
    setPhase('overview')
    setCurrent(null)
  }, [])

  return {
    phase,
    current,
    flipped,
    setFlipped,
    stats,
    remaining: queue.main.length + queue.learning.length + (current ? 1 : 0),
    canUndo: history.length > 0,
    start,
    answer,
    undo,
    skip,
    finish,
    backToOverview,
  }
}
