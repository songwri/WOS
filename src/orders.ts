import type { BatchConfig, Order } from './types'

export const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const BASE_DATE = new Date('2026-12-03T09:00:00+09:00').getTime()
/** 근무 시작 시각: 시뮬레이션 0초 = 09:00:00 (브라우저 시간대와 무관) */
export const SHIFT_START_SEC = 9 * 3600
export const fmtClock = (sec: number) => {
  const v = Math.floor(SHIFT_START_SEC + sec) % 86400
  return `${String(Math.floor(v / 3600)).padStart(2, '0')}:${String(Math.floor(v / 60) % 60).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`
}
export const fmtDur = (sec: number) => {
  if (!isFinite(sec)) return '--'
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60)
  return h > 0 ? `${h}시간 ${m}분` : m > 0 ? `${m}분 ${s}초` : `${s}초`
}

/** 정기/긴급 테스트 오더 생성기 */
export const generateBatch = (cfg: BatchConfig, startIdx: number, seed = cfg.round * 7919 + cfg.count): Order[] => {
  const rnd = mulberry32(seed)
  const out: Order[] = []
  const urgentN = Math.round((cfg.count * cfg.urgentPct) / 100)
  const horizon = cfg.cutoffMin * 60
  for (let i = 0; i < cfg.count; i++) {
    const r = rnd()
    const lines = r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.85 ? 3 : r < 0.94 ? 4 : r < 0.98 ? 6 : 9
    const cls = rnd() < 0.2 ? 'A' : rnd() < 0.6 ? 'B' : 'C'
    const irregular = rnd() < 0.04
    const urgent = i < urgentN
    out.push({
      orderId: `ORD-20261203-${String(startIdx + i + 1).padStart(4, '0')}`,
      priority: urgent ? 'URGENT' : 'NORMAL',
      cutoffSec: urgent ? Math.round(horizon * (0.25 + rnd() * 0.25)) : Math.round(horizon * (0.7 + rnd() * 0.3)),
      orderType: lines > 1 ? 'MULTI_LINE' : 'SINGLE',
      lines, units: lines + Math.floor(rnd() * lines * 1.5), skuClass: cls, skuKey: Math.floor(rnd() * (cls === 'A' ? 40 : cls === 'B' ? 150 : 400)),
      boxType: Math.floor(rnd() * 4), irregular,
      volumeL: +(irregular ? 60 + rnd() * 80 : 3 + rnd() * 30 * lines ** 0.5).toFixed(1),
      weightKg: +(irregular ? 20 + rnd() * 30 : 0.5 + rnd() * 6 * lines ** 0.5).toFixed(1),
      batchNo: cfg.round,
      arriveSec: urgent ? Math.round(horizon * 0.08 + rnd() * horizon * 0.35) : 0,
      status: 'WAITING',
    })
  }
  return out
}

export const makeUrgent = (n: number, nowSec: number, startIdx: number, seed: number): Order[] => {
  const rnd = mulberry32(seed)
  return Array.from({ length: n }, (_, i) => {
    const lines = rnd() < 0.5 ? 1 : 2 + Math.floor(rnd() * 3)
    return {
      orderId: `ORD-URG-${String(startIdx + i + 1).padStart(4, '0')}`, priority: 'URGENT' as const,
      cutoffSec: nowSec + 20 * 60, orderType: lines > 1 ? 'MULTI_LINE' as const : 'SINGLE' as const, lines, units: lines + 1,
      skuClass: 'A' as const, skuKey: Math.floor(rnd() * 40), boxType: Math.floor(rnd() * 4), irregular: false,
      volumeL: 10, weightKg: 2, batchNo: 0, arriveSec: nowSec, status: 'WAITING' as const,
    }
  })
}

/** 1단계 오더 프로파일링 + 전역 평준화(Leveling): 마감 구간별로 SKU 등급·단/합포장을 교차 배열 */
export const levelOrders = (orders: Order[]): Order[] => {
  const byCut = new Map<number, Order[]>()
  for (const o of orders) {
    const k = Math.floor(o.cutoffSec / 600)
    if (!byCut.has(k)) byCut.set(k, [])
    byCut.get(k)!.push(o)
  }
  const res: Order[] = []
  for (const k of [...byCut.keys()].sort((a, b) => a - b)) {
    const buckets: Record<string, Order[]> = {}
    byCut.get(k)!.forEach(o => { (buckets[o.skuClass + o.orderType] ||= []).push(o) })
    const lists = Object.values(buckets)
    let more = true
    while (more) {
      more = false
      for (const l of lists) { const o = l.shift(); if (o) { res.push(o); more = true } }
    }
  }
  return res
}

export const profileSummary = (orders: Order[]) => ({
  total: orders.length,
  urgent: orders.filter(o => o.priority === 'URGENT').length,
  single: orders.filter(o => o.orderType === 'SINGLE').length,
  multi: orders.filter(o => o.orderType === 'MULTI_LINE').length,
  irregular: orders.filter(o => o.irregular).length,
  lines: orders.reduce((s, o) => s + o.lines, 0),
})
