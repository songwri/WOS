import type { DxfResult } from './dxf'
import { deriveEdges, findSnap, makeFromModel, resetIdSeq, validateLayout, type Issue } from './geometry'
import { genericId, getModel, listModels, resolveSpec } from './models/registry'
import { generateRacks } from './rackgen'
import type { EquipNode, EquipType, Rotation, WarehouseLayout } from './types'

export interface BlockRule { pattern: string; modelId: string }
export type MatchVia = 'RULE' | 'ALIAS' | 'ID' | 'KEYWORD'
export interface BlockMatch { modelId: string; via: MatchVia }

const glob = (pattern: string) => new RegExp('^' + pattern.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i')

/** 블록명/별칭 키워드 → 설비 클래스 (마지막 수단: 클래스 기본 모델) */
const KEYWORDS: [RegExp, EquipType][] = [
  [/KIVA|POD|GTP[-_]?AMR/i, 'GTP_AMR'], [/GTP|STATION/i, 'GTP_STATION'], [/SHUTTLE|ASRS|AS-RS/i, 'ASRS_SHUTTLE'],
  [/DAS|PUT[-_]?WALL/i, 'DAS_WALL'], [/DPS|PICK[-_]?TO[-_]?LIGHT/i, 'DPS_ZONE'], [/QPS/i, 'QPS_ZONE'],
  [/PALLETI[SZ]/i, 'PALLETIZER'], [/RACK/i, 'PALLET_RACK'], [/SORT/i, 'SORTER'], [/CONV/i, 'CONVEYOR'],
  [/PACK|BAGGER|ERECT/i, 'PACKING'], [/CHARG/i, 'CHARGER'], [/AMR|AGV/i, 'AGV_FLEET'], [/BENCH|WB[-_]|작업대/i, 'WORKBENCH'], [/MANUAL|수작업/i, 'MANUAL_ZONE'],
]

export const matchBlock = (name: string, rules: BlockRule[] = []): BlockMatch | null => {
  for (const r of rules) if (glob(r.pattern).test(name) && getModel(r.modelId)) return { modelId: r.modelId, via: 'RULE' }
  for (const m of listModels()) if (m.dxfAliases.some(a => glob(a).test(name))) return { modelId: m.modelId, via: 'ALIAS' }
  const asId = name.toLowerCase()
  if (getModel(asId)) return { modelId: asId, via: 'ID' }
  for (const [re, t] of KEYWORDS) if (re.test(name)) return { modelId: genericId(t), via: 'KEYWORD' }
  return null
}

/**
 * CAD 블록 원점(좌하단, Y↑)·반시계 회전각 → 화면 좌표계(Y↓) 노드 좌상단·회전(시계)
 * P는 이미 Y 반전된 삽입점
 */
export const insertToNode = (P: { x: number; y: number }, cadRotDeg: number, w: number, h: number) => {
  const th = (((Math.round(cadRotDeg / 90) * 90) % 360) + 360) % 360
  const rot = ((360 - th) % 360) as Rotation
  switch (th) {
    case 90: return { x: P.x - h, y: P.y - w, rot }
    case 180: return { x: P.x - w, y: P.y, rot }
    case 270: return { x: P.x, y: P.y, rot }
    default: return { x: P.x, y: P.y - h, rot }
  }
}
/** 역변환: 화면 좌표계 노드 → CAD 삽입점(화면좌표) + 반시계 회전각 (가상 DXF 생성용) */
export const nodeToInsert = (x: number, y: number, rot: Rotation, w: number, h: number) => {
  const th = (360 - rot) % 360
  switch (th) {
    case 90: return { x: x + h, y: y + w, th }
    case 180: return { x: x + w, y, th }
    case 270: return { x, y, th }
    default: return { x, y: y + h, th }
  }
}

export interface ImportOptions { rules?: BlockRule[]; rackModelId?: string; snapRadius?: number; keepNodes?: EquipNode[] }
export interface ImportReport {
  inserts: number; placed: number; eqRects: number; rackAreas: number; rackNodes: number; rackPositions: number
  unmatched: { name: string; count: number }[]; via: Record<MatchVia, number>
  snapFixed: number; edges: number; issues: Issue[]; unit: string; warnings: string[]
}

/** DXF 파싱 결과 → 레이아웃(설비 자동 배치 + 랙 자동 생성 + 포트 스냅 보정) */
export const dxfToLayout = (d: DxfResult, opt: ImportOptions = {}): { layout: WarehouseLayout; report: ImportReport } => {
  resetIdSeq()
  const nodes: EquipNode[] = [...(opt.keepNodes ?? [])]
  const via: Record<MatchVia, number> = { RULE: 0, ALIAS: 0, ID: 0, KEYWORD: 0 }
  const unmatched = new Map<string, number>()
  const warnings: string[] = []
  const names = new Map<string, number>()
  const nameFor = (base: string) => { const c = (names.get(base) ?? 0) + 1; names.set(base, c); return `${base} #${c}` }

  for (const ins of d.inserts) {
    const m = matchBlock(ins.name, opt.rules)
    if (!m) { unmatched.set(ins.name, (unmatched.get(ins.name) ?? 0) + 1); continue }
    const model = getModel(m.modelId)!
    const over: Record<string, number> = {}
    if (model.class === 'PALLET_RACK') { const b = /(\d+)\s*B/i.exec(ins.name); if (b) over.bays = +b[1] }
    const sp = resolveSpec(makeFromModel(m.modelId, 0, 0, 0, 'probe', undefined, [], over))
    if (Math.abs(ins.sx - 1) > 0.01 || Math.abs(ins.sy - 1) > 0.01) warnings.push(`${ins.name}: 블록 스케일(${ins.sx}×${ins.sy})은 무시하고 모델 실치수를 사용`)
    if (Math.abs(ins.rotation / 90 - Math.round(ins.rotation / 90)) > 0.01) warnings.push(`${ins.name}: 회전 ${ins.rotation}°를 90° 단위로 보정`)
    const p = insertToNode(ins, ins.rotation, sp.w, sp.h)
    nodes.push(makeFromModel(m.modelId, +p.x.toFixed(3), +p.y.toFixed(3), p.rot, undefined, nameFor(model.name), nodes, over))
    via[m.via]++
  }
  // EQ-<별칭> 레이어 사각형 → 모델 치수와 방향 맞춰 배치
  for (const r of d.eqRects) {
    const key = r.layer.replace(/^EQ[-_]/i, '')
    const m = matchBlock(key, opt.rules)
    if (!m) { unmatched.set(`[레이어] ${r.layer}`, (unmatched.get(`[레이어] ${r.layer}`) ?? 0) + 1); continue }
    const g = getModel(m.modelId)!.geometry
    const rot: Rotation = Math.abs(r.w - g.w) + Math.abs(r.h - g.h) <= Math.abs(r.w - g.h) + Math.abs(r.h - g.w) ? 0 : 90
    const fw = rot === 0 ? g.w : g.h, fh = rot === 0 ? g.h : g.w
    if (Math.abs(fw - r.w) > 0.3 || Math.abs(fh - r.h) > 0.3) warnings.push(`${r.layer}: 도면 사각형 ${r.w}×${r.h}m ≠ 모델 ${fw}×${fh}m (모델 치수 사용)`)
    nodes.push(makeFromModel(m.modelId, r.x, r.y, rot, undefined, nameFor(getModel(m.modelId)!.name), nodes))
    via[m.via]++
  }
  // 포트 스냅 보정 (CAD 좌표 오차 흡수)
  let snapFixed = 0
  const radius = opt.snapRadius ?? 0.6
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const sn = findSnap(n, nodes, deriveEdges(nodes.filter(o => o.id !== n.id)), radius)
    if (sn && Math.hypot(sn.dx, sn.dy) > 0.005) { nodes[i] = { ...n, x: +(n.x + sn.dx).toFixed(3), y: +(n.y + sn.dy).toFixed(3) }; snapFixed++ }
  }
  let layout: WarehouseLayout = {
    scaleMeterPerPixel: 0.05, widthMeters: Math.max(20, d.widthMeters), heightMeters: Math.max(20, d.heightMeters), minAisleMeters: 2.5,
    obstacles: d.pillars, walls: [...d.walls, ...d.doors], nodes, edges: [],
  }
  // RACK_AREA → 팔레트랙 자동 생성
  let rackNodes = 0, rackPositions = 0
  for (const [i, a] of d.rackAreas.entries()) {
    const r = generateRacks(layout, a, opt.rackModelId ?? 'va.rack.selective', { prefix: `rack${i + 1}` })
    layout = { ...layout, nodes: [...layout.nodes, ...r.nodes] }
    rackNodes += r.nodes.length; rackPositions += r.positions
  }
  layout.edges = deriveEdges(layout.nodes)
  const issues = validateLayout(layout)
  return {
    layout,
    report: {
      inserts: d.inserts.length, placed: via.RULE + via.ALIAS + via.ID + via.KEYWORD, eqRects: d.eqRects.length, rackAreas: d.rackAreas.length, rackNodes, rackPositions,
      unmatched: [...unmatched].map(([name, count]) => ({ name, count })), via, snapFixed, edges: layout.edges.length, issues, unit: d.unit, warnings,
    },
  }
}
