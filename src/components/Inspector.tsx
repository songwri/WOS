import { AlertOctagon, Hammer, RotateCw, Trash2, Unplug, Wrench } from 'lucide-react'
import { useState } from 'react'
import { modelsForClass, resolveSpec } from '../models/registry'
import { ruleShort } from './LeftPanel'
import { crewPose, STATE_COLOR, STATE_KO, type CrewRT, type CrewState } from '../crew'
import { fmtClock } from '../orders'
import { activeEngine, useWos } from '../store'
import { typicalOf } from '../guardrails'
import { Btn, KV, Meta, Section, Slider, Tabs, selectCls } from './ui'

const LVL: Record<string, string> = { OK: '#4cc38a', WARNING: '#e8b13a', CRITICAL: '#f07b3f', FAULT: '#e5484d' }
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
    <div className="flex w-[320px] shrink-0 flex-col border-l border-white/[0.06] bg-slate-900 text-slate-100">
      <Tabs<'node' | 'global' | 'alarm'> items={[['node', '속성'], ['global', '전역 배분'], ['alarm', active ? `알람 ${active}` : '알람']]} value={t} onChange={id => { setTab(id); if (id !== 'node') s.select(null) }} />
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
  const spec = resolveSpec(node)
  const e = activeEngine()
  const rt = e?.rt.get(node.id)
  const groups = [...new Set(spec.schema.map(p => p.group))]
  const agvKeys = ['weightDistance', 'weightStationVisit', 'weightWaitTime']
  const phm = node.type !== 'MANUAL_ZONE' && node.type !== 'CHARGER'
  return (
    <>
      <div className="border-b border-white/[0.06] px-4 py-4">
        <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: spec.color }} /><div className="text-sm font-semibold">{node.name}</div></div>
        <div className="mt-1 font-mono text-[11px] text-slate-500">{node.id} · ({node.x.toFixed(1)}, {node.y.toFixed(1)}) · {node.rotation}°</div>
        {s.mode === 'DESIGN' && <div className="mt-3 flex gap-2"><Btn onClick={s.rotateSel}><RotateCw size={14} strokeWidth={1.5} />회전 90°</Btn><Btn tone="danger" onClick={s.deleteSel}><Trash2 size={14} strokeWidth={1.5} />삭제</Btn></div>}
      </div>
      <ModelCard />
      {rt && (s.mode === 'LIVE' || s.mode === 'SIM') && (
        <Section title="실시간 상태 · PHM">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs text-slate-100"><span className="h-2 w-2 rounded-full" style={{ background: LVL[rt.h.level] }} />{LVL_KO[rt.h.level]}</span>
            {rt.h.comm && <span className="text-[11px] text-[#ff8589]">통신 단절</span>}
            {rt.sleeping && <span className="text-[11px] text-slate-400">절전 중</span>}
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            {[['대기열', rt.queue.length], ['처리중', rt.serving.length], ['처리완료', rt.done], ['가동률', (rt.emaUtil * 100).toFixed(0) + '%'], ['최대대기', rt.peakQ], ['차단(s)', rt.blockedSec.toFixed(0)]].map(([k, v]) => (
              <div key={k as string} className="rounded-lg bg-slate-800 px-2.5 py-1.5"><div className="text-[11px] text-slate-400">{k}</div><div className="font-mono">{v}</div></div>
            ))}
          </div>
          {node.type === 'SORTER' && <div className="mt-1.5 text-[11px] text-slate-300">재순환 {rt.recirc}회 · 리젝트 {rt.rejects}건 · 슈트 최대 {(rt.chutePeak * 100).toFixed(0)}%</div>}
          {node.type === 'PACKING' && <div className="mt-1.5 text-[11px] text-slate-300">포장재 잔량 {Math.max(0, rt.material).toFixed(0)}%</div>}
          {node.type === 'DAS_WALL' && (
            <div className="mt-1.5">
              <div className="flex justify-between text-[11px] text-slate-300"><span>셀 점유</span><span className="font-mono">{rt.slotsUsed} / {node.parameters.slots as number} · 출고대기 {rt.held.length} · 우회 {rt.overflowRouted}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-700"><div className="h-full bg-accent" style={{ width: `${Math.min(100, (rt.slotsUsed / (node.parameters.slots as number)) * 100)}%` }} /></div>
            </div>)}
          {node.type === 'DPS_ZONE' && <div className="mt-1.5 text-[11px] text-slate-300">평균 방문 존 {rt.procN ? (rt.zoneVisits / rt.procN).toFixed(2) : '-'} · 토트 분할 {rt.splits} · 넘침 예외 {rt.toteOverflows}</div>}
          {node.type === 'PICK_CREW' && rt.crew && <CrewLive c={rt.crew} t={e!.t} />}
          {rt.procN > 0 && <div className="mt-1 text-[11px] text-slate-400">평균 공정시간 {(rt.procSec / rt.procN).toFixed(1)}초/건</div>}
          {phm && (
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs"><span>Health Score</span><span className="font-mono">{rt.h.score.toFixed(0)}</span></div>
              <div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full" style={{ width: `${rt.h.score}%`, background: LVL[rt.h.level] }} /></div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">진동 <span className="font-mono">{rt.h.vib.toFixed(2)}</span> mm/s</div>
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">모터전류 <span className="font-mono">{rt.h.cur.toFixed(1)}</span> A</div>
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">온도 <span className="font-mono">{rt.h.temp.toFixed(0)}</span> ℃</div>
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">감속기 부하 <span className="font-mono">{rt.h.gear.toFixed(0)}</span>%</div>
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">누적 사이클 <span className="font-mono">{Math.round(rt.h.cycles).toLocaleString()}</span></div>
                <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">잔여수명(RUL) <span className="font-mono">{rt.h.rulHours >= 999 ? '>999' : rt.h.rulHours.toFixed(0)}</span> h</div>
              </div>
            </div>
          )}
          {s.mode === 'LIVE' || s.mode === 'SIM' ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Btn tone="danger" onClick={() => s.fault(node.id)} disabled={rt.h.level === 'FAULT'}><AlertOctagon size={14} strokeWidth={1.5} />고장 주입</Btn>
              <Btn onClick={() => s.comm(node.id)}><Unplug size={14} strokeWidth={1.5} />통신 단절</Btn>
              <Btn tone="good" onClick={() => s.repair(node.id)}><Wrench size={14} strokeWidth={1.5} />정비 완료</Btn>
            </div>
          ) : null}
          {phm && rt.h.level === 'WARNING' && <KV k="권장" v="예방 정비" tone="warn" />}
        </Section>
      )}
      {groups.map(g => (
        <Section key={g} title={g}>
          {spec.schema.filter(p => p.group === g).map(p => {
            const v = node.parameters[p.key]
            if (p.kind === 'select') return (
              <label key={p.key} className="mb-2.5 block text-xs text-slate-300">{p.label}
                <select value={String(v)} onChange={ev => s.setParam(node.id, p.key, ev.target.value)} className={`mt-1 w-full ${selectCls}`}>
                  {p.options!.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>)
            if (p.kind === 'toggle') return (
              <label key={p.key} className="mb-2.5 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={!!v} onChange={ev => s.setParam(node.id, p.key, ev.target.checked)} />{p.label}</label>)
            const isW = agvKeys.includes(p.key)
            const ty = isW ? null : typicalOf(node, p.key), out = ty && ((v as number) < ty[0] || (v as number) > ty[1])
            return <div key={p.key}>
              <Slider label={p.label} help={p.help} value={v as number} min={p.min!} max={p.max!} step={p.step!} unit={p.unit} pct={isW}
                onChange={x => (isW ? s.setAgvWeight(node.id, p.key, x) : s.setParam(node.id, p.key, x))} />
              {out && <div className="-mt-2 mb-3 text-[11px] text-warn" title={ty![2]}>일반 범위 {ty![0]}~{ty![1]}{p.unit ? ` ${p.unit}` : ''} · {ty![2]}</div>}
            </div>
          })}
          {g.startsWith('작업 할당') && <div className="font-mono text-[11px] text-slate-500">Σ {Math.round(agvKeys.reduce((a, k) => a + (node.parameters[k] as number), 0) * 100)}%</div>}
        </Section>
      ))}
      {spec.schema.length === 0 && <div className="px-4 py-4 text-xs text-slate-500">파라미터 없음</div>}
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
          <select value={g.urgentPreemptMode} onChange={ev => s.setGlobal({ urgentPreemptMode: ev.target.value as typeof g.urgentPreemptMode })} className={`mt-1 w-full ${selectCls}`}>
            <option value="IMMEDIATE_INTERRUPT">강제 개입 — 현재 사이클 즉시 중단</option>
            <option value="SEQUENTIAL">순차 개입 — 현재 사이클 완료 후 최우선</option>
          </select>
        </label>
      </Section>
      <Section title="교통 규칙">
        <Slider label="통로당 작업자 정원" value={g.aisleCapPerson ?? 4} min={1} max={10} step={1} unit="명" onChange={v => s.setGlobal({ aisleCapPerson: v })} />
        <Slider label="통로당 차량 정원" value={g.aisleCapVehicle ?? 1} min={1} max={4} step={1} unit="대" onChange={v => s.setGlobal({ aisleCapVehicle: v })} />
        <label className="mb-3 flex h-8 items-center justify-between text-xs text-slate-300">사람·차량 통로 혼재 금지
          <input type="checkbox" checked={g.noMixAisle ?? true} onChange={ev => s.setGlobal({ noMixAisle: ev.target.checked })} className="accent-[#1e8fff]" />
        </label>
        <Slider label="우회 재탐색" value={g.replanSec ?? 4} min={1} max={20} step={1} unit="초" onChange={v => s.setGlobal({ replanSec: v })} />
        <Slider label="교착 강제 해소" value={g.deadlockSec ?? 15} min={5} max={60} step={1} unit="초" onChange={v => s.setGlobal({ deadlockSec: v })} />
      </Section>
    </>
  )
}

function AlarmPanel() {
  const s = useWos()
  const e = activeEngine()
  void s.tick
  if (!e) return <div className="p-4 text-xs text-slate-500">엔진 미실행</div>
  return (
    <div className="p-4">
      {e.alarms.length === 0 && <div className="text-xs text-slate-500">알람 없음</div>}
      <ul className="space-y-2">
        {e.alarms.map(a => (
          <li key={a.id} onClick={() => a.nodeId && s.select(a.nodeId)} className={`cursor-pointer rounded-lg border border-white/[0.06] px-3 py-2.5 text-xs transition-colors duration-150 hover:border-white/20 ${a.active ? 'bg-slate-800' : 'bg-transparent opacity-60'}`}>
            <div className="flex items-center gap-2 font-medium"><span className="h-2 w-2 rounded-full" style={{ background: a.level === 'CRITICAL' ? '#e5484d' : a.level === 'WARNING' ? '#e8b13a' : '#7a8296' }} />{a.level === 'CRITICAL' ? '위험' : a.level === 'WARNING' ? '주의' : '정보'}<span className="ml-auto font-mono text-[11px] text-slate-400">{fmtClock(a.t)}{a.active ? '' : ' · 해소'}</span></div>
            <div className="mt-0.5 text-slate-200">{a.msg}</div>
            {a.guide && a.active && <div className="mt-1 flex gap-1 text-[11px] text-slate-400"><Hammer size={14} strokeWidth={1.5} className="mt-px shrink-0" />{a.guide}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}

const POSTURE_KO: Record<string, string> = { STANDING: '입식 (서서)', SITTING: '좌식 (앉아서)', NONE: '무인' }
const SIDE_KO: Record<string, string> = { FRONT: '정면', BACK: '후면', LEFT: '좌측', RIGHT: '우측' }

const CONF_KO: Record<string, string> = { DATASHEET: '데이터시트', FIELD_MEASURED: '현장 실측', ASSUMED: '가정값' }

/** 제조사 모델 카드: 출처·자세·포트 운반체·공정 단계·출고 규칙 + 동일 클래스 모델 교체 */
function ModelCard() {
  const s = useWos()
  void s.modelsVer
  const node = s.layout.nodes.find(n => n.id === s.selected)!
  const sp = resolveSpec(node), m = sp.model
  const alts = modelsForClass(node.type)
  const lines = 3, units = 5
  const est = sp.process?.reduce((a, st) => a + (st.fixedSec ?? 0) + (st.perLineSec ?? 0) * lines + (st.perUnitSec ?? 0) * units, 0)
  const r = sp.outputRule
  return (
    <Section title="제조사 모델">
      <select value={m.modelId} disabled={alts.length < 2} onChange={e => s.swapModel(node.id, e.target.value)} className={`mb-2 w-full ${selectCls}`}>
        {alts.map(a => <option key={a.modelId} value={a.modelId}>{a.vendor} · {a.name}</option>)}
      </select>
      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        <span className="font-mono text-slate-400" title={m.description}>{m.modelId} v{m.version}</span>
        {m.virtual && <Meta>가상 데이터</Meta>}
        <Meta title={m.provenance.note}>{CONF_KO[m.provenance.confidence]} · {m.provenance.source}</Meta>
      </div>
      
      <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
        <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">치수 <span className="font-mono">{sp.w.toFixed(1)}×{sp.h.toFixed(1)}×{sp.z.toFixed(1)}m</span></div>
        <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">포트 <span className="font-mono">{sp.ports.map(p => `${p.direction === 'IN' ? '▶' : '◀'}${p.carrier ?? 'ANY'}`).join(' ') || '-'}</span></div>
        {sp.workstation && <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">자세 <b>{POSTURE_KO[sp.workstation.posture]}</b></div>}
        {sp.workstation && <div className="rounded-lg bg-slate-800 px-2.5 py-1.5">투입면 {SIDE_KO[sp.workstation.inductionSide ?? 'FRONT']}{sp.workstation.workHeightM ? ` · ${sp.workstation.workHeightM}m` : ''}</div>}
        {sp.clearances.length > 0 && <div className="col-span-2 rounded-lg bg-slate-800 px-2.5 py-1.5">클리어런스 {sp.clearances.map(c => `${c.kind} ${c.w.toFixed(1)}×${c.h.toFixed(1)}m`).join(' · ')}</div>}
      </div>
      {sp.process && sp.process.length > 0 && (
        <div className="mt-2">
          <div className="mb-1 flex justify-between text-[11px] text-slate-400"><span>공정 단계</span><span className="font-mono" title="3라인 · 5개 오더 기준">≈ {est?.toFixed(1)}s</span></div>
          <table className="w-full text-[11px]"><thead><tr className="text-slate-500"><th className="text-left font-normal">단계</th><th className="text-right font-normal">고정</th><th className="text-right font-normal">/라인</th><th className="text-right font-normal">/개</th><th className="text-right font-normal">CV</th></tr></thead>
            <tbody>{sp.process.map(st => (
              <tr key={st.step} className="border-t border-white/[0.06] text-slate-300"><td>{st.label ?? st.step}</td><td className="text-right font-mono">{st.fixedSec ?? 0}</td><td className="text-right font-mono">{st.perLineSec ?? 0}</td><td className="text-right font-mono">{st.perUnitSec ?? 0}</td><td className="text-right font-mono">{st.cv ?? 0.2}</td></tr>
            ))}</tbody></table>
          {sp.workstation?.posture === 'SITTING' && <KV k="자세 보정" v="시간 +6% · 피로 ×0.45" />}
          {sp.workstation?.posture === 'STANDING' && <KV k="자세 보정" v="피로 ×1.0 · 4h 최대" />}
        </div>
      )}
      {r && r.kind !== 'STANDARD' && (
        <div className="mt-3 rounded-lg border border-white/[0.06] bg-slate-800 p-3 text-[11px] text-slate-100">
          <div className="mb-1.5 text-xs font-medium">출고 규칙 · {ruleShort(r)}</div>
          {r.kind === 'DAS' && <ul className="space-y-0.5 text-slate-400">
            <li>셀 할당: {r.slotAssign === 'ORDER_FIXED' ? '오더 도착 시 셀 고정 예약' : '작업 시작 시 동적 할당'}</li>
            <li>출고: {r.releaseMode === 'SLOT_COMPLETE' ? '셀 완료 즉시' : `${r.batchSize}셀 모아 일괄`} · 셀 비우기 {r.slotClearSec}초</li>
            <li>셀 부족 시: {r.overflow === 'WAIT' ? '대기(상류 정지)' : r.overflow === 'NEXT_WALL' ? '다음 월로 우회' : '수작업 작업대로 우회'}</li>
            <li>지시 방식: {r.lightMode === 'PUT_TO_LIGHT' ? '표시등(Put-to-Light)' : '스캔 확인(+12%)'}</li>
          </ul>}
          {r.kind === 'DPS' && <ul className="space-y-0.5 text-slate-400">
            <li>존 이동: {r.zoneSkip ? '피킹 없는 존 건너뜀' : '모든 존 통과'} · 릴레이 {r.relaySec}초/존</li>
            <li>토트 용량 {r.toteCapacityL}L 초과 시: {r.splitOnFull ? `토트 분할(+${r.splitPenaltySec}초)` : '예외 수작업 처리(+30초)'}</li>
          </ul>}
        </div>
      )}
    </Section>
  )
}

/** 작업조 실시간: 상태별 인원 + 누적 시간 구성 + 오더당 이동거리 */
function CrewLive({ c, t }: { c: CrewRT<unknown>; t: number }) {
  const states: CrewState[] = ['CART', 'PICK', 'DROP', 'WAIT', 'WALK', 'IDLE']
  const now = Object.fromEntries(states.map(k => [k, 0])) as Record<CrewState, number>
  c.workers.forEach(w => now[crewPose(w, t, c.home).state]++)
  const tot = Object.values(c.stats.sec).reduce((a, b) => a + b, 0) || 1
  const st = c.stats
  return (
    <div className="mt-3">
      <div className="mb-2 flex h-2 overflow-hidden rounded-full">{states.map(k => <div key={k} style={{ width: `${(st.sec[k] / tot) * 100}%`, background: STATE_COLOR[k] }} />)}</div>
      <table className="w-full text-xs"><tbody>
        {states.map(k => (
          <tr key={k} className="h-6">
            <td><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: STATE_COLOR[k] }} /><span className="text-slate-300">{STATE_KO[k]}</span></td>
            <td className="text-right font-mono text-slate-100">{now[k]}명</td>
            <td className="w-14 text-right font-mono text-slate-400">{((st.sec[k] / tot) * 100).toFixed(0)}%</td>
          </tr>))}
      </tbody></table>
      <div className="my-2 h-px bg-white/[0.06]" />
      <KV k="운행 · 처리 오더" v={`${st.trips} · ${st.orders}`} />
      <KV k="카트 이동 · 빈손 복귀" v={`${(st.cartM / 1000).toFixed(2)} · ${(st.walkM / 1000).toFixed(2)} km`} />
      <KV k="오더당 이동거리" v={st.orders ? `${((st.cartM + st.walkM) / st.orders).toFixed(1)} m` : '-'} tone="signal" />
      <KV k="카트 적재 중" v={`${c.carried}건`} />
    </div>
  )
}
