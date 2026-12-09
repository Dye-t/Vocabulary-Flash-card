import { describe, expect, it } from 'vitest'
import type { Card, ReviewLog, SrsState } from '../types'
import { endOfStudyDay, startOfStudyDay } from './dayBoundary'
import {
  buildTodayQueue,
  countNewIntroduced,
  pickNext,
  remainingCount,
  requeueAfterAnswer,
  sessionFromToday,
  type BuildQueueOptions,
  type SessionQueue,
} from './queue'
import { newSrsState, State } from './srs'

const at = (s: string) => new Date(s).getTime()
const NOW = at('2026-04-01T10:00:00')
const HOUR = 3_600_000
const DAY = 24 * HOUR

function srs(state: State, due: number): SrsState {
  return { ...newSrsState(0), state, due, reps: state === State.New ? 0 : 1 }
}

let seq = 0
function card(partial: Partial<Card> & { enJa?: SrsState; jaEn?: SrsState } = {}): Card {
  const id = partial.id ?? `c${++seq}`
  return {
    id,
    word: id,
    wordKey: id,
    meaningJa: ['訳'],
    partOfSpeech: '',
    pronunciation: '',
    example: '',
    exampleJa: '',
    collocations: [],
    synonyms: [],
    tags: [],
    note: '',
    source: '',
    createdAt: partial.createdAt ?? NOW - DAY,
    updatedAt: NOW,
    srs: {
      enJa: partial.enJa ?? newSrsState(0),
      jaEn: partial.jaEn ?? newSrsState(0),
    },
  }
}

const opts = (o: Partial<BuildQueueOptions> = {}): BuildQueueOptions => ({
  now: NOW,
  dayStartHour: 4,
  newCardsPerDay: 20,
  enableJaEn: false,
  newIntroducedToday: 0,
  ...o,
})

describe('学習日の境界（午前4時）', () => {
  it('昼間はその日の4時〜翌日4時', () => {
    expect(startOfStudyDay(NOW, 4).getTime()).toBe(at('2026-04-01T04:00:00'))
    expect(endOfStudyDay(NOW, 4).getTime()).toBe(at('2026-04-02T04:00:00'))
  })
  it('深夜2時は前日扱い', () => {
    const t = at('2026-04-02T02:00:00')
    expect(startOfStudyDay(t, 4).getTime()).toBe(at('2026-04-01T04:00:00'))
  })
  it('0時区切りにもできる', () => {
    expect(startOfStudyDay(NOW, 0).getTime()).toBe(at('2026-04-01T00:00:00'))
  })
})

describe('buildTodayQueue', () => {
  it('期限切れ・今日中に期限の復習を期限順に、明日以降は出さない', () => {
    const a = card({ id: 'a', enJa: srs(State.Review, NOW - 2 * DAY) })
    const b = card({ id: 'b', enJa: srs(State.Review, NOW - 3 * DAY) })
    const c = card({ id: 'c', enJa: srs(State.Review, at('2026-04-01T23:00:00')) }) // 今夜
    const d = card({ id: 'd', enJa: srs(State.Review, at('2026-04-02T05:00:00')) }) // 明日の学習日
    const q = buildTodayQueue([a, b, c, d], opts())
    expect(q.reviews.map((i) => i.cardId)).toEqual(['b', 'a', 'c'])
  })

  it('新規は上限まで、古く追加した順', () => {
    const cards = [3, 1, 2, 5, 4].map((n) => card({ id: `n${n}`, createdAt: n }))
    const q = buildTodayQueue(cards, opts({ newCardsPerDay: 3 }))
    expect(q.newItems.map((i) => i.cardId)).toEqual(['n1', 'n2', 'n3'])
  })

  it('今日すでに学習した新規の分だけ上限が減る', () => {
    const cards = [1, 2, 3].map((n) => card({ id: `n${n}`, createdAt: n }))
    expect(buildTodayQueue(cards, opts({ newCardsPerDay: 2, newIntroducedToday: 1 })).newItems).toHaveLength(1)
    expect(buildTodayQueue(cards, opts({ newCardsPerDay: 2, newIntroducedToday: 5 })).newItems).toHaveLength(0)
  })

  it('学習中は今日中に期限が来るものだけ', () => {
    const a = card({ id: 'a', enJa: srs(State.Learning, NOW + 10 * 60_000) })
    const b = card({ id: 'b', enJa: srs(State.Relearning, NOW - 60_000) })
    const q = buildTodayQueue([a, b], opts())
    expect(q.learning.map((i) => i.cardId)).toEqual(['b', 'a'])
  })

  it('日→英は設定がオフなら出さない', () => {
    const a = card({ id: 'a', enJa: srs(State.Review, NOW - DAY), jaEn: srs(State.Review, NOW - DAY) })
    const q = buildTodayQueue([a], opts())
    expect(q.reviews).toEqual([{ cardId: 'a', direction: 'enJa' }])
  })

  it('日→英オン: 復習は両方向、新規の日→英は英→日を学習済みのカードだけ', () => {
    const learned = card({ id: 'L', createdAt: 1, enJa: srs(State.Review, NOW + 5 * DAY) })
    const fresh = card({ id: 'F', createdAt: 2 })
    const due = card({ id: 'D', enJa: srs(State.Review, NOW - DAY), jaEn: srs(State.Review, NOW - DAY) })
    const q = buildTodayQueue([learned, fresh, due], opts({ enableJaEn: true }))
    expect(q.reviews).toEqual([
      { cardId: 'D', direction: 'enJa' },
      { cardId: 'D', direction: 'jaEn' },
    ])
    expect(q.newItems).toEqual([
      { cardId: 'L', direction: 'jaEn' },
      { cardId: 'F', direction: 'enJa' },
    ])
  })

  it('新規の上限は両方向の合計', () => {
    const learned = card({ id: 'L', createdAt: 1, enJa: srs(State.Review, NOW + 5 * DAY) })
    const fresh = card({ id: 'F', createdAt: 2 })
    const q = buildTodayQueue([learned, fresh], opts({ enableJaEn: true, newCardsPerDay: 1 }))
    expect(q.newItems).toHaveLength(1)
  })
})

describe('countNewIntroduced', () => {
  const log = (reviewedAt: number, prevState: State): ReviewLog => ({
    cardId: 'x',
    direction: 'enJa',
    rating: 3,
    reviewedAt,
    prevState,
  })
  it('今日の学習日に New から評価したものだけ数える', () => {
    const logs = [
      log(at('2026-04-01T09:00:00'), State.New),
      log(at('2026-04-01T09:05:00'), State.Learning), // 2回目の評価は数えない
      log(at('2026-04-01T03:00:00'), State.New), // 前の学習日
      log(at('2026-04-02T01:00:00'), State.New), // 深夜でも今日の学習日
    ]
    expect(countNewIntroduced(logs, NOW, 4)).toBe(2)
  })
})

describe('セッションの出題順', () => {
  const item = (cardId: string) => ({ cardId, direction: 'enJa' as const })

  it('main を順番に出し、最後は null', () => {
    let q: SessionQueue = { main: [item('a'), item('b')], learning: [] }
    const r1 = pickNext(q, NOW)!
    expect(r1.item.cardId).toBe('a')
    q = r1.queue
    const r2 = pickNext(q, NOW, 'a')!
    expect(r2.item.cardId).toBe('b')
    expect(pickNext(r2.queue, NOW, 'b')).toBeNull()
  })

  it('期限が来た学習中カードを優先する', () => {
    const q: SessionQueue = { main: [item('a')], learning: [{ ...item('L'), due: NOW - 1 }] }
    expect(pickNext(q, NOW)!.item.cardId).toBe('L')
  })

  it('期限前の学習中カードは main の後に前倒しで出す', () => {
    const q: SessionQueue = { main: [item('a')], learning: [{ ...item('L'), due: NOW + 600_000 }] }
    const r1 = pickNext(q, NOW)!
    expect(r1.item.cardId).toBe('a')
    expect(pickNext(r1.queue, NOW, 'a')!.item.cardId).toBe('L')
  })

  it('直前と同じ単語（別方向）が続かないようにする', () => {
    const q: SessionQueue = {
      main: [{ cardId: 'a', direction: 'jaEn' }, item('b')],
      learning: [],
    }
    expect(pickNext(q, NOW, 'a')!.item.cardId).toBe('b')
  })

  it('他に何もなければ同じ単語でも出す', () => {
    const q: SessionQueue = { main: [], learning: [{ ...item('a'), due: NOW + 60_000 }] }
    expect(pickNext(q, NOW, 'a')!.item.cardId).toBe('a')
  })

  it('Again で学習中になったら今日のうちにまた出す。復習に上がったら外す', () => {
    const base: SessionQueue = { main: [], learning: [] }
    const again = requeueAfterAnswer(base, item('a'), { state: State.Learning, due: NOW + 60_000 }, NOW, 4)
    expect(remainingCount(again)).toBe(1)
    const good = requeueAfterAnswer(base, item('a'), { state: State.Review, due: NOW + 3 * DAY }, NOW, 4)
    expect(remainingCount(good)).toBe(0)
  })

  it('sessionFromToday は 復習 → 新規 の順', () => {
    const q = sessionFromToday({ reviews: [item('r')], learning: [], newItems: [item('n')] })
    expect(q.main.map((i) => i.cardId)).toEqual(['r', 'n'])
  })
})
