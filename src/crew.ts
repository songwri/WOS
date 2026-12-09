/**
 * 작업자 에이전트(카트 피킹 작업조) — 바닥 그리드 경로 탐색 + 작업자 개별 타임라인
 *
 * 한 번의 운행(trip): 카트 스테이션 → 피킹 로케이션(라인마다 체류) → 하역 스테이션(인계) → 빈손 복귀
 * 이동 속도는 카트 유무에 따라 다르고, 체류 시간은 라인·수량·숙련도·피로도로 결정된다.
 */
import { buildNavGrid, footprint, portWorld, type NavGrid } from './geometry'
import { portsOf } from './models/registry'
import type { EquipNode, WarehouseLayout } from './types'

export type SegKind = 'WALK' | 'CART' | 'PICK' | 'DROP'
export type CrewState = SegKind | 'WAIT' | 'HOLD' | 'IDLE'
/** 이동 주체: 작업자 / 지게차·무인지게차 / AMR */
export type AgentKind = 'PERSON' | 'FORK' | 'AMR'
export interface Pt { x: number; y: number }
export interface Seg { kind: SegKind; t0: number; t1: number; path?: Pt[]; cum?: number[]; at?: Pt; ret?: boolean; nav?: boolean; replanned?: boolean }
export interface CrewWorker<T = unknown> {
  idx: number; segs: Seg[]; tasks: T[]; dest: string | null; waiting: boolean; lastPose: Pt
  kind?: AgentKind; park?: Pt
  hold?: number                 // 연속 교통 대기(초)
  holdTot?: number              // 누적 교통 대기(초)
}
export interface CrewStats {
  trips: number; orders: number; picks: number
  walkM: number; cartM: number
  sec: Record<CrewState, number>
}
export interface CrewRT<T = unknown> { workers: CrewWorker<T>[]; stats: CrewStats; carried: number; home: Pt }

export const newCrewStats = (): CrewStats => ({ trips: 0, orders: 0, picks: 0, walkM: 0, cartM: 0, sec: { WALK: 0, CART: 0, PICK: 0, DROP: 0, WAIT: 0, HOLD: 0, IDLE: 0 } })

// ───────── 경로 탐색 (8방향 A*, 코너 컷 금지, 가시선 평활화)
export class FloorNav {
  grid: NavGrid
  private cache = new Map<string, Pt[]>()
  constructor(layout: WarehouseLayout, cell = 0.5) { this.grid = buildNavGrid(layout, cell) }

  private idx(x: number, y: number) { return y * this.grid.cols + x }
  private free(x: number, y: number) { const g = this.grid; return x >= 0 && y >= 0 && x < g.cols && y < g.rows && g.free[this.idx(x, y)] === 1 }
  isFree(p: Pt) { return this.free(Math.floor(p.x / this.grid.cell), Math.floor(p.y / this.grid.cell)) }

  /** 가장 가까운 통행 가능 셀 (나선 탐색) */
  snap(p: Pt): [number, number] | null {
    const c = this.grid.cell, cx = Math.floor(p.x / c), cy = Math.floor(p.y / c)
    for (let r = 0; r < 40; r++) {
      let best: [number, number] | null = null, bd = Infinity
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const x = cx + dx, y = cy + dy
        if (!this.free(x, y)) continue
        const d = Math.hypot((x + 0.5) * c - p.x, (y + 0.5) * c - p.y)
        if (d < bd) { bd = d; best = [x, y] }
      }
      if (best) return best
    }
    return null
  }
  center([x, y]: [number, number]): Pt { const c = this.grid.cell; return { x: (x + 0.5) * c, y: (y + 0.5) * c } }

  private los(a: [number, number], b: [number, number]) {
    const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 2)
    for (let i = 1; i < n; i++) {
      const t = i / n
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t
      // 몸 폭(±0.3셀) 고려
      if (!this.free(Math.floor(x + 0.5 - 0.3), Math.floor(y + 0.5 - 0.3)) || !this.free(Math.floor(x + 0.5 + 0.3), Math.floor(y + 0.5 + 0.3))) return false
    }
    return true
  }

  /** 두 지점 간 보행 경로 (월드 좌표 폴리라인). 실패 시 직선 */
  path(a: Pt, b: Pt): Pt[] {
    const s = this.snap(a), g = this.snap(b)
    if (!s || !g) return [a, b]
    const key = `${s[0]},${s[1]}>${g[0]},${g[1]}`
    const hit = this.cache.get(key)
    if (hit) return [a, ...hit, b]
    const cells = this.astar(s, g)
    const pts = cells ? this.smooth(cells).map(c => this.center(c)) : []
    if (this.cache.size > 4000) this.cache.clear()
    this.cache.set(key, pts)
    return [a, ...pts, b]
  }

  /** 정지 장애물(다른 에이전트) 주변을 피해 재탐색. 실패 시 null */
  pathAvoid(a: Pt, b: Pt, obst: Pt[], r = 1.1): Pt[] | null {
    const g = this.grid, c = g.cell, saved: [number, number][] = []
    for (const o of obst) {
      const x0 = Math.floor((o.x - r) / c), x1 = Math.floor((o.x + r) / c), y0 = Math.floor((o.y - r) / c), y1 = Math.floor((o.y + r) / c)
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.free(x, y) && Math.hypot((x + 0.5) * c - o.x, (y + 0.5) * c - o.y) <= r) { const i = this.idx(x, y); saved.push([i, 1]); g.free[i] = 0 }
    }
    const s = this.snap(a), e = this.snap(b)
    let out: Pt[] | null = null
    if (s && e) { const cells = this.astar(s, e); if (cells) out = [a, ...this.smooth(cells).map(q => this.center(q)), b] }
    for (const [i, v] of saved) g.free[i] = v
    return out
  }

  private astar(s: [number, number], g: [number, number]): [number, number][] | null {
    const { cols, rows } = this.grid, N = cols * rows
    const gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N)
    const si = this.idx(s[0], s[1]), gi = this.idx(g[0], g[1])
    const h = (i: number) => { const dx = Math.abs((i % cols) - g[0]), dy = Math.abs(Math.floor(i / cols) - g[1]); return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy) }
    const heap: number[] = [], fsc: number[] = []
    const push = (i: number, f: number) => { heap.push(i); fsc.push(f); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (fsc[p] <= fsc[k]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; [fsc[p], fsc[k]] = [fsc[k], fsc[p]]; k = p } }
    const pop = () => { const top = heap[0]; const li = heap.pop()!, lf = fsc.pop()!; if (heap.length) { heap[0] = li; fsc[0] = lf; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && fsc[l] < fsc[m]) m = l; if (r < heap.length && fsc[r] < fsc[m]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; [fsc[m], fsc[k]] = [fsc[k], fsc[m]]; k = m } } return top }
    gs[si] = 0; push(si, h(si))
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]]
    let it = 0
    while (heap.length && it++ < N * 2) {
      const cur = pop()
      if (cur === gi) break
      if (closed[cur]) continue
      closed[cur] = 1
      const x = cur % cols, y = Math.floor(cur / cols)
      for (const [dx, dy, w] of D) {
        const nx = x + dx, ny = y + dy
        if (!this.free(nx, ny)) continue
        if (dx && dy && (!this.free(x + dx, y) || !this.free(x, y + dy))) continue
        const ni = this.idx(nx, ny), ng = gs[cur] + w
        if (ng < gs[ni]) { gs[ni] = ng; from[ni] = cur; push(ni, ng + h(ni)) }
      }
    }
    if (si !== gi && from[gi] < 0) return null
    const out: [number, number][] = []
    for (let i = gi; i >= 0; i = i === si ? -1 : from[i]) out.push([i % cols, Math.floor(i / cols)])
    return out.reverse()
  }
  private smooth(c: [number, number][]) {
    if (c.length < 3) return c
    const out = [c[0]]
    let a = 0
    while (a < c.length - 1) {
      let b = c.length - 1
      while (b > a + 1 && !this.los(c[a], c[b])) b--
      out.push(c[b]); a = b
    }
    return out
  }
}

export const pathLen = (p: Pt[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); return s }
export const cumLen = (p: Pt[]) => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y)); return c }

/** 피킹 로케이션: 팔레트랙의 긴 면을 따라 베이 간격으로, 통로 쪽(통행 가능) 면에 생성 */
export const pickFaces = (layout: WarehouseLayout, nav: FloorNav, home: Pt): Pt[] => {
  const pts: Pt[] = []
  for (const n of layout.nodes) {
    if (n.type !== 'PALLET_RACK' && n.type !== 'MANUAL_ZONE') continue
    const r = footprint(n)
    const horiz = r.w >= r.h
    const step = Math.max(1.35, typeof n.parameters.bayWidthM === 'number' ? n.parameters.bayWidthM : 2.7)
    const len = horiz ? r.w : r.h
    for (let s = step / 2; s < len; s += step) {
      const sides: Pt[] = horiz
        ? [{ x: r.x + s, y: r.y - 0.7 }, { x: r.x + s, y: r.y + r.h + 0.7 }]
        : [{ x: r.x - 0.7, y: r.y + s }, { x: r.x + r.w + 0.7, y: r.y + s }]
      for (const p of sides) if (p.x > 0 && p.y > 0 && p.x < layout.widthMeters && p.y < layout.heightMeters && nav.isFree(p)) pts.push(p)
    }
  }
  if (!pts.length) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const p = { x: home.x + Math.cos(a) * 10, y: home.y + Math.sin(a) * 10 }; if (nav.isFree(p)) pts.push(p) }
  return pts.sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))
}

/** 하역(인계) 지점: 대상 설비의 입력 포트 바로 앞 */
export const dropPoint = (dest: EquipNode): Pt => {
  const inP = portsOf(dest).find(p => p.direction === 'IN')
  if (inP) return portWorld(dest, inP)
  const r = footprint(dest); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

export interface Pose { x: number; y: number; state: CrewState; hx: number; hy: number; cart: boolean; moving: boolean }
/** 우측 통행 오프셋(m): 마주 오는 상대와 같은 중심선을 쓰지 않도록 */
export const KEEP_RIGHT: Record<AgentKind, number> = { PERSON: 0.6, FORK: 0.9, AMR: 0.55 }

/** 현재 시각의 에이전트 위치·상태·진행 방향 (이동 중이면 우측 통행 오프셋 적용) */
export const crewPose = (w: CrewWorker, t: number, home: Pt): Pose => {
  const s = w.segs.find(q => q.t0 <= t && t < q.t1)
  if (!s) {
    const p = w.park ?? { x: home.x + ((w.idx % 6) - 2.5) * 0.7, y: home.y + Math.floor(w.idx / 6) * 0.7 }
    return { ...p, state: 'IDLE', hx: 1, hy: 0, cart: false, moving: false }
  }
  if (s.kind === 'DROP' && w.waiting) return { ...s.at!, state: 'WAIT', hx: 1, hy: 0, cart: true, moving: false }
  if (s.at) return { ...s.at, state: s.kind, hx: 1, hy: 0, cart: s.kind !== 'WALK', moving: false }
  const p = s.path!, c = s.cum!
  const total = c[c.length - 1] || 1e-6
  const d = total * Math.min(1, Math.max(0, (t - s.t0) / Math.max(1e-6, s.t1 - s.t0)))
  let i = 1
  while (i < c.length - 1 && c[i] < d) i++
  const seg = c[i] - c[i - 1] || 1e-6, f = (d - c[i - 1]) / seg
  const hx = p[i].x - p[i - 1].x, hy = p[i].y - p[i - 1].y, hl = Math.hypot(hx, hy) || 1
  const ux = hx / hl, uy = hy / hl
  const off = KEEP_RIGHT[w.kind ?? 'PERSON'] * Math.min(1, d / 1.2, (total - d) / 1.2)
  return { x: p[i - 1].x + hx * f - uy * off, y: p[i - 1].y + hy * f + ux * off, state: w.hold ? 'HOLD' : s.kind, hx: ux, hy: uy, cart: s.kind === 'CART', moving: true }
}

export const STATE_KO: Record<CrewState, string> = { WALK: '빈손 복귀', CART: '카트 이동', PICK: '피킹 체류', DROP: '인계', WAIT: '인계 대기', HOLD: '교통 대기', IDLE: '대기' }
export const VEH_STATE_KO: Record<CrewState, string> = { WALK: '공차 주행', CART: '적재 주행', PICK: '적재·하역', DROP: '인계', WAIT: '인계 대기', HOLD: '교통 대기', IDLE: '대기' }
export const STATE_COLOR: Record<CrewState, string> = { WALK: '#7a8296', CART: '#ff6d0f', PICK: '#1e8fff', DROP: '#4cc38a', WAIT: '#e5484d', HOLD: '#e8b13a', IDLE: '#c3c8d4' }
