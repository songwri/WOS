import { buildSampleLayout } from '../src/sample'
import { validateLayout, footprint } from '../src/geometry'
const l = buildSampleLayout()
l.nodes.forEach(n => { const r = footprint(n); console.log(n.id.padEnd(20), r.x.toFixed(1), r.y.toFixed(1), (r.x+r.w).toFixed(1), (r.y+r.h).toFixed(1)) })
console.log('edges', l.edges.length); l.edges.forEach(e => console.log(' ', e.fromNode, '->', e.toNode))
console.log('issues', validateLayout(l).map(i => i.msg))
