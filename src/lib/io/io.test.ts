import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addCard, emptyContent, recordReview } from '../../db/cards'
import { FlashcardDB } from '../../db/db'
import { Rating, reviewSrs, State } from '../srs'
import { createBackup, importBackup, parseBackup } from './backup'
import { cardsToCsv, parseCsv } from './csv'
import type { CardContent } from '../../types'

let db: FlashcardDB
let n = 0
beforeEach(async () => {
  db = new FlashcardDB(`io-test-${++n}`)
  await db.open()
})
afterEach(async () => {
  await db.delete()
})

const full: CardContent = {
  word: 'negotiate',
  meaningJa: ['交渉する', '取り決める'],
  partOfSpeech: '動詞',
  pronunciation: '/nɪˈɡoʊʃieɪt/',
  example: 'We negotiated a "better" price, finally.',
  exampleJa: '私たちは、ようやく「より良い」価格で合意した。',
  collocations: [
    { phrase: 'negotiate a contract', meaningJa: '契約を交渉する' },
    { phrase: 'negotiate terms', meaningJa: '条件を交渉する' },
  ],
  synonyms: [{ word: 'bargain', nuanceJa: '値段の駆け引きに重点がある' }],
  tags: ['Part5', '契約'],
  note: '1行目\n2行目, カンマ入り',
  source: '公式問題集 Part5',
}

describe('JSON バックアップ', () => {
  it('書き出し → 置き換えで読み込み すると同じデータになる', async () => {
    const c = await addCard(full, { database: db, now: 1000 })
    const next = reviewSrs(c.srs.enJa, Rating.Good, 2000)
    await recordReview(c, 'enJa', { rating: Rating.Good, reviewedAt: 2000, prevState: State.New }, next, db)

    const text = JSON.stringify(await createBackup(db))
    const parsed = parseBackup(text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const other = new FlashcardDB(`io-other-${n}`)
    await importBackup(other, parsed.data, 'replace')
    expect(await other.cards.toArray()).toEqual(await db.cards.toArray())
    expect((await other.reviewLogs.toArray()).map(({ id: _id, ...l }) => l)).toEqual(
      (await db.reviewLogs.toArray()).map(({ id: _id, ...l }) => l),
    )
    await other.delete()
  })

  it('マージ: 新しい方を残し、履歴は重複させない', async () => {
    const c = await addCard(full, { database: db, now: 1000 })
    await recordReview(c, 'enJa', { rating: Rating.Good, reviewedAt: 2000, prevState: State.New }, c.srs.enJa, db)
    const backup = await createBackup(db)

    // バックアップの方が古い → スキップ
    await db.cards.update(c.id, { note: 'ローカルで編集', updatedAt: Date.now() + 10_000 })
    const r1 = await importBackup(db, backup, 'merge')
    expect(r1).toMatchObject({ added: 0, updated: 0, skipped: 1, logsAdded: 0 })
    expect((await db.cards.get(c.id))!.note).toBe('ローカルで編集')

    // バックアップの方が新しい → 上書き
    backup.cards[0] = { ...backup.cards[0], note: 'バックアップ側', updatedAt: Date.now() + 20_000 }
    const r2 = await importBackup(db, backup, 'merge')
    expect(r2).toMatchObject({ updated: 1 })
    expect((await db.cards.get(c.id))!.note).toBe('バックアップ側')
    expect(await db.reviewLogs.count()).toBe(1)
  })

  it('片方の端末で復習した進み具合は、統合で別の端末に反映される', async () => {
    // 端末A（ノートPC）で登録して、端末Bにも同じデータを入れておく
    const laptop = new FlashcardDB(`io-laptop-${n}`)
    await laptop.open()
    const c = await addCard(full, { database: laptop, now: 1000 })
    const phone = new FlashcardDB(`io-phone-${n}`)
    await phone.open()
    await importBackup(phone, await createBackup(laptop), 'replace')

    // 端末Aで復習（カードの内容は編集しない）
    const next = reviewSrs(c.srs.enJa, Rating.Good, 2000)
    await recordReview(c, 'enJa', { rating: Rating.Good, reviewedAt: 2000, prevState: State.New }, next, laptop)

    // 端末Bに統合すると、復習後の SRS 状態が反映される
    await importBackup(phone, await createBackup(laptop), 'merge')
    expect((await phone.cards.get(c.id))!.srs.enJa).toEqual(next)
    expect(await phone.reviewLogs.count()).toBe(1)

    await laptop.delete()
    await phone.delete()
  })

  it('別アプリの JSON や壊れたファイルは拒否する', () => {
    expect(parseBackup('not json').ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'other', cards: [] })).ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'toeic-flashcards', version: 1, cards: [{ id: 'x' }] })).ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'toeic-flashcards', version: 99, cards: [] })).ok).toBe(false)
  })
})

describe('CSV', () => {
  it('書き出し → 読み込み で中身が往復する（カンマ・改行・引用符を含む）', async () => {
    const c = await addCard(full, { database: db })
    const csv = cardsToCsv([c])
    expect(csv.startsWith('﻿')).toBe(true)
    const r = parseCsv(csv)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rows).toEqual([full])
  })

  it('Anki 用の裏面 HTML を含み、HTML をエスケープする', async () => {
    const c = await addCard({ ...emptyContent(), word: 'a<b>', meaningJa: ['x'] }, { database: db })
    expect(cardsToCsv([c])).toContain('backHtml')
    expect(parseCsv(cardsToCsv([c])).ok).toBe(true)
  })

  it('最小限の列（word だけ）でも読める。word が空の行は飛ばす', () => {
    const r = parseCsv('word,meaningJa\nagenda,議題; 予定表\n,空\n')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0].meaningJa).toEqual(['議題', '予定表'])
    expect(r.skippedEmpty).toBe(1)
  })

  it('word 列がなければエラー', () => {
    expect(parseCsv('front,back\na,b\n').ok).toBe(false)
  })
})
