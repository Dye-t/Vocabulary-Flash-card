/**
 * ブラウザの保存領域の永続化（navigator.storage.persist）。
 * 許可されると、空き容量が少なくなってもブラウザがこのサイトのデータを自動では消さなくなる。
 * Chrome / Edge は利用状況から自動で判定し、Firefox は確認ダイアログを出す。
 */

export type PersistState = 'persisted' | 'not-persisted' | 'unsupported'

function storageManager(): StorageManager | null {
  // 古いブラウザや http 接続では navigator.storage 自体がない
  const s = typeof navigator !== 'undefined' ? (navigator.storage as StorageManager | undefined) : undefined
  return s && typeof s.persist === 'function' ? s : null
}

export async function getPersistState(): Promise<PersistState> {
  const s = storageManager()
  if (!s) return 'unsupported'
  try {
    return (await s.persisted()) ? 'persisted' : 'not-persisted'
  } catch {
    return 'unsupported'
  }
}

/** 永続化を求める。すでに許可済みなら何もしない */
export async function requestPersist(): Promise<PersistState> {
  const s = storageManager()
  if (!s) return 'unsupported'
  try {
    if (await s.persisted()) return 'persisted'
    return (await s.persist()) ? 'persisted' : 'not-persisted'
  } catch {
    return 'unsupported'
  }
}

/** 使用量の目安（バイト）。取れなければ null */
export async function getUsage(): Promise<number | null> {
  try {
    const est = await navigator.storage?.estimate?.()
    return est?.usage ?? null
  } catch {
    return null
  }
}
