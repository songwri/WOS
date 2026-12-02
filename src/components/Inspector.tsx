import { AlertOctagon, Bell, Hammer, RotateCw, Trash2, Unplug, Wrench } from 'lucide-react'
import { useState } from 'react'
import { CATALOG } from '../catalog'
import { fmtClock } from '../orders'
import { activeEngine, useWos } from '../store'
import { Btn, Section, Slider } from './ui'

const LVL: Record<string, string> = { OK: 'bg-emerald-600', WARNING: 'bg-amber-500', CRITICAL: 'bg-orange-600', FAULT: 'bg-red-600' }
const LVL_KO: Record<string, string> = { OK: '정상', WARNING: '주의', CRITICAL: '위험', FAULT: '고장/정지' }

export default function Inspector() {
  const s = useWos()
  const [tab, setTab] = useState<'node' | 'global' | 'alarm'>('node')
  const node = s.layout.nodes.find(n => n.id === s.selected)
  const t = node ? 'node' : tab === 'node' ? 'global' : tab
  const e = activeEngine()
  void s.tick
  const active = e?.alarms.filter(a => a.active).length ?? 0
  return (
    <div className="flex w-[330px] shrink-0 flex-col border-l border-slate-700 bg-slate-900 text-slate-100">
      <div className="flex shrink-0 border-b border-slate-700 text-xs">
        {([['node', '선택 설비'], ['global', '전역 배분'], ['alarm', `알람 ${active ? `(${active})` : ''}`]] as const).map(([id, l]) => (
          <button key={id} onClick={() => { setTab(id); if (id !== 'node') s.select(null) }} className={`flex-1 py-2.5 font-semibold ${t === id ? 'border-b-2 border-blue-500 text-white' : 'text-slate-400 hover:text-slate-200'}`}>{l}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {t === 'node' && node && <NodePanel />}
        {t === 'global' && <GlobalPanel />}
        {t === 'alarm' && <AlarmPanel />}
      </div>
    </div>
  )
}

function NodePanel() {
  const s = useWos()
  const node = s.layout.nodes.find(n => n.id === s.selected)!
  const spec = CATALOG[node.type]
  const e = activeEngine()
  const rt = e?.rt.get(node.id)
  const groups = [...new Set(spec.schema.map(p => p.group))]
  const agvKeys = ['weightDistance', 'weightStationVisit', 'weightWaitTime']
  const phm = node.type !== 'MANUAL_ZONE' && node.type !== 'CHARGER'
  return (
    <>
      <div className="border-b border-slate-700/60 px-3 py-3">
        <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: spec.color }} /><div className="text-sm font-bold">{node.name}</div></div>
        <div className="mt-0.5 font-mono text-[10px] text-slate-500">{node.id} · ({node.x.toFixed(1)}, {node.y.toFixed(1)}) · {node.rotation}°</div>
        {s.mode === 'DESIGN' && <div className="mt-2 flex gap-1.5"><Btn onClick={s.rotateSel}><RotateCw size={12} />회전 90°</Btn><Btn tone="danger" onClick={s.deleteSel}><Trash2 size={12} />삭제</Btn></div>}
      </div>
      {rt && (s.mode === 'LIVE' || s.mode === 'SIM') && (
        <Section title="실시간 상태 · PHM">
          <div className="mb-2 flex items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${LVL[rt.h.level]}`}>{LVL_KO[rt.h.level]}</span>
            {rt.h.comm && <span className="text-[11px] text-red-300">통신 단절</span>}
            {rt.sleeping && <span className="text-[11px] text-sky-300">절전 중</span>}
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            {[['대기열', rt.queue.length], ['처리중', rt.serving.length], ['처리완료', rt.done], ['가동률', (rt.emaUtil * 100).toFixed(0) + '%'], ['최대대기', rt.peakQ], ['차단(s)', rt.blockedSec.toFixed(0)]].map(([k, v]) => (
              <div key={k as string} className="rounded bg-slate-800 px-2 py-1"><div className="text-[9px] text-slate-400">{k}</div><div className="font-mono">{v}</div></div>
            ))}
          </div>
          {node.type === 'SORTER' && <div className="mt-1.5 text-[11px] text-slate-300">재순환 {rt.recirc}회 · 리젝트 {rt.rejects}건 · 슈트 최대 {(rt.chutePeak * 100).toFixed(0)}%</div>}
          {node.type === 'PACKING' && <div className="mt-1.5 text-[11px] text-slate-300">포장재 잔량 {Math.max(0, rt.material).toFixed(0)}%</div>}
          {phm && (
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs"><span>Health Score</span><span className="font-mono">{rt.h.score.toFixed(0)}</span></div>
              <div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full transition-all" style={{ width: `${rt.h.score}%`, background: `hsl(${rt.h.score * 1.2} 75% 45%)` }} /></div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded bg-slate-800 px-2 py-1">진동 <span className="font-mono">{rt.h.vib.toFixed(2)}</span> mm/s</div>
                <div className="rounded bg-slate-800 px-2 py-1">모터전류 <span className="font-mono">{rt.h.cur.toFixed(1)}</span> A</div>
                <div className="rounded bg-slate-800 px-2 py-1">온도 <span className="font-mono">{rt.h.temp.toFixed(0)}</span> ℃</div>
                <div className="rounded bg-slate-800 px-2 py-1">감속기 부하 <span className="font-mono">{rt.h.gear.toFixed(0)}</span>%</div>
                <div className="rounded bg-slate-800 px-2 py-1">누적 사이클 <span className="font-mono">{Math.round(rt.h.cycles).toLocaleString()}</span></div>
                <div className="rounded bg-slate-800 px-2 py-1">잔여수명(RUL) <span className="font-mono">{rt.h.rulHours >= 999 ? '>999' : rt.h.rulHours.toFixed(0)}</span> h</div>
              </div>
            </div>
          )}
          {s.mode === 'LIVE' || s.mode === 'SIM' ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Btn tone="danger" onClick={() => s.fault(node.id)} disabled={rt.h.level === 'FAULT'}><AlertOctagon size={12} />고장 주입 · 우회 테스트</Btn>
              <Btn onClick={() => s.comm(node.id)}><Unplug size={12} />통신 단절</Btn>
              <Btn tone="good" onClick={() => s.repair(node.id)}><Wrench size={12} />정비 완료</Btn>
            </div>
          ) : null}
          {phm && rt.h.level === 'WARNING' && <p className="mt-2 text-[11px] text-amber-300">⚠ 다음 비가동 시간대 예방 정비를 권장합니다.</p>}
        </Section>
      )}
      {groups.map(g => (
        <Section key={g} title={g}>
          {spec.schema.filter(p => p.group === g).map(p => {
            const v = node.parameters[p.key]
            if (p.kind === 'select') return (
              <label key={p.key} className="mb-2.5 block text-xs text-slate-300">{p.label}
                <select value={String(v)} onChange={ev => s.setParam(node.id, p.key, ev.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-slate-100">
                  {p.options!.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>)
            if (p.kind === 'toggle') return (
              <label key={p.key} className="mb-2.5 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={!!v} onChange={ev => s.setParam(node.id, p.key, ev.target.checked)} />{p.label}</label>)
            const isW = agvKeys.includes(p.key)
            return <Slider key={p.key} label={p.label} help={p.help} value={v as number} min={p.min!} max={p.max!} step={p.step!} unit={p.unit} pct={isW}
              onChange={x => (isW ? s.setAgvWeight(node.id, p.key, x) : s.setParam(node.id, p.key, x))} />
          })}
          {g.startsWith('작업 할당') && <div className="text-[10px] text-slate-500">합계 {Math.round(agvKeys.reduce((a, k) => a + (node.parameters[k] as number), 0) * 100)}% (자동 정규화)</div>}
        </Section>
      ))}
      {spec.schema.length === 0 && <div className="p-3 text-xs text-slate-500">조정 가능한 파라미터가 없습니다.</div>}
    </>
  )
}

function GlobalPanel() {
  const s = useWos()
  const g = s.global
  return (
    <>
      <Section title="최상위 오더 배분 (5.1)">
        <Slider label="자동화 존 물량 상한" value={g.autoZoneRatioPct} min={0} max={100} step={1} unit="%" onChange={v => s.setGlobal({ autoZoneRatioPct: v })} help="자동화 대 수작업 배분 상한선" />
        <div className="-mt-1 mb-3 text-[11px] text-slate-400">수작업 존 {g.manualZoneRatioPct}% (자동 연동)</div>
        <Slider label="서브 웨이브 크기" value={g.subWaveSize} min={50} max={2000} step={50} unit="건" onChange={v => s.setGlobal({ subWaveSize: v })} help="시뮬레이션 초기화 시 적용" />
        <Slider label="다음 웨이브 자동 릴리즈" value={g.nextWaveReleasePct} min={10} max={100} step={5} unit="%" onChange={v => s.setGlobal({ nextWaveReleasePct: v })} help="이전 웨이브 진행률 도달 시 릴리즈" />
      </Section>
      <Section title="긴급 오더 개입">
        <Slider label="긴급 전용 예비 슬롯" value={g.urgentBufferPct} min={0} max={30} step={1} unit="%" onChange={v => s.setGlobal({ urgentBufferPct: v })} help="소터·포장·피킹 설비 서버 중 상시 확보 비율" />
        <label className="block text-xs text-slate-300">개입 강도
          <select value={g.urgentPreemptMode} onChange={ev => s.setGlobal({ urgentPreemptMode: ev.target.value as typeof g.urgentPreemptMode })} className="mt-1 w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-slate-100">
            <option value="IMMEDIATE_INTERRUPT">강제 개입 — 현재 사이클 즉시 중단</option>
            <option value="SEQUENTIAL">순차 개입 — 현재 사이클 완료 후 최우선</option>
          </select>
        </label>
      </Section>
      <Section title="안내">
        <p className="text-[11px] leading-relaxed text-slate-400">설비를 클릭하면 설비군별 가변 파라미터(AMR 가중치, 투입 인원, 슈트 임계치 등)를 조절할 수 있습니다. 관제·시뮬레이션 중에도 변경값이 즉시 반영됩니다.</p>
      </Section>
    </>
  )
}

function AlarmPanel() {
  const s = useWos()
  const e = activeEngine()
  void s.tick
  if (!e) return <div className="p-4 text-xs text-slate-500">관제 또는 시뮬레이션을 시작하면 알람이 표시됩니다.</div>
  return (
    <div className="p-3">
      {e.alarms.length === 0 && <div className="text-xs text-slate-500">발생한 알람이 없습니다.</div>}
      <ul className="space-y-2">
        {e.alarms.map(a => (
          <li key={a.id} onClick={() => a.nodeId && s.select(a.nodeId)} className={`cursor-pointer rounded border px-2.5 py-2 text-xs ${a.active ? (a.level === 'CRITICAL' ? 'border-red-500/70 bg-red-950/50' : a.level === 'WARNING' ? 'border-amber-500/60 bg-amber-950/40' : 'border-sky-500/50 bg-sky-950/40') : 'border-slate-700 bg-slate-800/50 opacity-60'}`}>
            <div className="flex items-center gap-1.5 font-semibold"><Bell size={11} />{a.level === 'CRITICAL' ? '위험' : a.level === 'WARNING' ? '주의' : '정보'}<span className="ml-auto font-mono text-[10px] text-slate-400">{fmtClock(a.t)}{a.active ? '' : ' · 해소'}</span></div>
            <div className="mt-0.5 text-slate-200">{a.msg}</div>
            {a.guide && a.active && <div className="mt-1 flex gap-1 text-[11px] text-slate-400"><Hammer size={11} className="mt-0.5 shrink-0" />{a.guide}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}
