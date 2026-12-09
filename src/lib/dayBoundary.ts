/**
 * 「学習日」の境界。Anki と同様に、深夜（例: 午前4時より前）の学習は前日扱いにする。
 */
export function startOfStudyDay(now: Date | number, dayStartHour: number): Date {
  const d = new Date(now)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), dayStartHour, 0, 0, 0)
  if (d.getTime() < start.getTime()) {
    start.setDate(start.getDate() - 1)
  }
  return start
}

export function endOfStudyDay(now: Date | number, dayStartHour: number): Date {
  const end = startOfStudyDay(now, dayStartHour)
  // setDate は夏時間をまたいでも「翌日の同時刻」になる
  end.setDate(end.getDate() + 1)
  return end
}
