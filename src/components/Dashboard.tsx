import { useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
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
  const cats: [string, number][] = [['자동보관', k.utilByCat.auto], ['수작업', k.utilByCat.manual], ['이송', k.utilByCat.transport], ['피킹', k.utilByCat.pick], ['분류', k.utilByCat.sorter], ['포장', k.utilByCat.pack]]
  const top = Math.max(...cats.map(c => c[1]))
  const axis = { stroke: '#85858b', fontSize: 11, tickLine: false, axisLine: false, fontFamily: 'ui-monospace, monospace' }
  return (
    <div className="shrink-0 border-t border-white/[0.06] bg-slate-900 text-slate-100">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="mr-1 text-xs font-semibold text-slate-300">관제 지표</div>
        <Stat label="주문 진행률" value={`${k.progress.toFixed(1)}%`} sub={`${k.done.toLocaleString()} / ${k.total.toLocaleString()}건`} />
        <Stat label="실시간 UPH" value={k.uph.toFixed(0)} sub="최근 10분 기준" />
        <Stat label="재공 (WIP)" value={String(k.wip)} sub={`웨이브 ${k.waveReleased} / ${k.waveTotal}`} />
        <Stat label="예상 완료" value={isFinite(k.etaSec) ? fmtClock(e.t + k.etaSec).slice(0, 5) : '--:--'} sub={k.finishedAt ? '완료' : `남은 ${fmtDur(k.etaSec)}`} />
        <Stat label="마감 초과" value={`${k.late}`} tone={k.late ? 'bad' : 'ok'} sub={`리젝트 ${k.exceptions}건`} />
        <Stat label="긴급 오더" value={`${k.urgentDone} / ${k.urgentTotal}`} sub={k.urgentDone ? `평균 리드타임 ${fmtDur(k.urgentAvgLeadSec)}` : '대기 없음'} />
        <Stat label="활성 알람" value={String(act.length)} tone={act.some(a => a.level === 'CRITICAL') ? 'bad' : act.length ? 'warn' : 'ok'} />
        <div className="flex-1" />
        <button onClick={() => setOpen(!open)} aria-label={open ? '차트 접기' : '차트 펼치기'} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors duration-150 hover:bg-slate-700">{open ? <ChevronDown size={16} strokeWidth={1.5} /> : <ChevronUp size={16} strokeWidth={1.5} />}</button>
      </div>
      {open && (
        <div className="grid h-48 grid-cols-[minmax(0,2fr)_minmax(260px,1fr)] gap-3 px-4 pb-4">
          <div className="rounded-xl border border-white/[0.06] bg-slate-800 px-4 pt-3 pb-2">
            <div className="flex items-baseline justify-between">
              <div className="text-xs text-slate-400">시간당 처리량 (UPH)</div>
              <div className="font-mono text-[11px] text-slate-500">진행률 {k.progress.toFixed(1)}%</div>
            </div>
            <div className="h-[140px]"><ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                <defs><linearGradient id="uphFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#f2a516" stopOpacity={0.22} /><stop offset="100%" stopColor="#f2a516" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="#ffffff" strokeOpacity={0.06} vertical={false} />
                <XAxis dataKey="time" {...axis} minTickGap={32} /><YAxis {...axis} width={40} />
                <Tooltip contentStyle={{ background: '#1f1f21', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#a1a1a6' }} itemStyle={{ color: '#ededed' }} />
                <Area type="monotone" dataKey="uph" stroke="#f2a516" strokeWidth={1.75} fill="url(#uphFill)" dot={false} name="UPH" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer></div>
          </div>
          <div className="flex flex-col rounded-xl border border-white/[0.06] bg-slate-800 px-4 py-3">
            <div className="mb-3 text-xs text-slate-400">설비군 가동률</div>
            <ul className="flex flex-1 flex-col justify-between">
              {cats.map(([n, v]) => (
                <li key={n} className="flex items-center gap-3 text-xs">
                  <span className="w-14 text-slate-300">{n}</span>
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full" style={{ width: `${v}%`, background: v === top && v > 0 ? '#f2a516' : '#85858b' }} /></div>
                  <span className="w-10 text-right font-mono text-slate-100">{v.toFixed(0)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
