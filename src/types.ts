import type { Grade, State } from 'ts-fsrs'

/** 出題方向: 英→日 / 日→英 */
export type Direction = 'enJa' | 'jaEn'

export interface Collocation {
  phrase: string
  meaningJa: string
}

export interface Synonym {
  word: string
  /** 元の単語とのニュアンスの違い */
  nuanceJa: string
}

/**
 * FSRS のカード状態。ts-fsrs の Card と同じ形だが、
 * IndexedDB / JSON にそのまま入れられるように日時は epoch ミリ秒で持つ。
 */
export interface SrsState {
  due: number
  stability: number
  difficulty: number
  elapsed_days: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: State
  last_review?: number
}

/** カードの「中身」（SRS とメタ情報以外）。追加ダイアログの下書きにも使う */
export interface CardContent {
  /** 見出し語（原形） */
  word: string
  /** 日本語訳（よく使う順） */
  meaningJa: string[]
  partOfSpeech: string
  /** IPA 発音記号 */
  pronunciation: string
  example: string
  exampleJa: string
  collocations: Collocation[]
  synonyms: Synonym[]
  tags: string[]
  note: string
  /** 出会った場所（例: 公式問題集 Part5） */
  source: string
}

export interface Card extends CardContent {
  id: string
  /** 重複チェック用に正規化した見出し語（インデックス） */
  wordKey: string
  createdAt: number
  updatedAt: number
  srs: Record<Direction, SrsState>
}

export interface ReviewLog {
  id?: number
  cardId: string
  direction: Direction
  rating: Grade
  reviewedAt: number
  /** 評価する直前の状態。「今日の新規枚数」を数えるのに使う */
  prevState: State
}

export type ThemeSetting = 'system' | 'light' | 'dark'

export interface Settings {
  apiKey: string
  /** 例: "models/gemini-2.5-flash"。空なら未選択 */
  model: string
  newCardsPerDay: number
  enableJaEn: boolean
  speechRate: number
  autoSpeak: boolean
  theme: ThemeSetting
  /** 「今日」が切り替わる時刻（0〜23時） */
  dayStartHour: number
  /** 前回入力した「出会った場所」。次の追加時の初期値にする */
  lastSource: string
}
