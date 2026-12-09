import { listModels, loadErrors, registerModel, modelTemplate } from '../src/models/registry'
import { buildSampleLayout } from '../src/sample'
import { generateRacks, withRacks } from '../src/rackgen'
import { validateLayout, footprint } from '../src/geometry'
console.log('models', listModels().length, 'loadErrors', JSON.stringify(loadErrors))
console.log('bad model:', registerModel({ ...modelTemplate(), modelId: 'Bad ID', ports: [{ portId: 'a', direction: 'IN', offsetX: 2, offsetY: 1 }] }))
const l = buildSampleLayout()
for (const id of ['va.rack.selective', 'vc.rack.double-deep']) {
  const r = generateRacks(l, { x: 38, y: 26, w: 40, h: 22 }, id)
  const l2 = withRacks(l, r.nodes)
  console.log(id, 'rows', r.rows, 'nodes', r.nodes.length, 'bays', r.bays, 'positions', r.positions, 'skipped', r.skipped, 'issues', validateLayout(l2).map(i => i.msg))
  r.nodes.forEach(n => { const f = footprint(n); console.log('   ', n.id, n.rotation, f.x.toFixed(1), f.y.toFixed(1), f.w.toFixed(1), f.h.toFixed(1)) })
}
