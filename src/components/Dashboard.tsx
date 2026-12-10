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
  const axis = { stroke: '#7a8296', fontSize: 11, tickLine: false, axisLine: false, fontFamily: 'ui-monospace, monospace' }
  const tr = e.traffic
  const inProg = Math.max(0, k.total - k.done - k.waiting)
  const parts: [string, number, string][] = [['완료', k.done - k.exceptions, '#4cc38a'], ['예외', k.exceptions, '#e5484d'], ['진행', inProg, '#1e8fff'], ['미투입', k.waiting, '#283044']]
  const etaAt = k.finishedAt ?? (isFinite(k.etaSec) ? e.t + k.etaSec : null)
  const g = s.global
  const endSec = ((g.shiftEndMin ?? 1080) - (g.shiftStartMin ?? 540)) * 60
  const onTime = etaAt !== null && etaAt <= k.lastCutoff
  const over = etaAt !== null ? etaAt - endSec : 0
  const brk = (g.breaks ?? []).map(b => ({ ...b, s0: b.startMin * 60 - (g.shiftStartMin ?? 540) * 60 }))
  const span = Math.max(Math.min(k.lastCutoff, 86400), endSec, etaAt ?? 0, e.t) * 1.04 || 3600
  const pct = (x: number) => `${Math.min(100, (x / span) * 100)}%`
  const ppl = k.workers || 1
  return (
    <div className="shrink-0 border-t border-white/[0.06] bg-slate-900 text-slate-100">
      <div className="flex items-center gap-3 px-4 pt-3">
        <div className="w-16 text-xs font-semibold text-slate-300">일일 오더</div>
        <div className="relative h-6 flex-1 cursor-pointer rounded-md bg-slate-800" title="클릭한 시각까지 건너뛰기"
          onClick={ev => { const r = ev.currentTarget.getBoundingClientRect(); s.seek(((ev.clientX - r.left) / r.width) * span) }}>
          <div className="absolute inset-y-0 left-0 rounded-l-md bg-signal/20" style={{ width: pct(e.t) }} />
          <div className="absolute inset-y-0 w-0.5 bg-signal" style={{ left: pct(e.t) }} />
          {brk.map((b, i) => <div key={i} className="absolute inset-y-0 bg-white/[0.07]" style={{ left: pct(b.s0), width: pct(b.durMin * 60) }} title={`${b.label ?? '휴게'} ${b.durMin}분`} />)}
          <div className="absolute inset-y-0 w-px bg-slate-400" style={{ left: pct(endSec) }} title={`근무 종료 ${fmtClock(endSec).slice(0, 5)}`} />
          <div className="absolute inset-y-0 w-px bg-bad" style={{ left: pct(Math.min(k.lastCutoff, span)) }} title={`최종 마감 ${fmtClock(k.lastCutoff).slice(0, 5)}`} />
          {etaAt !== null && <div className={`absolute inset-y-1 w-1 rounded ${onTime ? 'bg-good' : 'bg-warn'}`} style={{ left: pct(etaAt) }} title={`예상 완료 ${fmtClock(etaAt).slice(0, 5)}`} />}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-2 font-mono text-[11px] text-slate-400">
            <span>{fmtClock(0).slice(0, 5)}</span><span className="text-slate-200">{fmtClock(e.t)}</span><span>{fmtClock(span).slice(0, 5)}</span>
          </div>
        </div>
        <div className="flex h-6 w-[260px] overflow-hidden rounded-md" title="오더 상태 분포">
          {parts.map(([n, v, c]) => v > 0 && <div key={n} className="flex items-center justify-center font-mono text-[10px] text-slate-950" style={{ width: `${(v / Math.max(1, k.total)) * 100}%`, background: c }} title={`${n} ${v}`}>{v / k.total > 0.12 ? `${n} ${v}` : ''}</div>)}
        </div>
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <Stat label="진행률" value={`${k.progress.toFixed(1)}%`} sub={`${k.done.toLocaleString()} / ${k.total.toLocaleString()}건`} />
        <Stat label="UPH" value={k.uph.toFixed(0)} sub={`인당 ${(k.uph / ppl).toFixed(0)} · ${ppl}명`} />
        <Stat label="웨이브" value={`${k.waveReleased} / ${k.waveTotal}`} sub={`WIP ${k.wip} · 대기열 ${k.queued}`} />
        <Stat label="다음 마감" value={k.nextCutoff !== null ? fmtClock(k.nextCutoff).slice(0, 5) : '--:--'} sub={k.nextCutoff !== null ? `남은 ${fmtDur(Math.max(0, k.nextCutoff - e.t))}` : '없음'} tone={k.nextCutoff !== null && k.nextCutoff - e.t < 900 ? 'warn' : 'ok'} />
        <Stat label="예상 완료" value={etaAt !== null ? fmtClock(etaAt).slice(0, 5) : '--:--'} sub={k.finishedAt ? '완료' : etaAt === null ? '산출 중' : over > 0 ? `연장 ${fmtDur(over)}` : onTime ? '근무 내 · 마감 내' : `마감 ${fmtDur(etaAt - k.lastCutoff)} 초과`} tone={etaAt === null ? undefined : !onTime ? 'bad' : over > 0 ? 'warn' : 'ok'} />
        <Stat label="마감 초과" value={`${k.late}`} tone={k.late ? 'bad' : 'ok'} sub={`리젝트 ${k.exceptions}건`} />
        <Stat label="교통 혼잡" value={tr.movingNow ? `${((tr.blockedNow / Math.max(1, tr.agentsNow)) * 100).toFixed(0)}%` : '0%'} sub={`정체 ${tr.blockedNow} / 운행 ${tr.agentsNow} · 교착 ${tr.deadlocks}`} tone={tr.blockedNow / Math.max(1, tr.agentsNow) > 0.25 ? 'warn' : 'ok'} />
        <Stat label="알람" value={k.onBreak ? '휴게' : String(act.length)} tone={act.some(a => a.level === 'CRITICAL') ? 'bad' : act.length ? 'warn' : 'ok'} sub={`긴급 ${k.urgentDone}/${k.urgentTotal}`} />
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
                <defs><linearGradient id="uphFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff6d0f" stopOpacity={0.22} /><stop offset="100%" stopColor="#ff6d0f" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid stroke="#ffffff" strokeOpacity={0.06} vertical={false} />
                <XAxis dataKey="time" {...axis} minTickGap={32} /><YAxis {...axis} width={40} />
                <Tooltip contentStyle={{ background: '#131a28', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#7a8296' }} itemStyle={{ color: '#ededed' }} />
                <Area type="monotone" dataKey="uph" stroke="#ff6d0f" strokeWidth={1.75} fill="url(#uphFill)" dot={false} name="UPH" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer></div>
          </div>
          <div className="flex flex-col rounded-xl border border-white/[0.06] bg-slate-800 px-4 py-3">
            <div className="mb-3 text-xs text-slate-400">설비군 가동률</div>
            <ul className="flex flex-1 flex-col justify-between">
              {cats.map(([n, v]) => (
                <li key={n} className="flex items-center gap-3 text-xs">
                  <span className="w-14 text-slate-300">{n}</span>
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full" style={{ width: `${v}%`, background: v === top && v > 0 ? '#ff6d0f' : '#7a8296' }} /></div>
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
