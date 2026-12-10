import { Check, Columns2, FolderOpen, Gauge, Play, Save, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { fmtClock, fmtDur } from '../orders'
import { COUNT_KEYS, sizingValues } from '../runner'
import { useWos } from '../store'
import { Btn, KV, NumInput, Section, Slider, selectCls } from './ui'

const hm = (sec: number) => fmtClock(sec).slice(0, 5)

/** 진행 중인 장시간 작업 표시 */
export function BusyLine() {
  const busy = useWos(s => s.busy), cancel = useWos(s => s.cancelBusy)
  if (!busy) return null
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-[11px] text-slate-400"><span className="truncate">{busy.label}</span><button onClick={cancel} className="flex items-center gap-1 text-slate-400 hover:text-slate-100"><X size={12} />취소</button></div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-signal transition-[width] duration-200" style={{ width: `${busy.pct}%` }} /></div>
    </div>
  )
}

/** 시나리오: 현행·개선안 저장 → 같은 오더로 비교 */
export function ScenarioPanel() {
  const s = useWos()
  const busy = !!s.busy
  const ready = s.scenarios.filter(x => x.result).length
  return (<>
    <Section title="현재 구성 저장">
      <div className="flex gap-2">
        <Btn className="flex-1" onClick={() => s.saveScenario('ASIS')} title="현재 레이아웃·근무·파라미터를 현행으로 저장 (하나만 유지)"><Save size={14} strokeWidth={1.5} />현행</Btn>
        <Btn className="flex-1" onClick={() => s.saveScenario('TOBE')} title="현재 레이아웃·근무·파라미터를 개선안으로 추가"><Save size={14} strokeWidth={1.5} />개선안</Btn>
      </div>
    </Section>
    <Section title="시나리오" right={<span className="font-mono font-normal text-slate-500">{s.scenarios.length}</span>}>
      {s.scenarios.length === 0 ? <div className="text-xs text-slate-500">저장된 시나리오 없음</div> : (
        <ul className="space-y-1">{s.scenarios.map(sc => (
          <li key={sc.id} className="rounded-lg bg-slate-800 px-2.5 py-2 text-xs">
            <div className="flex items-center gap-2">
              <span className={`shrink-0 rounded px-1.5 py-px text-[10px] ring-1 ring-inset ${sc.role === 'ASIS' ? 'text-slate-300 ring-white/15' : 'text-accent ring-accent/40'}`}>{sc.role === 'ASIS' ? '현행' : '개선'}</span>
              <input value={sc.name} onChange={e => s.updateScenario(sc.id, { name: e.target.value })} className="min-w-0 flex-1 bg-transparent text-slate-100 focus:outline-none" />
              <button title="이 구성 불러오기" aria-label="불러오기" onClick={() => s.loadScenario(sc.id)} className="text-slate-400 hover:text-slate-100"><FolderOpen size={14} strokeWidth={1.5} /></button>
              <button title="삭제" aria-label="삭제" onClick={() => s.removeScenario(sc.id)} className="text-slate-500 hover:text-[#ff8589]"><Trash2 size={14} strokeWidth={1.5} /></button>
            </div>
            <div className="mt-1 flex justify-between font-mono text-[11px] text-slate-500">
              <span>설비 {sc.layout.nodes.length} · {Math.round(((sc.global.shiftStartMin ?? 540) / 60))}시 시작</span>
              {sc.result ? <span className="text-slate-300">완료 {hm(sc.result.sum.finish.mean)} · {sc.result.workers}명</span> : <span>미실행</span>}
            </div>
          </li>))}</ul>
      )}
      <div className="mt-3 flex gap-2">
        <Btn tone="run" className="flex-1" disabled={busy || s.scenarios.length < 2 || !s.orders.length} onClick={() => { s.runCompare().then(() => { if (useWos.getState().scenarios.filter(x => x.result).length >= 2) useWos.getState().setCompareOpen(true) }) }} title="같은 오더·같은 난수 시드로 모든 시나리오 실행"><Play size={14} strokeWidth={1.75} />비교 실행</Btn>
        <Btn tone="primary" className="flex-1" disabled={ready < 2} onClick={() => s.setCompareOpen(true)}><Columns2 size={14} strokeWidth={1.5} />비교표</Btn>
      </div>
      <BusyLine />
    </Section>
  </>)
}

/** 소요 산정: 인원·대수를 바꿔 가며 완주 → 마감을 지키는 최소값 */
export function SizingPanel() {
  const s = useWos()
  const cands = s.layout.nodes.flatMap(n => Object.keys(COUNT_KEYS).filter(k => typeof n.parameters[k] === 'number').map(k => ({ n, k })))
  const [sel, setSel] = useState(() => (cands[0] ? `${cands[0].n.id}|${cands[0].k}` : ''))
  const cur = cands.find(c => `${c.n.id}|${c.k}` === sel) ?? cands[0]
  const curV = cur ? (cur.n.parameters[cur.k] as number) : 0
  const [vals, setVals] = useState('')
  const values = (vals.trim() ? vals.split(/[,\s]+/).map(Number).filter(v => v > 0) : sizingValues(curV)).slice(0, 10)
  const res = s.sizing && cur && s.sizing.nodeId === cur.n.id && s.sizing.key === cur.k ? s.sizing : null
  if (!cur) return <div className="px-4 py-4 text-xs text-slate-500">인원·대수 항목이 있는 설비 없음</div>
  return (<>
    <Section title="대상">
      <select className={selectCls} value={`${cur.n.id}|${cur.k}`} onChange={e => { setSel(e.target.value); setVals('') }}>
        {cands.map(c => <option key={`${c.n.id}|${c.k}`} value={`${c.n.id}|${c.k}`}>{c.n.name} · {COUNT_KEYS[c.k]} ({c.n.parameters[c.k] as number})</option>)}
      </select>
      <label className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-300">
        <span>탐색 값</span>
        <input value={vals} placeholder={sizingValues(curV).join(', ')} onChange={e => setVals(e.target.value)} className="h-8 w-40 rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-right font-mono text-slate-100 placeholder:text-slate-500 focus:border-white/20 focus:outline-none" />
      </label>
      <Btn tone="run" className="mt-3 w-full" disabled={!!s.busy || !s.orders.length} onClick={() => s.runSizing(cur.n.id, cur.k, values)} title="값마다 같은 오더로 완주 (최대 3회 반복)"><Gauge size={14} strokeWidth={1.75} />산정 실행</Btn>
      <BusyLine />
    </Section>
    {res && (
      <Section title="결과" right={<span className="font-normal text-slate-500">기준: 준수 99.5%·연장 없음</span>}>
        <table className="w-full text-xs">
          <thead><tr className="h-7 text-left text-[11px] text-slate-500"><th className="font-normal">{COUNT_KEYS[res.key]}</th><th className="text-right font-normal">완료</th><th className="text-right font-normal">준수</th><th className="text-right font-normal">연장</th><th className="text-right font-normal">가동</th></tr></thead>
          <tbody>{res.rows.map(r => (
            <tr key={r.v} className={`h-7 border-t border-white/[0.06] font-mono ${r.v === res.pick ? 'text-signal' : 'text-slate-300'}`}>
              <td>{r.v}{r.v === curV ? <span className="ml-1 font-sans text-[10px] text-slate-500">현재</span> : ''}</td>
              <td className="text-right">{hm(r.finish)}</td>
              <td className={`text-right ${r.onTime < 99.5 ? 'text-[#ff8589]' : ''}`}>{r.onTime.toFixed(1)}</td>
              <td className={`text-right ${r.overtime > 60 ? 'text-warn' : ''}`}>{r.overtime > 60 ? `${Math.round(r.overtime / 60)}분` : '—'}</td>
              <td className="text-right">{(r.util * 100).toFixed(0)}%</td>
            </tr>))}</tbody>
        </table>
        <div className="mt-3 text-xs">
          {res.pick !== null
            ? <KV k="권장" v={`${res.pick} (${res.pick < curV ? `현재 대비 −${curV - res.pick}` : res.pick > curV ? `현재 대비 +${res.pick - curV}` : '현재와 같음'})`} tone="signal" />
            : <KV k="권장" v="탐색 범위 안에 없음 — 값을 늘려 다시 실행" tone="warn" />}
        </div>
        {res.pick !== null && res.pick !== curV && <Btn tone="primary" className="mt-2 w-full" onClick={() => s.setParam(cur.n.id, cur.k, res.pick!)}><Check size={14} strokeWidth={1.75} />{res.pick} 적용</Btn>}
      </Section>
    )}
  </>)
}

/** 현장 실적 보정 + 설비 가용도 */
export function CalibPanel() {
  const s = useWos()
  const g = s.global
  const [target, setTarget] = useState(s.fieldCal?.targetUph ?? 200)
  const c = s.fieldCal
  return (<>
    <Section title="현장 실적 보정">
      <NumInput label="실측 처리 능력 (오더/시간)" value={target} min={1} step={5} onChange={setTarget} />
      <Btn tone="run" className="mt-3 w-full" disabled={!!s.busy || !s.orders.length} onClick={() => s.runCalibration(target)} title="포화 조건에서 처리 능력이 실측과 같아지는 작업 효율 계수를 탐색"><Gauge size={14} strokeWidth={1.75} />보정 실행</Btn>
      <BusyLine />
      {c && <div className="mt-3">
        <KV k="상태" v={c.status === 'ok' ? '보정 완료' : c.status === 'equip' ? '설비 능력 부족' : '실측이 매우 낮음'} tone={c.status === 'ok' ? 'good' : 'warn'} />
        <KV k="작업 효율 계수" v={`${c.effPct}%`} tone="signal" />
        <KV k="모델 처리 능력" v={`${c.simUph.toFixed(0)} / 실측 ${c.targetUph}`} />
        <KV k="오차" v={`${c.errPct >= 0 ? '+' : ''}${c.errPct.toFixed(1)}%`} tone={Math.abs(c.errPct) <= 5 ? 'good' : 'warn'} />
        {c.status === 'equip' && <div className="mt-1 text-[11px] text-warn">사람 효율과 무관하게 설비가 상한(최대 {c.simUph.toFixed(0)}/시간)입니다. 자동 설비 사양을 확인하세요.</div>}
        {c.status === 'low' && <div className="mt-1 text-[11px] text-warn">효율 40%에서도 실측보다 빠릅니다. 인원·실측값을 확인하세요.</div>}
      </div>}
    </Section>
    <Section title="작업 효율">
      <Slider label="작업 효율 계수" value={g.laborEffPct ?? 100} min={40} max={200} step={1} unit="%" onChange={v => s.setGlobal({ laborEffPct: v })} help="사람 작업 시간 = 표준시간 ÷ 효율. 보정 실행 시 자동 설정" />
    </Section>
    <Section title="설비 가용도">
      <NumInput label="평균 고장 간격 (시간, 0=미반영)" value={g.mtbfH ?? 0} min={0} step={10} onChange={v => s.setGlobal({ mtbfH: v })} />
      <div className="h-2" />
      <NumInput label="평균 복구 시간 (분)" value={g.mttrMin ?? 15} min={1} step={5} onChange={v => s.setGlobal({ mttrMin: v })} />
      {(g.mtbfH ?? 0) > 0 && <div className="mt-2 font-mono text-[11px] text-slate-400">설비당 가용도 {((g.mtbfH! * 60) / (g.mtbfH! * 60 + (g.mttrMin ?? 15)) * 100).toFixed(1)}% · 정지 {fmtDur((g.mttrMin ?? 15) * 60)}/회</div>}
    </Section>
  </>)
}
