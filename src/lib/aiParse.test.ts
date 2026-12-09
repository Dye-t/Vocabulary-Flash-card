import { describe, expect, it } from 'vitest'
import { extractJsonText, normalizeIpa, parseAiResponse } from './aiParse'

const valid = {
  isEnglishWord: true,
  word: 'negotiate',
  meaningJa: ['交渉する', '（交渉して）取り決める'],
  partOfSpeech: '動詞',
  pronunciation: '/nɪˈɡoʊʃieɪt/',
  example: 'Our sales team negotiated a new contract with the supplier.',
  exampleJa: '営業チームは仕入れ先と新しい契約を交渉して取り決めた。',
  collocations: [
    { phrase: 'negotiate a contract', meaningJa: '契約を交渉する' },
    { phrase: 'negotiate with a client', meaningJa: '顧客と交渉する' },
    { phrase: 'negotiate terms', meaningJa: '条件を交渉する' },
  ],
  synonyms: [
    { word: 'bargain', nuanceJa: '値段の駆け引きに重点がある' },
    { word: 'discuss', nuanceJa: '単に話し合う。合意を目指す意味は弱い' },
  ],
}

describe('parseAiResponse', () => {
  it('正しい JSON をそのまま読み取る', () => {
    const r = parseAiResponse(JSON.stringify(valid))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.word).toBe('negotiate')
    expect(r.data.meaningJa).toEqual(valid.meaningJa)
    expect(r.data.collocations).toHaveLength(3)
    expect(r.data.synonyms[0]).toEqual({ word: 'bargain', nuanceJa: '値段の駆け引きに重点がある' })
  })

  it('```json のコードブロックで囲まれていても読める', () => {
    const r = parseAiResponse('```json\n' + JSON.stringify(valid) + '\n```')
    expect(r.ok).toBe(true)
  })

  it('壊れた JSON は invalid-json', () => {
    const r = parseAiResponse('{"word": "negotiate", "meaningJa": [')
    expect(r).toMatchObject({ ok: false, reason: 'invalid-json' })
  })

  it('配列でなくオブジェクトでもない値は invalid-shape', () => {
    expect(parseAiResponse('[1,2,3]')).toMatchObject({ ok: false, reason: 'invalid-shape' })
    expect(parseAiResponse('"hello"')).toMatchObject({ ok: false, reason: 'invalid-shape' })
  })

  it('word か meaningJa が空なら失敗', () => {
    expect(parseAiResponse(JSON.stringify({ ...valid, word: '  ' }))).toMatchObject({ ok: false })
    expect(parseAiResponse(JSON.stringify({ ...valid, meaningJa: [] }))).toMatchObject({ ok: false })
    expect(parseAiResponse(JSON.stringify({ ...valid, meaningJa: ['', ' '] }))).toMatchObject({ ok: false })
  })

  it('isEnglishWord=false は not-a-word', () => {
    const r = parseAiResponse(JSON.stringify({ ...valid, isEnglishWord: false }))
    expect(r).toMatchObject({ ok: false, reason: 'not-a-word' })
  })

  it('任意フィールドが欠けていても空で補う', () => {
    const r = parseAiResponse(JSON.stringify({ word: 'agenda', meaningJa: ['議題'] }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data).toMatchObject({ partOfSpeech: '', example: '', collocations: [], synonyms: [] })
  })

  it('型が違う要素・空の要素は落とし、使える部分は残す', () => {
    const r = parseAiResponse(
      JSON.stringify({
        ...valid,
        collocations: [{ phrase: 'ok phrase', meaningJa: '訳' }, 'oops', { phrase: '', meaningJa: 'x' }, null],
        synonyms: 'not an array',
        partOfSpeech: 123,
      }),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.collocations).toEqual([{ phrase: 'ok phrase', meaningJa: '訳' }])
    expect(r.data.synonyms).toEqual([])
    expect(r.data.partOfSpeech).toBe('123')
  })

  it('余分なフィールドは無視する', () => {
    const r = parseAiResponse(JSON.stringify({ ...valid, extra: 'x', level: 800 }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data).not.toHaveProperty('extra')
  })

  it('前後の空白を除き、重複と上限超えを落とす', () => {
    const r = parseAiResponse(
      JSON.stringify({
        ...valid,
        word: '  negotiate ',
        meaningJa: [' 交渉する ', '交渉する', 'a', 'b', 'c', 'd', 'e'],
        collocations: Array.from({ length: 8 }, (_, i) => ({ phrase: `p${i}`, meaningJa: 'm' })),
        synonyms: [
          { word: 'Bargain', nuanceJa: 'x' },
          { word: 'bargain', nuanceJa: 'y' },
          ...Array.from({ length: 5 }, (_, i) => ({ word: `s${i}`, nuanceJa: 'n' })),
        ],
      }),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.word).toBe('negotiate')
    expect(r.data.meaningJa).toEqual(['交渉する', 'a', 'b', 'c', 'd'])
    expect(r.data.collocations).toHaveLength(5)
    expect(r.data.synonyms.map((s) => s.word)).toEqual(['Bargain', 's0', 's1', 's2'])
  })

  it('訳が文字列で返ってきても分割して使う', () => {
    const r = parseAiResponse(JSON.stringify({ ...valid, meaningJa: '交渉する; 取り決める' }))
    expect(r.ok && r.data.meaningJa).toEqual(['交渉する', '取り決める'])
  })
})

describe('extractJsonText', () => {
  it('前置きの文があっても {} の部分を取り出す', () => {
    expect(extractJsonText('Here is the JSON: {"a":1}')).toBe('{"a":1}')
  })
})

describe('normalizeIpa', () => {
  it.each([
    ['nɪˈɡoʊʃieɪt', '/nɪˈɡoʊʃieɪt/'],
    ['/nɪˈɡoʊʃieɪt/', '/nɪˈɡoʊʃieɪt/'],
    ['[nɪˈɡoʊʃieɪt]', '/nɪˈɡoʊʃieɪt/'],
    ['  ', ''],
  ])('%s → %s', (input, out) => {
    expect(normalizeIpa(input)).toBe(out)
  })
})
