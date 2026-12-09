/** Web Speech API（speechSynthesis）での読み上げ。en-US の声を優先する */

let cachedVoice: SpeechSynthesisVoice | null | undefined

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined) return cachedVoice
  const voices = window.speechSynthesis.getVoices()
  if (voices.length === 0) return null // まだ読み込み中。次回また探す
  const us = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === 'en-us')
  const preferred = [/google us english/i, /samantha/i, /aria|jenny|guy/i, /natural/i]
  cachedVoice =
    preferred.map((re) => us.find((v) => re.test(v.name))).find(Boolean) ??
    us.find((v) => v.localService) ??
    us[0] ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ??
    null
  return cachedVoice
}

if (isSpeechSupported()) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    cachedVoice = undefined
  })
}

export function speak(text: string, rate = 1): void {
  if (!isSpeechSupported() || !text.trim()) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  u.rate = rate
  const voice = pickVoice()
  if (voice) u.voice = voice
  synth.speak(u)
}

export function stopSpeaking(): void {
  if (isSpeechSupported()) window.speechSynthesis.cancel()
}
