import { useEffect } from 'react'
import type { ThemeSetting } from '../types'

/** 設定（system / light / dark）から実際のテーマを決めて <html data-theme> に反映する */
export function useApplyTheme(setting: ThemeSetting): void {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = setting === 'dark' || (setting === 'system' && mq.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#13151c' : '#f6f7fb')
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [setting])
}
