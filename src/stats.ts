/** 반복 실행 통계: 평균 · 95% 신뢰구간(t 분포) · 최소~최대 */
export interface Band { mean: number; ci: number; lo: number; hi: number; n: number }
const T95: Record<number, number> = { 2: 12.71, 3: 4.30, 4: 3.18, 5: 2.78, 6: 2.57, 7: 2.45, 8: 2.36, 9: 2.31, 10: 2.26 }
export const band = (xs: number[]): Band => {
  const n = xs.length
  if (!n) return { mean: 0, ci: 0, lo: 0, hi: 0, n: 0 }
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0
  return { mean, ci: n > 1 ? (T95[n] ?? 1.96) * sd / Math.sqrt(n) : 0, lo: Math.min(...xs), hi: Math.max(...xs), n }
}
export interface RunSummary { seed: number; finishSec: number; avgUph: number; peakUph: number; late: number; total: number; exceptions: number; onTimePct: number; overtimeSec: number; holdSec: number }
export interface RepSummary {
  runs: RunSummary[]
  finish: Band; uph: Band; late: Band; onTime: Band; overtime: Band
  nodeUtil: Record<string, Band>
}
export const summarize = (runs: RunSummary[], nodeUtil: Record<string, number[]>): RepSummary => ({
  runs,
  finish: band(runs.map(r => r.finishSec)), uph: band(runs.map(r => r.avgUph)), late: band(runs.map(r => r.late)),
  onTime: band(runs.map(r => r.onTimePct)), overtime: band(runs.map(r => r.overtimeSec)),
  nodeUtil: Object.fromEntries(Object.entries(nodeUtil).map(([k, v]) => [k, band(v)])),
})
