/**
 * CSV の書き出し・読み込み（Anki などへの移行用）。
 * リストは "; " 区切り、コロケーション・類義語は "英語 = 日本語" の形、タグは空白区切り（Anki 形式）。
 */
import Papa from 'papaparse'
import type { Card, CardContent } from '../../types'

export const CSV_COLUMNS = [
  'word',
  'meaningJa',
  'partOfSpeech',
  'pronunciation',
  'example',
  'exampleJa',
  'collocations',
  'synonyms',
  'tags',
  'note',
  'source',
  'backHtml',
] as const

const LIST_SEP = '; '
const PAIR_SEP = ' = '

function joinPairs(pairs: [string, string][]): string {
  return pairs.map(([a, b]) => (b ? `${a}${PAIR_SEP}${b}` : a)).join(LIST_SEP)
}

function splitList(s: string): string[] {
  return s
    .split(/\s*[;；]\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function splitPairs(s: string): [string, string][] {
  return splitList(s).map((item) => {
    const i = item.indexOf('=')
    return i === -1 ? [item.trim(), ''] : [item.slice(0, i).trim(), item.slice(i + 1).trim()]
  })
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Anki の Basic カードの「裏面」にそのまま使える HTML */
export function buildBackHtml(c: CardContent): string {
  const parts: string[] = []
  if (c.pronunciation) parts.push(`<div>${esc(c.pronunciation)}</div>`)
  parts.push(`<div><b>${esc(c.meaningJa.join('、'))}</b>${c.partOfSpeech ? ` (${esc(c.partOfSpeech)})` : ''}</div>`)
  if (c.example) parts.push(`<div><i>${esc(c.example)}</i><br>${esc(c.exampleJa)}</div>`)
  if (c.collocations.length)
    parts.push(`<div>${c.collocations.map((x) => `${esc(x.phrase)}: ${esc(x.meaningJa)}`).join('<br>')}</div>`)
  if (c.synonyms.length)
    parts.push(`<div>≒ ${c.synonyms.map((x) => `${esc(x.word)}（${esc(x.nuanceJa)}）`).join('<br>≒ ')}</div>`)
  if (c.note) parts.push(`<div>${esc(c.note).replace(/\n/g, '<br>')}</div>`)
  return parts.join('<br>')
}

export function cardsToCsv(cards: Card[]): string {
  const rows = cards.map((c) => [
    c.word,
    c.meaningJa.join(LIST_SEP),
    c.partOfSpeech,
    c.pronunciation,
    c.example,
    c.exampleJa,
    joinPairs(c.collocations.map((x) => [x.phrase, x.meaningJa])),
    joinPairs(c.synonyms.map((x) => [x.word, x.nuanceJa])),
    c.tags.join(' '),
    c.note,
    c.source,
    buildBackHtml(c),
  ])
  // 先頭の BOM で Excel でも文字化けしない
  return '﻿' + Papa.unparse({ fields: [...CSV_COLUMNS], data: rows }, { newline: '\r\n' })
}

export type CsvParseResult =
  | { ok: true; rows: CardContent[]; skippedEmpty: number }
  | { ok: false; message: string }

export function parseCsv(text: string): CsvParseResult {
  const result = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  })
  const fields = result.meta.fields ?? []
  if (!fields.includes('word')) {
    return { ok: false, message: 'CSVの1行目に "word" 列が必要です（書き出したCSVと同じ見出しにしてください）。' }
  }
  const fatal = result.errors.find((e) => e.type === 'Quotes')
  if (fatal) return { ok: false, message: `CSVの${fatal.row ?? '?'}行目の引用符が閉じていません。` }

  let skippedEmpty = 0
  const rows: CardContent[] = []
  for (const r of result.data) {
    const get = (k: string) => (r[k] ?? '').trim()
    if (!get('word')) {
      skippedEmpty++
      continue
    }
    rows.push({
      word: get('word'),
      meaningJa: splitList(get('meaningJa')),
      partOfSpeech: get('partOfSpeech'),
      pronunciation: get('pronunciation'),
      example: get('example'),
      exampleJa: get('exampleJa'),
      collocations: splitPairs(get('collocations')).map(([phrase, meaningJa]) => ({ phrase, meaningJa })),
      synonyms: splitPairs(get('synonyms')).map(([word, nuanceJa]) => ({ word, nuanceJa })),
      tags: get('tags').split(/\s+/).filter(Boolean),
      note: (r.note ?? '').trim(),
      source: get('source'),
    })
  }
  return { ok: true, rows, skippedEmpty }
}
