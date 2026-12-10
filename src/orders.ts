import type { BatchConfig, CarrierCut, Order, OrderProfile } from './types'

export const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export const BASE_DATE = new Date('2026-12-03T09:00:00+09:00').getTime()
/** 근무 시작 시각: 시뮬레이션 0초 = 근무 시작 (기본 09:00, 브라우저 시간대와 무관) */
let shiftStartSec = 9 * 3600
export const setShiftStart = (min: number) => { shiftStartSec = min * 60 }
export const shiftStart = () => shiftStartSec
export const fmtHM = (min: number) => `${String(Math.floor(((min % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(Math.round(((min % 60) + 60) % 60)).padStart(2, '0')}`
export const parseHM = (v: string): number | null => { const m = /^(\d{1,2}):(\d{2})/.exec(v.trim()); return m ? +m[1] * 60 + +m[2] : null }
export const fmtClock = (sec: number) => {
  const v = ((Math.floor(shiftStartSec + sec) % 86400) + 86400) % 86400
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

// ───────── 오더 프로파일 (고객 출고 특성) → 오더 생성

export const PRESETS: Record<string, Omit<OrderProfile, 'total' | 'peakFactor' | 'seed'>> = {
  ecommerce: {
    preset: 'ecommerce', lineMix: [48, 24, 13, 7, 4, 4], unitsPerLine: 1.4, abc: [55, 30, 15], irregularPct: 3, urgentPct: 2, preReleasedPct: 55,
    hourly: [15, 14, 12, 10, 9, 11, 13, 10, 6],
    carriers: [{ name: '택배 1차', cutoffMin: 14 * 60, sharePct: 45 }, { name: '택배 2차', cutoffMin: 16 * 60 + 30, sharePct: 45 }, { name: '당일배송', cutoffMin: 18 * 60, sharePct: 10 }],
  },
  fashion: {
    preset: 'fashion', lineMix: [62, 20, 9, 5, 2, 2], unitsPerLine: 1.1, abc: [40, 35, 25], irregularPct: 1, urgentPct: 1, preReleasedPct: 60,
    hourly: [13, 13, 12, 11, 10, 11, 13, 11, 6],
    carriers: [{ name: '택배 1차', cutoffMin: 15 * 60, sharePct: 70 }, { name: '택배 2차', cutoffMin: 17 * 60, sharePct: 30 }],
  },
  grocery: {
    preset: 'grocery', lineMix: [12, 14, 16, 16, 14, 28], unitsPerLine: 2.2, abc: [65, 25, 10], irregularPct: 6, urgentPct: 4, preReleasedPct: 35,
    hourly: [9, 11, 13, 14, 13, 13, 12, 10, 5],
    carriers: [{ name: '새벽배송', cutoffMin: 13 * 60, sharePct: 40 }, { name: '택배', cutoffMin: 16 * 60, sharePct: 50 }, { name: '퀵·당일', cutoffMin: 18 * 60, sharePct: 10 }],
  },
}
export const PRESET_KO: Record<string, string> = { ecommerce: '이커머스 일반', fashion: '패션·의류', grocery: '식품·생활', custom: '사용자 정의', imported: '가져온 데이터' }
export const defaultProfile = (preset = 'ecommerce', total = 1500): OrderProfile => ({ ...structuredClone(PRESETS[preset] ?? PRESETS.ecommerce), total, peakFactor: 1, seed: 1 })

const pickW = (w: number[], r: number) => { const t = w.reduce((a, b) => a + b, 0) || 1; let acc = 0; for (let i = 0; i < w.length; i++) { acc += w[i] / t; if (r < acc) return i } return w.length - 1 }

/** 프로파일 → 오더. 도착 시각은 근무 시작 전 누적분 + 시간대별 유입, 마감은 택배사 마감 시각 */
export const generateFromProfile = (p: OrderProfile, startMin: number): Order[] => {
  const rnd = mulberry32(p.seed * 7919 + p.total)
  const N = Math.max(1, Math.round(p.total * p.peakFactor))
  const start = startMin * 60
  const cars = [...p.carriers].sort((a, b) => a.cutoffMin - b.cutoffMin)
  const out: Order[] = []
  for (let i = 0; i < N; i++) {
    const li = pickW(p.lineMix, rnd())
    const lines = li < 5 ? li + 1 : 6 + Math.floor(rnd() * 5)
    const units = Math.max(lines, Math.round(lines * p.unitsPerLine * (0.6 + rnd() * 0.8)))
    const cls = (['A', 'B', 'C'] as const)[pickW(p.abc, rnd())]
    const irregular = rnd() * 100 < p.irregularPct
    const urgent = rnd() * 100 < p.urgentPct
    const pre = rnd() * 100 < p.preReleasedPct
    const arriveAbs = pre ? start : start + (pickW(p.hourly, rnd()) + rnd()) * 3600
    let cutoffAbs: number, carrier: string
    if (urgent) { cutoffAbs = arriveAbs + 3600; carrier = '긴급' }
    else {
      let c: CarrierCut | undefined = cars[pickW(cars.map(x => x.sharePct), rnd())]
      if (c && c.cutoffMin * 60 < arriveAbs + 1800) c = cars.find(x => x.cutoffMin * 60 >= arriveAbs + 1800)   // 해당 마감을 놓친 오더 → 다음 차수
      cutoffAbs = c ? c.cutoffMin * 60 : (cars.at(-1)?.cutoffMin ?? 18 * 60) * 60 + 86400   // 당일 마감 모두 경과 → 익일
      carrier = c ? c.name : '익일'
    }
    out.push({
      orderId: `ORD-${String(i + 1).padStart(5, '0')}`, priority: urgent ? 'URGENT' : 'NORMAL',
      cutoffSec: cutoffAbs - start, arriveSec: Math.max(0, arriveAbs - start), arriveAbs, cutoffAbs, carrier,
      orderType: lines > 1 ? 'MULTI_LINE' : 'SINGLE', lines, units, skuClass: cls,
      skuKey: Math.floor(rnd() * (cls === 'A' ? 40 : cls === 'B' ? 150 : 400)), boxType: Math.min(3, Math.floor(lines / 2.5)),
      irregular, volumeL: +(irregular ? 60 + rnd() * 80 : 2 + units * (2 + rnd() * 6)).toFixed(1),
      weightKg: +(irregular ? 20 + rnd() * 30 : 0.3 + units * (0.3 + rnd() * 0.9)).toFixed(1),
      batchNo: 1, status: 'WAITING',
    })
  }
  return out
}

/** 근무 시작 시각이 바뀌면 절대 시각 기준으로 상대 시각 재계산 */
export const rebaseOrders = (orders: Order[], startMin: number): Order[] => orders.map(o => o.arriveAbs === undefined || o.cutoffAbs === undefined ? o
  : { ...o, arriveSec: Math.max(0, o.arriveAbs - startMin * 60), cutoffSec: o.cutoffAbs - startMin * 60 })

// ───────── 고객 오더 파일 가져오기 (CSV / XLSX)
// 오더 단위(주문번호·라인수·수량·접수시각·마감) 또는 라인 단위(주문번호·SKU·수량) 모두 허용. 머리글은 키워드로 자동 인식
type Cell = string | number | boolean | Date | null | undefined
const COLS: Record<string, RegExp> = {
  id: /주문.*번호|오더.*번호|order.?(id|no)|주문id|^주문$|^order$/i,
  lines: /라인.*수|lines?$|품목.*수|sku.*수/i,
  units: /수량|qty|quantity|units?$|pcs/i,
  sku: /^sku|상품.*코드|품목.*코드|item|상품번호/i,
  time: /접수|주문.*시각|주문.*시간|order.?time|created|시각$|시간$/i,
  cutoff: /마감|cut.?off/i,
  carrier: /택배|carrier|배송.*사|운송/i,
  urgent: /긴급|urgent|priority|우선/i,
  volume: /부피|volume|cbm|리터/i,
  irregular: /이형|대형|irregular|oversize/i,
}
const toMin = (v: Cell): number | null => {
  if (v == null || v === '') return null
  if (v instanceof Date) return v.getHours() * 60 + v.getMinutes()
  if (typeof v === 'number') return v < 1 ? Math.round(v * 1440) : v <= 24 ? Math.round(v * 60) : null   // 엑셀 시간 소수 / 시 단위
  const m = /(\d{1,2}):(\d{2})/.exec(String(v)); return m ? +m[1] * 60 + +m[2] : null
}
const yes = (v: Cell) => v === true || /^(y|yes|1|true|o|긴급|예|이형)$/i.test(String(v ?? '').trim())

export interface ImportResult { orders: Order[]; level: 'ORDER' | 'LINE'; rows: number; mapped: string[]; warnings: string[] }

export const parseOrderRows = (rows: Cell[][], startMin: number, defaultCarriers: CarrierCut[]): ImportResult => {
  const warnings: string[] = []
  const hi = rows.findIndex(r => r.filter(c => c != null && String(c).trim() !== '').length >= 2)
  if (hi < 0) throw new Error('머리글 행을 찾을 수 없습니다')
  const head = rows[hi].map(c => String(c ?? '').trim())
  const col: Record<string, number> = {}
  for (const [k, re] of Object.entries(COLS)) { const i = head.findIndex((h, j) => re.test(h) && !Object.values(col).includes(j)); if (i >= 0) col[k] = i }
  if (col.id === undefined) throw new Error('주문번호 열이 없습니다 (예: 주문번호, order_id)')
  const data = rows.slice(hi + 1).filter(r => r[col.id] != null && String(r[col.id]).trim() !== '')
  const level: 'ORDER' | 'LINE' = col.lines === undefined && col.sku !== undefined ? 'LINE' : 'ORDER'
  // 주문 단위로 집계
  const agg = new Map<string, { lines: number; units: number; skus: string[]; time: number | null; cutoff: number | null; carrier?: string; urgent: boolean; vol: number | null; irr: boolean }>()
  for (const r of data) {
    const id = String(r[col.id]).trim()
    const a = agg.get(id) ?? { lines: 0, units: 0, skus: [], time: null, cutoff: null, urgent: false, vol: null, irr: false }
    const q = col.units !== undefined ? Math.max(1, Number(r[col.units]) || 1) : 1
    if (level === 'LINE') { a.lines++; a.units += q; if (col.sku !== undefined) a.skus.push(String(r[col.sku])) }
    else { a.lines = Math.max(1, Math.round(Number(r[col.lines!]) || 1)); a.units = col.units !== undefined ? q : a.lines; if (col.sku !== undefined) a.skus.push(String(r[col.sku])) }
    if (col.time !== undefined) a.time ??= toMin(r[col.time])
    if (col.cutoff !== undefined) a.cutoff ??= toMin(r[col.cutoff])
    if (col.carrier !== undefined && r[col.carrier] != null) a.carrier ??= String(r[col.carrier])
    if (col.urgent !== undefined && yes(r[col.urgent])) a.urgent = true
    if (col.irregular !== undefined && yes(r[col.irregular])) a.irr = true
    if (col.volume !== undefined && Number(r[col.volume]) > 0) a.vol = (a.vol ?? 0) + Number(r[col.volume])
    agg.set(id, a)
  }
  // SKU 빈도 → ABC (상위 20% SKU = A, 다음 30% = B)
  const freq = new Map<string, number>()
  for (const a of agg.values()) for (const k of a.skus) freq.set(k, (freq.get(k) ?? 0) + 1)
  const rank = new Map([...freq.entries()].sort((x, y) => y[1] - x[1]).map(([k], i) => [k, i / Math.max(1, freq.size)]))
  const skuIdx = new Map([...freq.keys()].map((k, i) => [k, i]))
  const cars = [...defaultCarriers].sort((a, b) => a.cutoffMin - b.cutoffMin)
  const start = startMin * 60
  if (col.time === undefined) warnings.push('접수시각 열 없음 → 전량 근무 시작 시 접수로 가정')
  if (col.cutoff === undefined && col.carrier === undefined) warnings.push('마감·택배사 열 없음 → 현재 택배사 마감 설정을 비중대로 적용')
  if (freq.size === 0) warnings.push('SKU 열 없음 → SKU 등급을 B로 가정')
  const rnd = mulberry32(agg.size)
  const orders: Order[] = []
  let i = 0
  for (const [id, a] of agg) {
    const arriveAbs = Math.max(start, (a.time ?? startMin) * 60)
    let cutoffAbs: number
    const byName = a.carrier ? cars.find(c => c.name === a.carrier) : undefined
    if (a.cutoff !== null) cutoffAbs = a.cutoff * 60
    else if (byName) cutoffAbs = byName.cutoffMin * 60
    else { const c = cars.find(x => x.cutoffMin * 60 >= arriveAbs + 1800) ?? cars.at(-1); cutoffAbs = c ? c.cutoffMin * 60 : arriveAbs + 4 * 3600; if (cars.length > 1 && !a.carrier && col.cutoff === undefined) { const pick = cars[pickW(cars.map(x => x.sharePct), rnd())]; if (pick.cutoffMin * 60 >= arriveAbs + 1800) cutoffAbs = pick.cutoffMin * 60 } }
    if (cutoffAbs <= arriveAbs) cutoffAbs += 86400
    const rs = a.skus.map(k => rank.get(k) ?? 1).sort((x, y) => x - y)
    const top = rs.length ? rs[Math.floor((rs.length - 1) / 2)] : 0.5   // 대표 SKU(중앙값) 등급
    const cls = top < 0.2 ? 'A' : top < 0.5 ? 'B' : 'C'
    const lines = Math.max(1, a.lines), units = Math.max(lines, a.units)
    orders.push({
      orderId: id, priority: a.urgent ? 'URGENT' : 'NORMAL', arriveAbs, cutoffAbs, arriveSec: arriveAbs - start, cutoffSec: cutoffAbs - start, carrier: a.carrier,
      orderType: lines > 1 ? 'MULTI_LINE' : 'SINGLE', lines, units, skuClass: cls, skuKey: a.skus.length ? (skuIdx.get(a.skus[0]) ?? 0) : i % 150,
      boxType: Math.min(3, Math.floor(lines / 2.5)), irregular: a.irr || (a.vol ?? 0) > 60, volumeL: +(a.vol ?? 2 + units * 4).toFixed(1), weightKg: +(0.3 + units * 0.6).toFixed(1),
      batchNo: 1, status: 'WAITING',
    })
    i++
  }
  return { orders, level, rows: data.length, mapped: Object.keys(col), warnings }
}

export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  const sep = (text.split('\n')[0].match(/\t/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? '\t' : ','
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch; continue }
    if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.map(r => r.map(c => c.replace(/^\uFEFF/, '')))
}

/** 가져온 오더에서 프로파일 추출 (물량 배수 적용·재생성용) */
export const profileFromOrders = (orders: Order[], startMin: number, carriers: CarrierCut[], hours: number): OrderProfile => {
  const n = Math.max(1, orders.length)
  const mix = [0, 0, 0, 0, 0, 0], abc: [number, number, number] = [0, 0, 0], hourly = Array.from({ length: Math.max(1, hours) }, () => 0)
  let pre = 0, units = 0, lines = 0, irr = 0, urg = 0
  for (const o of orders) {
    mix[Math.min(5, o.lines - 1)]++; abc['ABC'.indexOf(o.skuClass)]++
    units += o.units ?? o.lines; lines += o.lines
    if (o.irregular) irr++; if (o.priority === 'URGENT') urg++
    if (o.arriveSec <= 0) pre++; else hourly[Math.min(hourly.length - 1, Math.floor(o.arriveSec / 3600))]++
  }
  const byCar = new Map<string, { cut: number; n: number }>()
  for (const o of orders) if (o.cutoffAbs !== undefined && o.priority !== 'URGENT') { const k = o.carrier ?? fmtHM(o.cutoffAbs / 60); const c = byCar.get(k) ?? { cut: Math.round(o.cutoffAbs / 60) % 1440, n: 0 }; c.n++; byCar.set(k, c) }
  const cars = byCar.size ? [...byCar.entries()].slice(0, 6).map(([name, c]) => ({ name, cutoffMin: c.cut, sharePct: Math.round((c.n / n) * 100) })) : carriers
  return {
    preset: 'imported', total: orders.length, peakFactor: 1, seed: 1,
    lineMix: mix.map(v => Math.round((v / n) * 100)), unitsPerLine: +(units / Math.max(1, lines)).toFixed(2),
    abc: abc.map(v => Math.round((v / n) * 100)) as [number, number, number], irregularPct: +((irr / n) * 100).toFixed(1), urgentPct: +((urg / n) * 100).toFixed(1),
    preReleasedPct: Math.round((pre / n) * 100), hourly: hourly.map(v => Math.round((v / n) * 1000) / 10), carriers: cars.sort((a, b) => a.cutoffMin - b.cutoffMin),
  }
}

export const ORDER_TEMPLATE_CSV = '\uFEFF주문번호,접수시각,라인수,수량,택배사,마감시각,긴급,이형\nORD-0001,08:12,1,1,택배 1차,14:00,N,N\nORD-0002,09:40,3,5,택배 2차,16:30,N,N\nORD-0003,10:05,2,2,당일배송,18:00,Y,N\n'
