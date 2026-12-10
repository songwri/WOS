import { Check, ChevronLeft, ChevronRight, FileCode2, FileText, Play, X, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CATALOG } from '../catalog'
import { checkInputs } from '../guardrails'
import { resolveSpec } from '../models/registry'
import { fmtClock, fmtDur } from '../orders'
import { useWos } from '../store'
import { ProfileEditor, ShiftEditor } from './OrderSetup'
import { Btn, FileBtn, KV, Section } from './ui'

const STEPS = ['도면', '근무', '오더', '점검', '실행'] as const

/** 빠른 시작: 도면 → 근무 → 오더 → 점검 → 실행·보고서 */
export default function Wizard() {
  const s = useWos()
  const [step, setStep] = useState(0)
  const guards = useMemo(() => checkInputs(s.layout.nodes, s.global, s.orders, s.orderSource === 'imported' ? null : s.profile), [s.layout.nodes, s.global, s.orders, s.profile, s.orderSource])
  if (!s.wizard) return null
  const byType = new Map<string, number>()
  for (const n of s.layout.nodes) if (resolveSpec(n).category !== 'AUX') byType.set(CATALOG[n.type].label, (byType.get(CATALOG[n.type].label) ?? 0) + 1)
  const rp = s.simReport?.reps
  const run = () => { if (s.mode !== 'SIM') s.setMode('SIM'); s.fastRun() }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => s.setWizard(false)}>
      <div role="dialog" aria-label="빠른 시작" className="flex h-[640px] w-[760px] overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-900 text-slate-100 shadow-2xl" onClick={e => e.stopPropagation()}>
        <nav className="flex w-44 shrink-0 flex-col gap-1 border-r border-white/[0.06] bg-slate-950 p-3">
          <div className="mb-3 px-2 pt-1 text-xs font-semibold text-slate-300">빠른 시작</div>
          {STEPS.map((l, i) => (
            <button key={l} onClick={() => setStep(i)} aria-current={step === i ? 'step' : undefined}
              className={`flex h-9 items-center gap-2.5 rounded-lg px-2 text-xs transition-colors duration-150 ${step === i ? 'bg-accent/15 text-accent' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'}`}>
              <span className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] ${i < step ? 'bg-good/20 text-good' : step === i ? 'bg-accent text-white' : 'bg-slate-800 text-slate-500'}`}>{i < step ? <Check size={11} strokeWidth={2} /> : i + 1}</span>{l}
            </button>))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
            <div className="text-sm font-semibold">{step + 1}. {STEPS[step]}</div>
            <button onClick={() => s.setWizard(false)} aria-label="닫기" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"><X size={16} strokeWidth={1.5} /></button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {step === 0 && <>
              <Section title="도면 불러오기">
                <div className="flex gap-2">
                  <FileBtn accept=".dxf" onFile={f => f.text().then(t => s.importDxfText(t, f.name))}><FileCode2 size={14} strokeWidth={1.5} />DXF 열기</FileBtn>
                  <Btn onClick={s.loadVirtualDxf} className="flex-1">가상 센터</Btn>
                  <Btn onClick={() => s.loadSample('basic')} className="flex-1">기본 샘플</Btn>
                </div>
              </Section>
              <Section title="자동 배치 결과">
                <KV k="도면" v={s.dxf?.name ?? '직접 구성'} />
                <KV k="크기" v={`${s.layout.widthMeters} × ${s.layout.heightMeters} m`} />
                <KV k="배치 검증" v={s.issues.length ? `이슈 ${s.issues.length}` : '정상'} tone={s.issues.length ? 'bad' : 'good'} />
                {s.dxf?.report?.unmatched.length ? <KV k="미매핑 블록" v={s.dxf.report.unmatched.map(u => u.name).join(', ')} tone="warn" /> : null}
                <div className="my-2 h-px bg-white/[0.06]" />
                {[...byType.entries()].map(([k, v]) => <KV key={k} k={k} v={`${v}`} />)}
              </Section>
            </>}
            {step === 1 && <ShiftEditor />}
            {step === 2 && <ProfileEditor compact />}
            {step === 3 && <>
              <Section title="입력 점검" right={<span className="font-normal text-slate-500">{guards.length ? `경고 ${guards.length}` : '정상'}</span>}>
                {guards.length === 0 ? <div className="text-xs text-good">파라미터 · 근무 · 오더 모두 일반 범위</div> :
                  <ul className="space-y-2 text-xs">{guards.map((g, i) => <li key={i} className="flex gap-2"><span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${g.level === 'bad' ? 'bg-bad' : 'bg-warn'}`} /><span>{g.msg}{g.range && <span className="block text-[11px] text-slate-500">{g.range}</span>}</span></li>)}</ul>}
              </Section>
              <Section title="배치 검증" right={<span className="font-normal text-slate-500">{s.issues.length ? `이슈 ${s.issues.length}` : '정상'}</span>}>
                {s.issues.length === 0 ? <div className="text-xs text-good">간섭 · 통로 · 클리어런스 위반 없음</div> :
                  <ul className="space-y-1.5 text-xs">{s.issues.slice(0, 12).map(i => <li key={i.id} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-bad" />{i.msg}</li>)}</ul>}
                {s.issues.length > 0 && <Btn className="mt-3" onClick={() => { s.setWizard(false); s.setMode('DESIGN') }}>모델링에서 수정</Btn>}
              </Section>
            </>}
            {step === 4 && <>
              <Section title="반복 실행">
                <div className="mb-3 flex h-8 items-center rounded-lg bg-slate-800 p-0.5">{[1, 3, 5, 10].map(n => <button key={n} onClick={() => s.setReps(n)} className={`h-7 flex-1 rounded-md font-mono text-[11px] transition-colors duration-150 ${s.reps === n ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{n}회</button>)}</div>
                <Btn tone="run" className="w-full" disabled={s.simProgress !== null || !s.orders.length} onClick={run}><Zap size={14} strokeWidth={1.75} />완주 실행</Btn>
                {s.simProgress !== null && <div className="mt-2"><div className="h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-signal" style={{ width: `${s.simProgress}%` }} /></div><div className="mt-1 text-right font-mono text-[11px] text-slate-400">{s.simProgress}%</div></div>}
              </Section>
              {rp && s.simProgress === null && <Section title="결과" right={<span className="font-normal text-slate-500">{rp.finish.n}회 평균 ± 95%</span>}>
                <KV k="완료 시각" v={`${fmtClock(rp.finish.mean).slice(0, 5)}${rp.finish.n > 1 ? ` ± ${Math.round(rp.finish.ci / 60)}분` : ''}`} />
                <KV k="평균 UPH" v={`${rp.uph.mean.toFixed(0)}${rp.uph.n > 1 ? ` ± ${rp.uph.ci.toFixed(0)}` : ''}`} tone="signal" />
                <KV k="마감 준수율" v={`${rp.onTime.mean.toFixed(1)}%`} tone={rp.onTime.mean >= 99.5 ? 'good' : rp.onTime.mean >= 97 ? 'warn' : 'bad'} />
                <KV k="연장 근무" v={rp.overtime.mean > 0 ? fmtDur(rp.overtime.mean) : '없음'} tone={rp.overtime.mean > 0 ? 'warn' : 'good'} />
                <div className="mt-3 flex gap-2">
                  <Btn tone="primary" className="flex-1" onClick={() => { s.setWizard(false); s.setReportOpen(true) }}><FileText size={14} strokeWidth={1.5} />보고서</Btn>
                  <Btn className="flex-1" onClick={() => { s.setWizard(false); const keep = s.simReport; s.setMode('SIM'); s.initEngine('sim'); useWos.setState({ simReport: keep }); s.setSpeed(60); s.play(true) }}><Play size={14} strokeWidth={1.5} />재생으로 보기</Btn>
                </div>
              </Section>}
            </>}
          </div>
          <footer className="flex h-14 shrink-0 items-center justify-between border-t border-white/[0.06] px-4">
            <Btn tone="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeft size={14} strokeWidth={1.5} />이전</Btn>
            {step < STEPS.length - 1 && <Btn tone="primary" onClick={() => setStep(step + 1)}>다음<ChevronRight size={14} strokeWidth={1.5} /></Btn>}
          </footer>
        </div>
      </div>
    </div>
  )
}
