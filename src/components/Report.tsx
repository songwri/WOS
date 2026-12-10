import { Printer, X } from 'lucide-react'
import { useMemo } from 'react'
import { CATALOG } from '../catalog'
import { checkInputs } from '../guardrails'
import { resolveSpec } from '../models/registry'
import { fmtClock, fmtDur, fmtHM, PRESET_KO } from '../orders'
import { useWos } from '../store'
import { LogoMark } from './Logo'

const CONF_KO: Record<string, string> = { DATASHEET: '제조사 사양', FIELD_MEASURED: '현장 실측', ASSUMED: '가정값' }

/** 1장 요약 보고서 (인쇄 → PDF) */
export default function Report() {
  const s = useWos()
  const rep = s.simReport
  const g = s.global
  const snapshot = useMemo(() => {
    const svg = document.querySelector('[data-canvas] svg') as SVGSVGElement | null
    if (!svg) return ''
    const r = svg.getBoundingClientRect()
    const c = svg.cloneNode(true) as SVGSVGElement
    c.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`); c.setAttribute('width', '100%'); c.removeAttribute('class'); c.setAttribute('style', 'background:#0a0e18;display:block;border-radius:6px')
    return c.outerHTML
  }, [s.reportOpen])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.reportOpen) return null
  const r = rep?.report, rp = rep?.reps
  const guards = checkInputs(s.layout.nodes, g, s.orders, s.orderSource === 'imported' ? null : s.profile)
  const byType = new Map<string, number>()
  for (const n of s.layout.nodes) if (resolveSpec(n).category !== 'AUX') byType.set(CATALOG[n.type].label, (byType.get(CATALOG[n.type].label) ?? 0) + 1)
  const conf = new Map<string, number>()
  for (const n of s.layout.nodes) { const c = resolveSpec(n).model.provenance?.confidence ?? 'ASSUMED'; conf.set(c, (conf.get(c) ?? 0) + 1) }
  const people = r?.kpi.workers ?? 0
  const rows = r ? [...r.rows].filter(x => x.done > 0).sort((a, b) => b.util - a.util).slice(0, 10) : []
  const today = new Date()
  const td = 'border-b border-slate-200 py-1.5'
  const big = (label: string, value: string, sub: string, tone?: 'bad' | 'warn' | 'good') => (
    <div className="rounded-lg border border-slate-200 px-4 py-3">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={`mt-1 font-mono text-2xl font-semibold ${tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : tone === 'good' ? 'text-emerald-700' : 'text-slate-900'}`}>{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{sub}</div>
    </div>)
  return (
    <div className="print-root fixed inset-0 z-[60] overflow-y-auto bg-black/60 py-6" onClick={() => s.setReportOpen(false)}>
      <div className="no-print fixed right-6 top-6 z-10 flex gap-2">
        <button onClick={e => { e.stopPropagation(); window.print() }} className="flex h-9 items-center gap-2 rounded-lg bg-accent-fill px-4 text-xs font-medium text-white"><Printer size={14} strokeWidth={1.5} />인쇄 · PDF 저장</button>
        <button onClick={() => s.setReportOpen(false)} aria-label="닫기" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-200"><X size={16} strokeWidth={1.5} /></button>
      </div>
      <article className="print-area mx-auto w-[820px] rounded-xl bg-white px-10 py-9 text-[12px] leading-relaxed text-slate-800 shadow-2xl" onClick={e => e.stopPropagation()} style={{ colorScheme: 'light' }}>
        <header className="flex items-start justify-between border-b-2 border-slate-900 pb-4">
          <div>
            <div className="text-[11px] text-slate-500">물류센터 운영 시뮬레이션 결과</div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">{s.dxf?.name ?? '레이아웃'} · {PRESET_KO[s.profile.preset] ?? '오더'} {s.orders.length.toLocaleString()}건</h1>
          </div>
          <div className="flex items-center gap-3 text-right text-[11px] text-slate-500">
            <div>{today.getFullYear()}.{String(today.getMonth() + 1).padStart(2, '0')}.{String(today.getDate()).padStart(2, '0')}<br />{rp ? `${rp.finish.n}회 반복 · 95% 신뢰구간` : '실행 결과 없음'}</div>
            <LogoMark size={32} />
          </div>
        </header>

        {!r || !rp ? <p className="py-10 text-center text-slate-500">시뮬레이션 → 완주 실행 후 보고서가 채워집니다.</p> : <>
          <section className="mt-5 grid grid-cols-4 gap-3">
            {big('완료 시각', fmtClock(rp.finish.mean).slice(0, 5), rp.finish.n > 1 ? `± ${Math.round(rp.finish.ci / 60)}분 · ${fmtClock(rp.finish.lo).slice(0, 5)}~${fmtClock(rp.finish.hi).slice(0, 5)}` : '단일 실행')}
            {big('평균 UPH', rp.uph.mean.toFixed(0), `${rp.uph.n > 1 ? `± ${rp.uph.ci.toFixed(0)} · ` : ''}인당 ${(rp.uph.mean / Math.max(1, people)).toFixed(0)} (${people}명)`)}
            {big('마감 준수율', `${rp.onTime.mean.toFixed(1)}%`, `초과 평균 ${rp.late.mean.toFixed(1)}건 · 최대 ${rp.late.hi}건`, rp.onTime.mean >= 99.5 ? 'good' : rp.onTime.mean >= 97 ? 'warn' : 'bad')}
            {big('연장 근무', rp.overtime.mean > 0 ? fmtDur(rp.overtime.mean) : '없음', `근무 종료 ${fmtHM(g.shiftEndMin ?? 1080)} 기준`, rp.overtime.mean > 0 ? 'warn' : 'good')}
          </section>

          {snapshot && <section className="mt-5"><div className="mb-1.5 text-[11px] font-semibold text-slate-500">레이아웃</div><div dangerouslySetInnerHTML={{ __html: snapshot }} /></section>}

          <section className="mt-5 grid grid-cols-2 gap-6">
            <div>
              <h2 className="mb-1.5 text-[11px] font-semibold text-slate-500">운영 조건</h2>
              <table className="w-full"><tbody>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>근무</td><td className={`${td} text-right font-mono`}>{fmtHM(g.shiftStartMin ?? 540)} ~ {fmtHM(g.shiftEndMin ?? 1080)}</td></tr>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>휴게</td><td className={`${td} text-right`}>{(g.breaks ?? []).map(b => `${b.label ?? '휴게'} ${fmtHM(b.startMin)} ${b.durMin}분`).join(' · ') || '없음'}{g.breakMode === 'STAGGER' ? ' (절반 교대)' : ''}</td></tr>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>오더</td><td className={`${td} text-right`}>{s.orderSource === 'imported' ? `고객 데이터 ${s.importInfo?.name ?? ''}` : `${PRESET_KO[s.profile.preset] ?? '사용자 정의'} · 배수 ×${s.profile.peakFactor}`}</td></tr>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>오더 · 라인</td><td className={`${td} text-right font-mono`}>{s.orders.length.toLocaleString()} · {s.orders.reduce((a, o) => a + o.lines, 0).toLocaleString()}</td></tr>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>택배사 마감</td><td className={`${td} text-right`}>{s.profile.carriers.map(c => `${c.name} ${fmtHM(c.cutoffMin)}`).join(' · ')}</td></tr>
                <tr><td className={`${td} whitespace-nowrap pr-4`}>설비</td><td className={`${td} text-right`}>{[...byType.entries()].map(([k, v]) => `${k} ${v}`).join(' · ')}</td></tr>
              </tbody></table>
            </div>
            <div>
              <h2 className="mb-1.5 text-[11px] font-semibold text-slate-500">설비별 가동률 (상위 10)</h2>
              <table className="w-full"><tbody>
                {rows.map(x => { const b = rp.nodeUtil[x.id]; return (
                  <tr key={x.id}><td className={`${td} max-w-[200px] truncate`}>{x.name}</td>
                    <td className={`${td} w-24`}><div className="h-1.5 rounded bg-slate-100"><div className="h-full rounded" style={{ width: `${Math.min(100, (b?.mean ?? x.util) * 100)}%`, background: (b?.mean ?? x.util) >= 0.85 ? '#e5484d' : '#1570d6' }} /></div></td>
                    <td className={`${td} w-20 text-right font-mono`}>{((b?.mean ?? x.util) * 100).toFixed(0)}%{b && b.n > 1 ? ` ±${(b.ci * 100).toFixed(0)}` : ''}</td></tr>) })}
              </tbody></table>
            </div>
          </section>

          <section className="mt-5 grid grid-cols-2 gap-6">
            <div>
              <h2 className="mb-1.5 text-[11px] font-semibold text-slate-500">병목 · 개선 제안</h2>
              {r.advice.length ? <ol className="list-decimal space-y-1 pl-4">{r.advice.slice(0, 5).map((a, i) => <li key={i}>{a}</li>)}</ol> : <p>병목 없음</p>}
              <h2 className="mb-1.5 mt-4 text-[11px] font-semibold text-slate-500">동선 · 교통</h2>
              <p>교통 대기 누계 {fmtDur(r.traffic.holdSec)} · 양보 {r.traffic.yields.toLocaleString()}회 · 우회 {r.traffic.replans}회 · 교착 해소 {r.traffic.deadlocks}회 · 통로 {r.traffic.aisles}개</p>
            </div>
            <div>
              <h2 className="mb-1.5 text-[11px] font-semibold text-slate-500">입력 근거 · 점검</h2>
              <p>설비 모델: {[...conf.entries()].map(([k, v]) => `${CONF_KO[k] ?? k} ${v}`).join(' · ')}</p>
              {guards.length ? <ul className="mt-1 space-y-0.5">{guards.slice(0, 6).map((x, i) => <li key={i} className={x.level === 'bad' ? 'text-red-600' : 'text-amber-700'}>· {x.msg}</li>)}{guards.length > 6 && <li className="text-slate-500">외 {guards.length - 6}건</li>}</ul> : <p className="mt-1 text-emerald-700">입력 경고 없음</p>}
              <h2 className="mb-1.5 mt-4 text-[11px] font-semibold text-slate-500">전제</h2>
              <ul className="space-y-0.5 text-slate-600">
                <li>· 같은 오더로 난수 시드만 바꿔 {rp.finish.n}회 반복한 평균</li>
                <li>· 보충·입고 작업, 설비 랜덤 고장은 미반영</li>
                <li>· 이송 AMR 주행 거리는 할당 가중치 기반 추정</li>
              </ul>
            </div>
          </section>
        </>}
      </article>
    </div>
  )
}
