import { useSyncExternalStore } from 'react'
import { loadSettings, saveSettings, subscribeSettings } from '../lib/settings'
import type { Settings } from '../types'

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(subscribeSettings, loadSettings, loadSettings)
  return [settings, saveSettings]
}
