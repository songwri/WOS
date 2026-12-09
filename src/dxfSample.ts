import { footprint, makeFromModel, resetIdSeq } from './geometry'
import { nodeToInsert } from './dxfImport'
import { getModel, resolveSpec } from './models/registry'
import { attach } from './sample'
import type { EquipNode, Rotation } from './types'

/**
 * 가상 물류센터 (96m × 64m, 모든 제조사·치수 가상) → ASCII DXF(mm, $INSUNITS=4)
 *  라인1: VC 토트 셔틀 → GTP(입식) → DAS 48(셀 고정·즉시 출고) → 입식 작업대 → 박스 벨트 → 포장
 *  라인2: VB Kiva형 AMR → GTP(좌식) → DAS 96(동적·일괄 출고) → 좌식 작업대 → 박스 벨트 → 팔레타이저
 *  라인3/4: VA DPS 4존(존 스킵·분할) / VC DPS 6존(전 존 통과) → 작업대 → 포장
 *  RACK_AREA: 팔레트랙 자동 생성 영역 / EQ-VA-DAS-48 레이어 사각형 / 매핑 안 되는 블록 CUSTOM_LIFT_01
 */
export const VIRTUAL_W = 96, VIRTUAL_H = 64

const BLOCK_OF: Record<string, string> = {
  'vc.shuttle.4way-tote': 'VC-SHUTTLE-4W', 'va.conveyor.roller-6m': 'VA-CONV-6M', 'va.conveyor.roller-3m': 'VA-CONV-3M',
  'vc.gtp-station.standing': 'VC-GTP-ST', 'va.das.48': 'VA-DAS-48', 'va.workbench.standing': 'VA-WB-ST', 'va.workbench.seated': 'VA-WB-SIT',
  'vb.conveyor.belt-6m': 'VB-CONV-6M', 'vb.gtp-amr.pod': 'VB-AMR-POD-ZONE', 'vb.gtp-station.seated': 'VB-GTP-ST', 'vb.das.96': 'VB-DAS-96',
  'va.dps.4zone': 'VA-DPS-4Z', 'vc.dps.6zone': 'VC-DPS-6Z', 'generic.packing': 'PACKING_LINE', 'generic.palletizer': 'PALLETIZER_ROBOT', 'generic.sorter': 'SORTER_LOOP_A',
}

export const buildVirtualCenter = () => {
  resetIdSeq()
  const N: EquipNode[] = []
  const put = (modelId: string, x: number, y: number, id: string, rot: Rotation = 0) => { const n = makeFromModel(modelId, x, y, rot, id, undefined, N); N.push(n); return n }
  // 라인1
  const sh = put('vc.shuttle.4way-tote', 4, 6, 'L1_shuttle')
  const c1 = attach(N, 'L1_conv1', 'va.conveyor.roller-6m', sh, 'p_out_1', 'p_in_1')
  const g1 = attach(N, 'L1_gtp', 'vc.gtp-station.standing', c1, 'p_out_1', 'p_in_1')
  const c2 = attach(N, 'L1_conv2', 'va.conveyor.roller-3m', g1, 'p_out_1', 'p_in_1')
  const d1 = attach(N, 'L1_das', 'va.das.48', c2, 'p_out_1', 'p_in_1')
  const c3 = attach(N, 'L1_conv3', 'va.conveyor.roller-3m', d1, 'p_out_1', 'p_in_1')
  const w1 = attach(N, 'L1_wb', 'va.workbench.standing', c3, 'p_out_1', 'p_in_1', 0, undefined, { workers: 4 })
  const b1 = attach(N, 'L1_belt', 'vb.conveyor.belt-6m', w1, 'p_out_1', 'p_in_1')
  attach(N, 'L1_pack', 'generic.packing', b1, 'p_out_1', 'p_in_1')
  // 라인2
  const amr = put('vb.gtp-amr.pod', 4, 20, 'L2_amr')
  const g2 = attach(N, 'L2_gtp', 'vb.gtp-station.seated', amr, 'p_out_1', 'p_in_1', 0, undefined, { workers: 3 })
  const c4 = attach(N, 'L2_conv1', 'va.conveyor.roller-6m', g2, 'p_out_1', 'p_in_1')
  const d2 = attach(N, 'L2_das', 'vb.das.96', c4, 'p_out_1', 'p_in_1')
  const c5 = attach(N, 'L2_conv2', 'va.conveyor.roller-3m', d2, 'p_out_1', 'p_in_1')
  const w2 = attach(N, 'L2_wb', 'va.workbench.seated', c5, 'p_out_1', 'p_in_1', 0, undefined, { workers: 5 })
  const b2 = attach(N, 'L2_belt', 'vb.conveyor.belt-6m', w2, 'p_out_1', 'p_in_1')
  attach(N, 'L2_pallet', 'generic.palletizer', b2, 'p_out_1', 'p_in_1')
  // 라인3 / 라인4 (DPS)
  const dps1 = put('va.dps.4zone', 4, 42, 'L3_dps')
  const c6 = attach(N, 'L3_conv', 'va.conveyor.roller-6m', dps1, 'p_out_1', 'p_in_1')
  const w3 = attach(N, 'L3_wb', 'va.workbench.standing', c6, 'p_out_1', 'p_in_1', 0, undefined, { workers: 2 })
  const b3 = attach(N, 'L3_belt', 'vb.conveyor.belt-6m', w3, 'p_out_1', 'p_in_1')
  attach(N, 'L3_pack', 'generic.packing', b3, 'p_out_1', 'p_in_1')
  const dps2 = put('vc.dps.6zone', 4, 50, 'L4_dps')
  const c7 = attach(N, 'L4_conv', 'va.conveyor.roller-6m', dps2, 'p_out_1', 'p_in_1')
  const w4 = attach(N, 'L4_wb', 'va.workbench.seated', c7, 'p_out_1', 'p_in_1', 0, undefined, { workers: 2 })
  const b4 = attach(N, 'L4_belt', 'vb.conveyor.belt-6m', w4, 'p_out_1', 'p_in_1')
  attach(N, 'L4_pack', 'generic.packing', b4, 'p_out_1', 'p_in_1')
  // 독립 설비(키워드 매핑 검증용)
  const sorter = put('generic.sorter', 66, 14, 'X_sorter')
  const columns: { x: number; y: number }[] = []
  for (const x of [12, 36, 60, 84]) for (const y of [18, 38, 58]) columns.push({ x: x - 0.6, y: y - 0.6 })
  return {
    nodes: N.filter(n => n !== sorter).concat(sorter),
    columns, rackArea: { x: 50, y: 36, w: 42, h: 26 },
    eqRect: { layer: 'EQ-VA-DAS-48', modelId: 'va.das.48', x: 66, y: 6 },
    unknown: { name: 'CUSTOM_LIFT_01', x: 88, y: 6, w: 3, h: 3 },
    doors: [{ x1: 20, y1: VIRTUAL_H, x2: 26, y2: VIRTUAL_H }, { x1: 70, y1: VIRTUAL_H, x2: 76, y2: VIRTUAL_H }],
  }
}

// ───────── DXF 작성기 (mm)
class Dxf {
  out: string[] = []
  g(code: number, v: string | number) { this.out.push(String(code), typeof v === 'number' ? (Math.round(v * 1000) / 1000).toString() : v) }
}
const MM = 1000
const cad = (x: number, y: number) => ({ X: x * MM, Y: (VIRTUAL_H - y) * MM })   // 화면(m, Y↓) → CAD(mm, Y↑)

export const virtualDxfText = (): string => {
  const v = buildVirtualCenter()
  const d = new Dxf()
  const poly = (layer: string, pts: [number, number][], closed = true) => {
    d.g(0, 'LWPOLYLINE'); d.g(8, layer); d.g(90, pts.length); d.g(70, closed ? 1 : 0)
    for (const [x, y] of pts) { const c = cad(x, y); d.g(10, c.X); d.g(20, c.Y) }
  }
  const rect = (layer: string, x: number, y: number, w: number, h: number) => poly(layer, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    const a = cad(x1, y1), b = cad(x2, y2)
    d.g(0, 'LINE'); d.g(8, layer); d.g(10, a.X); d.g(20, a.Y); d.g(30, 0); d.g(11, b.X); d.g(21, b.Y); d.g(31, 0)
  }
  // HEADER
  d.g(0, 'SECTION'); d.g(2, 'HEADER')
  d.g(9, '$ACADVER'); d.g(1, 'AC1015'); d.g(9, '$INSUNITS'); d.g(70, 4)
  d.g(9, '$EXTMIN'); d.g(10, 0); d.g(20, 0); d.g(30, 0); d.g(9, '$EXTMAX'); d.g(10, VIRTUAL_W * MM); d.g(20, VIRTUAL_H * MM); d.g(30, 0)
  d.g(0, 'ENDSEC')
  // TABLES (레이어)
  const layers = ['A-WALL', 'A-DOOR', 'S-COLUMN', 'EQUIP', 'RACK_AREA', v.eqRect.layer]
  d.g(0, 'SECTION'); d.g(2, 'TABLES'); d.g(0, 'TABLE'); d.g(2, 'LAYER'); d.g(70, layers.length)
  layers.forEach((l, i) => { d.g(0, 'LAYER'); d.g(2, l); d.g(70, 0); d.g(62, i + 1); d.g(6, 'CONTINUOUS') })
  d.g(0, 'ENDTAB'); d.g(0, 'ENDSEC')
  // BLOCKS (모델 외곽 사각형, 원점 = 좌하단)
  const blockDefs = new Map<string, { w: number; h: number }>()
  for (const n of v.nodes) { const s = resolveSpec(n); blockDefs.set(BLOCK_OF[n.modelId], { w: s.w, h: s.h }) }
  blockDefs.set(v.unknown.name, { w: v.unknown.w, h: v.unknown.h })
  d.g(0, 'SECTION'); d.g(2, 'BLOCKS')
  for (const [name, s] of blockDefs) {
    d.g(0, 'BLOCK'); d.g(8, '0'); d.g(2, name); d.g(70, 0); d.g(10, 0); d.g(20, 0); d.g(30, 0); d.g(3, name)
    d.g(0, 'LWPOLYLINE'); d.g(8, '0'); d.g(90, 4); d.g(70, 1)
    for (const [x, y] of [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]]) { d.g(10, x * MM); d.g(20, y * MM) }
    d.g(0, 'ENDBLK'); d.g(8, '0')
  }
  d.g(0, 'ENDSEC')
  // ENTITIES
  d.g(0, 'SECTION'); d.g(2, 'ENTITIES')
  line('A-WALL', 0, 0, VIRTUAL_W, 0); line('A-WALL', VIRTUAL_W, 0, VIRTUAL_W, VIRTUAL_H)
  line('A-WALL', VIRTUAL_W, VIRTUAL_H, 76, VIRTUAL_H); line('A-WALL', 70, VIRTUAL_H, 26, VIRTUAL_H); line('A-WALL', 20, VIRTUAL_H, 0, VIRTUAL_H)
  line('A-WALL', 0, VIRTUAL_H, 0, 0)
  v.doors.forEach(dr => line('A-DOOR', dr.x1, dr.y1, dr.x2, dr.y2))
  v.columns.forEach(c => rect('S-COLUMN', c.x, c.y, 1.2, 1.2))
  for (const n of v.nodes) {
    const s = resolveSpec(n)
    const ip = nodeToInsert(n.x, n.y, n.rotation, s.w, s.h)
    const c = cad(ip.x, ip.y)
    d.g(0, 'INSERT'); d.g(8, 'EQUIP'); d.g(2, BLOCK_OF[n.modelId]); d.g(10, c.X); d.g(20, c.Y); d.g(30, 0); if (ip.th) d.g(50, ip.th)
  }
  { const u = v.unknown, c = cad(u.x, u.y + u.h); d.g(0, 'INSERT'); d.g(8, 'EQUIP'); d.g(2, u.name); d.g(10, c.X); d.g(20, c.Y); d.g(30, 0) }
  { const g = getModel(v.eqRect.modelId)!.geometry; rect(v.eqRect.layer, v.eqRect.x, v.eqRect.y, g.w, g.h) }
  rect('RACK_AREA', v.rackArea.x, v.rackArea.y, v.rackArea.w, v.rackArea.h)
  d.g(0, 'ENDSEC'); d.g(0, 'EOF')
  return d.out.join('\n')
}

/** DXF에는 위치만 담기므로, 가상센터의 인스턴스 파라미터(인원 등)는 별도 오버라이드로 적용 */
export const virtualOverrides = (): Record<string, Record<string, number | string | boolean>> => {
  const v = buildVirtualCenter(), out: Record<string, Record<string, number | string | boolean>> = {}
  for (const n of v.nodes) { const base = { ...getModel(n.modelId)!.params }; const diff = Object.fromEntries(Object.entries(n.parameters).filter(([k, val]) => k in base && base[k] !== val)); if (Object.keys(diff).length) out[n.id] = diff }
  return out
}

export const expectedPositions = () => buildVirtualCenter().nodes.map(n => ({ block: BLOCK_OF[n.modelId], modelId: n.modelId, ...footprint(n), rot: n.rotation }))

/** 가상 DXF를 가져온 레이아웃에 가상센터의 인스턴스 오버라이드(인원 등)를 위치·모델로 매칭해 적용 */
export const applyVirtualOverrides = <L extends { nodes: EquipNode[] }>(layout: L): L => {
  const v = buildVirtualCenter(), ov = virtualOverrides()
  // 랙 구역 카트 피킹 작업조: 작업자가 통로를 걸어 다니며 피킹 후 카트를 끌고 포장대로 인계
  const crew = layout.nodes.some(n => n.type === 'PICK_CREW') ? [] : [makeFromModel('generic.pick-crew', 44, 56.5, 0, 'crew_01', '카트 피킹 작업조 A', layout.nodes, { workers: 6 })]
  return {
    ...layout,
    nodes: [...layout.nodes, ...crew].map(n => {
      const src = v.nodes.find(s => s.modelId === n.modelId && Math.abs(s.x - n.x) < 0.05 && Math.abs(s.y - n.y) < 0.05)
      return src && ov[src.id] ? { ...n, parameters: { ...n.parameters, ...ov[src.id] } } : n
    }),
  }
}
