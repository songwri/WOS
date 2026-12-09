// 작업자 에이전트(카트 피킹 작업조) 검증
import { useWos } from '../src/store'
import { Engine } from '../src/engine'
import { validateLayout } from '../src/geometry'
const s = useWos.getState()
const L = s.layout
console.log('issues', validateLayout(L).map(i => i.msg))
const e = new Engine(L, s.orders, s.global, 7)
let t0 = Date.now()
e.runToEnd()
const r = e.report()
console.log('sim', (Date.now() - t0) + 'ms', 'end', (r.t / 3600).toFixed(2) + 'h', 'uph', r.avgUph.toFixed(0), 'late', r.kpi.late)
const c = r.rows.find(x => x.crew)!
console.log(c.name, 'done', c.done, JSON.stringify({ ...c.crew, share: Object.fromEntries(Object.entries(c.crew!.share).map(([k, v]) => [k, +(v * 100).toFixed(1)])) }))
// 작업자 위치 샘플
const e2 = new Engine(L, s.orders, s.global, 7)
for (let i = 0; i < 900; i++) e2.step(1)
const rt = [...e2.rt.values()].find(x => x.crew)!
import('../src/crew').then(({ crewPose }) => { for (const w of rt.crew!.workers) { const p = crewPose(w, e2.t, rt.crew!.home); console.log('w' + w.idx, p.state, p.x.toFixed(1), p.y.toFixed(1), 'segs', w.segs.length) } })
console.log('traffic', JSON.stringify(r.traffic))
for (const x of r.rows.filter(x => x.traffic)) console.log('  ', x.name, x.type, JSON.stringify(x.traffic), 'done', x.done, 'arr', x.arrived, 'proc', x.avgProcSec.toFixed(1))
