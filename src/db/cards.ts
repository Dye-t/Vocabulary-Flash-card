import type { Card, CardContent, Direction, ReviewLog, SrsState } from '../types'
import { newSrsState } from '../lib/srs'
import { db as defaultDb, type FlashcardDB } from './db'

/**
 * 重複チェック用の正規化。大文字小文字・前後や連続する空白・全角半角・
 * 曲がったアポストロフィの違いを同一視する。
 */
export function normalizeWord(word: string): string {
  return word
    .normalize('NFKC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[‐-―]/g, '-')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // http（LAN内のスマホから dev サーバーを見る等）では randomUUID が使えない
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function emptyContent(): CardContent {
  return {
    word: '',
    meaningJa: [],
    partOfSpeech: '',
    pronunciation: '',
    example: '',
    exampleJa: '',
    collocations: [],
    synonyms: [],
    tags: [],
    note: '',
    source: '',
  }
}

/** 保存前の整形: 前後空白を除き、空の行・重複を落とす */
export function cleanContent(c: CardContent): CardContent {
  const t = (s: string) => s.trim()
  const uniq = <T>(arr: T[], key: (x: T) => string) => {
    const seen = new Set<string>()
    return arr.filter((x) => {
      const k = key(x)
      if (!k || seen.has(k)) return false
      seen.add(k)
      return true
    })
  }
  return {
    word: t(c.word).replace(/\s+/g, ' '),
    meaningJa: uniq(c.meaningJa.map(t), (s) => s),
    partOfSpeech: t(c.partOfSpeech),
    pronunciation: t(c.pronunciation),
    example: t(c.example),
    exampleJa: t(c.exampleJa),
    collocations: uniq(
      c.collocations.map((x) => ({ phrase: t(x.phrase), meaningJa: t(x.meaningJa) })),
      (x) => x.phrase.toLowerCase(),
    ),
    synonyms: uniq(
      c.synonyms.map((x) => ({ word: t(x.word), nuanceJa: t(x.nuanceJa) })),
      (x) => x.word.toLowerCase(),
    ),
    tags: uniq(c.tags.map(normalizeTag), (s) => s),
    note: c.note.trim(),
    source: t(c.source),
  }
}

/** タグは Anki と互換にするため空白を含めない */
export function normalizeTag(tag: string): string {
  return tag.normalize('NFKC').trim().replace(/^#/, '').replace(/\s+/g, '_')
}

/** "会議, 経理 人事" → ["会議","経理","人事"] */
export function parseTags(input: string): string[] {
  return input
    .split(/[,、\s]+/)
    .map(normalizeTag)
    .filter(Boolean)
}

export async function findDuplicates(
  word: string,
  opts: { excludeId?: string; database?: FlashcardDB } = {},
): Promise<Card[]> {
  const key = normalizeWord(word)
  if (!key) return []
  const database = opts.database ?? defaultDb
  const hits = await database.cards.where('wordKey').equals(key).toArray()
  return hits.filter((c) => c.id !== opts.excludeId)
}

export async function addCard(
  content: CardContent,
  opts: { now?: number; database?: FlashcardDB } = {},
): Promise<Card> {
  const now = opts.now ?? Date.now()
  const database = opts.database ?? defaultDb
  const c = cleanContent(content)
  if (!c.word) throw new Error('見出し語が空です')
  const card: Card = {
    ...c,
    id: newId(),
    wordKey: normalizeWord(c.word),
    createdAt: now,
    updatedAt: now,
    srs: { enJa: newSrsState(now), jaEn: newSrsState(now) },
  }
  await database.cards.add(card)
  return card
}

export async function updateCardContent(
  id: string,
  content: CardContent,
  opts: { now?: number; database?: FlashcardDB } = {},
): Promise<void> {
  const database = opts.database ?? defaultDb
  const c = cleanContent(content)
  if (!c.word) throw new Error('見出し語が空です')
  await database.cards.update(id, {
    ...c,
    wordKey: normalizeWord(c.word),
    updatedAt: opts.now ?? Date.now(),
  })
}

export async function deleteCard(id: string, database: FlashcardDB = defaultDb): Promise<void> {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.cards.delete(id)
    await database.reviewLogs.where('cardId').equals(id).delete()
  })
}

/** 片方向の SRS 状態だけを書き換える（Dexie のキーパス更新） */
function srsPatch(direction: Direction, s: SrsState) {
  return direction === 'enJa' ? { 'srs.enJa': s } : { 'srs.jaEn': s }
}

/** 評価を記録し、SRS 状態を更新する。取り消し用にログ ID を返す */
export async function recordReview(
  card: Card,
  direction: Direction,
  log: Omit<ReviewLog, 'id' | 'cardId' | 'direction'>,
  nextSrs: SrsState,
  database: FlashcardDB = defaultDb,
): Promise<number> {
  return database.transaction('rw', database.cards, database.reviewLogs, async () => {
    // updatedAt も更新する。JSON の統合は updatedAt で新旧を判定するため、
    // 復習の進み具合を別の端末に引き継げるようにする
    await database.cards.update(card.id, { ...srsPatch(direction, nextSrs), updatedAt: Date.now() })
    return (await database.reviewLogs.add({ ...log, cardId: card.id, direction })) as number
  })
}

/** 直前の評価を取り消す */
export async function undoReview(
  cardId: string,
  direction: Direction,
  prevSrs: SrsState,
  logId: number,
  database: FlashcardDB = defaultDb,
): Promise<void> {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.cards.update(cardId, { ...srsPatch(direction, prevSrs), updatedAt: Date.now() })
    await database.reviewLogs.delete(logId)
  })
}

/** 一覧の「次回の復習」。有効な方向で学習済みのもののうち最も早い期限。全部未学習なら null */
export function nextReviewAt(card: Card, enableJaEn: boolean): number | null {
  const dirs: Direction[] = enableJaEn ? ['enJa', 'jaEn'] : ['enJa']
  const dues = dirs.map((d) => card.srs[d]).filter((s) => s.reps > 0).map((s) => s.due)
  return dues.length ? Math.min(...dues) : null
}

export function contentOf(card: Card): CardContent {
  return {
    word: card.word,
    meaningJa: [...card.meaningJa],
    partOfSpeech: card.partOfSpeech,
    pronunciation: card.pronunciation,
    example: card.example,
    exampleJa: card.exampleJa,
    collocations: card.collocations.map((x) => ({ ...x })),
    synonyms: card.synonyms.map((x) => ({ ...x })),
    tags: [...card.tags],
    note: card.note,
    source: card.source,
  }
}
