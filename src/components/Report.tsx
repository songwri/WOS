import { Printer, X } from 'lucide-react'
import { useMemo } from 'react'
import { CATALOG } from '../catalog'
import { checkInputs } from '../guardrails'
import { resolveSpec } from '../models/registry'
import { fmtClock, fmtDur, fmtHM, PRESET_KO } from '../orders'
import type { Band } from '../stats'
import { useWos } from '../store'
import { LogoMark } from './Logo'
import { ProgressChart } from './ProgressChart'
import { CompareBody } from './Compare'

const CONF_KO: Record<string, string> = { DATASHEET: '제조사 사양', FIELD_MEASURED: '현장 실측', ASSUMED: '가정값' }
const hm = (sec: number) => fmtClock(sec).slice(0, 5)

/** 운영 시뮬레이션 결과 보고서 — 결론 → 출고 진행 곡선 → 지표표 → 마감 차수 → 설비 → 근거 순 (인쇄 → PDF) */
export default function Report() {
  const s = useWos()
  const g = s.global
  const snapshot = useMemo(() => {
    const svg = document.querySelector('[data-canvas] svg') as SVGSVGElement | null
    if (!svg) return ''
    const r = svg.getBoundingClientRect()
    const c = svg.cloneNode(true) as SVGSVGElement
    c.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`); c.setAttribute('width', '100%'); c.removeAttribute('class'); c.setAttribute('style', 'background:#0a0e18;display:block;border-radius:4px')
    return c.outerHTML
  }, [s.reportOpen])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.reportOpen) return null
  const r = s.simReport?.report, rp = s.simReport?.reps
  const e = s.sim
  const guards = checkInputs(s.layout.nodes, g, s.orders, s.orderSource === 'imported' ? null : s.profile)
  const startMin = g.shiftStartMin ?? 540, endSec = ((g.shiftEndMin ?? 1080) - startMin) * 60
  const byType = new Map<string, number>()
  for (const n of s.layout.nodes) if (resolveSpec(n).category !== 'AUX') byType.set(CATALOG[n.type].label, (byType.get(CATALOG[n.type].label) ?? 0) + 1)
  const conf = new Map<string, number>()
  for (const n of s.layout.nodes) { const c = resolveSpec(n).model.virtual ? 'ASSUMED' : resolveSpec(n).model.provenance?.confidence ?? 'ASSUMED'; conf.set(c, (conf.get(c) ?? 0) + 1) }
  const people = r?.kpi.workers ?? 0
  const cmp = s.scenarios.filter((x): x is typeof x & { result: NonNullable<typeof x.result> } => !!x.result)
  const util = r ? [...r.rows].filter(x => x.done > 0).map(x => ({ ...x, u: rp?.nodeUtil[x.id]?.mean ?? x.util, ci: rp?.nodeUtil[x.id]?.ci ?? 0 })).sort((a, b) => b.u - a.u).slice(0, 8) : []

  // 마감 차수별 결과 (첫 시드 실행 기준)
  const tasks = e?.tasks ?? []
  const groups = new Map<string, { cut: number; n: number; last: number; late: number }>()
  for (const t of tasks) {
    // 접수가 당일 마감을 넘겨 익일 마감으로 이월된 오더는 별도 행
    const nextDay = startMin * 60 + t.order.cutoffSec >= 86400
    const k = t.order.priority === 'URGENT' ? '긴급' : `${t.order.carrier ?? hm(t.order.cutoffSec)}${nextDay ? ' (익일 이월)' : ''}`
    const q = groups.get(k) ?? { cut: t.order.cutoffSec, n: 0, last: 0, late: 0 }
    q.n++; q.cut = k === '긴급' ? 0 : Math.min(q.cut, t.order.cutoffSec)
    if (t.doneAt !== undefined) { q.last = Math.max(q.last, t.doneAt); if (t.doneAt > t.order.cutoffSec) q.late++ }
    groups.set(k, q)
  }
  const cuts = [...groups.entries()].sort((a, b) => (a[0] === '긴급' ? -1 : b[0] === '긴급' ? 1 : a[1].cut - b[1].cut))

  // 결론 문장
  const findings: { tone: 'ok' | 'warn' | 'bad'; text: string }[] = []
  if (r && rp) {
    findings.push({ tone: 'ok', text: `${s.orders.length.toLocaleString()}건을 ${fmtHM(startMin)} 시작 기준 ${hm(rp.finish.mean)}에 모두 처리합니다${rp.finish.n > 1 ? ` (${rp.finish.n}회 반복, 95% 구간 ±${Math.round(rp.finish.ci / 60)}분)` : ''}.` })
    findings.push(rp.overtime.mean > 0
      ? { tone: 'warn', text: `근무 종료 ${fmtHM(g.shiftEndMin ?? 1080)}보다 ${fmtDur(rp.overtime.mean)} 늦게 끝나 연장 근무가 필요합니다.` }
      : { tone: 'ok', text: `근무 종료 ${fmtHM(g.shiftEndMin ?? 1080)} 전에 끝나며 여유는 ${fmtDur(endSec - rp.finish.mean)}입니다.` })
    const lateCuts = cuts.filter(([, q]) => q.late > 0)
    findings.push(lateCuts.length
      ? { tone: rp.onTime.mean >= 99.5 ? 'warn' : 'bad', text: `마감 준수율 ${rp.onTime.mean.toFixed(1)}%. 초과는 ${lateCuts.map(([k, q]) => `${k} ${q.late}건`).join(', ')}에서 발생합니다.` }
      : { tone: 'ok', text: `모든 마감 차수를 지킵니다 (준수율 ${rp.onTime.mean.toFixed(1)}%).` })
    if (util[0]) findings.push({ tone: util[0].u >= 0.85 ? 'bad' : util[0].u >= 0.7 ? 'warn' : 'ok', text: `가동률이 가장 높은 설비는 ${util[0].name} ${(util[0].u * 100).toFixed(0)}%입니다${util[0].u >= 0.85 ? ' — 물량 증가 시 먼저 병목이 됩니다' : ''}.` })
  }

  // 지표표
  const judge = (ok: boolean, warn: boolean) => ok ? ['충족', 'text-emerald-700'] : warn ? ['주의', 'text-amber-700'] : ['미달', 'text-red-600']
  const metric = (name: string, b: Band, f: (v: number) => string, basis: string, j: string[], fci: (v: number) => string = f) => ({ name, mean: f(b.mean), ci: b.n > 1 ? `± ${fci(b.ci)}` : '—', range: b.n > 1 ? `${f(b.lo)} ~ ${f(b.hi)}` : '—', basis, j })
  const rows = r && rp ? [
    metric('완료 시각', rp.finish, v => hm(v), `근무 종료 ${fmtHM(g.shiftEndMin ?? 1080)}`, judge(rp.finish.hi <= endSec, rp.finish.mean <= endSec), v => `${Math.round(v / 60)}분`),
    metric('마감 준수율', rp.onTime, v => `${v.toFixed(1)}%`, '99.5% 이상', judge(rp.onTime.lo >= 99.5, rp.onTime.mean >= 97)),
    metric('마감 초과', rp.late, v => `${v.toFixed(v % 1 ? 1 : 0)}건`, '0건', judge(rp.late.hi === 0, rp.late.mean < 5)),
    metric('평균 처리량', rp.uph, v => `${v.toFixed(0)} UPH`, '—', ['', '']),
    metric('인당 처리량', { ...rp.uph, mean: rp.uph.mean / Math.max(1, people), ci: rp.uph.ci / Math.max(1, people), lo: rp.uph.lo / Math.max(1, people), hi: rp.uph.hi / Math.max(1, people) }, v => `${v.toFixed(1)} UPH`, `${people}명 기준`, ['', '']),
    metric('연장 근무', rp.overtime, v => (v > 0 ? fmtDur(v) : '없음'), '없음', judge(rp.overtime.hi === 0, rp.overtime.mean === 0), v => `${Math.round(v / 60)}분`),
  ] : []

  return (
    <div className="print-root fixed inset-0 z-[60] overflow-y-auto bg-black/60 py-6" onClick={() => s.setReportOpen(false)}>
      <div className="no-print fixed right-6 top-6 z-10 flex gap-2">
        <button onClick={ev => { ev.stopPropagation(); window.print() }} className="flex h-9 items-center gap-2 rounded-lg bg-accent-fill px-4 text-xs font-medium text-white"><Printer size={14} strokeWidth={1.5} />인쇄 · PDF 저장</button>
        <button onClick={() => s.setReportOpen(false)} aria-label="닫기" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-200"><X size={16} strokeWidth={1.5} /></button>
      </div>
      <article className="print-area mx-auto w-[820px] bg-white px-12 py-10 text-[12px] leading-relaxed text-slate-800 shadow-2xl" onClick={ev => ev.stopPropagation()} style={{ colorScheme: 'light' }}>
        <header className="flex items-end justify-between border-b border-slate-900 pb-3">
          <div>
            <div className="text-[11px] tracking-normal text-slate-500">운영 시뮬레이션 결과 보고</div>
            <h1 className="mt-0.5 text-[19px] font-bold text-slate-900">{s.dxf?.name ?? '레이아웃'}</h1>
          </div>
          <div className="flex items-end gap-3 text-right text-[11px] leading-snug text-slate-500">
            <div>{new Date().toLocaleDateString('ko-KR')}<br />{rp ? `난수 시드 ${rp.finish.n}회 반복` : ''}</div>
            <LogoMark size={26} />
          </div>
        </header>
        <p className="mt-2 text-[11px] text-slate-500">
          근무 {fmtHM(startMin)}~{fmtHM(g.shiftEndMin ?? 1080)} · 휴게 {(g.breaks ?? []).map(b => `${fmtHM(b.startMin)} ${b.durMin}분`).join(', ') || '없음'}{g.breakMode === 'STAGGER' ? ' (절반 교대)' : ''} · 오더 {s.orders.length.toLocaleString()}건 ({s.orderSource === 'imported' ? `고객 데이터 ${s.importInfo?.name ?? ''}` : `${PRESET_KO[s.profile.preset] ?? '사용자 정의'}, 배수 ×${s.profile.peakFactor}`}) · 라인 {s.orders.reduce((a, o) => a + o.lines, 0).toLocaleString()} · 인원 {people}명
        </p>

        {!r || !rp ? <p className="py-16 text-center text-slate-500">시뮬레이션 → 완주 실행 후 작성됩니다.</p> : <>
          <H n={1}>결론</H>
          <ol className="space-y-1.5">
            {findings.map((f, i) => (
              <li key={i} className="flex gap-3">
                <span className={`mt-[3px] w-[3px] shrink-0 self-stretch rounded-full ${f.tone === 'bad' ? 'bg-red-500' : f.tone === 'warn' ? 'bg-amber-500' : 'bg-emerald-600'}`} />
                <span className="text-[13px] text-slate-900">{f.text}</span>
              </li>))}
          </ol>

          <H n={2}>출고 진행</H>
          <ProgressChart tasks={tasks} endSec={endSec} cuts={cuts.filter(([k, q]) => k !== '긴급' && startMin * 60 + q.cut < 86400).map(([k, q]) => ({ name: k, t: q.cut }))} breaks={(g.breaks ?? []).map(b => ({ t: b.startMin * 60 - startMin * 60, d: b.durMin * 60 }))} total={s.orders.length} />

          <H n={3}>핵심 지표</H>
          <table className="w-full border-collapse">
            <thead><tr className="border-b border-slate-900 text-left text-[11px] text-slate-500">
              <th className="py-1.5 font-medium">지표</th><th className="py-1.5 text-right font-medium">평균</th><th className="py-1.5 text-right font-medium">95% 구간</th><th className="py-1.5 text-right font-medium">최소 ~ 최대</th><th className="py-1.5 pl-6 font-medium">기준</th><th className="py-1.5 text-right font-medium">판정</th>
            </tr></thead>
            <tbody>{rows.map(m => (
              <tr key={m.name} className="border-b border-slate-200">
                <td className="py-1.5">{m.name}</td><td className="py-1.5 text-right font-mono font-semibold text-slate-900">{m.mean}</td>
                <td className="py-1.5 text-right font-mono text-slate-500">{m.ci}</td><td className="py-1.5 text-right font-mono text-slate-500">{m.range}</td>
                <td className="py-1.5 pl-6 text-slate-500">{m.basis}</td><td className={`py-1.5 text-right font-medium ${m.j[1] ?? ''}`}>{m.j[0]}</td>
              </tr>))}</tbody>
          </table>

          <H n={4}>마감 차수별 결과</H>
          <table className="w-full border-collapse">
            <thead><tr className="border-b border-slate-900 text-left text-[11px] text-slate-500">
              <th className="py-1.5 font-medium">차수</th><th className="py-1.5 text-right font-medium">마감</th><th className="py-1.5 text-right font-medium">오더</th><th className="py-1.5 text-right font-medium">마지막 완료</th><th className="py-1.5 text-right font-medium">여유</th><th className="py-1.5 text-right font-medium">초과</th>
            </tr></thead>
            <tbody>{cuts.map(([k, q]) => (
              <tr key={k} className="border-b border-slate-200">
                <td className="py-1.5">{k}</td>
                <td className="py-1.5 text-right font-mono">{k === '긴급' ? '접수 후 60분' : `${q.cut >= 86400 - startMin * 60 ? '익일 ' : ''}${hm(q.cut)}`}</td>
                <td className="py-1.5 text-right font-mono">{q.n.toLocaleString()}</td>
                <td className="py-1.5 text-right font-mono">{q.last ? hm(q.last) : '—'}</td>
                <td className={`py-1.5 text-right font-mono ${k !== '긴급' && q.cut - q.last < 0 ? 'text-red-600' : 'text-slate-500'}`}>{k === '긴급' || !q.last ? '—' : `${q.cut - q.last < 0 ? '-' : ''}${fmtDur(Math.abs(q.cut - q.last))}`}</td>
                <td className={`py-1.5 text-right font-mono ${q.late ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{q.late}</td>
              </tr>))}</tbody>
          </table>
          <p className="mt-1 text-[10px] text-slate-400">첫 번째 반복 실행 기준</p>

          <div className="mt-6 grid grid-cols-[1fr_1fr] gap-8">
            <div>
              <H n={5} tight>설비 가동률</H>
              <table className="w-full border-collapse"><tbody>
                {util.map(x => (
                  <tr key={x.id} className="border-b border-slate-200">
                    <td className="max-w-[190px] truncate py-1.5 pr-2">{x.name}</td>
                    <td className="w-20 py-1.5"><div className="h-1 bg-slate-100"><div className="h-full" style={{ width: `${Math.min(100, x.u * 100)}%`, background: x.u >= 0.85 ? '#e5484d' : '#1570d6' }} /></div></td>
                    <td className="w-16 py-1.5 text-right font-mono">{(x.u * 100).toFixed(0)}%{x.ci > 0.005 ? <span className="text-slate-400"> ±{(x.ci * 100).toFixed(0)}</span> : ''}</td>
                  </tr>))}
              </tbody></table>
            </div>
            <div>
              <H n={6} tight>개선 제안</H>
              {r.advice.length ? <ol className="list-decimal space-y-1 pl-4">{r.advice.slice(0, 4).map((a, i) => <li key={i}>{a}</li>)}</ol> : <p>현재 물량에서 병목 없음</p>}
              <p className="mt-3 text-slate-600">동선: 교통 대기 누계 {fmtDur(r.traffic.holdSec)}, 양보 {r.traffic.yields.toLocaleString()}회, 우회 {r.traffic.replans}회, 교착 해소 {r.traffic.deadlocks}회.</p>
            </div>
          </div>

          {cmp.length >= 2 && <CompareBody list={cmp} roi={s.roi} total={s.orders.length} n0={7} />}

          <div className="mt-6 grid grid-cols-[1.25fr_1fr] gap-8">
            <div>
              <H n={cmp.length >= 2 ? 11 : 7} tight>레이아웃</H>
              {snapshot ? <div dangerouslySetInnerHTML={{ __html: snapshot }} /> : <p className="text-slate-500">캔버스 없음</p>}
              <p className="mt-1.5 text-[11px] text-slate-500">{[...byType.entries()].map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
            </div>
            <div>
              <H n={cmp.length >= 2 ? 12 : 8} tight>입력 근거와 전제</H>
              <p>설비 모델 근거: {[...conf.entries()].map(([k, v]) => `${CONF_KO[k] ?? k} ${v}`).join(', ')}</p>
              {guards.length > 0 && <ul className="mt-1 space-y-0.5">{guards.slice(0, 5).map((x, i) => <li key={i} className={x.level === 'bad' ? 'text-red-600' : 'text-amber-700'}>– {x.msg}</li>)}</ul>}
              <ul className="mt-2 space-y-0.5 text-slate-600">
                <li>– 같은 오더로 난수 시드만 바꿔 {rp.finish.n}회 반복한 결과</li>
                <li>– 작업 효율 계수 {g.laborEffPct ?? 100}%{s.fieldCal?.status === 'ok' ? ` (현장 실측 ${s.fieldCal.targetUph}오더/시간에 보정, 오차 ${s.fieldCal.errPct >= 0 ? '+' : ''}${s.fieldCal.errPct.toFixed(1)}%)` : ' (현장 보정 전)'}</li>
                <li>– {(g.mtbfH ?? 0) > 0 ? `자동 설비 무작위 고장 반영: 평균 ${g.mtbfH}시간마다 ${g.mttrMin ?? 15}분 정지 (첫 실행 ${r.stops}회)` : '설비 무작위 고장 미반영'}</li>
                <li>– 보충·입고 작업은 미반영</li>
                <li>– 이송 AMR 주행 거리는 할당 가중치 기반 추정</li>
              </ul>
            </div>
          </div>
        </>}
      </article>
    </div>
  )
}

const H = ({ n, children, tight }: { n: number; children: string; tight?: boolean }) => (
  <h2 className={`${tight ? 'mb-2' : 'mb-2 mt-6'} flex items-baseline gap-2 text-[13px] font-bold text-slate-900`}><span className="font-mono text-[11px] font-medium text-slate-400">{n}</span>{children}</h2>
)
