import { describe, expect, it } from 'vitest'
import {
  createScheduler,
  formatInterval,
  fromFsrsCard,
  newSrsState,
  previewDue,
  Rating,
  reviewSrs,
  State,
  toFsrsCard,
} from './srs'

const NOW = new Date('2026-04-01T10:00:00').getTime()
const MIN = 60_000
const DAY = 86_400_000
// 揺らぎ（fuzz）なしで結果を安定させる
const s = createScheduler({ enable_fuzz: false })

describe('newSrsState', () => {
  it('New 状態で、期限は作成時刻', () => {
    const st = newSrsState(NOW)
    expect(st.state).toBe(State.New)
    expect(st.due).toBe(NOW)
    expect(st.reps).toBe(0)
    expect(st.last_review).toBeUndefined()
  })

  it('JSON にしても壊れない（日時は数値）', () => {
    const st = newSrsState(NOW)
    expect(JSON.parse(JSON.stringify(st))).toEqual(st)
  })
})

describe('reviewSrs', () => {
  it('新規カードを Again → 1分後に再出題（学習中）', () => {
    const next = reviewSrs(newSrsState(NOW), Rating.Again, NOW, s)
    expect(next.state).toBe(State.Learning)
    expect(next.due).toBe(NOW + 1 * MIN)
    expect(next.reps).toBe(1)
    expect(next.last_review).toBe(NOW)
  })

  it('新規カードを Good → 10分後（学習ステップ）', () => {
    const next = reviewSrs(newSrsState(NOW), Rating.Good, NOW, s)
    expect(next.state).toBe(State.Learning)
    expect(next.due).toBe(NOW + 10 * MIN)
  })

  it('新規カードを Easy → すぐ復習状態になり、日単位の間隔', () => {
    const next = reviewSrs(newSrsState(NOW), Rating.Easy, NOW, s)
    expect(next.state).toBe(State.Review)
    expect(next.due - NOW).toBeGreaterThanOrEqual(DAY)
  })

  it('評価が高いほど次回が遠い', () => {
    const p = previewDue(newSrsState(NOW), NOW, s)
    expect(p[Rating.Again]).toBeLessThanOrEqual(p[Rating.Hard])
    expect(p[Rating.Hard]).toBeLessThanOrEqual(p[Rating.Good])
    expect(p[Rating.Good]).toBeLessThan(p[Rating.Easy])
  })

  it('Good を続けると復習間隔が伸びていく', () => {
    let st = newSrsState(NOW)
    let t = NOW
    const intervals: number[] = []
    for (let i = 0; i < 6; i++) {
      st = reviewSrs(st, Rating.Good, t, s)
      intervals.push(st.due - t)
      t = st.due
    }
    expect(st.state).toBe(State.Review)
    const reviewIntervals = intervals.slice(2)
    for (let i = 1; i < reviewIntervals.length; i++) {
      expect(reviewIntervals[i]).toBeGreaterThan(reviewIntervals[i - 1])
    }
  })

  it('復習カードを Again → 再学習（lapses が増える）', () => {
    let st = reviewSrs(newSrsState(NOW), Rating.Easy, NOW, s)
    st = reviewSrs(st, Rating.Again, st.due, s)
    expect(st.state).toBe(State.Relearning)
    expect(st.lapses).toBe(1)
  })

  it('元の状態を変更しない', () => {
    const st = newSrsState(NOW)
    const copy = { ...st }
    reviewSrs(st, Rating.Good, NOW, s)
    expect(st).toEqual(copy)
  })

  it('toFsrsCard / fromFsrsCard で往復できる', () => {
    const st = reviewSrs(newSrsState(NOW), Rating.Good, NOW, s)
    expect(fromFsrsCard(toFsrsCard(st))).toEqual(st)
  })
})

describe('formatInterval', () => {
  it.each([
    [30_000, '1分未満'],
    [1 * MIN, '1分'],
    [10 * MIN, '10分'],
    [3 * 60 * MIN, '3時間'],
    [1 * DAY, '1日'],
    [15 * DAY, '15日'],
    [61 * DAY, '2か月'],
    [400 * DAY, '1.1年'],
  ])('%d ms → %s', (ms, label) => {
    expect(formatInterval(ms)).toBe(label)
  })
})
