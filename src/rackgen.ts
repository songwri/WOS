import { deriveEdges, footprint, makeFromModel, overlapArea, type Rect } from './geometry'
import { getModel, rackGeometry } from './models/registry'
import type { EquipNode, Rotation, WarehouseLayout } from './types'

export interface RackGenOptions { aisleM?: number; levels?: number; minBays?: number; prefix?: string }
export interface RackGenResult { nodes: EquipNode[]; rows: number; bays: number; positions: number; skipped: number }

/**
 * 파라메트릭 팔레트랙 생성기
 *  - 영역 안을 가로(x) 방향 랙 열로 채움. 복열 모델은 열마다 양면 통로, 단열 모델은 등을 맞댄 2열 1조로 배치
 *  - 기둥·기존 설비와 (통로 포함) 겹치는 구간은 열을 분할해 회피
 */
export const generateRacks = (layout: WarehouseLayout, area: Rect, modelId: string, opt: RackGenOptions = {}): RackGenResult => {
  const m = getModel(modelId)
  if (!m || m.class !== 'PALLET_RACK') throw new Error('팔레트랙 모델을 선택하세요')
  const base: Record<string, number | string | boolean> = { ...m.params, ...(opt.aisleM ? { aisleM: opt.aisleM } : {}), ...(opt.levels ? { levels: opt.levels } : {}) }
  const aisle = base.aisleM as number, bayW = base.bayWidthM as number
  const b2b = !!base.backToBack
  const one = rackGeometry({ ...base, bays: 1 })            // 1베이 기준 깊이
  const minBays = opt.minBays ?? 2
  // 열 밴드 정의: [rackY, rot, 통로 포함 점유 밴드]
  type Band = { y: number; rot: Rotation; occ: [number, number] }
  const bands: Band[] = []
  let y = area.y + aisle
  if (b2b) {
    while (y + one.h + aisle <= area.y + area.h + 1e-6) { bands.push({ y, rot: 0, occ: [y - aisle, y + one.h + aisle] }); y += one.h + aisle }
  } else {
    while (y + one.h * 2 + aisle <= area.y + area.h + 1e-6) {
      bands.push({ y, rot: 180, occ: [y - aisle, y + one.h] })                       // 위쪽을 향한 열
      bands.push({ y: y + one.h, rot: 0, occ: [y + one.h, y + one.h * 2 + aisle] })  // 아래쪽을 향한 열(등 맞댐)
      y += one.h * 2 + aisle
    }
  }
  if (!bands.length) {
    const need = b2b ? aisle * 2 + one.h : aisle * 2 + one.h * 2
    throw new Error(`영역 높이 ${area.h}m < 최소 ${need.toFixed(1)}m (통로 ${aisle}m 포함 1조)`)
  }
  const obstacles: Rect[] = [...layout.obstacles, ...layout.nodes.map(footprint)]
  const nodes: EquipNode[] = []
  let skipped = 0, totalBays = 0
  const all = [...layout.nodes]
  bands.forEach((b, ri) => {
    // 밴드와 겹치는 장애물의 x 구간 → 자유 구간 계산
    const blocks = obstacles
      .filter(o => overlapArea({ x: area.x, y: b.occ[0], w: area.w, h: b.occ[1] - b.occ[0] }, o) > 0)
      .map(o => [o.x - 0.2, o.x + o.w + 0.2] as [number, number]).sort((a, c) => a[0] - c[0])
    const free: [number, number][] = []
    let cur = area.x
    for (const [s, e] of blocks) { if (s > cur) free.push([cur, s]); cur = Math.max(cur, e) }
    if (cur < area.x + area.w) free.push([cur, area.x + area.w])
    free.forEach(([s, e], si) => {
      const bays = Math.floor((e - s + 1e-6) / bayW)
      if (bays < minBays) { if (e - s > 0.5) skipped++; return }
      const id = `${opt.prefix ?? 'rack'}_${String(ri + 1).padStart(2, '0')}_${si + 1}`
      const n = makeFromModel(modelId, +s.toFixed(3), +b.y.toFixed(3), b.rot, id, `${m.name.split(' (')[0]} R${ri + 1}-${si + 1}`, all, { ...base, bays })
      nodes.push(n); all.push(n); totalBays += bays
    })
  })
  const levels = Math.round(base.levels as number)
  return { nodes, rows: bands.length, bays: totalBays, positions: totalBays * levels * 2 * (b2b ? 2 : 1), skipped }
}

export const withRacks = (layout: WarehouseLayout, add: EquipNode[]): WarehouseLayout => {
  const nodes = [...layout.nodes, ...add]
  return { ...layout, nodes, edges: deriveEdges(nodes) }
}
