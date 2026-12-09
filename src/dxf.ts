import type { Obstacle, Wall } from './types'

export interface DxfInsert { name: string; layer: string; x: number; y: number; rotation: number; sx: number; sy: number }
export interface DxfRect { layer: string; x: number; y: number; w: number; h: number }
export interface DxfResult {
  walls: Wall[]; pillars: Obstacle[]; doors: Wall[]
  inserts: DxfInsert[]          // 블록 삽입점(화면 좌표계, m) + CAD 반시계 회전각
  eqRects: DxfRect[]            // EQ-<별칭> 레이어 닫힌 폴리라인
  rackAreas: DxfRect[]          // RACK_AREA 레이어 닫힌 폴리라인
  blockNames: string[]
  widthMeters: number; heightMeters: number
  layers: Record<string, number>; unit: string
}

const UNIT: Record<number, [number, string]> = { 1: [0.0254, 'inch'], 2: [0.3048, 'feet'], 4: [0.001, 'mm'], 5: [0.01, 'cm'], 6: [1, 'm'] }
const layerKind = (l: string) => {
  const u = l.toUpperCase()
  if (/^EQ[-_]/.test(u)) return 'eq'
  if (/RACK[-_]?AREA/.test(u)) return 'rackArea'
  if (/WALL|벽/.test(u)) return 'wall'
  if (/COL|PILLAR|기둥|STRU/.test(u)) return 'pillar'
  if (/DOOR|문|출입/.test(u)) return 'door'
  if (/EQUIP|BLOCK|TEXT|DIM|ANNO/.test(u)) return 'ignore'
  return 'other'
}

/**
 * ASCII DXF 파서
 *  - HEADER $INSUNITS 로 단위 판별(없으면 크기로 추정), Y축 반전(CAD Y↑ → 화면 Y↓), 원점 정규화
 *  - LINE/LWPOLYLINE/CIRCLE: 벽·기둥·문 레이어 분리 / INSERT: 설비 블록 / EQ-*, RACK_AREA 레이어: 설비 영역·랙 영역
 */
export const parseDxf = (text: string): DxfResult => {
  const lines = text.split(/\r?\n/)
  type Ent = { type: string; layer: string; closed: boolean; r: number; name: string; raw: Record<number, number[]> }
  const ents: Ent[] = []
  const blockNames: string[] = []
  let section = '', cur: Ent | null = null, insUnits: number | null = null, pendingVar = ''
  let inBlockHeader = false
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10), val = lines[i + 1].trim()
    if (Number.isNaN(code)) continue
    if (code === 0) {
      if (cur) { ents.push(cur); cur = null }
      inBlockHeader = false
      if (val === 'SECTION') { section = '?'; continue }
      if (val === 'ENDSEC') { section = ''; continue }
      if (section === 'BLOCKS' && val === 'BLOCK') inBlockHeader = true
      if (section === 'ENTITIES' && ['LINE', 'LWPOLYLINE', 'CIRCLE', 'INSERT'].includes(val)) cur = { type: val, layer: '0', closed: false, r: 0, name: '', raw: {} }
      continue
    }
    if (section === '?' && code === 2) { section = val; continue }
    if (section === 'HEADER') {
      if (code === 9) pendingVar = val
      else if (pendingVar === '$INSUNITS' && code === 70) insUnits = parseInt(val, 10)
      continue
    }
    if (inBlockHeader && code === 2) { blockNames.push(val); continue }
    if (!cur) continue
    const f = parseFloat(val)
    if (code === 8) cur.layer = val
    else if (code === 2) cur.name = val
    else if (code === 70) cur.closed = (parseInt(val, 10) & 1) === 1
    else if (code === 40) cur.r = f
    else (cur.raw[code] ||= []).push(f)
  }
  if (cur) ents.push(cur)

  const layers: Record<string, number> = {}
  const segs: { kind: string; s: Wall }[] = []
  const boxes: { kind: string; layer: string; x0: number; y0: number; x1: number; y1: number }[] = []
  const ins: DxfInsert[] = []
  for (const e of ents) {
    layers[e.layer] = (layers[e.layer] ?? 0) + 1
    const k = layerKind(e.layer)
    if (e.type === 'INSERT') {
      ins.push({ name: e.name, layer: e.layer, x: e.raw[10]?.[0] ?? 0, y: e.raw[20]?.[0] ?? 0, rotation: e.raw[50]?.[0] ?? 0, sx: e.raw[41]?.[0] ?? 1, sy: e.raw[42]?.[0] ?? 1 })
    } else if (e.type === 'LINE') {
      const x1 = e.raw[10]?.[0], y1 = e.raw[20]?.[0], x2 = e.raw[11]?.[0], y2 = e.raw[21]?.[0]
      if ([x1, y1, x2, y2].every(v => v !== undefined) && k !== 'ignore') segs.push({ kind: k, s: { x1, y1, x2, y2 } })
    } else if (e.type === 'LWPOLYLINE') {
      const xs = e.raw[10] ?? [], ys = e.raw[20] ?? []
      const pts = xs.map((x, i) => [x, ys[i]] as [number, number])
      if ((k === 'pillar' || k === 'eq' || k === 'rackArea') && pts.length >= 3) {
        boxes.push({ kind: k, layer: e.layer, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }); continue
      }
      if (k === 'ignore') continue
      for (let i = 0; i < pts.length - 1; i++) segs.push({ kind: k, s: { x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1] } })
      if (e.closed && pts.length > 2) segs.push({ kind: k, s: { x1: pts[pts.length - 1][0], y1: pts[pts.length - 1][1], x2: pts[0][0], y2: pts[0][1] } })
    } else if (e.type === 'CIRCLE' && k === 'pillar') {
      const cx = e.raw[10]?.[0] ?? 0, cy = e.raw[20]?.[0] ?? 0
      boxes.push({ kind: 'pillar', layer: e.layer, x0: cx - e.r, x1: cx + e.r, y0: cy - e.r, y1: cy + e.r })
    }
  }
  const xsAll = [...segs.flatMap(s => [s.s.x1, s.s.x2]), ...boxes.flatMap(p => [p.x0, p.x1]), ...ins.map(i => i.x)]
  const ysAll = [...segs.flatMap(s => [s.s.y1, s.s.y2]), ...boxes.flatMap(p => [p.y0, p.y1]), ...ins.map(i => i.y)]
  if (!xsAll.length) throw new Error('인식 가능한 엔티티가 없습니다 (ASCII DXF의 LINE·LWPOLYLINE·CIRCLE·INSERT 필요)')
  const minX = Math.min(...xsAll), maxX = Math.max(...xsAll), minY = Math.min(...ysAll), maxY = Math.max(...ysAll)
  let k: number, unit: string
  if (insUnits !== null && UNIT[insUnits]) [k, unit] = UNIT[insUnits]
  else if (maxX - minX > 500) { k = 0.001; unit = 'mm(추정)' } else { k = 1; unit = 'm(추정)' }
  const tx = (x: number) => +((x - minX) * k).toFixed(4), ty = (y: number) => +((maxY - y) * k).toFixed(4)
  const conv = (s: Wall): Wall => ({ x1: tx(s.x1), y1: ty(s.y1), x2: tx(s.x2), y2: ty(s.y2) })
  const rect = (b: (typeof boxes)[number]): DxfRect => ({ layer: b.layer, x: tx(b.x0), y: ty(b.y1), w: +((b.x1 - b.x0) * k).toFixed(4), h: +((b.y1 - b.y0) * k).toFixed(4) })
  return {
    walls: segs.filter(s => s.kind === 'wall' || s.kind === 'other').map(s => conv(s.s)),
    doors: segs.filter(s => s.kind === 'door').map(s => conv(s.s)),
    pillars: boxes.filter(b => b.kind === 'pillar').map((p, i) => ({ id: `col_dxf_${i + 1}`, type: 'PILLAR' as const, ...rect(p) })).map(({ layer: _l, ...o }) => o),
    inserts: ins.map(i => ({ ...i, x: tx(i.x), y: ty(i.y), sx: i.sx, sy: i.sy })),
    eqRects: boxes.filter(b => b.kind === 'eq').map(rect),
    rackAreas: boxes.filter(b => b.kind === 'rackArea').map(rect),
    blockNames,
    widthMeters: Math.ceil((maxX - minX) * k), heightMeters: Math.ceil((maxY - minY) * k),
    layers, unit: insUnits !== null && UNIT[insUnits] ? `${unit} ($INSUNITS=${insUnits})` : unit,
  }
}
