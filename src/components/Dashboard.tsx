import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, AreaChart } from 'recharts'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { fmtClock, fmtDur } from '../orders'
import { activeEngine, useWos } from '../store'
import { Stat } from './ui'

export default function Dashboard() {
  const s = useWos()
  const e = activeEngine()
  const [open, setOpen] = useState(true)
  void s.tick
  if (!e) return null
  const k = e.kpi()
  const data = e.samples.map(x => ({ ...x, time: fmtClock(x.t).slice(0, 5) }))
  const act = e.alarms.filter(a => a.active)
  return (
    <div className="shrink-0 border-t border-slate-700 bg-slate-900 text-slate-100">
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Control Tower</div>
        <Stat label="주문 진행률" value={`${k.progress.toFixed(1)}%`} sub={`${k.done.toLocaleString()} / ${k.total.toLocaleString()}`} />
        <Stat label="실시간 UPH" value={k.uph.toFixed(0)} sub="최근 10분 기준" />
        <Stat label="재공(WIP)" value={String(k.wip)} sub={`웨이브 ${k.waveReleased}/${k.waveTotal}`} />
        <Stat label="예상 완료" value={isFinite(k.etaSec) ? fmtClock(e.t + k.etaSec).slice(0, 5) : '--'} sub={k.finishedAt ? '완료' : fmtDur(k.etaSec)} />
        <Stat label="마감 초과" value={`${k.late}`} tone={k.late ? 'bad' : 'ok'} sub={`리젝트 ${k.exceptions}`} />
        <Stat label="긴급 오더" value={`${k.urgentDone}/${k.urgentTotal}`} sub={k.urgentDone ? `평균 ${fmtDur(k.urgentAvgLeadSec)}` : '대기'} />
        <Stat label="활성 알람" value={String(act.length)} tone={act.some(a => a.level === 'CRITICAL') ? 'bad' : act.length ? 'warn' : 'ok'} />
        <div className="flex-1" />
        <div className="grid grid-cols-3 gap-x-4 gap-y-0.5 text-[11px] text-slate-300">
          {[['AS/RS', k.utilByCat.auto], ['수작업', k.utilByCat.manual], ['이송', k.utilByCat.transport], ['피킹', k.utilByCat.pick], ['소터', k.utilByCat.sorter], ['포장', k.utilByCat.pack]].map(([n, v]) => (
            <div key={n as string} className="flex items-center gap-1.5"><span className="w-10">{n}</span><div className="h-1.5 w-14 overflow-hidden rounded bg-slate-700"><div className="h-full bg-sky-500" style={{ width: `${v}%` }} /></div><span className="w-8 text-right font-mono">{(v as number).toFixed(0)}%</span></div>
          ))}
        </div>
        <button onClick={() => setOpen(!open)} className="ml-2 rounded p-1 text-slate-400 hover:bg-slate-700">{open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</button>
      </div>
      {open && (
        <div className="grid h-40 grid-cols-3 gap-3 px-3 pb-3">
          {[
            { title: '시간당 처리량 (UPH)', node: (
              <LineChart data={data}><CartesianGrid stroke="#334155" strokeDasharray="3 3" /><XAxis dataKey="time" stroke="#94a3b8" fontSize={10} /><YAxis stroke="#94a3b8" fontSize={10} width={36} /><Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 11 }} /><Line type="monotone" dataKey="uph" stroke="#38bdf8" dot={false} strokeWidth={2} name="UPH" /></LineChart>) },
            { title: '주문 진행률 (%)', node: (
              <AreaChart data={data}><CartesianGrid stroke="#334155" strokeDasharray="3 3" /><XAxis dataKey="time" stroke="#94a3b8" fontSize={10} /><YAxis stroke="#94a3b8" fontSize={10} width={36} domain={[0, 100]} /><Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 11 }} /><Area type="monotone" dataKey="progress" stroke="#34d399" fill="#34d39933" name="진행률" /></AreaChart>) },
            { title: '설비군 가동률 (%) / 재공', node: (
              <LineChart data={data}><CartesianGrid stroke="#334155" strokeDasharray="3 3" /><XAxis dataKey="time" stroke="#94a3b8" fontSize={10} /><YAxis stroke="#94a3b8" fontSize={10} width={36} domain={[0, 100]} /><Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', fontSize: 11 }} />
                <Line type="monotone" dataKey="auto" stroke="#60a5fa" dot={false} name="AS/RS" /><Line type="monotone" dataKey="manual" stroke="#fbbf24" dot={false} name="수작업" /><Line type="monotone" dataKey="sorter" stroke="#a78bfa" dot={false} name="소터" /><Line type="monotone" dataKey="transport" stroke="#34d399" dot={false} name="이송" /></LineChart>) },
          ].map(c => (
            <div key={c.title} className="rounded border border-slate-700 bg-slate-800/60 p-2">
              <div className="mb-1 text-[11px] text-slate-400">{c.title}</div>
              <div className="h-[118px]"><ResponsiveContainer width="100%" height="100%">{c.node}</ResponsiveContainer></div>
            </div>))}
        </div>
      )}
    </div>
  )
}
