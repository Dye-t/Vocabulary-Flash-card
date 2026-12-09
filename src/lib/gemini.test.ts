import { describe, expect, it, vi } from 'vitest'
import { buildGenerateRequest, completeWord, GeminiError, listModels, modelPath, RESPONSE_SCHEMA } from './gemini'

const okBody = {
  candidates: [
    {
      content: {
        parts: [
          {
            text: JSON.stringify({
              isEnglishWord: true,
              word: 'negotiate',
              meaningJa: ['交渉する'],
              partOfSpeech: '動詞',
              pronunciation: 'nɪˈɡoʊʃieɪt',
              example: 'We negotiated the price.',
              exampleJa: '私たちは価格を交渉した。',
              collocations: [],
              synonyms: [],
            }),
          },
        ],
      },
      finishReason: 'STOP',
    },
  ],
}

function mockFetch(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
}

const base = { apiKey: 'test-key', model: 'gemini-test' }

describe('リクエストの組み立て', () => {
  it('JSON モードとスキーマを指定する', () => {
    const req = buildGenerateRequest('negotiated')
    expect(req.generationConfig.responseMimeType).toBe('application/json')
    expect(req.generationConfig.responseSchema).toBe(RESPONSE_SCHEMA)
    expect(req.contents[0].parts[0].text).toContain('"negotiated"')
  })

  it('スキーマの必須項目はすべて properties にある', () => {
    for (const k of RESPONSE_SCHEMA.required) expect(RESPONSE_SCHEMA.properties).toHaveProperty(k)
  })

  it('モデル名は models/ を付けて正規化', () => {
    expect(modelPath('gemini-2.5-flash')).toBe('models/gemini-2.5-flash')
    expect(modelPath('models/gemini-2.5-flash')).toBe('models/gemini-2.5-flash')
  })
})

describe('completeWord', () => {
  it('成功時はパースした結果を返し、キーはヘッダーで送る', async () => {
    const fetchImpl = mockFetch(200, okBody)
    const r = await completeWord('negotiated', { ...base, fetchImpl })
    expect(r.word).toBe('negotiate')
    expect(r.pronunciation).toBe('/nɪˈɡoʊʃieɪt/')
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent')
    expect(url).not.toContain('test-key')
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key')
  })

  it('キー未設定・モデル未選択は通信せずにエラー', async () => {
    const fetchImpl = mockFetch(200, okBody)
    await expect(completeWord('x', { ...base, apiKey: '', fetchImpl })).rejects.toMatchObject({ kind: 'no-key' })
    await expect(completeWord('x', { ...base, model: '', fetchImpl })).rejects.toMatchObject({ kind: 'no-model' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('429 はレート制限として待ち時間を返す', async () => {
    const fetchImpl = mockFetch(429, {
      error: {
        code: 429,
        message: 'Resource has been exhausted',
        details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17s' }],
      },
    })
    const err = await completeWord('x', { ...base, fetchImpl }).catch((e) => e)
    expect(err).toBeInstanceOf(GeminiError)
    expect(err).toMatchObject({ kind: 'rate-limit', retryAfterSec: 17 })
    expect(err.message).toContain('17秒')
  })

  it('無効なキー（400 API_KEY_INVALID）は auth', async () => {
    const fetchImpl = mockFetch(400, {
      error: { code: 400, message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] },
    })
    await expect(completeWord('x', { ...base, fetchImpl })).rejects.toMatchObject({ kind: 'auth' })
  })

  it('404 はモデルが見つからない', async () => {
    await expect(completeWord('x', { ...base, fetchImpl: mockFetch(404, {}) })).rejects.toMatchObject({
      kind: 'model-not-found',
    })
  })

  it('503 は混雑', async () => {
    await expect(completeWord('x', { ...base, fetchImpl: mockFetch(503, {}) })).rejects.toMatchObject({
      kind: 'overloaded',
    })
  })

  it('通信自体の失敗は network', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    await expect(completeWord('x', { ...base, fetchImpl })).rejects.toMatchObject({ kind: 'network' })
  })

  it('応答が JSON として壊れていれば bad-response', async () => {
    const body = { candidates: [{ content: { parts: [{ text: '{"word": ' }] } }] }
    await expect(completeWord('x', { ...base, fetchImpl: mockFetch(200, body) })).rejects.toMatchObject({
      kind: 'bad-response',
    })
  })

  it('思考パート（thought）は無視して本文だけを使う', async () => {
    const body = {
      candidates: [
        {
          content: {
            parts: [{ text: 'thinking...', thought: true }, ...okBody.candidates[0].content.parts],
          },
        },
      ],
    }
    const r = await completeWord('x', { ...base, fetchImpl: mockFetch(200, body) })
    expect(r.word).toBe('negotiate')
  })

  it('入力がブロックされたら blocked', async () => {
    const body = { promptFeedback: { blockReason: 'SAFETY' } }
    await expect(completeWord('x', { ...base, fetchImpl: mockFetch(200, body) })).rejects.toMatchObject({
      kind: 'blocked',
    })
  })
})

describe('listModels', () => {
  it('generateContent 対応のテキストモデルだけを返す', async () => {
    const fetchImpl = mockFetch(200, {
      models: [
        { name: 'models/gemini-b', displayName: 'B', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-a', displayName: 'A', supportedGenerationMethods: ['generateContent', 'countTokens'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-x-tts', supportedGenerationMethods: ['generateContent'] },
      ],
    })
    const models = await listModels({ apiKey: 'k', fetchImpl })
    expect(models.map((m) => m.name)).toEqual(['models/gemini-a', 'models/gemini-b'])
  })
})
