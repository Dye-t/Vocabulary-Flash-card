import { useSettings } from '../hooks/useSettings'
import { isSpeechSupported, speak } from '../lib/speech'

interface Props {
  text: string
  label?: string
  className?: string
  /** ショートカットの説明（title に出す） */
  hint?: string
}

export function SpeakButton({ text, label = '発音を聞く', className = '', hint }: Props) {
  const [settings] = useSettings()
  if (!isSpeechSupported() || !text.trim()) return null
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-icon ${className}`}
      aria-label={label}
      title={hint ? `${label}（${hint}）` : label}
      onClick={(e) => {
        e.stopPropagation()
        speak(text, settings.speechRate)
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H2v6h4l5 4V5z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M19 5a10 10 0 0 1 0 14" />
      </svg>
    </button>
  )
}
