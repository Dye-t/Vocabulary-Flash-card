import { useEffect, useState } from 'react'

/** 現在時刻。intervalMs ごとに更新する（「今日の残り枚数」などを時間経過で更新するため） */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
