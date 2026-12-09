import { parseDxf } from '../src/dxf'
import { dxfToLayout } from '../src/dxfImport'
import { virtualDxfText, applyVirtualOverrides } from '../src/dxfSample'
import { Engine } from '../src/engine'
import { generateBatch } from '../src/orders'
import { DEFAULT_GLOBAL } from '../src/catalog'
import { registerModel, getModel } from '../src/models/registry'
import type { WarehouseLayout } from '../src/types'

const layout = applyVirtualOverrides(dxfToLayout(parseDxf(virtualDxfText()), { rackModelId: 'vc.rack.double-deep' }).layout)
const orders = generateBatch({ round: 1, count: 1500, urgentPct: 3, cutoffMin: 240 }, 0)
const run = (l: WarehouseLayout, label: string) => {
  const e = new Engine(structuredClone(l), orders, { ...DEFAULT_GLOBAL })
  e.runToEnd()
  const r = e.report()
  console.log(`[${label}] ${(e.t / 60).toFixed(0)}분 avgUPH ${r.avgUph.toFixed(0)} late ${r.kpi.late} done ${r.kpi.done}/${r.kpi.total} 자동/수작업 ${e.assigned.auto}/${e.assigned.manual}`)
  for (const x of r.rows.filter(x => x.done > 0 && ['DAS_WALL', 'DPS_ZONE', 'WORKBENCH', 'GTP_STATION', 'PALLET_RACK', 'GTP_AMR'].includes(x.type)).slice(0, 12))
    console.log('   ', x.name.padEnd(26), 'done', String(x.done).padStart(4), 'util', x.util.toFixed(2), 'avgQ', x.avgQ.toFixed(1), '공정', x.avgProcSec.toFixed(1) + 's', x.das ? `셀점유 ${(x.das.slotUtil * 100).toFixed(0)}% peak ${x.das.slotPeak}/${x.das.slots} batch ${x.das.batches} 우회 ${x.das.overflowRouted}` : '', x.dps ? `분할 ${x.dps.splits} 넘침 ${x.dps.toteOverflows} 방문존 ${x.dps.avgZones.toFixed(2)}` : '')
  return e
}
run(layout, '가상센터 기본')
// 좌식 vs 입식 모델 교체 (라인1 작업대)
const swap = (l: WarehouseLayout, id: string, modelId: string) => ({ ...l, nodes: l.nodes.map(n => (n.id === id ? { ...n, modelId } : n)) })
const wb = layout.nodes.find(n => n.modelId === 'va.workbench.standing')!
run(swap(layout, wb.id, 'va.workbench.seated'), `라인1 작업대 입식→좌식 (${wb.name})`)
// DAS 규칙 변형: VA DAS 48을 셀 부족 상황(12셀)에서 WAIT vs NEXT_WALL
const va = getModel('va.das.48')!
const small = (l: WarehouseLayout) => ({ ...l, nodes: l.nodes.map(n => (n.modelId.startsWith('va.das') || n.modelId.startsWith('tmp.das') ? { ...n, parameters: { ...n.parameters, slots: 12 } } : n)) })
registerModel({ ...va, modelId: 'tmp.das.wait', outputRule: { ...va.outputRule, overflow: 'WAIT' } })
const l1 = layout.nodes.find(n => n.modelId === 'va.das.48' && n.id.startsWith('eq'))
run(small(layout), 'VA DAS 12셀 · NEXT_WALL')
run(small({ ...layout, nodes: layout.nodes.map(n => (n.modelId === 'va.das.48' ? { ...n, modelId: 'tmp.das.wait' } : n)) }), 'VA DAS 12셀 · WAIT')
void l1
