import { useState } from 'react'
import { activeEngine, useWos } from '../store'

/** 하단 상태 표시줄: 배치 검증 결과(펼침 목록), 모델 규모, 엔진 상태 */
export default function StatusBar() {
  const s = useWos()
  void s.tick
  const [open, setOpen] = useState(false)
  const n = s.issues.length
  const e = (s.mode === 'LIVE' || s.mode === 'SIM') ? activeEngine() : null
  const k = e?.kpi()
  const sel = s.layout.nodes.find(q => q.id === s.selected)
  return (
    <div className="relative flex h-7 shrink-0 items-center gap-4 border-t border-white/[0.06] bg-slate-950 px-3 text-[11px] text-slate-400">
      <button onClick={() => setOpen(!open)} className="flex h-5 items-center gap-1.5 rounded px-1.5 transition-colors duration-150 hover:bg-slate-800 hover:text-slate-100" aria-expanded={open}>
        <span className={`h-1.5 w-1.5 rounded-full ${n ? 'bg-bad' : 'bg-good'}`} />배치 검증 {n ? `이슈 ${n}` : '정상'}
      </button>
      <span className="font-mono">설비 {s.layout.nodes.length} · 연결 {s.layout.edges.length} · {s.layout.widthMeters}×{s.layout.heightMeters}m</span>
      {sel && <span className="font-mono">선택 {sel.name} · ({sel.x.toFixed(1)}, {sel.y.toFixed(1)}) · {sel.rotation}°</span>}
      <div className="flex-1" />
      {k && <span className="font-mono">완료 {k.done.toLocaleString()} / {k.total.toLocaleString()} · WIP {k.wip} · {s.running ? <span className="text-signal">실행 중</span> : '정지'}</span>}
      <span className="font-mono">오더 {s.orders.length.toLocaleString()}</span>
      {open && (
        <div className="absolute bottom-8 left-2 z-40 max-h-72 w-[420px] overflow-y-auto rounded-xl border border-white/[0.08] bg-slate-800 p-2 shadow-xl">
          {n === 0 ? <div className="px-2 py-1.5 text-xs text-slate-300">간섭 · 통로 · 클리어런스 위반 없음</div> :
            <ul>{s.issues.map(i => (
              <li key={i.id}><button onClick={() => { if (i.nodeIds[0]) s.select(i.nodeIds[0]) }} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-700">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bad" /><span className="font-mono text-[11px] text-slate-500">{i.kind}</span><span>{i.msg}</span></button></li>
            ))}</ul>}
        </div>
      )}
    </div>
  )
}
