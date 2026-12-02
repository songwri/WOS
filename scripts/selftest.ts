import { Engine } from '../src/engine'
import { buildSampleLayout } from '../src/sample'
import { generateBatch } from '../src/orders'
import { DEFAULT_GLOBAL } from '../src/catalog'

const layout = buildSampleLayout()
const orders = generateBatch({ round: 1, count: 1500, urgentPct: 3, cutoffMin: 180 }, 0)
const run = (mut?: (l: typeof layout) => void, label = 'base') => {
  const l = structuredClone(layout); mut?.(l)
  const e = new Engine(l, orders, { ...DEFAULT_GLOBAL })
  const t0 = Date.now()
  e.runToEnd()
  const r = e.report()
  console.log(`[${label}] finished=${e.finishedAt} (${(e.t/60).toFixed(0)}min) avgUPH=${r.avgUph.toFixed(0)} late=${r.kpi.late} exc=${r.kpi.exceptions} done=${r.kpi.done}/${r.kpi.total} wall=${Date.now()-t0}ms`)
  r.ranked.slice(0, 4).forEach(x => console.log('   ', x.name.padEnd(18), 'util', x.util.toFixed(2), 'avgQ', x.avgQ.toFixed(1), 'blk', x.blockedSec))
  return e
}
run()
run(l => { l.nodes.find(n => n.id === 'eq_asrs_01')!.parameters.assignedWorkers = 8 }, 'asrs workers 8')
run(l => { l.nodes.find(n => n.id === 'eq_agv_fleet_01')!.parameters.robotCount = 3 }, 'agv 3 robots')
// 고장 우회 테스트
{
  const l = structuredClone(layout)
  const e = new Engine(l, orders, { ...DEFAULT_GLOBAL })
  for (let i = 0; i < 900; i++) e.step(1)
  e.injectFault('eq_gtp_01')
  for (let i = 0; i < 600; i++) e.step(1)
  console.log('fault: gtp_01 queue', e.rt.get('eq_gtp_01')!.queue.length, 'qps queue', e.rt.get('eq_qps_01')!.queue.length, 'manual', e.rt.get('eq_manual_01')!.queue.length, 'done', e.doneCount, 'alarms', e.alarms.length)
  e.runToEnd(); console.log('  finished with fault, min', (e.t/60).toFixed(0), 'done', e.doneCount, '/', e.tasks.length)
}

// ── 배치/스냅 검증
import { findSnap, isBlocked, makeNode, deriveEdges, portWorld } from '../src/geometry'
{
  const l = structuredClone(layout)
  const conv = makeNode('CONVEYOR', 19.5, 24, 0, 'x1')
  console.log('기둥 간섭 차단:', isBlocked(l, conv).map(i => i.kind))
  const c2 = makeNode('CONVEYOR', 60.5, 33.2, 0, 'x2')
  const pk = l.nodes.find(n => n.id === 'eq_packing_04')!
  const op = portWorld(pk, pk.ports.find(p => p.direction === 'OUT')!)
  c2.x = op.x + 0.9; c2.y = op.y - 0.6 + 0.4
  const sn = findSnap(c2, l.nodes, l.edges)
  console.log('스냅:', sn && { to: sn.toNode, port: sn.toPort, dx: +sn.dx.toFixed(2), dy: +sn.dy.toFixed(2) })
  const c3 = { ...c2, x: c2.x + sn!.dx, y: c2.y + sn!.dy }
  l.nodes.push(c3); console.log('엣지 자동 생성:', deriveEdges(l.nodes).some(e => e.fromNode === 'eq_packing_04' && e.toNode === 'x2'))
  const agv = l.nodes.find(n => n.id === 'eq_agv_fleet_01')!
  const near = makeNode('QPS_ZONE', agv.x, agv.y + 6 + 1.2, 0, 'x3')
  console.log('AMR 통로 1.2m 차단:', isBlocked(layout, near).map(i => i.kind))
}
