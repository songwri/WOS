import { parseDxf } from '../src/dxf'
import { dxfToLayout } from '../src/dxfImport'
import { virtualDxfText, expectedPositions, buildVirtualCenter } from '../src/dxfSample'
import { footprint, validateLayout, deriveEdges } from '../src/geometry'
const v = buildVirtualCenter()
console.log('설계 레이아웃 검증:', validateLayout({ scaleMeterPerPixel: .05, widthMeters: 96, heightMeters: 64, minAisleMeters: 2.5, obstacles: v.columns.map((c, i) => ({ id: 'c' + i, type: 'PILLAR' as const, ...c, w: 1.2, h: 1.2 })), walls: [], nodes: v.nodes, edges: deriveEdges(v.nodes) }).map(i => i.msg))
const text = virtualDxfText()
console.log('DXF bytes', text.length)
const d = parseDxf(text)
console.log('parse:', d.unit, d.widthMeters, 'x', d.heightMeters, 'walls', d.walls.length, 'doors', d.doors.length, 'pillars', d.pillars.length, 'inserts', d.inserts.length, 'eqRects', d.eqRects.length, 'rackAreas', d.rackAreas.length, 'blocks', d.blockNames.length)
const { layout, report } = dxfToLayout(d, { rackModelId: 'vc.rack.double-deep' })
console.log('report:', JSON.stringify({ ...report, issues: report.issues.map(i => i.msg) }, null, 0))
// 라운드트립 위치 비교
const exp = expectedPositions()
let maxErr = 0, miss = 0
for (const e of exp) {
  const n = layout.nodes.find(n => n.modelId === e.modelId && Math.abs(footprint(n).x - e.x) < 0.05 && Math.abs(footprint(n).y - e.y) < 0.05 && footprint(n).w === e.w)
  if (!n) { miss++; console.log('  MISS', e) } else maxErr = Math.max(maxErr, Math.abs(footprint(n).x - e.x), Math.abs(footprint(n).y - e.y))
}
console.log('라운드트립: expected', exp.length, 'miss', miss, 'maxErr', maxErr.toFixed(4))
