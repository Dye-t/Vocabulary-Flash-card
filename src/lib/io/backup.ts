/** JSON での完全バックアップ（カード・SRS状態・復習履歴） */
import { z } from 'zod'
import type { Card, ReviewLog } from '../../types'
import { normalizeWord } from '../../db/cards'
import type { FlashcardDB } from '../../db/db'

export const BACKUP_APP = 'toeic-flashcards'
export const BACKUP_VERSION = 1

export interface BackupFile {
  app: typeof BACKUP_APP
  version: number
  exportedAt: string
  cards: Card[]
  reviewLogs: ReviewLog[]
}

const srsSchema = z.object({
  due: z.number(),
  stability: z.number(),
  difficulty: z.number(),
  elapsed_days: z.number(),
  scheduled_days: z.number(),
  learning_steps: z.number().default(0),
  reps: z.number(),
  lapses: z.number(),
  state: z.number().int().min(0).max(3),
  last_review: z.number().optional(),
})

const cardSchema = z.object({
  id: z.string().min(1),
  word: z.string().min(1),
  wordKey: z.string().optional(),
  meaningJa: z.array(z.string()).default([]),
  partOfSpeech: z.string().default(''),
  pronunciation: z.string().default(''),
  example: z.string().default(''),
  exampleJa: z.string().default(''),
  collocations: z.array(z.object({ phrase: z.string(), meaningJa: z.string() })).default([]),
  synonyms: z.array(z.object({ word: z.string(), nuanceJa: z.string() })).default([]),
  tags: z.array(z.string()).default([]),
  note: z.string().default(''),
  source: z.string().default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
  srs: z.object({ enJa: srsSchema, jaEn: srsSchema }),
})

const logSchema = z.object({
  cardId: z.string(),
  direction: z.enum(['enJa', 'jaEn']),
  rating: z.number().int().min(1).max(4),
  reviewedAt: z.number(),
  prevState: z.number().int().min(0).max(3),
})

const backupSchema = z.object({
  app: z.literal(BACKUP_APP),
  version: z.number(),
  exportedAt: z.string().optional(),
  cards: z.array(cardSchema),
  reviewLogs: z.array(logSchema).default([]),
})

export async function createBackup(database: FlashcardDB, now = new Date()): Promise<BackupFile> {
  const [cards, logs] = await Promise.all([database.cards.toArray(), database.reviewLogs.toArray()])
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    cards,
    // 自動採番の id は読み込み先で振り直すので書き出さない
    reviewLogs: logs.map(({ id: _id, ...rest }) => rest),
  }
}

export function parseBackup(text: string): { ok: true; data: BackupFile } | { ok: false; message: string } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { ok: false, message: 'JSONファイルとして読み取れませんでした。' }
  }
  const r = backupSchema.safeParse(json)
  if (!r.success) {
    const issue = r.error.issues[0]
    return {
      ok: false,
      message: `このアプリのバックアップ形式ではありません（${issue.path.join('.') || 'ルート'}: ${issue.message}）。`,
    }
  }
  if (r.data.version > BACKUP_VERSION) {
    return { ok: false, message: '新しいバージョンのアプリで作られたバックアップです。アプリを更新してください。' }
  }
  const cards = r.data.cards.map((c) => ({ ...c, wordKey: normalizeWord(c.word) })) as Card[]
  return {
    ok: true,
    data: { ...r.data, app: BACKUP_APP, exportedAt: r.data.exportedAt ?? '', cards, reviewLogs: r.data.reviewLogs as ReviewLog[] },
  }
}

export interface ImportSummary {
  added: number
  updated: number
  skipped: number
  logsAdded: number
}

/**
 * replace: 既存データをすべて消してから読み込む
 * merge: 同じ ID のカードは updatedAt が新しい方を残す。復習履歴は重複を除いて足す
 */
export async function importBackup(
  database: FlashcardDB,
  backup: BackupFile,
  mode: 'merge' | 'replace',
): Promise<ImportSummary> {
  return database.transaction('rw', database.cards, database.reviewLogs, async () => {
    const summary: ImportSummary = { added: 0, updated: 0, skipped: 0, logsAdded: 0 }
    if (mode === 'replace') {
      await database.cards.clear()
      await database.reviewLogs.clear()
      await database.cards.bulkAdd(backup.cards)
      await database.reviewLogs.bulkAdd(backup.reviewLogs.map(({ id: _id, ...l }) => l))
      return { added: backup.cards.length, updated: 0, skipped: 0, logsAdded: backup.reviewLogs.length }
    }

    const existing = new Map((await database.cards.toArray()).map((c) => [c.id, c]))
    const toPut: Card[] = []
    for (const c of backup.cards) {
      const cur = existing.get(c.id)
      if (!cur) {
        toPut.push(c)
        summary.added++
      } else if (c.updatedAt > cur.updatedAt) {
        toPut.push(c)
        summary.updated++
      } else {
        summary.skipped++
      }
    }
    await database.cards.bulkPut(toPut)

    const logKey = (l: Pick<ReviewLog, 'cardId' | 'direction' | 'reviewedAt'>) =>
      `${l.cardId}|${l.direction}|${l.reviewedAt}`
    const existingLogs = new Set((await database.reviewLogs.toArray()).map(logKey))
    const newLogs = backup.reviewLogs.filter((l) => !existingLogs.has(logKey(l))).map(({ id: _id, ...l }) => l)
    await database.reviewLogs.bulkAdd(newLogs)
    summary.logsAdded = newLogs.length
    return summary
  })
}
