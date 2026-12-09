import { useCallback, useState, type ReactNode } from 'react'
import { ToastContext, type ToastKind as Kind } from './context'
import styles from './Toast.module.css'

interface ToastItem {
  id: number
  message: string
  kind: Kind
}

let seq = 0

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const show = useCallback((message: string, kind: Kind = 'info') => {
    const id = ++seq
    setItems((xs) => [...xs, { id, message, kind }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000)
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={styles.container} role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`${styles.toast} ${t.kind === 'error' ? styles.error : ''}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
