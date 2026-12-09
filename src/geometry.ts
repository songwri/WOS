import { carrierCompatible, genericId, getModel, portsOf, resolveSpec } from './models/registry'
import { CATALOG } from './catalog'
import type { Edge, EquipNode, EquipType, Port, Rotation, WarehouseLayout } from './types'

export interface Rect { x: number; y: number; w: number; h: number }

export const footprint = (n: EquipNode): Rect => {
  const s = resolveSpec(n)
  const sw = n.rotation === 90 || n.rotation === 270
  return { x: n.x, y: n.y, w: sw ? s.h : s.w, h: sw ? s.w : s.h }
}

/** 로컬(비회전, w×h) 좌표 → 회전 후 노드 좌상단 기준 좌표. 90 = 화면 시계방향 */
export const rotWH = (w: number, h: number, rot: Rotation, px: number, py: number) => {
  switch (rot) {
    case 90: return { x: h - py, y: px }
    case 180: return { x: w - px, y: h - py }
    case 270: return { x: py, y: w - px }
    default: return { x: px, y: py }
  }
}
export const rotLocal = (n: EquipNode, px: number, py: number) => { const s = resolveSpec(n); return rotWH(s.w, s.h, n.rotation, px, py) }
export const portWorld = (n: EquipNode, p: Port) => {
  const r = rotLocal(n, p.offsetX, p.offsetY)
  return { x: n.x + r.x, y: n.y + r.y }
}
/** 로컬 사각형 → 월드 사각형 (90° 단위 회전) */
export const localRectWorld = (n: EquipNode, q: Rect): Rect => {
  const a = rotLocal(n, q.x, q.y), b = rotLocal(n, q.x + q.w, q.y + q.h)
  return { x: n.x + Math.min(a.x, b.x), y: n.y + Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}
export const clearancesOf = (n: EquipNode) => resolveSpec(n).clearances.map(c => ({ kind: c.kind, rect: localRectWorld(n, c) }))
export const rotateNode = (n: EquipNode): Rotation => (((n.rotation + 90) % 360) as Rotation)

let seq = 1
export const nextId = (type: EquipType, nodes: EquipNode[]) => {
  const base = type.toLowerCase()
  let id: string
  do { id = `eq_${base}_${String(seq++).padStart(2, '0')}` } while (nodes.some(n => n.id === id))
  return id
}
export const resetIdSeq = () => { seq = 1 }

/** 모델 ID로 인스턴스 생성 (모델 기본 파라미터 = 클래스 기본 ⊕ 모델값) */
export const makeFromModel = (modelId: string, x: number, y: number, rotation: Rotation = 0, id?: string, name?: string, nodes: EquipNode[] = [], overrides: Record<string, number | string | boolean> = {}): EquipNode => {
  const m = getModel(modelId)
  if (!m) throw new Error(`알 수 없는 모델: ${modelId}`)
  const nid = id ?? nextId(m.class, nodes)
  const node: EquipNode = {
    id: nid, type: m.class, modelId, name: name ?? `${m.name} ${nid.slice(-2)}`,
    x, y, rotation, ports: [], parameters: { ...CATALOG[m.class].params, ...m.params, ...overrides },
  }
  node.ports = portsOf(node).map(p => ({ ...p }))
  return node
}
export const makeNode = (type: EquipType, x: number, y: number, rotation: Rotation = 0, id?: string, name?: string, nodes: EquipNode[] = []): EquipNode =>
  makeFromModel(genericId(type), x, y, rotation, id, name, nodes)

const SNAP_EPS = 0.12
/** 포트 좌표 일치 + 운반체 호환 시 논리적 연결선(Routing Edge) 자동 도출 */
export const deriveEdges = (nodes: EquipNode[]): Edge[] => {
  const edges: Edge[] = []
  const usedIn = new Set<string>(), usedOut = new Set<string>()
  const ins = nodes.flatMap(b => portsOf(b).filter(p => p.direction === 'IN').map(p => ({ b, p, w: portWorld(b, p) })))
  for (const a of nodes) for (const pa of portsOf(a)) {
    if (pa.direction !== 'OUT') continue
    const wa = portWorld(a, pa)
    for (const { b, p: pb, w: wb } of ins) {
      if (b.id === a.id || usedIn.has(b.id + pb.portId) || usedOut.has(a.id + pa.portId)) continue
      if (!carrierCompatible(pa.carrier, pb.carrier)) continue
      if (Math.hypot(wa.x - wb.x, wa.y - wb.y) < SNAP_EPS) {
        usedIn.add(b.id + pb.portId); usedOut.add(a.id + pa.portId)
        edges.push({ id: `edge_${a.id}_${pa.portId}__${b.id}_${pb.portId}`, fromNode: a.id, fromPort: pa.portId, toNode: b.id, toPort: pb.portId, snapped: true })
      }
    }
  }
  return edges
}

export interface SnapResult { dx: number; dy: number; toNode: string; toPort: string; myPort: string; carrierMismatch?: boolean }
/** 드래그 중인 노드의 포트가 다른 설비의 상보·호환 포트에 SNAP 반경 이내면 보정 벡터 반환 */
export const findSnap = (node: EquipNode, others: EquipNode[], edges: Edge[], radius = 1.6): SnapResult | null => {
  const occupied = new Set<string>()
  edges.forEach(e => { occupied.add(e.fromNode + e.fromPort); occupied.add(e.toNode + e.toPort) })
  let best: (SnapResult & { d: number }) | null = null
  for (const pa of portsOf(node)) {
    const wa = portWorld(node, pa)
    for (const o of others) {
      if (o.id === node.id) continue
      for (const pb of portsOf(o)) {
        if (pb.direction === pa.direction || occupied.has(o.id + pb.portId)) continue
        if (!carrierCompatible(pa.carrier, pb.carrier)) continue
        const wb = portWorld(o, pb)
        const d = Math.hypot(wa.x - wb.x, wa.y - wb.y)
        if (d < radius && (!best || d < best.d)) best = { d, dx: wb.x - wa.x, dy: wb.y - wa.y, myPort: pa.portId, toNode: o.id, toPort: pb.portId }
      }
    }
  }
  return best
}

export type IssueKind = 'PILLAR' | 'OVERLAP' | 'AISLE' | 'BOUNDS' | 'CLEARANCE'
export interface Issue { id: string; kind: IssueKind; nodeIds: string[]; msg: string; rect?: Rect }

export const overlapArea = (a: Rect, b: Rect) => {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return ox > 0 && oy > 0 ? ox * oy : 0
}
const gapInfo = (a: Rect, b: Rect) => {
  const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (gx > 0 && oy > 0.1) return { gap: gx, span: oy }
  if (gy > 0 && ox > 0.1) return { gap: gy, span: ox }
  return null
}
const CL_KO = { WORKER: '작업자 공간', MAINT: '정비 공간', FORKLIFT: '지게차 통로', SAFETY: '안전 구역' }

export const validateLayout = (layout: WarehouseLayout, only?: string): Issue[] => {
  const issues: Issue[] = []
  const { nodes, obstacles, edges } = layout
  const connected = new Set(edges.map(e => [e.fromNode, e.toNode].sort().join('|')))
  const hasAgv = nodes.some(n => n.type === 'AGV_FLEET')
  const consider = (id: string) => !only || id === only
  const fps = new Map(nodes.map(n => [n.id, footprint(n)]))
  for (const n of nodes) {
    const r = fps.get(n.id)!
    if (r.x < -0.001 || r.y < -0.001 || r.x + r.w > layout.widthMeters + 0.001 || r.y + r.h > layout.heightMeters + 0.001)
      if (consider(n.id)) issues.push({ id: `b_${n.id}`, kind: 'BOUNDS', nodeIds: [n.id], msg: `${n.name}: 도면 영역을 벗어남`, rect: r })
    for (const o of obstacles) if (overlapArea(r, o) > 0.01 && consider(n.id)) issues.push({ id: `p_${n.id}_${o.id}`, kind: 'PILLAR', nodeIds: [n.id], msg: `${n.name}: 기둥(${o.id})과 간섭`, rect: o })
  }
  // 클리어런스(작업자·정비·지게차·안전 구역) 침범
  for (const n of nodes) {
    for (const c of clearancesOf(n)) {
      for (const o of nodes) {
        if (o.id === n.id || connected.has([n.id, o.id].sort().join('|'))) continue
        if (only && n.id !== only && o.id !== only) continue
        if (overlapArea(c.rect, fps.get(o.id)!) > 0.05)
          issues.push({ id: `c_${n.id}_${c.kind}_${o.id}`, kind: 'CLEARANCE', nodeIds: [n.id, o.id], msg: `${n.name}의 ${CL_KO[c.kind]}을 ${o.name}이(가) 침범`, rect: c.rect })
      }
      if (consider(n.id)) for (const o of obstacles) if (overlapArea(c.rect, o) > 0.05)
        issues.push({ id: `cp_${n.id}_${c.kind}_${o.id}`, kind: 'CLEARANCE', nodeIds: [n.id], msg: `${n.name}의 ${CL_KO[c.kind]}에 기둥(${o.id}) 간섭`, rect: c.rect })
    }
  }
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j]
    if (only && a.id !== only && b.id !== only) continue
    const ra = fps.get(a.id)!, rb = fps.get(b.id)!
    if (overlapArea(ra, rb) > 0.05) { issues.push({ id: `o_${a.id}_${b.id}`, kind: 'OVERLAP', nodeIds: [a.id, b.id], msg: `${a.name} ↔ ${b.name}: 설비 겹침` }); continue }
    if (hasAgv && (a.type === 'AGV_FLEET' || b.type === 'AGV_FLEET') && !connected.has([a.id, b.id].sort().join('|'))) {
      const g = gapInfo(ra, rb)
      if (g && g.gap < layout.minAisleMeters - 0.001 && g.gap > 0.05)
        issues.push({ id: `a_${a.id}_${b.id}`, kind: 'AISLE', nodeIds: [a.id, b.id], msg: `${a.name} ↔ ${b.name}: 로봇 통로 ${g.gap.toFixed(1)}m < 최소 ${layout.minAisleMeters}m` })
    }
  }
  return issues
}

/** 후보 배치가 차단 대상(적색)인지 */
export const isBlocked = (layout: WarehouseLayout, cand: EquipNode): Issue[] => {
  const nodes = layout.nodes.some(n => n.id === cand.id) ? layout.nodes.map(n => (n.id === cand.id ? cand : n)) : [...layout.nodes, cand]
  return validateLayout({ ...layout, nodes, edges: deriveEdges(nodes) }, cand.id)
}

/** AGV/AMR 주행 가능 격자 (1m 셀): 설비·기둥·벽 제외 */
export interface NavGrid { cols: number; rows: number; cell: number; free: Uint8Array; freePct: number }
export const buildNavGrid = (layout: WarehouseLayout, cell = 1): NavGrid => {
  const cols = Math.ceil(layout.widthMeters / cell), rows = Math.ceil(layout.heightMeters / cell)
  const free = new Uint8Array(cols * rows).fill(1)
  const block = (r: Rect) => {
    const x0 = Math.max(0, Math.floor(r.x / cell)), x1 = Math.min(cols - 1, Math.floor((r.x + r.w - 1e-6) / cell))
    const y0 = Math.max(0, Math.floor(r.y / cell)), y1 = Math.min(rows - 1, Math.floor((r.y + r.h - 1e-6) / cell))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) free[y * cols + x] = 0
  }
  layout.obstacles.forEach(o => block(o))
  layout.nodes.forEach(n => { if (n.type !== 'AGV_FLEET' && n.type !== 'CHARGER') block(footprint(n)) })
  for (const w of layout.walls) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1)
    const steps = Math.max(1, Math.ceil(len / (cell * 0.5)))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = Math.floor((w.x1 + (w.x2 - w.x1) * t) / cell), y = Math.floor((w.y1 + (w.y2 - w.y1) * t) / cell)
      if (x >= 0 && y >= 0 && x < cols && y < rows) free[y * cols + x] = 0
    }
  }
  let f = 0
  free.forEach(v => (f += v))
  return { cols, rows, cell, free, freePct: (f / free.length) * 100 }
}
