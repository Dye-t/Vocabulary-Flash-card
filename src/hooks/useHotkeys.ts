import { useEffect, useRef } from 'react'

/** 入力欄・ボタン以外のフォーカス中かどうか（学習用ショートカットを無効にする判定） */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['checkbox', 'radio', 'button', 'submit', 'range'].includes(type)
  }
  return false
}

/** モーダル（<dialog open>）が開いているか */
export function isModalOpen(): boolean {
  return document.querySelector('dialog[open]') !== null
}

/**
 * window の keydown を購読する。handler は毎回最新のものが使われる。
 * 入力中・モーダル表示中・修飾キー付き（Shift を除く）の場合は呼ばない。
 */
export function usePageHotkeys(handler: (e: KeyboardEvent) => void, enabled = true): void {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (isTypingTarget(e.target) || isModalOpen()) return
      ref.current(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const modKeyLabel = isMac ? '⌘' : 'Ctrl'
