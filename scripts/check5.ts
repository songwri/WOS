// 설득 기능 검증: 반복 실행 · 보정 · 소요 산정 · 시나리오 비교 · 무작위 고장
import { useWos } from '../src/store'
import { calibrate, laborDay, runReps, runScenario, seedsOf, sizeSweep, sizingValues, DEFAULT_ROI } from '../src/runner'
const s = useWos.getState()
const L = s.layout, O = s.orders, G = s.global
const T = Date.now(); const el = () => `${((Date.now() - T) / 1000).toFixed(1)}s`
;(async () => {
  const base = await runReps({ layout: L, orders: O, global: G, seeds: seedsOf(3) })
  console.log('base', el(), 'finish', (base!.sum.finish.mean / 3600).toFixed(2) + 'h', 'uph', base!.sum.uph.mean.toFixed(0), 'workers', base!.first.kpi.workers)
  const slow = await runReps({ layout: L, orders: O, global: { ...G, laborEffPct: 60 }, seeds: [11] })
  console.log('eff60', el(), 'finish', (slow!.sum.finish.mean / 3600).toFixed(2) + 'h', 'late', slow!.sum.late.mean)
  const flt = await runReps({ layout: L, orders: O, global: { ...G, mtbfH: 4, mttrMin: 20 }, seeds: seedsOf(3) })
  console.log('mtbf4', el(), 'finish', (flt!.sum.finish.mean / 3600).toFixed(2) + 'h ±', (flt!.sum.finish.ci / 60).toFixed(1) + 'm', 'stops', flt!.first.stops)
  const cal = await calibrate({ layout: L, orders: O, global: G, targetUph: 300 })
  console.log('calib', el(), JSON.stringify({ ...cal, trace: cal!.trace.map(t => `${t.eff.toFixed(0)}:${t.uph.toFixed(0)}`) }))
  const node = L.nodes.find(n => n.type === 'PACKING')!
  const vals = sizingValues(node.parameters.lanes as number)
  const sz = await sizeSweep({ layout: L, orders: O, global: G, nodeId: node.id, key: 'lanes', values: vals, seeds: [11] })
  console.log('sizing', el(), node.name, JSON.stringify(sz!.rows.map(r => [r.v, (r.finish / 3600).toFixed(2), r.onTime.toFixed(1), Math.round(r.overtime / 60), (r.util * 100).toFixed(0)])), 'pick', sz!.pick)
  const asis = { id: 'a', name: '현행', role: 'ASIS' as const, layout: L, global: { ...G, laborEffPct: 80 }, capexEok: 0, savedAt: 0 }
  const tobe = { id: 'b', name: '개선', role: 'TOBE' as const, layout: L, global: G, capexEok: 3, savedAt: 0 }
  const ra = await runScenario(asis, O, [11]), rb = await runScenario(tobe, O, [11])
  const la = laborDay(ra!.workers, asis.global, ra!.sum.overtime.mean, DEFAULT_ROI), lb = laborDay(rb!.workers, tobe.global, rb!.sum.overtime.mean, DEFAULT_ROI)
  console.log('compare', el(), 'asis', (ra!.sum.finish.mean / 3600).toFixed(2), Math.round(la.cost), 'tobe', (rb!.sum.finish.mean / 3600).toFixed(2), Math.round(lb.cost), 'save/yr', Math.round((la.cost - lb.cost) * 300))
})()
