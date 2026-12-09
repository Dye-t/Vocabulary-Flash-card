import type { Card, Direction, ReviewLog } from '../types'
import { endOfStudyDay, startOfStudyDay } from './dayBoundary'
import { isLearning, isNew, State } from './srs'

export interface QueueItem {
  cardId: string
  direction: Direction
}

export interface LearningItem extends QueueItem {
  due: number
}

export interface TodayQueue {
  /** 今日が期限の復習（期限の古い順） */
  reviews: QueueItem[]
  /** 学習中・再学習中で今日中に期限が来るもの（期限順） */
  learning: LearningItem[]
  /** 今日出す新規（上限まで） */
  newItems: QueueItem[]
}

export interface BuildQueueOptions {
  now: number
  dayStartHour: number
  newCardsPerDay: number
  enableJaEn: boolean
  /** 今日すでに学習を始めた新規カードの数 */
  newIntroducedToday: number
}

export function activeDirections(enableJaEn: boolean): Direction[] {
  return enableJaEn ? ['enJa', 'jaEn'] : ['enJa']
}

/** 今日 New から初めて評価した件数（＝今日使った新規枠） */
export function countNewIntroduced(logs: ReviewLog[], now: number, dayStartHour: number): number {
  const start = startOfStudyDay(now, dayStartHour).getTime()
  const end = endOfStudyDay(now, dayStartHour).getTime()
  return logs.filter((l) => l.prevState === State.New && l.reviewedAt >= start && l.reviewedAt < end).length
}

export function buildTodayQueue(cards: Card[], opts: BuildQueueOptions): TodayQueue {
  const end = endOfStudyDay(opts.now, opts.dayStartHour).getTime()
  const dirs = activeDirections(opts.enableJaEn)

  const reviews: (QueueItem & { due: number })[] = []
  const learning: LearningItem[] = []
  const newCandidates: (QueueItem & { createdAt: number })[] = []

  for (const card of cards) {
    for (const direction of dirs) {
      const s = card.srs[direction]
      if (isNew(s)) {
        // 日→英は、英→日を一度でも学習してから出す（認識 → 想起の順に覚える）
        if (direction === 'jaEn' && isNew(card.srs.enJa)) continue
        newCandidates.push({ cardId: card.id, direction, createdAt: card.createdAt })
      } else if (isLearning(s)) {
        if (s.due < end) learning.push({ cardId: card.id, direction, due: s.due })
      } else if (s.due < end) {
        reviews.push({ cardId: card.id, direction, due: s.due })
      }
    }
  }

  reviews.sort((a, b) => a.due - b.due)
  learning.sort((a, b) => a.due - b.due)
  newCandidates.sort(
    (a, b) => a.createdAt - b.createdAt || (a.direction === 'enJa' ? -1 : 1) - (b.direction === 'enJa' ? -1 : 1),
  )

  const remaining = Math.max(0, opts.newCardsPerDay - opts.newIntroducedToday)
  return {
    reviews: reviews.map(({ cardId, direction }) => ({ cardId, direction })),
    learning,
    newItems: newCandidates.slice(0, remaining).map(({ cardId, direction }) => ({ cardId, direction })),
  }
}

// ---- セッション中の出題順 ----

export interface SessionQueue {
  /** 復習 → 新規 の順に並んだ、まだ出していないもの */
  main: QueueItem[]
  /** 学習ステップ待ちのもの（期限が来たら優先して出す） */
  learning: LearningItem[]
}

export function sessionFromToday(q: TodayQueue): SessionQueue {
  return { main: [...q.reviews, ...q.newItems], learning: [...q.learning] }
}

export function remainingCount(q: SessionQueue): number {
  return q.main.length + q.learning.length
}

/**
 * 次に出すカードを選ぶ。
 * 1. 期限が来た学習中カード
 * 2. main の先頭（直前と同じ単語は避ける）
 * 3. main が空なら、期限前でも学習中カードを前倒しで出す
 */
export function pickNext(
  q: SessionQueue,
  now: number,
  lastCardId?: string,
): { item: QueueItem; queue: SessionQueue } | null {
  const learning = [...q.learning].sort((a, b) => a.due - b.due)
  const mainIdx = q.main.findIndex((i) => i.cardId !== lastCardId)

  const dueLearningIdx = learning.findIndex((l) => l.due <= now)
  if (dueLearningIdx !== -1) {
    const cand = learning[dueLearningIdx]
    // 直前と同じ単語で、他に出せるものがあればそちらを先に
    if (cand.cardId !== lastCardId || mainIdx === -1) {
      return takeLearning(q, learning, dueLearningIdx)
    }
  }

  if (mainIdx !== -1) {
    const main = [...q.main]
    const [item] = main.splice(mainIdx, 1)
    return { item, queue: { main, learning } }
  }
  if (q.main.length > 0) {
    const [item, ...main] = q.main
    return { item, queue: { main, learning } }
  }
  if (learning.length > 0) {
    const idx = learning.findIndex((l) => l.cardId !== lastCardId)
    return takeLearning(q, learning, idx === -1 ? 0 : idx)
  }
  return null
}

function takeLearning(q: SessionQueue, learning: LearningItem[], idx: number) {
  const rest = [...learning]
  const [l] = rest.splice(idx, 1)
  return { item: { cardId: l.cardId, direction: l.direction }, queue: { main: q.main, learning: rest } }
}

/** 評価後、今日中にまた出すべきなら学習中リストに戻す */
export function requeueAfterAnswer(
  q: SessionQueue,
  item: QueueItem,
  next: { state: State; due: number },
  now: number,
  dayStartHour: number,
): SessionQueue {
  const end = endOfStudyDay(now, dayStartHour).getTime()
  if ((next.state === State.Learning || next.state === State.Relearning) && next.due < end) {
    return { main: q.main, learning: [...q.learning, { ...item, due: next.due }] }
  }
  return q
}
