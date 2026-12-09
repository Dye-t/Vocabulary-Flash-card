import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addCard, deleteCard, emptyContent, findDuplicates, normalizeWord, parseTags, recordReview, undoReview } from './cards'
import { FlashcardDB } from './db'
import { newSrsState, Rating, reviewSrs, State } from '../lib/srs'

let db: FlashcardDB
let n = 0
beforeEach(async () => {
  db = new FlashcardDB(`test-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

const content = (word: string) => ({ ...emptyContent(), word, meaningJa: ['訳'] })

describe('normalizeWord', () => {
  it.each([
    ['Negotiate', 'negotiate'],
    ['  negotiate  ', 'negotiate'],
    ['carry   out', 'carry out'],
    ['ｎｅｇｏｔｉａｔｅ', 'negotiate'],
    ['employee’s', "employee's"],
    ['follow‐up', 'follow-up'],
  ])('%s → %s', (input, out) => {
    expect(normalizeWord(input)).toBe(out)
  })
})

describe('parseTags', () => {
  it('カンマ・読点・空白で区切り、# を外す', () => {
    expect(parseTags('Part5, 会議、#経理  人事')).toEqual(['Part5', '会議', '経理', '人事'])
  })
})

describe('findDuplicates', () => {
  it('大文字小文字・空白の違いを無視して見つける', async () => {
    const c = await addCard(content('Negotiate'), { database: db })
    const hits = await findDuplicates('  negotiate ', { database: db })
    expect(hits.map((h) => h.id)).toEqual([c.id])
  })

  it('別の単語は重複にしない', async () => {
    await addCard(content('negotiate'), { database: db })
    expect(await findDuplicates('negotiation', { database: db })).toEqual([])
  })

  it('編集中のカード自身は除外できる', async () => {
    const c = await addCard(content('agenda'), { database: db })
    expect(await findDuplicates('agenda', { database: db, excludeId: c.id })).toEqual([])
  })

  it('空文字は重複なし', async () => {
    expect(await findDuplicates('   ', { database: db })).toEqual([])
  })
})

describe('addCard', () => {
  it('両方向の SRS を New で作り、空の要素を落とす', async () => {
    const c = await addCard(
      { ...content(' invoice '), meaningJa: ['請求書', '', '請求書'], tags: ['経理', ' 経理 '] },
      { database: db, now: 1000 },
    )
    expect(c.word).toBe('invoice')
    expect(c.meaningJa).toEqual(['請求書'])
    expect(c.tags).toEqual(['経理'])
    expect(c.srs.enJa.state).toBe(State.New)
    expect(c.srs.jaEn.state).toBe(State.New)
    expect(c.createdAt).toBe(1000)
  })

  it('見出し語が空ならエラー', async () => {
    await expect(addCard(content('  '), { database: db })).rejects.toThrow()
  })
})

describe('recordReview / undoReview', () => {
  it('評価を記録して、取り消すと元に戻る', async () => {
    const c = await addCard(content('budget'), { database: db, now: 0 })
    const prev = c.srs.enJa
    const next = reviewSrs(prev, Rating.Good, 1000)
    const logId = await recordReview(
      c,
      'enJa',
      { rating: Rating.Good, reviewedAt: 1000, prevState: prev.state },
      next,
      db,
    )
    expect((await db.cards.get(c.id))!.srs.enJa).toEqual(next)
    expect((await db.cards.get(c.id))!.srs.jaEn).toEqual(newSrsState(0))
    expect(await db.reviewLogs.count()).toBe(1)

    await undoReview(c.id, 'enJa', prev, logId, db)
    expect((await db.cards.get(c.id))!.srs.enJa).toEqual(prev)
    expect(await db.reviewLogs.count()).toBe(0)
  })

  it('カードを消すと履歴も消える', async () => {
    const c = await addCard(content('budget'), { database: db })
    await recordReview(c, 'enJa', { rating: Rating.Again, reviewedAt: 1, prevState: State.New }, c.srs.enJa, db)
    await deleteCard(c.id, db)
    expect(await db.cards.count()).toBe(0)
    expect(await db.reviewLogs.count()).toBe(0)
  })
})
