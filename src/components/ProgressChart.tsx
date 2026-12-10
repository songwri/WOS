import { fmtClock } from '../orders'

/** 시간축 출고 진행: 접수 누계 vs 완료 누계, 마감·근무 종료·휴게 표시 */
export function ProgressChart({ tasks, endSec, cuts, breaks, total, now, dark, height = 210, width = 724 }: { tasks: { order: { arriveSec: number }; doneAt?: number }[]; endSec: number; cuts: { name: string; t: number }[]; breaks: { t: number; d: number }[]; total: number; now?: number; dark?: boolean; height?: number; width?: number }) {
  const c = dark ? { grid: '#ffffff14', axis: '#7a8296', base: '#283044', arr: '#7a8296', done: '#ff6d0f', brk: '#ffffff0a', end: '#c3c8d4', txt: '#a3a9b8', cut: '#e5484d' } : { grid: '#e2e8f0', axis: '#94a3b8', base: '#334155', arr: '#94a3b8', done: '#1570d6', brk: '#f1f5f9', end: '#0f172a', txt: '#475569', cut: '#e5484d' }
  const W = Math.max(320, width), H = height, L = 44, R = 12, T = 26, B = 24
  const arr = tasks.map(t => t.order.arriveSec).sort((a, b) => a - b)
  const done = tasks.flatMap(t => (t.doneAt !== undefined ? [t.doneAt] : [])).sort((a, b) => a - b)
  const dayCuts = cuts.filter(c => c.t < 20 * 3600)
  const span = Math.ceil(Math.max(endSec, done.at(-1) ?? 0, arr.at(-1) ?? 0, now ?? 0, ...dayCuts.map(q => q.t)) / 3600) * 3600 || 3600
  const N = Math.max(1, total)
  const x = (t: number) => L + (t / span) * (W - L - R), y = (v: number) => T + (1 - v / N) * (H - T - B)
  const step = (ts: number[]) => { let d = `M${x(0)},${y(0)}`; ts.forEach((t, i) => { d += `H${x(t).toFixed(1)}V${y(i + 1).toFixed(1)}` }); return d }
  const every = W < 560 && span > 8 * 3600 ? 7200 : 3600
  const ticks = Array.from({ length: Math.floor(span / every) + 1 }, (_, i) => i * every)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block">
      {breaks.map((b, i) => <rect key={i} x={x(b.t)} y={T} width={Math.max(1, x(b.t + b.d) - x(b.t))} height={H - T - B} fill={c.brk} />)}
      {[0.25, 0.5, 0.75, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={y(N * f)} y2={y(N * f)} stroke={c.grid} /><text x={L - 6} y={y(N * f) + 3} textAnchor="end" fontSize={9} fill={c.axis} fontFamily="ui-monospace,monospace">{Math.round(N * f).toLocaleString()}</text></g>)}
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke={c.base} />
      {ticks.map((t, i) => <text key={t} x={x(t)} y={H - 8} textAnchor={i === ticks.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} fontSize={9} fill={c.axis} fontFamily="ui-monospace,monospace">{fmtClock(t).slice(0, 5)}</text>)}
      <path d={step(arr)} fill="none" stroke={c.arr} strokeWidth={1.25} strokeDasharray="3 2" />
      <path d={step(done)} fill="none" stroke={c.done} strokeWidth={1.75} />
      {dayCuts.map((q, i) => <g key={q.name}><line x1={x(q.t)} x2={x(q.t)} y1={T - 4} y2={H - B} stroke={c.cut} strokeDasharray="3 2" /><text x={x(q.t) > W - R - 70 ? x(q.t) - 3 : x(q.t) + 3} textAnchor={x(q.t) > W - R - 70 ? 'end' : 'start'} y={T - 6 - (i % 2) * 10} fontSize={9} fill={c.cut}>{q.name} {fmtClock(q.t).slice(0, 5)}</text></g>)}
      <line x1={x(endSec)} x2={x(endSec)} y1={T - 4} y2={H - B} stroke={c.end} />
      <text x={x(endSec) - 3} y={H - B - 4} textAnchor="end" fontSize={9} fill={c.end}>근무 종료</text>
      {now !== undefined && <g><line x1={x(now)} x2={x(now)} y1={T - 4} y2={H - B} stroke={c.done} strokeOpacity={0.5} /><circle cx={x(now)} cy={y(done.length)} r={3} fill={c.done} /></g>}
      <g fontSize={9} fill={c.txt}><line x1={L + 4} x2={L + 22} y1={10} y2={10} stroke={c.done} strokeWidth={1.75} /><text x={L + 26} y={13}>완료 누계</text><line x1={L + 84} x2={L + 102} y1={10} y2={10} stroke={c.arr} strokeDasharray="3 2" /><text x={L + 106} y={13}>접수 누계</text><rect x={L + 164} y={5} width={12} height={9} fill={c.brk} stroke={dark ? '#ffffff22' : 'none'} /><text x={L + 180} y={13}>휴게</text></g>
    </svg>
  )
}
