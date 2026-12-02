import type { Obstacle, Wall } from './types'

export interface DxfResult { walls: Wall[]; pillars: Obstacle[]; doors: Wall[]; widthMeters: number; heightMeters: number; layers: Record<string, number>; unit: string }

/** ASCII DXF 파서: LINE / LWPOLYLINE / CIRCLE → 벽체·기둥·출입문 레이어 자동 분리, 실측(m) 좌표계로 변환 */
export const parseDxf = (text: string): DxfResult => {
  const lines = text.split(/\r?\n/)
  type Ent = { type: string; layer: string; d: [number, number][]; closed: boolean; r: number; raw: Record<string, number[]> }
  const ents: Ent[] = []
  let inEntities = false, cur: Ent | null = null
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10), val = lines[i + 1].trim()
    if (code === 0) {
      if (cur) ents.push(cur), (cur = null)
      if (val === 'SECTION') continue
      if (val === 'ENDSEC') { inEntities = false; continue }
      if (inEntities && ['LINE', 'LWPOLYLINE', 'CIRCLE'].includes(val)) cur = { type: val, layer: '0', d: [], closed: false, r: 0, raw: {} }
      continue
    }
    if (code === 2 && val === 'ENTITIES') { inEntities = true; continue }
    if (!cur) continue
    const f = parseFloat(val)
    if (code === 8) cur.layer = val
    else if (code === 70) cur.closed = (parseInt(val, 10) & 1) === 1
    else if (code === 40) cur.r = f
    else (cur.raw[code] ||= []).push(f)
  }
  if (cur) ents.push(cur)
  const lay = (l: string) => {
    const u = l.toUpperCase()
    if (/WALL|벽|A-WALL/.test(u)) return 'wall'
    if (/COL|PILLAR|기둥|STRU/.test(u)) return 'pillar'
    if (/DOOR|문|출입/.test(u)) return 'door'
    return 'other'
  }
  const segs: { kind: string; s: Wall }[] = []
  const pil: { x0: number; y0: number; x1: number; y1: number }[] = []
  const layers: Record<string, number> = {}
  for (const e of ents) {
    layers[e.layer] = (layers[e.layer] ?? 0) + 1
    const k = lay(e.layer)
    if (e.type === 'LINE') {
      const x1 = e.raw[10]?.[0], y1 = e.raw[20]?.[0], x2 = e.raw[11]?.[0], y2 = e.raw[21]?.[0]
      if ([x1, y1, x2, y2].every(v => v !== undefined)) segs.push({ kind: k, s: { x1, y1, x2, y2 } })
    } else if (e.type === 'LWPOLYLINE') {
      const xs = e.raw[10] ?? [], ys = e.raw[20] ?? []
      const pts = xs.map((x, i) => [x, ys[i]] as [number, number])
      if (k === 'pillar' && pts.length >= 3) { pil.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }); continue }
      for (let i = 0; i < pts.length - 1; i++) segs.push({ kind: k, s: { x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1] } })
      if (e.closed && pts.length > 2) segs.push({ kind: k, s: { x1: pts[pts.length - 1][0], y1: pts[pts.length - 1][1], x2: pts[0][0], y2: pts[0][1] } })
    } else if (e.type === 'CIRCLE' && k === 'pillar') {
      const cx = e.raw[10]?.[0] ?? 0, cy = e.raw[20]?.[0] ?? 0
      pil.push({ x0: cx - e.r, x1: cx + e.r, y0: cy - e.r, y1: cy + e.r })
    }
  }
  const xsAll = [...segs.flatMap(s => [s.s.x1, s.s.x2]), ...pil.flatMap(p => [p.x0, p.x1])]
  const ysAll = [...segs.flatMap(s => [s.s.y1, s.s.y2]), ...pil.flatMap(p => [p.y0, p.y1])]
  if (!xsAll.length) throw new Error('인식 가능한 LINE/LWPOLYLINE/CIRCLE 엔티티가 없습니다 (ASCII DXF 필요)')
  const minX = Math.min(...xsAll), maxX = Math.max(...xsAll), minY = Math.min(...ysAll), maxY = Math.max(...ysAll)
  const mm = maxX - minX > 500                   // 밀리미터 도면 자동 판별
  const k = mm ? 0.001 : 1
  const tx = (x: number) => +((x - minX) * k).toFixed(3), ty = (y: number) => +((maxY - y) * k).toFixed(3)   // DXF Y↑ → 화면 Y↓
  const conv = (s: Wall): Wall => ({ x1: tx(s.x1), y1: ty(s.y1), x2: tx(s.x2), y2: ty(s.y2) })
  return {
    walls: segs.filter(s => s.kind === 'wall' || s.kind === 'other').map(s => conv(s.s)),
    doors: segs.filter(s => s.kind === 'door').map(s => conv(s.s)),
    pillars: pil.map((p, i) => ({ id: `col_dxf_${i + 1}`, type: 'PILLAR' as const, x: tx(p.x0), y: ty(p.y1), w: +((p.x1 - p.x0) * k).toFixed(2), h: +((p.y1 - p.y0) * k).toFixed(2) })),
    widthMeters: Math.ceil((maxX - minX) * k), heightMeters: Math.ceil((maxY - minY) * k),
    layers, unit: mm ? 'mm→m 변환' : 'm',
  }
}
