import type { ReactNode } from 'react'

export const Section = ({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) => (
  <div className="border-b border-white/[0.06] px-4 py-4">
    <div className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-300"><span>{title}</span>{right}</div>
    {children}
  </div>
)

export const Slider = ({ label, value, min, max, step, unit, onChange, help, disabled, pct }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; help?: string; disabled?: boolean; pct?: boolean
  onChange: (v: number) => void
}) => (
  <div className="mb-3" title={help}>
    <div className="flex items-baseline justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <span className="font-mono text-slate-100">{pct ? `${Math.round(value * 100)}%` : `${+value.toFixed(2)}${unit ? ' ' + unit : ''}`}</span>
    </div>
    <input type="range" className="w-full" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(+e.target.value)} />
  </div>
)

/** primary: 로고 블루 채움(주 동작) · run: 로고 오렌지(시뮬레이션 실행) · default: 올린 표면 · ghost: 텍스트 · danger: 파괴적 동작 전용 */
export const Btn = ({ children, onClick, tone = 'default', disabled, title, className = '' }: {
  children: ReactNode; onClick?: () => void; tone?: 'default' | 'primary' | 'danger' | 'ghost' | 'good' | 'on' | 'run'; disabled?: boolean; title?: string; className?: string
}) => {
  const tones = {
    default: 'bg-slate-700 hover:bg-slate-600 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
    good: 'bg-slate-700 hover:bg-slate-600 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
    primary: 'bg-accent-fill hover:bg-[#1a7ae6] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]',
    run: 'bg-signal hover:bg-[#ff7d29] text-[#0c111d] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]',
    danger: 'bg-transparent text-[#ff8589] ring-1 ring-inset ring-[#e5484d]/40 hover:bg-[#e5484d]/10',
    ghost: 'bg-transparent hover:bg-slate-700 text-slate-300',
    on: 'bg-slate-700 text-slate-100 ring-1 ring-inset ring-white/10',
  }
  return <button title={title} disabled={disabled} onClick={onClick} className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${className}`}>{children}</button>
}

export const NumInput = ({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) => (
  <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
    <span>{label}</span>
    <input type="number" value={value} min={min} max={max} step={step} onChange={e => onChange(+e.target.value)} className="h-8 w-20 rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-right font-mono text-slate-100 focus:border-white/20 focus:outline-none" />
  </label>
)

export const Stat = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'bad' }) => (
  <div className="min-w-[112px] rounded-xl border border-white/[0.06] bg-slate-800 px-4 py-3">
    <div className="text-xs text-slate-400">{label}</div>
    <div className={`mt-1 font-mono text-xl font-medium leading-none ${tone === 'bad' ? 'text-[#ff8589]' : tone === 'warn' ? 'text-warn' : 'text-slate-100'}`}>{value}</div>
    <div className="mt-1.5 h-4 text-[11px] text-slate-500">{sub ?? ''}</div>
  </div>
)

/** 라이브러리·리포트용 조용한 메타 태그 */
export const Meta = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span title={title} className="rounded px-1.5 py-px text-[11px] text-slate-400 ring-1 ring-inset ring-white/[0.08]">{children}</span>
)

export const selectCls = 'h-8 w-full rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-xs text-slate-100 focus:border-white/20 focus:outline-none'

/** 아이콘 전용 버튼: 같은 그룹 안에서 크기·상태 표현이 동일하다 */
export const IconBtn = ({ children, onClick, on, title, disabled }: { children: ReactNode; onClick?: () => void; on?: boolean; title: string; disabled?: boolean }) => (
  <button title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}
    className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150 disabled:opacity-40 ${on ? 'bg-accent/15 text-accent ring-1 ring-inset ring-accent/40' : 'text-slate-400 hover:bg-slate-700 hover:text-slate-100'}`}>{children}</button>
)

/** 패널 하위 탭: 한 그룹의 항목은 모두 같은 레벨 */
export function Tabs<T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex h-10 shrink-0 items-stretch gap-4 border-b border-white/[0.06] px-4" role="tablist">
      {items.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)}
          className={`-mb-px border-b-2 text-xs font-medium transition-colors duration-150 ${value === id ? 'border-accent text-slate-100' : 'border-transparent text-slate-500 hover:text-slate-200'}`}>{label}</button>
      ))}
    </div>
  )
}

/** 키-값 행 (속성 표) */
export const KV = ({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: 'good' | 'bad' | 'warn' | 'signal' }) => (
  <div className="flex h-7 items-center justify-between gap-3 text-xs">
    <span className="shrink-0 whitespace-nowrap text-slate-400">{k}</span>
    <span className={`min-w-0 truncate font-mono ${tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-[#ff8589]' : tone === 'warn' ? 'text-warn' : tone === 'signal' ? 'text-signal' : 'text-slate-100'}`}>{v}</span>
  </div>
)

export const FileBtn = ({ children, accept, onFile, title }: { children: ReactNode; accept: string; onFile: (f: File) => void; title?: string }) => (
  <label title={title} className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-700 px-3 text-xs font-medium text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors duration-150 hover:bg-slate-600">
    {children}<input type="file" accept={accept} hidden onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = '' }} />
  </label>
)
