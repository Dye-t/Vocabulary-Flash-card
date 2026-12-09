import type { Settings } from '../types'

const STORAGE_KEY = 'toeic-flashcards.settings'

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: '',
  newCardsPerDay: 20,
  enableJaEn: false,
  speechRate: 1,
  autoSpeak: false,
  theme: 'system',
  dayStartHour: 4,
  lastSource: '',
}

const listeners = new Set<() => void>()
let cache: Settings | null = null

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function loadSettings(): Settings {
  if (cache) return cache
  let parsed: Partial<Settings> = {}
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (raw) parsed = JSON.parse(raw) as Partial<Settings>
  } catch {
    // 壊れていたら初期値で上書きする
  }
  cache = sanitize({ ...DEFAULT_SETTINGS, ...parsed })
  return cache
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = sanitize({ ...loadSettings(), ...patch })
  cache = next
  storage()?.setItem(STORAGE_KEY, JSON.stringify(next))
  listeners.forEach((l) => l())
  return next
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function sanitize(s: Settings): Settings {
  const clamp = (n: number, min: number, max: number, fallback: number) =>
    Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
  return {
    ...s,
    apiKey: String(s.apiKey ?? '').trim(),
    model: String(s.model ?? '').trim(),
    newCardsPerDay: Math.round(clamp(Number(s.newCardsPerDay), 0, 9999, DEFAULT_SETTINGS.newCardsPerDay)),
    speechRate: clamp(Number(s.speechRate), 0.5, 2, 1),
    dayStartHour: Math.round(clamp(Number(s.dayStartHour), 0, 23, DEFAULT_SETTINGS.dayStartHour)),
    enableJaEn: Boolean(s.enableJaEn),
    autoSpeak: Boolean(s.autoSpeak),
    theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system',
  }
}

// 別タブで設定を変えたときに追従する
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return
    cache = null
    listeners.forEach((l) => l())
  })
}
