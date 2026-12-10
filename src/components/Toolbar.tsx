import type * as React from 'react'
import { Activity, Box, Columns2, FileText, Wand2, Cable, ChevronDown, Download, FastForward, FileUp, Layers, LayoutGrid, ListOrdered, Map as MapIcon, Pause, Play, RotateCcw, Square, Thermometer, Timer } from 'lucide-react'
import { useRef } from 'react'
import { CATALOG } from '../catalog'
import { makeFromModel } from '../geometry'
import { genericId, getModel } from '../models/registry'
import { fmtClock } from '../orders'
import { activeEngine, useWos } from '../store'
import type { Mode, WarehouseLayout } from '../types'
import { LogoMark } from './Logo'
import { Btn, IconBtn } from './ui'

/** 작업 흐름 순서: 모델링 → 오더 → 시뮬레이션 → 관제 */
/** 배속: 1× 실시간 ~ 900× (1초에 15분) */
export const SPEEDS = [1, 10, 60, 300, 900]

export const MODES: { id: Mode; label: string; icon: React.ReactElement }[] = [
  { id: 'DESIGN', label: '모델링', icon: <LayoutGrid size={18} strokeWidth={1.5} /> },
  { id: 'CONFIG', label: '오더', icon: <ListOrdered size={18} strokeWidth={1.5} /> },
  { id: 'SIM', label: '시뮬레이션', icon: <Timer size={18} strokeWidth={1.5} /> },
  { id: 'LIVE', label: '관제', icon: <Activity size={18} strokeWidth={1.5} /> },
]

const Group = ({ children, label }: { children: React.ReactNode; label: string }) => (
  <div role="group" aria-label={label} className="flex items-center gap-1">{children}</div>
)
const Divider = () => <span className="mx-2 h-5 w-px bg-white/[0.08]" />

export default function Toolbar() {
  const s = useWos()
  const fileRef = useRef<HTMLInputElement>(null)
  const eng = activeEngine()
  const isRun = s.mode === 'LIVE' || s.mode === 'SIM'

  const exportJson = () => {
    const e = s.live ?? s.sim
    const obj = {
      warehouseLayout: {
        scaleMeterPerPixel: s.layout.scaleMeterPerPixel, widthMeters: s.layout.widthMeters, heightMeters: s.layout.heightMeters,
        obstacles: s.layout.obstacles,
        nodes: s.layout.nodes.map(n => ({
          id: n.id, type: n.type, modelId: n.modelId, name: n.name, x: n.x, y: n.y, rotation: n.rotation, ports: n.ports, parameters: n.parameters,
          health: e?.rt.get(n.id) ? { status: e.rt.get(n.id)!.h.level, vibrationLevel: +e.rt.get(n.id)!.h.vib.toFixed(2), predictedRulHours: +e.rt.get(n.id)!.h.rulHours.toFixed(0) } : n.health,
        })),
        edges: s.layout.edges.map(({ id, fromNode, fromPort, toNode, toPort, snapped }) => ({ id, fromNode, fromPort, toNode, toPort, snapped })),
      },
      orderOrchestration: {
        ingestionMode: 'BATCH_N_TIMES', globalParams: s.global,
        activeOrders: s.orders.slice(0, 200).map(o => ({ orderId: o.orderId, priority: o.priority, cutoffSec: o.cutoffSec, orderType: o.orderType, assignedZone: o.assignedZone ?? null, status: o.status })),
      },
    }
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'wos-layout.json'; a.click()
  }
  const importJson = async (f: File) => {
    try {
      const j = JSON.parse(await f.text())
      const wl = j.warehouseLayout ?? j
      type In = { type: keyof typeof CATALOG; modelId?: string; x: number; y: number; rotation?: 0 | 90 | 180 | 270; id: string; name: string; parameters?: Record<string, number | string | boolean> }
      const nodes = (wl.nodes ?? []).filter((n: In) => CATALOG[n.type]).map((n: In) => {
        const mid = n.modelId && getModel(n.modelId)?.class === n.type ? n.modelId : genericId(n.type)
        const m = makeFromModel(mid, n.x ?? 0, n.y ?? 0, n.rotation ?? 0, n.id, n.name, [], n.parameters ?? {})
        return m
      })
      const l: WarehouseLayout = { scaleMeterPerPixel: wl.scaleMeterPerPixel ?? 0.05, widthMeters: wl.widthMeters ?? 80, heightMeters: wl.heightMeters ?? 50, minAisleMeters: 2.5, obstacles: wl.obstacles ?? [], walls: wl.walls ?? [], nodes, edges: [] }
      s.loadLayout(l)
      if (j.orderOrchestration?.globalParams) s.setGlobal(j.orderOrchestration.globalParams)
      s.toastMsg(`레이아웃 열기 완료 · 설비 ${nodes.length}대`)
    } catch (e) { s.toastMsg('JSON 불러오기 실패: ' + (e as Error).message) }
  }

  const cur = MODES.find(m => m.id === s.mode)!
  const step = MODES.findIndex(m => m.id === s.mode) + 1
  const project = s.dxf?.name ?? '사용자 레이아웃'
  return (
    <div className="flex h-12 shrink-0 items-center border-b border-white/[0.06] bg-slate-900 px-4 text-slate-100">
      <div className="flex min-w-0 items-baseline gap-2 pr-2">
        <span className="font-mono text-[11px] text-slate-500">{step}/4</span>
        <span className="text-sm font-semibold">{cur.label}</span>
        <span className="truncate text-xs text-slate-500">{project}</span>
      </div>
      <Divider />
      <Btn tone="primary" onClick={() => s.setWizard(true)} title="도면 → 근무 → 오더 → 점검 → 실행"><Wand2 size={14} strokeWidth={1.5} />빠른 시작</Btn>
      <Btn tone="ghost" onClick={() => s.setReportOpen(true)} title="1장 요약 보고서 (인쇄·PDF)"><FileText size={14} strokeWidth={1.5} />보고서</Btn>
      <Btn tone="ghost" onClick={() => s.setCompareOpen(true)} title="현행 대비 개선안 비교 (인쇄·PDF)"><Columns2 size={14} strokeWidth={1.5} />비교</Btn>
      <Divider />
      <Group label="파일">
        <Btn tone="ghost" onClick={() => fileRef.current?.click()} title="레이아웃 JSON 불러오기"><FileUp size={14} strokeWidth={1.5} />열기</Btn>
        <Btn tone="ghost" onClick={exportJson} title="레이아웃 JSON 저장"><Download size={14} strokeWidth={1.5} />저장</Btn>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
        <label className="relative flex h-8 items-center">
          <select title="샘플 레이아웃" value="" onChange={e => { if (e.target.value) s.loadSample(e.target.value as 'virtual' | 'basic') }} className="h-8 w-[76px] appearance-none rounded-lg bg-transparent pl-3 pr-7 text-xs font-medium text-slate-300 transition-colors duration-150 hover:bg-slate-700">
            <option value="">샘플</option><option value="virtual">가상 DXF 센터</option><option value="basic">기본 샘플 (AMR·소터)</option>
          </select>
          <ChevronDown size={14} strokeWidth={1.5} className="pointer-events-none absolute right-2 text-slate-500" />
        </label>
      </Group>

      <div className="flex-1" />

      <Group label="보기">
        <div className="flex h-8 items-center rounded-lg bg-slate-800 p-0.5">
          {(['2D', 'ISO'] as const).map(v => (
            <button key={v} onClick={() => s.setView(v)} title={v === '2D' ? '2D 평면' : '2.5D 등각'} className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors duration-150 ${s.view === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{v === '2D' ? <Square size={14} strokeWidth={1.5} /> : <Box size={14} strokeWidth={1.5} />}{v === '2D' ? '2D' : '2.5D'}</button>
          ))}
        </div>
        <span className="w-1" />
        <IconBtn on={s.showPorts} onClick={() => s.toggle('showPorts')} title="포트"><Cable size={16} strokeWidth={1.5} /></IconBtn>
        <IconBtn on={s.showNav} onClick={() => s.toggle('showNav')} title="AMR 주행 가능 영역"><MapIcon size={16} strokeWidth={1.5} /></IconBtn>
        <IconBtn on={s.showHeat} onClick={() => s.toggle('showHeat')} title="병목 히트맵"><Thermometer size={16} strokeWidth={1.5} /></IconBtn>
        <IconBtn on={s.showWarn} onClick={() => s.toggle('showWarn')} title="경고 레이어"><Layers size={16} strokeWidth={1.5} /></IconBtn>
      </Group>

      {isRun && (
        <>
          <Divider />
          <Group label="이벤트 컨트롤러">
            <IconBtn title="초기화" onClick={() => { s.initEngine(s.mode === 'LIVE' ? 'live' : 'sim'); s.play(false) }}><RotateCcw size={16} strokeWidth={1.5} /></IconBtn>
            <Btn tone="run" className="w-[84px]" onClick={() => s.play()}>{s.running ? <><Pause size={14} strokeWidth={1.75} />정지</> : <><Play size={14} strokeWidth={1.75} />실행</>}</Btn>
            <div className="flex h-8 items-center rounded-lg bg-slate-800 p-0.5" title="배속 (실시간 1초당 시뮬레이션 시간)">
              {SPEEDS.map(v => <button key={v} onClick={() => s.setSpeed(v)} className={`h-7 rounded-md px-2 font-mono text-[11px] transition-colors duration-150 ${s.speed === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{v}×</button>)}
            </div>
            <IconBtn title="10분 건너뛰기" onClick={() => eng && s.seek(eng.t + 600)}><FastForward size={16} strokeWidth={1.5} /></IconBtn>
            <div className="ml-1 flex h-8 w-[92px] items-center justify-end whitespace-nowrap rounded-lg bg-slate-950 px-2 font-mono text-sm text-signal" title="시뮬레이션 시계">{eng ? fmtClock(eng.t) : '--:--:--'}</div>
          </Group>
        </>
      )}
    </div>
  )
}

/** 좌측 아이콘 내비게이션 레일: 작업 흐름 순서, 모든 항목 동일 레벨 */
export function NavRail() {
  const mode = useWos(s => s.mode)
  const setMode = useWos(s => s.setMode)
  return (
    <nav className="flex w-14 shrink-0 flex-col items-center border-r border-white/[0.06] bg-slate-950" aria-label="작업 단계">
      <div className="flex h-12 w-full items-center justify-center border-b border-white/[0.06]" title="WOS · Warehouse Orchestration System"><LogoMark size={28} /></div>
      <div className="mt-2 flex flex-col items-center gap-1">
        {MODES.map((m, i) => {
          const on = mode === m.id
          return (
            <button key={m.id} onClick={() => setMode(m.id)} aria-label={m.label} aria-current={on ? 'page' : undefined}
              className={`group relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 ${on ? 'bg-accent/15 text-accent' : 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'}`}>
              {on && <span className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r bg-accent" />}
              {m.icon}
              <span className="pointer-events-none absolute left-12 z-50 flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/[0.08] bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"><span className="font-mono text-slate-500">{i + 1}</span>{m.label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
