import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CardDialog } from './CardDialog'
import { CardDialogContext, type DialogTarget } from './context'

export function CardDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<DialogTarget | null>(null)
  // 開くたびに中身を作り直す
  const [instance, setInstance] = useState(0)

  const open = useCallback((t: DialogTarget) => {
    setTarget(t)
    setInstance((n) => n + 1)
  }, [])

  const api = useMemo(
    () => ({
      openAdd: (initialWord?: string) => open({ mode: 'add', initialWord }),
      openEdit: (cardId: string) => open({ mode: 'edit', cardId }),
    }),
    [open],
  )

  // どの画面からでも Ctrl+K（Mac は ⌘K）で追加ダイアログを開く
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      if (!target) api.openAdd()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [api, target])

  return (
    <CardDialogContext.Provider value={api}>
      {children}
      {target && (
        <CardDialog key={instance} target={target} onClose={() => setTarget(null)} onSwitch={open} />
      )}
    </CardDialogContext.Provider>
  )
}
