import type { ReactNode } from 'react'

export const Section = ({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) => (
  <div className="border-b border-slate-700/60 px-3 py-3">
    <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400"><span>{title}</span>{right}</div>
    {children}
  </div>
)

export const Slider = ({ label, value, min, max, step, unit, onChange, help, disabled, pct }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; help?: string; disabled?: boolean; pct?: boolean
  onChange: (v: number) => void
}) => (
  <div className="mb-2.5" title={help}>
    <div className="flex items-baseline justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <span className="font-mono text-sky-300">{pct ? `${Math.round(value * 100)}%` : `${+value.toFixed(2)}${unit ? ' ' + unit : ''}`}</span>
    </div>
    <input type="range" className="w-full" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(+e.target.value)} />
  </div>
)

export const Btn = ({ children, onClick, tone = 'default', disabled, title, className = '' }: {
  children: ReactNode; onClick?: () => void; tone?: 'default' | 'primary' | 'danger' | 'ghost' | 'good'; disabled?: boolean; title?: string; className?: string
}) => {
  const tones = {
    default: 'bg-slate-700 hover:bg-slate-600 text-slate-100', primary: 'bg-blue-600 hover:bg-blue-500 text-white', danger: 'bg-red-600 hover:bg-red-500 text-white',
    ghost: 'bg-transparent hover:bg-slate-700 text-slate-300', good: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  }
  return <button title={title} disabled={disabled} onClick={onClick} className={`inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 disabled:cursor-not-allowed ${tones[tone]} ${className}`}>{children}</button>
}

export const NumInput = ({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) => (
  <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
    <span>{label}</span>
    <input type="number" value={value} min={min} max={max} step={step} onChange={e => onChange(+e.target.value)} className="w-20 rounded bg-slate-800 border border-slate-600 px-1.5 py-1 text-right text-slate-100" />
  </label>
)

export const Stat = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' | 'bad' }) => (
  <div className="rounded-md bg-slate-800/80 border border-slate-700 px-3 py-2 min-w-[108px]">
    <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
    <div className={`text-lg font-bold leading-tight ${tone === 'bad' ? 'text-red-400' : tone === 'warn' ? 'text-amber-300' : 'text-slate-50'}`}>{value}</div>
    {sub && <div className="text-[10px] text-slate-400">{sub}</div>}
  </div>
)
