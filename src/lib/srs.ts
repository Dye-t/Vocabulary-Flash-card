import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FsrsCard,
  type FSRSParameters,
  type Grade,
} from 'ts-fsrs'
import type { SrsState } from '../types'

export { Rating, State }
export type { Grade }

export const GRADES: readonly Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy]

export const GRADE_LABELS: Record<Grade, { en: string; ja: string }> = {
  [Rating.Again]: { en: 'Again', ja: 'もう一度' },
  [Rating.Hard]: { en: 'Hard', ja: '難しい' },
  [Rating.Good]: { en: 'Good', ja: '正解' },
  [Rating.Easy]: { en: 'Easy', ja: '簡単' },
}

export function createScheduler(params: Partial<FSRSParameters> = {}) {
  return fsrs(generatorParameters({ enable_fuzz: true, enable_short_term: true, ...params }))
}

const defaultScheduler = createScheduler()
type Scheduler = ReturnType<typeof createScheduler>

export function toFsrsCard(s: SrsState): FsrsCard {
  return {
    ...s,
    due: new Date(s.due),
    last_review: s.last_review === undefined ? undefined : new Date(s.last_review),
  }
}

export function fromFsrsCard(c: FsrsCard): SrsState {
  const s: SrsState = {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
  }
  if (c.last_review) s.last_review = c.last_review.getTime()
  return s
}

export function newSrsState(now: Date | number = Date.now()): SrsState {
  return fromFsrsCard(createEmptyCard(new Date(now)))
}

/** 評価して次の状態を返す（元のオブジェクトは変更しない） */
export function reviewSrs(
  s: SrsState,
  grade: Grade,
  now: Date | number = Date.now(),
  scheduler: Scheduler = defaultScheduler,
): SrsState {
  const { card } = scheduler.next(toFsrsCard(s), new Date(now), grade)
  return fromFsrsCard(card)
}

/** 各評価ボタンを押した場合の次回出題日時（ボタンの「10分」「3日」表示用） */
export function previewDue(
  s: SrsState,
  now: Date | number = Date.now(),
  scheduler: Scheduler = defaultScheduler,
): Record<Grade, number> {
  const preview = scheduler.repeat(toFsrsCard(s), new Date(now))
  const result = {} as Record<Grade, number>
  for (const g of GRADES) result[g] = preview[g].card.due.getTime()
  return result
}

/** 「1分」「10分」「3時間」「4日」「2.5か月」「1.2年」のような短い日本語表記 */
export function formatInterval(ms: number): string {
  const min = Math.max(0, ms) / 60_000
  if (min < 1) return '1分未満'
  if (min < 60) return `${Math.round(min)}分`
  const hours = min / 60
  if (hours < 24) return `${Math.round(hours)}時間`
  const days = hours / 24
  if (days < 30) return `${Math.round(days)}日`
  const months = days / 30.4
  if (months < 12) return `${trim1(months)}か月`
  return `${trim1(days / 365)}年`
}

function trim1(n: number): string {
  return n.toFixed(1).replace(/\.0$/, '')
}

export function isNew(s: SrsState): boolean {
  return s.state === State.New
}

export function isLearning(s: SrsState): boolean {
  return s.state === State.Learning || s.state === State.Relearning
}
