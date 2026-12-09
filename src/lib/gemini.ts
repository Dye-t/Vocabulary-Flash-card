/**
 * Google Gemini API（REST）クライアント。
 * プロンプトとレスポンススキーマはこのファイルにまとめてあるので、出力を調整したいときはここを編集する。
 */
import { parseAiResponse, type AiCardFields } from './aiParse'

export const API_BASE = 'https://generativelanguage.googleapis.com/v1beta'

// ---------------------------------------------------------------------------
// プロンプト
// ---------------------------------------------------------------------------

export const SYSTEM_INSTRUCTION = `あなたは TOEIC L&R 対策に詳しい英語語彙の専門家です。
日本人学習者が TOEIC の学習中に出会った英単語・熟語について、単語帳に登録するための情報を JSON で返してください。

# 各フィールドのルール
- isEnglishWord: 入力が英単語・英語の熟語として解釈できれば true。意味のない文字列なら false にし、他のフィールドは空でよい。
- word: 見出し語の原形。
  - 活用形・派生した語形（過去形、過去分詞、-ing形、三人称単数、複数形、比較級・最上級）は原形に直す。
    例: negotiated → negotiate, companies → company, earlier → early
  - ただし、名詞・形容詞として独立した意味でよく使われる語形はそのまま（例: accommodations, attached, outstanding）。
  - 句動詞・熟語は基本形にする（例: "carried out" → "carry out"）。
  - 明らかなスペルミスは、最も可能性の高い正しい語に直す。
  - 固有名詞以外は小文字で書く。
- meaningJa: 日本語訳を 1〜4 個、TOEIC でよく使われる意味から順に。各訳は簡潔に（例: 「〜を交渉する」「交渉して取り決める」）。
- partOfSpeech: 主な品詞を日本語で（名詞 / 動詞 / 形容詞 / 副詞 / 前置詞 / 接続詞 / 句動詞 / 熟語 など）。
  meaningJa の訳ごとに品詞が異なる場合は「動詞・名詞」のように「・」でつなぐ。
- pronunciation: 見出し語のアメリカ英語の IPA 発音記号を /…/ で囲んで書く。
- example: TOEIC で出題されやすいビジネス場面（会議、出張、経理、人事・採用、顧客対応、契約、製品の発売、施設管理、社内通知など）の自然な英文を 1 文。
  12〜25 語程度で、見出し語（活用形でもよい）を必ず含める。人名・社名は架空のものを使う。
- exampleJa: example の自然な日本語訳。
- collocations: TOEIC でよく出るコロケーション・決まった言い回しを 3〜5 個。phrase は英語、meaningJa はその日本語訳。
- synonyms: 類義語を 2〜4 個。nuanceJa には、元の見出し語との意味・使い方・フォーマル度の違いを日本語で 1 文で書く
  （例: 「negotiate より口語的で、細かい条件を詰める場面で使う」）。`

export function buildUserPrompt(word: string): string {
  return `次の語について情報を作成してください: "${word.trim()}"`
}

// ---------------------------------------------------------------------------
// レスポンススキーマ（Gemini の responseSchema = OpenAPI 3.0 のサブセット）
// ---------------------------------------------------------------------------

export const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isEnglishWord: { type: 'BOOLEAN', description: '英単語・熟語として解釈できるか' },
    word: { type: 'STRING', description: '見出し語（原形）' },
    meaningJa: {
      type: 'ARRAY',
      description: '日本語訳。よく使う順に 1〜4 個',
      items: { type: 'STRING' },
    },
    partOfSpeech: { type: 'STRING', description: '品詞（日本語）' },
    pronunciation: { type: 'STRING', description: 'IPA 発音記号（米音）。/…/ で囲む' },
    example: { type: 'STRING', description: 'TOEIC のビジネス場面の英語例文' },
    exampleJa: { type: 'STRING', description: '例文の和訳' },
    collocations: {
      type: 'ARRAY',
      description: 'コロケーション 3〜5 個',
      items: {
        type: 'OBJECT',
        properties: {
          phrase: { type: 'STRING' },
          meaningJa: { type: 'STRING' },
        },
        required: ['phrase', 'meaningJa'],
        propertyOrdering: ['phrase', 'meaningJa'],
      },
    },
    synonyms: {
      type: 'ARRAY',
      description: '類義語 2〜4 個',
      items: {
        type: 'OBJECT',
        properties: {
          word: { type: 'STRING' },
          nuanceJa: { type: 'STRING', description: '見出し語とのニュアンスの違い' },
        },
        required: ['word', 'nuanceJa'],
        propertyOrdering: ['word', 'nuanceJa'],
      },
    },
  },
  required: [
    'isEnglishWord',
    'word',
    'meaningJa',
    'partOfSpeech',
    'pronunciation',
    'example',
    'exampleJa',
    'collocations',
    'synonyms',
  ],
  propertyOrdering: [
    'isEnglishWord',
    'word',
    'meaningJa',
    'partOfSpeech',
    'pronunciation',
    'example',
    'exampleJa',
    'collocations',
    'synonyms',
  ],
} as const

export const GENERATION_CONFIG = {
  responseMimeType: 'application/json',
  responseSchema: RESPONSE_SCHEMA,
  temperature: 0.4,
}

export function buildGenerateRequest(word: string) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents: [{ role: 'user', parts: [{ text: buildUserPrompt(word) }] }],
    generationConfig: GENERATION_CONFIG,
  }
}

// ---------------------------------------------------------------------------
// エラー
// ---------------------------------------------------------------------------

export type GeminiErrorKind =
  | 'no-key'
  | 'no-model'
  | 'auth'
  | 'rate-limit'
  | 'model-not-found'
  | 'overloaded'
  | 'network'
  | 'timeout'
  | 'blocked'
  | 'bad-response'
  | 'not-a-word'
  | 'http'

export class GeminiError extends Error {
  readonly kind: GeminiErrorKind
  readonly status?: number
  /** 429 のときに API が返した待ち時間（秒） */
  readonly retryAfterSec?: number

  constructor(kind: GeminiErrorKind, message: string, opts: { status?: number; retryAfterSec?: number } = {}) {
    super(message)
    this.name = 'GeminiError'
    this.kind = kind
    this.status = opts.status
    this.retryAfterSec = opts.retryAfterSec
  }
}

interface ApiErrorBody {
  error?: {
    code?: number
    message?: string
    status?: string
    details?: { '@type'?: string; retryDelay?: string; reason?: string }[]
  }
}

export async function toGeminiError(res: Response): Promise<GeminiError> {
  let body: ApiErrorBody = {}
  try {
    body = (await res.json()) as ApiErrorBody
  } catch {
    // 本文が JSON でない
  }
  const apiMsg = body.error?.message ?? ''
  const details = body.error?.details ?? []
  const status = res.status

  const invalidKey =
    details.some((d) => d.reason === 'API_KEY_INVALID') || /api key not valid|api_key_invalid/i.test(apiMsg)
  if (invalidKey || status === 401 || status === 403) {
    return new GeminiError(
      'auth',
      'APIキーが無効か、このモデルを使う権限がありません。設定画面でAPIキーを確認してください。',
      { status },
    )
  }
  if (status === 429) {
    const delay = details.find((d) => d.retryDelay)?.retryDelay
    const sec = delay ? Math.ceil(parseFloat(delay)) : undefined
    return new GeminiError(
      'rate-limit',
      `APIの利用上限（レート制限）に達しました。${sec ? `${sec}秒ほど` : 'しばらく'}待ってから再試行するか、手入力で続けてください。`,
      { status, retryAfterSec: sec },
    )
  }
  if (status === 404) {
    return new GeminiError(
      'model-not-found',
      '指定したモデルが見つかりません。設定画面でモデルを選び直してください。',
      { status },
    )
  }
  if (status === 500 || status === 503 || status === 504) {
    return new GeminiError('overloaded', 'Geminiのサーバーが混雑しています。少し待ってから再試行してください。', {
      status,
    })
  }
  return new GeminiError('http', `Gemini APIでエラーが発生しました（${status}）${apiMsg ? `: ${apiMsg}` : ''}`, {
    status,
  })
}

// ---------------------------------------------------------------------------
// API 呼び出し
// ---------------------------------------------------------------------------

export interface GeminiOptions {
  apiKey: string
  model: string
  signal?: AbortSignal
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** "gemini-2.5-flash" / "models/gemini-2.5-flash" のどちらでも受け付ける */
export function modelPath(model: string): string {
  const m = model.trim()
  return m.startsWith('models/') || m.startsWith('tunedModels/') ? m : `models/${m}`
}

async function request(url: string, init: RequestInit, opts: Omit<GeminiOptions, 'model'>): Promise<Response> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const controller = new AbortController()
  const onAbort = () => controller.abort(opts.signal?.reason)
  opts.signal?.addEventListener('abort', onAbort)
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, opts.timeoutMs ?? 60_000)

  try {
    const res = await fetchImpl(url, {
      ...init,
      headers: { ...(init.headers ?? {}), 'x-goog-api-key': opts.apiKey },
      signal: controller.signal,
    })
    if (!res.ok) throw await toGeminiError(res)
    return res
  } catch (e) {
    if (e instanceof GeminiError) throw e
    if (opts.signal?.aborted) throw e
    if (timedOut) throw new GeminiError('timeout', 'Geminiからの応答がタイムアウトしました。再試行してください。')
    throw new GeminiError(
      'network',
      '通信に失敗しました。インターネット接続を確認してください（オフライン中はAI補完を使えません）。',
    )
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onAbort)
  }
}

interface GenerateResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
}

export async function completeWord(word: string, opts: GeminiOptions): Promise<AiCardFields> {
  if (!opts.apiKey) {
    throw new GeminiError('no-key', 'Gemini APIキーが設定されていません。設定画面で登録するか、手入力で続けてください。')
  }
  if (!opts.model) {
    throw new GeminiError('no-model', '使用するモデルが選ばれていません。設定画面でモデルを選んでください。')
  }

  const res = await request(
    `${API_BASE}/${modelPath(opts.model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildGenerateRequest(word)),
    },
    opts,
  )

  let body: GenerateResponse
  try {
    body = (await res.json()) as GenerateResponse
  } catch {
    throw new GeminiError('bad-response', 'Geminiの応答を読み取れませんでした。再試行してください。')
  }
  if (body.promptFeedback?.blockReason) {
    throw new GeminiError('blocked', `入力がブロックされました（${body.promptFeedback.blockReason}）。`)
  }
  const cand = body.candidates?.[0]
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
  if (!text) {
    const reason = cand?.finishReason
    throw new GeminiError(
      reason === 'SAFETY' ? 'blocked' : 'bad-response',
      reason ? `AIが応答を返しませんでした（${reason}）。` : 'AIの応答が空でした。再試行してください。',
    )
  }

  const parsed = parseAiResponse(text)
  if (!parsed.ok) {
    throw new GeminiError(parsed.reason === 'not-a-word' ? 'not-a-word' : 'bad-response', parsed.message)
  }
  return parsed.data
}

export interface GeminiModel {
  /** "models/gemini-2.5-flash" */
  name: string
  displayName: string
  description: string
}

interface ListModelsResponse {
  models?: {
    name: string
    displayName?: string
    description?: string
    supportedGenerationMethods?: string[]
  }[]
  nextPageToken?: string
}

/** テキスト生成に使えないモデル（画像・音声・埋め込みなど）を名前で除外する */
const NON_TEXT_MODEL = /(embedding|imagen|image|tts|audio|live|aqa|veo|robotics|computer-use)/i

export async function listModels(opts: Omit<GeminiOptions, 'model'>): Promise<GeminiModel[]> {
  if (!opts.apiKey) throw new GeminiError('no-key', '先にAPIキーを入力してください。')
  const out: GeminiModel[] = []
  let pageToken = ''
  for (let i = 0; i < 10; i++) {
    const qs = new URLSearchParams({ pageSize: '1000' })
    if (pageToken) qs.set('pageToken', pageToken)
    const res = await request(`${API_BASE}/models?${qs}`, { method: 'GET' }, opts)
    const body = (await res.json()) as ListModelsResponse
    for (const m of body.models ?? []) {
      if (!m.supportedGenerationMethods?.includes('generateContent')) continue
      if (NON_TEXT_MODEL.test(m.name)) continue
      out.push({ name: m.name, displayName: m.displayName ?? m.name, description: m.description ?? '' })
    }
    if (!body.nextPageToken) break
    pageToken = body.nextPageToken
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}
