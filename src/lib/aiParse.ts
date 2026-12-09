import { z } from 'zod'
import type { Collocation, Synonym } from '../types'

/** AI 補完で埋める項目（tags / note / source はユーザーが入力する） */
export interface AiCardFields {
  word: string
  meaningJa: string[]
  partOfSpeech: string
  pronunciation: string
  example: string
  exampleJa: string
  collocations: Collocation[]
  synonyms: Synonym[]
}

export const LIMITS = {
  meaningJa: 5,
  collocations: 5,
  synonyms: 4,
} as const

// AI の出力は多少崩れていても使える部分は拾いたいので、
// 型が違うもの・空のものは落とし、必須は word と meaningJa だけにする。
const str = z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string()).catch('')
const trimmed = str.transform((s) => s.trim())

const collocationSchema = z
  .object({ phrase: trimmed, meaningJa: trimmed })
  .catch({ phrase: '', meaningJa: '' })
const synonymSchema = z.object({ word: trimmed, nuanceJa: trimmed }).catch({ word: '', nuanceJa: '' })

const listOf = <T extends z.ZodType>(item: T) => z.array(item).catch([])

export const aiResponseSchema = z.object({
  isEnglishWord: z.boolean().optional(),
  word: trimmed,
  meaningJa: z.preprocess((v) => (typeof v === 'string' ? v.split(/[;；]/) : v), listOf(trimmed)),
  partOfSpeech: trimmed.optional().default(''),
  pronunciation: trimmed.optional().default(''),
  example: trimmed.optional().default(''),
  exampleJa: trimmed.optional().default(''),
  collocations: listOf(collocationSchema).optional().default([]),
  synonyms: listOf(synonymSchema).optional().default([]),
})

export type AiParseResult =
  | { ok: true; data: AiCardFields }
  | { ok: false; reason: 'invalid-json' | 'invalid-shape' | 'not-a-word'; message: string }

/** ```json ... ``` で囲まれていた場合などを取り除いて JSON 部分だけにする */
export function extractJsonText(text: string): string {
  const t = text.trim()
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fence) return fence[1]
  const first = t.indexOf('{')
  const last = t.lastIndexOf('}')
  if (first > 0 && last > first) return t.slice(first, last + 1)
  return t
}

export function parseAiResponse(text: string): AiParseResult {
  let json: unknown
  try {
    json = JSON.parse(extractJsonText(text))
  } catch {
    return { ok: false, reason: 'invalid-json', message: 'AIの応答をJSONとして読み取れませんでした。' }
  }

  const parsed = aiResponseSchema.safeParse(json)
  if (!parsed.success) {
    return { ok: false, reason: 'invalid-shape', message: 'AIの応答の形式が想定と違います。' }
  }
  const d = parsed.data

  if (d.isEnglishWord === false) {
    return {
      ok: false,
      reason: 'not-a-word',
      message: '英単語・熟語として認識できませんでした。スペルを確認してください。',
    }
  }
  const meaningJa = dedupe(d.meaningJa.filter(Boolean), (s) => s).slice(0, LIMITS.meaningJa)
  if (!d.word || meaningJa.length === 0) {
    return { ok: false, reason: 'invalid-shape', message: 'AIの応答に見出し語または訳がありません。' }
  }

  return {
    ok: true,
    data: {
      word: d.word.replace(/\s+/g, ' '),
      meaningJa,
      partOfSpeech: d.partOfSpeech,
      pronunciation: normalizeIpa(d.pronunciation),
      example: d.example,
      exampleJa: d.exampleJa,
      collocations: dedupe(
        d.collocations.filter((c) => c.phrase),
        (c) => c.phrase.toLowerCase(),
      ).slice(0, LIMITS.collocations),
      synonyms: dedupe(
        d.synonyms.filter((s) => s.word),
        (s) => s.word.toLowerCase(),
      ).slice(0, LIMITS.synonyms),
    },
  }
}

/** "nɪˈɡoʊʃieɪt" / "[nɪˈɡoʊʃieɪt]" → "/nɪˈɡoʊʃieɪt/" */
export function normalizeIpa(ipa: string): string {
  const core = ipa.trim().replace(/^[/[]+|[/\]]+$/g, '').trim()
  return core ? `/${core}/` : ''
}

function dedupe<T>(arr: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>()
  return arr.filter((x) => {
    const k = key(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
