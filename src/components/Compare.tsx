import { Printer, X } from 'lucide-react'
import { fmtClock, fmtDur, fmtHM } from '../orders'
import { laborDay, shiftLenSec, type Roi, type Scenario } from '../runner'
import { useWos } from '../store'
import { LogoMark } from './Logo'

const hm = (sec: number) => fmtClock(sec).slice(0, 5)
const won = (v: number) => (Math.abs(v) >= 1e8 ? `${(v / 1e8).toFixed(2)}억` : `${Math.round(v / 1e4).toLocaleString()}만`)
export const SC_COLORS = ['#64748b', '#1570d6', '#ff6d0f', '#0f9d58', '#8b5cf6']

type Done = Scenario & { result: NonNullable<Scenario['result']> }
/** 비교 계산: 현행(As-Is) 대비 개선안의 차이와 투자 회수 */
export function compareRows(list: Done[], roi: Roi) {
  const base = list.find(x => x.role === 'ASIS') ?? list[0]
  const calc = (sc: Done) => {
    const r = sc.result, s = r.sum
    const lab = laborDay(r.workers, sc.global, s.overtime.mean, roi)
    return { sc, r, s, lab, annual: lab.cost * roi.days }
  }
  const rows = list.map(calc)
  const b = rows.find(x => x.sc.id === base.id)!
  const roiOf = (x: ReturnType<typeof calc>) => {
    const saving = b.annual - x.annual
    return { saving, payback: x.sc.capexEok > 0 && saving > 0 ? (x.sc.capexEok * 1e8) / saving : null }
  }
  return { base: b, rows, roiOf }
}

/** 출고 진행 비교: 시나리오별 완료 누계 */
function CompareChart({ list, total }: { list: Done[]; total: number }) {
  const W = 724, H = 200, L = 44, R = 12, T = 24, B = 24
  const base = list.find(x => x.role === 'ASIS') ?? list[0]
  const endSec = shiftLenSec(base.global)
  const span = Math.ceil(Math.max(endSec, ...list.map(x => x.result.done.at(-1) ?? 0)) / 3600) * 3600 || 3600
  const N = Math.max(1, total)
  const x = (t: number) => L + (t / span) * (W - L - R), y = (v: number) => T + (1 - v / N) * (H - T - B)
  const step = (ts: number[]) => { let d = `M${x(0)},${y(0)}`; ts.forEach((t, i) => { d += `H${x(t).toFixed(1)}V${y(i + 1).toFixed(1)}` }); return d }
  const ticks = Array.from({ length: span / 3600 + 1 }, (_, i) => i * 3600)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block">
      {[0.5, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={y(N * f)} y2={y(N * f)} stroke="#e2e8f0" /><text x={L - 6} y={y(N * f) + 3} textAnchor="end" fontSize={9} fill="#94a3b8" fontFamily="ui-monospace,monospace">{Math.round(N * f).toLocaleString()}</text></g>)}
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="#334155" />
      {ticks.map((t, i) => <text key={t} x={x(t)} y={H - 8} textAnchor={i === ticks.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} fontSize={9} fill="#64748b" fontFamily="ui-monospace,monospace">{hm(t)}</text>)}
      <path d={step(base.result.arrivals)} fill="none" stroke="#cbd5e1" strokeWidth={1.25} strokeDasharray="3 2" />
      <line x1={x(endSec)} x2={x(endSec)} y1={T - 4} y2={H - B} stroke="#0f172a" />
      <text x={x(endSec) - 3} y={H - B - 4} textAnchor="end" fontSize={9} fill="#0f172a">근무 종료</text>
      {list.map((sc, i) => <g key={sc.id}>
        <path d={step(sc.result.done)} fill="none" stroke={SC_COLORS[i % SC_COLORS.length]} strokeWidth={sc.role === 'ASIS' ? 1.5 : 1.75} strokeDasharray={sc.role === 'ASIS' ? '5 2' : undefined} />
        <circle cx={x(sc.result.done.at(-1) ?? 0)} cy={y(sc.result.done.length)} r={2.5} fill={SC_COLORS[i % SC_COLORS.length]} />
      </g>)}
      <g fontSize={9} fill="#475569">
        {list.map((sc, i) => <g key={sc.id} transform={`translate(${L + 4 + i * 110},0)`}><line x1={0} x2={18} y1={10} y2={10} stroke={SC_COLORS[i % SC_COLORS.length]} strokeWidth={1.75} strokeDasharray={sc.role === 'ASIS' ? '5 2' : undefined} /><text x={22} y={13}>{sc.name}</text></g>)}
        <g transform={`translate(${L + 4 + list.length * 110},0)`}><line x1={0} x2={18} y1={10} y2={10} stroke="#cbd5e1" strokeDasharray="3 2" /><text x={22} y={13}>접수 누계</text></g>
      </g>
    </svg>
  )
}

/** 시나리오 비교 본문 — 비교 화면과 보고서가 같이 쓴다 */
export function CompareBody({ list, roi, total, editable, n0 = 1 }: { list: Done[]; roi: Roi; total: number; editable?: boolean; n0?: number }) {
  const s = useWos()
  const { base, rows, roiOf } = compareRows(list, roi)
  const better = (d: number, lowerIsBetter: boolean) => (Math.abs(d) < 1e-9 ? 'text-slate-400' : (d < 0) === lowerIsBetter ? 'text-emerald-700' : 'text-red-600')
  const diff = (v: number, bv: number, f: (d: number) => string, lowerIsBetter: boolean, isBase: boolean) =>
    isBase ? null : (() => {
      const txt = f(Math.abs(v - bv)), zero = Math.abs(v - bv) < 1e-9 || /^0(\.0+)?[^0-9.]*$/.test(txt.replace(/\s/g, ''))   // 표시 단위로 0이면 '변화 없음'
      return <div className={`text-[10px] ${zero ? 'text-slate-400' : better(v - bv, lowerIsBetter)}`}>{zero ? '변화 없음' : `${v - bv > 0 ? '+' : '−'}${txt}`}</div>
    })()
  type Row = { k: string; v: (x: typeof rows[number]) => number; f: (v: number) => string; df?: (d: number) => string; low: boolean }
  const metrics: Row[] = [
    { k: '완료 시각', v: x => x.s.finish.mean, f: hm, df: d => `${Math.round(d / 60)}분`, low: true },
    { k: '연장 근무', v: x => x.s.overtime.mean, f: v => (v > 0 ? fmtDur(v) : '없음'), df: d => `${Math.round(d / 60)}분`, low: true },
    { k: '마감 준수율', v: x => x.s.onTime.mean, f: v => `${v.toFixed(1)}%`, df: d => `${d.toFixed(1)}%p`, low: false },
    { k: '마감 초과', v: x => x.s.late.mean, f: v => `${+v.toFixed(1)}건`, low: true },
    { k: '투입 인원', v: x => x.r.workers, f: v => `${v}명`, low: true },
    { k: '평균 처리량', v: x => x.s.uph.mean, f: v => `${v.toFixed(0)} UPH`, low: false },
    { k: '인당 처리량', v: x => x.s.uph.mean / Math.max(1, x.r.workers), f: v => `${v.toFixed(1)} UPH`, low: false },
    { k: '1일 인시', v: x => x.lab.hours, f: v => `${v.toFixed(0)}h`, low: true },
    { k: '1일 인건비', v: x => x.lab.cost, f: v => `${won(v)}원`, low: true },
  ]
  const findings = rows.filter(x => x.sc.id !== base.sc.id).map(x => {
    const dF = (x.s.finish.mean - base.s.finish.mean) / 60, dW = x.r.workers - base.r.workers, { saving, payback } = roiOf(x)
    const parts = [
      `완료 시각 ${Math.abs(dF) < 1 ? '동일' : `${Math.round(Math.abs(dF))}분 ${dF < 0 ? '단축' : '지연'}`}`,
      dW ? `인원 ${Math.abs(dW)}명 ${dW < 0 ? '감소' : '증가'}` : '인원 동일',
      x.s.overtime.mean === 0 && base.s.overtime.mean > 0 ? '연장 근무 해소' : x.s.overtime.mean > base.s.overtime.mean ? `연장 근무 ${fmtDur(x.s.overtime.mean - base.s.overtime.mean)} 증가` : '',
      saving > 0 ? `연 인건비 ${won(saving)}원 절감` : saving < 0 ? `연 인건비 ${won(-saving)}원 증가` : '',
      payback !== null ? `투자 회수 ${payback.toFixed(1)}년` : '',
    ].filter(Boolean)
    const tone = saving > 0 && x.s.onTime.mean >= base.s.onTime.mean - 0.1 ? 'ok' : x.s.onTime.mean < 99 ? 'bad' : 'warn'
    return { tone, text: `${x.sc.name}: ${parts.join(', ')}.` }
  })
  const H = ({ n, children }: { n: number; children: string }) => <h2 className="mb-2 mt-6 flex items-baseline gap-2 text-[13px] font-bold text-slate-900"><span className="font-mono text-[11px] font-medium text-slate-400">{n}</span>{children}</h2>
  const inp = 'h-6 w-20 rounded border border-slate-300 px-1.5 text-right font-mono text-[11px] text-slate-900 focus:border-slate-500 focus:outline-none'
  return <>
    <H n={n0}>비교 결론</H>
    <ol className="space-y-1.5">{findings.map((f, i) => (
      <li key={i} className="flex gap-3"><span className={`mt-[3px] w-[3px] shrink-0 self-stretch rounded-full ${f.tone === 'bad' ? 'bg-red-500' : f.tone === 'warn' ? 'bg-amber-500' : 'bg-emerald-600'}`} /><span className="text-[13px] text-slate-900">{f.text}</span></li>))}
    </ol>

    <H n={n0 + 1}>출고 진행 비교</H>
    <CompareChart list={list} total={total} />

    <H n={n0 + 2}>지표 비교</H>
    <table className="w-full border-collapse">
      <thead><tr className="border-b border-slate-900 text-left text-[11px] text-slate-500">
        <th className="py-1.5 font-medium">지표</th>
        {rows.map((x, i) => <th key={x.sc.id} className="py-1.5 text-right font-medium"><span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: SC_COLORS[i % SC_COLORS.length] }} />{x.sc.name}{x.sc.role === 'ASIS' && x.sc.name !== '현행' && <span className="ml-1 text-slate-400">현행</span>}</th>)}
      </tr></thead>
      <tbody>{metrics.map(m => (
        <tr key={m.k} className="border-b border-slate-200 align-top">
          <td className="py-1.5">{m.k}</td>
          {rows.map(x => <td key={x.sc.id} className="py-1.5 text-right font-mono"><div className="font-semibold text-slate-900">{m.f(m.v(x))}</div>{diff(m.v(x), m.v(base), m.df ?? m.f, m.low, x.sc.id === base.sc.id)}</td>)}
        </tr>))}
        <tr className="border-b border-slate-200 align-top">
          <td className="py-1.5">최고 가동 설비</td>
          {rows.map(x => <td key={x.sc.id} className="py-1.5 text-right text-[11px]">{x.r.util[0] ? <>{x.r.util[0].name} <span className="font-mono font-semibold text-slate-900">{(x.r.util[0].util * 100).toFixed(0)}%</span></> : '—'}</td>)}
        </tr>
      </tbody>
    </table>
    <p className="mt-1 text-[10px] text-slate-400">같은 오더 {total.toLocaleString()}건 · 같은 난수 시드 {base.s.finish.n}회 반복 평균. 아래 줄은 현행 대비 차이.</p>

    <H n={n0 + 3}>인건비와 투자 회수</H>
    <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-slate-600">
      {editable ? <>
        <label className="flex items-center gap-1.5">인시 단가 <input className={inp} type="number" value={roi.wage} step={500} onChange={e => s.setRoi({ wage: +e.target.value })} />원</label>
        <label className="flex items-center gap-1.5">연 가동일 <input className={inp} type="number" value={roi.days} onChange={e => s.setRoi({ days: +e.target.value })} />일</label>
        <label className="flex items-center gap-1.5">연장 가산 <input className={inp} type="number" value={roi.otPremium} step={0.1} onChange={e => s.setRoi({ otPremium: +e.target.value })} />배</label>
      </> : <span>인시 단가 {roi.wage.toLocaleString()}원 · 연 가동일 {roi.days}일 · 연장 가산 ×{roi.otPremium}</span>}
    </div>
    <table className="w-full border-collapse">
      <thead><tr className="border-b border-slate-900 text-left text-[11px] text-slate-500">
        <th className="py-1.5 font-medium">시나리오</th><th className="py-1.5 text-right font-medium">연 인건비</th><th className="py-1.5 text-right font-medium">현행 대비 절감</th><th className="py-1.5 text-right font-medium">투자비</th><th className="py-1.5 text-right font-medium">회수 기간</th>
      </tr></thead>
      <tbody>{rows.map(x => {
        const { saving, payback } = roiOf(x), isBase = x.sc.id === base.sc.id
        return (
          <tr key={x.sc.id} className="border-b border-slate-200">
            <td className="py-1.5">{x.sc.name}</td>
            <td className="py-1.5 text-right font-mono">{won(x.annual)}원</td>
            <td className={`py-1.5 text-right font-mono ${isBase ? 'text-slate-400' : saving > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{isBase ? '—' : `${saving >= 0 ? '' : '−'}${won(Math.abs(saving))}원`}</td>
            <td className="py-1.5 text-right font-mono">{isBase ? '—' : editable
              ? <><input className={inp} type="number" step={0.5} min={0} value={x.sc.capexEok} onChange={e => s.updateScenario(x.sc.id, { capexEok: +e.target.value })} /> 억</>
              : x.sc.capexEok ? `${x.sc.capexEok}억` : '미입력'}</td>
            <td className="py-1.5 text-right font-mono font-semibold text-slate-900">{isBase ? '—' : payback !== null ? `${payback.toFixed(1)}년` : saving <= 0 ? '회수 불가' : '—'}</td>
          </tr>)
      })}</tbody>
    </table>
    <p className="mt-1 text-[10px] text-slate-400">인건비 = 인원 × (정규 근무 {fmtHM(base.sc.global.shiftStartMin ?? 540)}~{fmtHM(base.sc.global.shiftEndMin ?? 1080)} + 연장 × 가산). 설비 운영·유지보수비는 포함하지 않음.</p>
  </>
}

/** 시나리오 비교 화면 (인쇄 → PDF) */
export default function CompareModal() {
  const s = useWos()
  if (!s.compareOpen) return null
  const list = s.scenarios.filter((x): x is Done => !!x.result)
  return (
    <div className="print-root fixed inset-0 z-[60] overflow-y-auto bg-black/60 py-6" onClick={() => s.setCompareOpen(false)}>
      <div className="no-print fixed right-6 top-6 z-10 flex gap-2">
        <button onClick={ev => { ev.stopPropagation(); window.print() }} className="flex h-9 items-center gap-2 rounded-lg bg-accent-fill px-4 text-xs font-medium text-white"><Printer size={14} strokeWidth={1.5} />인쇄 · PDF 저장</button>
        <button onClick={() => s.setCompareOpen(false)} aria-label="닫기" className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-200"><X size={16} strokeWidth={1.5} /></button>
      </div>
      <article className="print-area mx-auto w-[820px] bg-white px-12 py-10 text-[12px] leading-relaxed text-slate-800 shadow-2xl" onClick={ev => ev.stopPropagation()} style={{ colorScheme: 'light' }}>
        <header className="flex items-end justify-between border-b border-slate-900 pb-3">
          <div>
            <div className="text-[11px] text-slate-500">시나리오 비교 보고</div>
            <h1 className="mt-0.5 text-[19px] font-bold text-slate-900">{list.map(x => x.name).join(' vs ') || '시나리오 비교'}</h1>
          </div>
          <div className="flex items-end gap-3 text-right text-[11px] leading-snug text-slate-500">
            <div>{new Date().toLocaleDateString('ko-KR')}<br />오더 {s.orders.length.toLocaleString()}건</div>
            <LogoMark size={26} />
          </div>
        </header>
        {list.length < 2
          ? <p className="py-16 text-center text-slate-500">현행과 개선안을 각각 저장하고 비교 실행을 누르면 작성됩니다.</p>
          : <CompareBody list={list} roi={s.roi} total={s.orders.length} editable />}
      </article>
    </div>
  )
}
