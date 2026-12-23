// duration_ms 永远是原始计时。只有显示成绩和统计成绩时才加罚时。
export const hasStopPenalty=gate=>gate?.status==='unsolved'||gate?.status==='plus2'
export const plusTwo=row=>!row.dnf&&row.stopCheck?.status==='plus2'
export const scoreMs=row=>row.duration_ms+(plusTwo(row)?2000:0)
