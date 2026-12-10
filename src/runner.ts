// 헤드리스 실행기: 반복 실행 · 시나리오 비교 · 현장 실적 보정 · 소요 산정
import { Engine } from './engine'
import { summarize, type RepSummary, type RunSummary } from './stats'
import type { GlobalParams, Order, WarehouseLayout } from './types'

export type Report = ReturnType<Engine['report']>
const yieldUi = () => new Promise<void>(r => setTimeout(r, 0))

export const shiftLenSec = (g: GlobalParams) => ((g.shiftEndMin ?? 1080) - (g.shiftStartMin ?? 540)) * 60

export const runOf = (r: Report, g: GlobalParams, seed: number): RunSummary => ({
  seed, finishSec: r.t, avgUph: r.avgUph, peakUph: r.peakUph, late: r.kpi.late, total: r.kpi.total, exceptions: r.kpi.exceptions,
  onTimePct: r.kpi.total ? ((r.kpi.total - r.kpi.late) / r.kpi.total) * 100 : 100,
  overtimeSec: Math.max(0, r.t - shiftLenSec(g)), holdSec: r.traffic.holdSec,
})

export const seedsOf = (n: number) => Array.from({ length: Math.max(1, n) }, (_, i) => 11 + i * 101)

export interface RepRun { sum: RepSummary; first: Report; firstEng: Engine }
/** 같은 오더·레이아웃으로 시드만 바꿔 N회 완주 */
export async function runReps(o: {
  layout: WarehouseLayout; orders: Order[]; global: GlobalParams; seeds: number[]
  prep?: (e: Engine) => void; onProgress?: (frac: number, eng: Engine) => void; alive?: () => boolean
}): Promise<RepRun | null> {
  const runs: RunSummary[] = [], util: Record<string, number[]> = {}
  let first: Report | null = null, firstEng: Engine | null = null
  for (let k = 0; k < o.seeds.length; k++) {
    const e = new Engine(structuredClone(o.layout), o.orders, { ...o.global }, o.seeds[k])
    o.prep?.(e)
    const total = Math.max(1, e.tasks.length)
    for (;;) {
      if (o.alive && !o.alive()) return null
      const fin = e.runToEnd(16 * 3600, 1500)
      o.onProgress?.((k + e.doneCount / total) / o.seeds.length, e)
      if (fin) break
      await yieldUi()
    }
    const r = e.report()
    runs.push(runOf(r, o.global, o.seeds[k]))
    for (const row of r.rows) (util[row.id] ??= []).push(row.util)
    if (k === 0) { first = r; firstEng = e }
    await yieldUi()
  }
  return { sum: summarize(runs, util), first: first!, firstEng: firstEng! }
}

// ───────── 인건비 (연장 가산 포함)
export interface Roi { wage: number; days: number; otPremium: number }
export const DEFAULT_ROI: Roi = { wage: 15000, days: 300, otPremium: 1.5 }
/** 1일 인시·인건비: 정규 근무 + 연장(가산) */
export function laborDay(workers: number, g: GlobalParams, overtimeSec: number, roi: Roi) {
  const regH = shiftLenSec(g) / 3600, otH = Math.max(0, overtimeSec) / 3600
  const hours = workers * (regH + otH)
  const cost = workers * (regH * roi.wage + otH * roi.wage * roi.otPremium)
  return { hours, cost, regH, otH }
}

// ───────── 시나리오
export interface ScenarioResult {
  sum: RepSummary; done: number[]; arrivals: number[]; workers: number; stops: number
  util: { name: string; util: number }[]; at: number
}
export interface Scenario {
  id: string; name: string; role: 'ASIS' | 'TOBE'
  layout: WarehouseLayout; global: GlobalParams
  capexEok: number             // 투자비(억 원) — To-Be 전용
  savedAt: number
  result?: ScenarioResult
}
export async function runScenario(sc: Scenario, orders: Order[], seeds: number[], onProgress?: (f: number) => void, alive?: () => boolean): Promise<ScenarioResult | null> {
  const rr = await runReps({ layout: sc.layout, orders, global: sc.global, seeds, onProgress: f => onProgress?.(f), alive })
  if (!rr) return null
  const e = rr.firstEng
  return {
    sum: rr.sum,
    done: e.tasks.flatMap(t => (t.doneAt !== undefined ? [t.doneAt] : [])).sort((a, b) => a - b),
    arrivals: e.tasks.map(t => t.order.arriveSec).sort((a, b) => a - b),
    workers: rr.first.kpi.workers, stops: rr.first.stops,
    util: [...rr.first.rows].sort((a, b) => b.util - a.util).slice(0, 5).map(r => ({ name: r.name, util: r.util })),
    at: Date.now(),
  }
}

// ───────── 현장 실적 보정
/** 포화 조건(전 오더 동시 접수·휴게 없음)에서의 시간당 처리 능력 */
async function capacityUph(layout: WarehouseLayout, orders: Order[], g: GlobalParams, eff: number, alive?: () => boolean) {
  const sat = orders.slice(0, 1500).map(o => ({ ...o, arriveSec: 0, cutoffSec: 24 * 3600 }))
  const rr = await runReps({ layout, orders: sat, global: { ...g, laborEffPct: eff, breaks: [], mtbfH: 0 }, seeds: [11], alive })
  if (!rr) return null
  return rr.first.t > 0 ? (sat.length / rr.first.t) * 3600 : 0
}
export interface CalResult {
  targetUph: number; effPct: number; simUph: number; errPct: number
  status: 'ok' | 'equip' | 'low'      // equip = 설비 능력이 실측보다 낮음, low = 실측이 표준 대비 지나치게 낮음
  trace: { eff: number; uph: number }[]; at: number
}
export async function calibrate(o: { layout: WarehouseLayout; orders: Order[]; global: GlobalParams; targetUph: number; onProgress?: (f: number) => void; alive?: () => boolean }): Promise<CalResult | null> {
  const trace: { eff: number; uph: number }[] = []
  const f = async (eff: number) => { const u = await capacityUph(o.layout, o.orders, o.global, eff, o.alive); if (u !== null) trace.push({ eff, uph: u }); o.onProgress?.(Math.min(0.98, trace.length / 9)); return u }
  const done = (effPct: number, simUph: number, status: CalResult['status']): CalResult => ({ targetUph: o.targetUph, effPct: Math.round(effPct), simUph, errPct: ((simUph - o.targetUph) / o.targetUph) * 100, status, trace, at: Date.now() })
  let lo = 40, hi = 200
  const uHi = await f(hi); if (uHi === null) return null
  if (uHi < o.targetUph * 0.98) return done(hi, uHi, 'equip')
  const uLo = await f(lo); if (uLo === null) return null
  if (uLo > o.targetUph * 1.02) return done(lo, uLo, 'low')
  let best = { eff: hi, uph: uHi }
  for (let i = 0; i < 7; i++) {
    const mid = (lo + hi) / 2
    const u = await f(mid); if (u === null) return null
    if (Math.abs(u - o.targetUph) < Math.abs(best.uph - o.targetUph)) best = { eff: mid, uph: u }
    if (Math.abs(u - o.targetUph) / o.targetUph < 0.01) break
    if (u < o.targetUph) lo = mid; else hi = mid
  }
  // 사람 효율을 크게 낮춰도 능력이 그대로면 설비가 상한 → 사람 효율로는 맞출 수 없다
  const plateau = trace.some(t => t.eff <= best.eff - 40 && t.uph >= best.uph * 0.98)
  return done(best.eff, best.uph, plateau ? 'equip' : 'ok')
}

// ───────── 소요 산정 (인원·대수 스윕)
export const COUNT_KEYS: Record<string, string> = {
  workers: '작업자', assignedWorkers: '투입 인원', robots: '로봇', robotCount: '로봇', forklifts: '지게차', lanes: '포장 라인', zones: '존(인원)',
}
export interface SizingRow { v: number; finish: number; onTime: number; overtime: number; late: number; util: number }
export interface SizingResult { nodeId: string; key: string; rows: SizingRow[]; pick: number | null; at: number }
export const sizingValues = (cur: number) => {
  const lo = Math.max(1, Math.floor(cur * 0.5)), hi = Math.max(lo + 2, Math.ceil(cur * 1.75))
  const n = Math.min(8, hi - lo + 1), step = (hi - lo) / Math.max(1, n - 1)
  return [...new Set(Array.from({ length: n }, (_, i) => Math.round(lo + i * step)))]
}
export async function sizeSweep(o: {
  layout: WarehouseLayout; orders: Order[]; global: GlobalParams; nodeId: string; key: string; values: number[]; seeds: number[]
  onProgress?: (f: number) => void; alive?: () => boolean
}): Promise<SizingResult | null> {
  const rows: SizingRow[] = []
  for (let i = 0; i < o.values.length; i++) {
    const v = o.values[i]
    const layout = { ...o.layout, nodes: o.layout.nodes.map(n => (n.id === o.nodeId ? { ...n, parameters: { ...n.parameters, [o.key]: v } } : n)) }
    const rr = await runReps({ layout, orders: o.orders, global: o.global, seeds: o.seeds, onProgress: f => o.onProgress?.((i + f) / o.values.length), alive: o.alive })
    if (!rr) return null
    rows.push({ v, finish: rr.sum.finish.mean, onTime: rr.sum.onTime.mean, overtime: rr.sum.overtime.mean, late: rr.sum.late.mean, util: rr.sum.nodeUtil[o.nodeId]?.mean ?? 0 })
  }
  // 권장: 마감 준수 99.5% 이상 + 연장 근무 없음 을 만족하는 최소값
  const ok = rows.filter(r => r.onTime >= 99.5 && r.overtime <= 60)
  return { nodeId: o.nodeId, key: o.key, rows, pick: ok.length ? Math.min(...ok.map(r => r.v)) : null, at: Date.now() }
}
