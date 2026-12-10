import type * as React from 'react'
import { Download, FileUp, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { fmtHM, ORDER_TEMPLATE_CSV, parseHM, PRESET_KO, PRESETS, defaultProfile } from '../orders'
import { useWos } from '../store'
import { FileBtn, KV, Section, Slider, selectCls } from './ui'

const timeCls = 'h-8 w-[84px] rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-center font-mono text-xs text-slate-100 focus:border-white/20 focus:outline-none'

/** HH:MM 입력 (자정 기준 분) */
export function TimeInput({ value, onChange, label }: { value: number; onChange: (min: number) => void; label?: string }) {
  // 브라우저 로캘(오전/오후)과 무관하게 24시간 HH:MM
  const [txt, setTxt] = useState<string | null>(null)
  const commit = () => { if (txt === null) return; const v = parseHM(txt); if (v !== null && v < 1440) onChange(v); setTxt(null) }
  return <input type="text" inputMode="numeric" aria-label={label} value={txt ?? fmtHM(value)} placeholder="HH:MM"
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setTxt(null) }} className={timeCls} />
}

/** 근무 조건: 시작·종료, 휴게, 휴게 방식 */
export function ShiftEditor() {
  const s = useWos(), g = s.global
  const start = g.shiftStartMin ?? 540, end = g.shiftEndMin ?? 1080, breaks = g.breaks ?? []
  const setBreaks = (b: typeof breaks) => s.setGlobal({ breaks: [...b].sort((x, y) => x.startMin - y.startMin) })
  return (
    <>
      <Section title="근무 시간">
        <div className="mb-2 flex items-center justify-between text-xs text-slate-300">시작<TimeInput label="근무 시작" value={start} onChange={v => s.setGlobal({ shiftStartMin: v })} /></div>
        <div className="mb-3 flex items-center justify-between text-xs text-slate-300">종료<TimeInput label="근무 종료" value={end} onChange={v => s.setGlobal({ shiftEndMin: v })} /></div>
        <div className="flex h-8 items-center gap-1 rounded-lg bg-slate-800 p-0.5">
          {[360, 420, 480, 540].map(v => <button key={v} onClick={() => s.setGlobal({ shiftStartMin: v, shiftEndMin: v + (end - start) })} className={`h-7 flex-1 rounded-md font-mono text-[11px] transition-colors duration-150 ${start === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{fmtHM(v)}</button>)}
        </div>
        <KV k="근무 길이" v={`${((end - start) / 60).toFixed(1)}시간`} />
      </Section>
      <Section title="휴게" right={<button onClick={() => setBreaks([...breaks, { startMin: Math.min(end - 10, (breaks.at(-1)?.startMin ?? start) + 120), durMin: 10, label: '휴게' }])} className="flex h-6 items-center gap-1 rounded-md px-1.5 font-normal text-slate-400 hover:bg-slate-700 hover:text-slate-100"><Plus size={12} strokeWidth={1.75} />추가</button>}>
        {breaks.length === 0 && <div className="mb-2 text-xs text-slate-500">없음</div>}
        {breaks.map((b, i) => (
          <div key={i} className="mb-2 flex items-center gap-2 text-xs">
            <input value={b.label ?? ''} onChange={e => setBreaks(breaks.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} className="h-8 w-14 min-w-0 rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-slate-100 focus:outline-none" />
            <TimeInput label="휴게 시작" value={b.startMin} onChange={v => setBreaks(breaks.map((x, j) => j === i ? { ...x, startMin: v } : x))} />
            <input type="number" aria-label="휴게 분" min={5} max={120} step={5} value={b.durMin} onChange={e => setBreaks(breaks.map((x, j) => j === i ? { ...x, durMin: +e.target.value } : x))} className="h-8 w-12 rounded-lg border border-white/[0.08] bg-slate-800 px-1 text-right font-mono text-slate-100 focus:outline-none" />
            <span className="text-slate-500">분</span>
            <button aria-label="휴게 삭제" onClick={() => setBreaks(breaks.filter((_, j) => j !== i))} className="ml-auto flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-700 hover:text-slate-100"><X size={12} strokeWidth={1.75} /></button>
          </div>))}
        <div className="mt-1 flex h-8 items-center gap-1 rounded-lg bg-slate-800 p-0.5">
          {([['ALL', '전원 동시'], ['STAGGER', '절반 교대']] as const).map(([v, l]) => <button key={v} onClick={() => s.setGlobal({ breakMode: v })} className={`h-7 flex-1 rounded-md text-[11px] transition-colors duration-150 ${(g.breakMode ?? 'ALL') === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{l}</button>)}
        </div>
      </Section>
    </>
  )
}

/** 시간대별 유입 막대: 드래그로 높이 조정 */
function HourlyBars({ value, start, onChange }: { value: number[]; start: number; onChange: (v: number[]) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const max = Math.max(20, ...value)
  const setAt = (ev: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const i = Math.min(value.length - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * value.length)))
    const v = Math.max(0, Math.round((1 - (ev.clientY - r.top) / r.height) * max))
    onChange(value.map((x, j) => (j === i ? v : x)))
  }
  return (
    <div>
      <div ref={ref} className="flex h-20 cursor-ns-resize items-end gap-0.5 rounded-lg bg-slate-800 p-1"
        onPointerDown={e => { (e.currentTarget as Element).setPointerCapture(e.pointerId); setAt(e) }} onPointerMove={e => { if (e.buttons) setAt(e) }}>
        {value.map((v, i) => <div key={i} className="flex-1 rounded-sm bg-accent/70" style={{ height: `${(v / max) * 100}%` }} title={`${fmtHM(start + i * 60)} ${v}`} />)}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500"><span>{fmtHM(start)}</span><span>{fmtHM(start + value.length * 60)}</span></div>
    </div>
  )
}

/** 오더 프로파일 편집 + 파일 가져오기 */
export function ProfileEditor({ compact }: { compact?: boolean }) {
  const s = useWos(), p = s.profile, g = s.global
  const start = g.shiftStartMin ?? 540
  const hours = Math.max(1, Math.ceil(((g.shiftEndMin ?? 1080) - start) / 60))
  const fitHours = (h: number[]) => h.length === hours ? h : Array.from({ length: hours }, (_, i) => h[i] ?? h.at(-1) ?? 5)
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ORDER_TEMPLATE_CSV], { type: 'text/csv' })); a.download = 'order-template.csv'; a.click() }
  const imp = s.importInfo
  return (
    <>
      <Section title="오더 데이터">
        <div className="flex gap-1">
          <FileBtn accept=".csv,.tsv,.txt,.xlsx" onFile={f => void s.importOrders(f)} title="CSV·엑셀 (주문번호 필수, 라인 단위 또는 오더 단위)"><FileUp size={14} strokeWidth={1.5} />파일 가져오기</FileBtn>
          <button onClick={download} title="양식 내려받기" aria-label="양식 내려받기" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-700 hover:text-slate-100"><Download size={14} strokeWidth={1.5} /></button>
        </div>
        {s.orderSource === 'imported' && imp && <div className="mt-2">
          <KV k="파일" v={imp.name} />
          <KV k="오더 · 원본 행" v={`${imp.count.toLocaleString()} · ${imp.rows.toLocaleString()}`} />
          <KV k="형식" v={imp.level === 'LINE' ? '라인 단위 → 집계' : '오더 단위'} />
          {imp.warnings.map((w, i) => <div key={i} className="mt-1 text-[11px] text-warn">{w}</div>)}
          <div className="mt-1 text-[11px] text-slate-500">프로파일 수정 시 이 데이터의 특성으로 재생성</div>
        </div>}
      </Section>
      <Section title="오더 프로파일" right={<span className="font-normal text-slate-500">{PRESET_KO[p.preset] ?? p.preset}</span>}>
        <select aria-label="업종 프리셋" value={PRESETS[p.preset] ? p.preset : ''} onChange={e => s.setProfile({ ...defaultProfile(e.target.value, p.total), peakFactor: p.peakFactor, hourly: fitHours(PRESETS[e.target.value].hourly) })} className={`mb-3 ${selectCls}`}>
          {!PRESETS[p.preset] && <option value="">{PRESET_KO[p.preset] ?? '사용자 정의'}</option>}
          {Object.keys(PRESETS).map(k => <option key={k} value={k}>{PRESET_KO[k]}</option>)}
        </select>
        <Slider label="일 오더 수" value={p.total} min={100} max={20000} step={100} unit="건" onChange={v => s.setProfile({ total: v })} />
        <Slider label="물량 배수 (피크)" value={p.peakFactor} min={0.5} max={3} step={0.1} unit="×" onChange={v => s.setProfile({ peakFactor: v })} help="평시 대비 피크일 물량" />
        <KV k="생성 오더" v={`${s.orders.length.toLocaleString()}건`} tone="signal" />
        {!compact && <>
          <Slider label="근무 전 누적 접수" value={p.preReleasedPct} min={0} max={100} step={5} unit="%" onChange={v => s.setProfile({ preReleasedPct: v })} help="전일 마감 후 ~ 근무 시작 전 쌓인 오더" />
          <div className="mb-1 text-xs text-slate-300">시간대별 유입</div>
          <HourlyBars value={fitHours(p.hourly)} start={start} onChange={h => s.setProfile({ hourly: h })} />
          <div className="mb-1 mt-3 text-xs text-slate-300">오더당 라인 수 비중 (%)</div>
          <div className="mb-3 grid grid-cols-6 gap-1">
            {p.lineMix.map((v, i) => <label key={i} className="text-center text-[10px] text-slate-500">{i < 5 ? i + 1 : '6+'}
              <input type="number" min={0} max={100} value={v} onChange={e => s.setProfile({ lineMix: p.lineMix.map((x, j) => j === i ? +e.target.value : x) })} className="mt-0.5 h-7 w-full rounded-md border border-white/[0.08] bg-slate-800 text-center font-mono text-[11px] text-slate-100 focus:outline-none" />
            </label>)}
          </div>
          <Slider label="라인당 수량" value={p.unitsPerLine} min={1} max={6} step={0.1} unit="개" onChange={v => s.setProfile({ unitsPerLine: v })} />
          <Slider label="긴급 비율" value={p.urgentPct} min={0} max={20} step={0.5} unit="%" onChange={v => s.setProfile({ urgentPct: v })} />
          <Slider label="이형·대형 비율" value={p.irregularPct} min={0} max={20} step={0.5} unit="%" onChange={v => s.setProfile({ irregularPct: v })} />
        </>}
      </Section>
      <Section title="택배사 마감" right={<button onClick={() => s.setProfile({ carriers: [...p.carriers, { name: `차수 ${p.carriers.length + 1}`, cutoffMin: Math.min(1439, (p.carriers.at(-1)?.cutoffMin ?? 960) + 60), sharePct: 10 }] })} className="flex h-6 items-center gap-1 rounded-md px-1.5 font-normal text-slate-400 hover:bg-slate-700 hover:text-slate-100"><Plus size={12} strokeWidth={1.75} />추가</button>}>
        {p.carriers.map((c, i) => (
          <div key={i} className="mb-2 flex items-center gap-2 text-xs">
            <input value={c.name} aria-label="택배사" onChange={e => s.setProfile({ carriers: p.carriers.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} className="h-8 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-slate-100 focus:outline-none" />
            <TimeInput label="마감" value={c.cutoffMin} onChange={v => s.setProfile({ carriers: p.carriers.map((x, j) => j === i ? { ...x, cutoffMin: v } : x) })} />
            <input type="number" aria-label="비중" min={0} max={100} value={c.sharePct} onChange={e => s.setProfile({ carriers: p.carriers.map((x, j) => j === i ? { ...x, sharePct: +e.target.value } : x) })} className="h-8 w-12 rounded-lg border border-white/[0.08] bg-slate-800 px-1 text-right font-mono text-slate-100 focus:outline-none" />
            <span className="text-slate-500">%</span>
            <button aria-label="마감 삭제" disabled={p.carriers.length <= 1} onClick={() => s.setProfile({ carriers: p.carriers.filter((_, j) => j !== i) })} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-700 hover:text-slate-100 disabled:opacity-30"><X size={12} strokeWidth={1.75} /></button>
          </div>))}
      </Section>
    </>
  )
}
