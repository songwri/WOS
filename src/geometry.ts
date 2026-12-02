import { CATALOG } from './catalog'
import type { Edge, EquipNode, EquipType, Port, Rotation, WarehouseLayout } from './types'

export interface Rect { x: number; y: number; w: number; h: number }

export const footprint = (n: EquipNode): Rect => {
  const s = CATALOG[n.type]
  const sw = n.rotation === 90 || n.rotation === 270
  return { x: n.x, y: n.y, w: sw ? s.h : s.w, h: sw ? s.w : s.h }
}

/** 로컬(비회전) 좌표 → 노드 좌상단 기준 회전 좌표 */
export const rotLocal = (type: EquipType, rot: Rotation, px: number, py: number) => {
  const { w, h } = CATALOG[type]
  switch (rot) {
    case 90: return { x: h - py, y: px }
    case 180: return { x: w - px, y: h - py }
    case 270: return { x: py, y: w - px }
    default: return { x: px, y: py }
  }
}
export const portWorld = (n: EquipNode, p: Port) => {
  const r = rotLocal(n.type, n.rotation, p.offsetX, p.offsetY)
  return { x: n.x + r.x, y: n.y + r.y }
}
export const rotateNode = (n: EquipNode): Rotation => (((n.rotation + 90) % 360) as Rotation)

let seq = 1
export const nextId = (type: EquipType, nodes: EquipNode[]) => {
  const base = type.toLowerCase()
  let id: string
  do { id = `eq_${base}_${String(seq++).padStart(2, '0')}` } while (nodes.some(n => n.id === id))
  return id
}
export const resetIdSeq = () => { seq = 1 }

export const makeNode = (type: EquipType, x: number, y: number, rotation: Rotation = 0, id?: string, name?: string, nodes: EquipNode[] = []): EquipNode => {
  const s = CATALOG[type]
  const nid = id ?? nextId(type, nodes)
  return {
    id: nid, type, name: name ?? `${s.label.split(' (')[0]} ${nid.slice(-2)}`,
    x, y, rotation, ports: s.ports.map(p => ({ ...p })), parameters: { ...s.params },
  }
}

const SNAP_EPS = 0.12
/** 포트 좌표 일치로 논리적 연결선(Routing Edge) 자동 도출 */
export const deriveEdges = (nodes: EquipNode[]): Edge[] => {
  const edges: Edge[] = []
  const usedIn = new Set<string>()
  const usedOut = new Set<string>()
  for (const a of nodes) for (const pa of a.ports) {
    if (pa.direction !== 'OUT') continue
    const wa = portWorld(a, pa)
    for (const b of nodes) {
      if (b.id === a.id) continue
      for (const pb of b.ports) {
        if (pb.direction !== 'IN') continue
        if (usedIn.has(b.id + pb.portId) || usedOut.has(a.id + pa.portId)) continue
        const wb = portWorld(b, pb)
        if (Math.hypot(wa.x - wb.x, wa.y - wb.y) < SNAP_EPS) {
          usedIn.add(b.id + pb.portId); usedOut.add(a.id + pa.portId)
          edges.push({ id: `edge_${a.id}_${pa.portId}__${b.id}_${pb.portId}`, fromNode: a.id, fromPort: pa.portId, toNode: b.id, toPort: pb.portId, snapped: true })
        }
      }
    }
  }
  return edges
}

export interface SnapResult { dx: number; dy: number; fromPort: string; toNode: string; toPort: string; myPort: string }
/** 드래그 중인 노드의 포트가 다른 설비의 상보 포트에 SNAP 반경 이내면 보정 벡터 반환 */
export const findSnap = (node: EquipNode, others: EquipNode[], edges: Edge[], radius = 1.6): SnapResult | null => {
  const occupied = new Set<string>()
  edges.forEach(e => { occupied.add(e.fromNode + e.fromPort); occupied.add(e.toNode + e.toPort) })
  let best: (SnapResult & { d: number }) | null = null
  for (const pa of node.ports) {
    const wa = portWorld(node, pa)
    for (const o of others) {
      if (o.id === node.id) continue
      for (const pb of o.ports) {
        if (pb.direction === pa.direction) continue
        if (occupied.has(o.id + pb.portId)) continue
        const wb = portWorld(o, pb)
        const d = Math.hypot(wa.x - wb.x, wa.y - wb.y)
        if (d < radius && (!best || d < best.d)) best = { d, dx: wb.x - wa.x, dy: wb.y - wa.y, fromPort: pa.portId, myPort: pa.portId, toNode: o.id, toPort: pb.portId }
      }
    }
  }
  return best
}

export type IssueKind = 'PILLAR' | 'OVERLAP' | 'AISLE' | 'BOUNDS'
export interface Issue { id: string; kind: IssueKind; nodeIds: string[]; msg: string; rect?: Rect }

const overlapArea = (a: Rect, b: Rect) => {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return ox > 0 && oy > 0 ? ox * oy : 0
}
/** 두 사각형 간 축 방향 이격과 직교 방향 투영 겹침 */
const gapInfo = (a: Rect, b: Rect) => {
  const gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (gx > 0 && oy > 0.1) return { gap: gx, span: oy }
  if (gy > 0 && ox > 0.1) return { gap: gy, span: ox }
  return null
}

export const validateLayout = (layout: WarehouseLayout, only?: string): Issue[] => {
  const issues: Issue[] = []
  const { nodes, obstacles, edges } = layout
  const connected = new Set(edges.map(e => [e.fromNode, e.toNode].sort().join('|')))
  const hasAgv = nodes.some(n => n.type === 'AGV_FLEET')
  const consider = (id: string) => !only || id === only
  for (const n of nodes) {
    const r = footprint(n)
    if (r.x < -0.001 || r.y < -0.001 || r.x + r.w > layout.widthMeters + 0.001 || r.y + r.h > layout.heightMeters + 0.001)
      if (consider(n.id)) issues.push({ id: `b_${n.id}`, kind: 'BOUNDS', nodeIds: [n.id], msg: `${n.name}: 도면 영역을 벗어남`, rect: r })
    for (const o of obstacles) {
      if (overlapArea(r, o) > 0.01 && consider(n.id)) issues.push({ id: `p_${n.id}_${o.id}`, kind: 'PILLAR', nodeIds: [n.id], msg: `${n.name}: 기둥(${o.id})과 간섭`, rect: o })
    }
  }
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j]
    if (only && a.id !== only && b.id !== only) continue
    const ra = footprint(a), rb = footprint(b)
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
  const tmp: WarehouseLayout = { ...layout, nodes, edges: deriveEdges(nodes) }
  return validateLayout(tmp, cand.id)
}

/** AGV/AMR 주행 가능 격자 (1m 셀): 설비·기둥·벽 제외, AGV 존 및 통로는 주행 가능 */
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
