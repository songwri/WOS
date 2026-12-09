import type * as React from 'react'
import { Box, Download, FileUp, Gauge, Layers, LayoutGrid, Map as MapIcon, Pause, Play, RotateCcw, Settings2, Square, Thermometer, Zap, Cable } from 'lucide-react'
import { useRef } from 'react'
import { CATALOG } from '../catalog'
import { makeFromModel } from '../geometry'
import { genericId, getModel } from '../models/registry'
import { fmtClock } from '../orders'
import { activeEngine, useWos } from '../store'
import type { Mode, WarehouseLayout } from '../types'
import { Btn } from './ui'

const MODES: { id: Mode; label: string; sub: string; icon: React.ReactElement }[] = [
  { id: 'DESIGN', label: '레이아웃 빌더', sub: '도면·설비 배치', icon: <LayoutGrid size={18} strokeWidth={1.5} /> },
  { id: 'CONFIG', label: '오더·파라미터', sub: 'WMS 오더 투입과 배분', icon: <Settings2 size={18} strokeWidth={1.5} /> },
  { id: 'LIVE', label: '실시간 관제·PHM', sub: '설비 상태와 처리량', icon: <Gauge size={18} strokeWidth={1.5} /> },
  { id: 'SIM', label: '고속 시뮬레이션', sub: 'What-if 이산사건 시뮬레이션', icon: <Zap size={18} strokeWidth={1.5} /> },
]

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
      s.toastMsg(`레이아웃 불러오기 완료 (설비 ${nodes.length}개)`)
    } catch (e) { s.toastMsg('JSON 불러오기 실패: ' + (e as Error).message) }
  }

  const cur = MODES.find(m => m.id === s.mode)!
  return (
    <div className="flex h-14 shrink-0 items-center gap-4 border-b border-white/[0.06] bg-slate-900 px-4 text-slate-100">
      <div className="min-w-0">
        <div className="text-sm font-semibold leading-5">{cur.label}</div>
        <div className="truncate text-[11px] leading-4 text-slate-500">{cur.sub} · {s.layout.widthMeters}×{s.layout.heightMeters}m · 설비 {s.layout.nodes.length}대</div>
      </div>
      <div className="flex h-8 items-center rounded-lg bg-slate-800 p-0.5">
        {(['2D', 'ISO'] as const).map(v => (
          <button key={v} onClick={() => s.setView(v)} className={`flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors duration-150 ${s.view === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{v === '2D' ? <Square size={14} strokeWidth={1.5} /> : <Box size={14} strokeWidth={1.5} />}{v === '2D' ? '2D' : '2.5D'}</button>
        ))}
      </div>

      {isRun && (
        <div className="flex items-center gap-2">
          <Btn tone="primary" onClick={() => s.play()}>{s.running ? <><Pause size={14} strokeWidth={1.5} />일시정지</> : <><Play size={14} strokeWidth={1.5} />시작</>}</Btn>
          <Btn tone="ghost" title="초기화" onClick={() => { s.initEngine(s.mode === 'LIVE' ? 'live' : 'sim'); s.play(false) }}><RotateCcw size={14} strokeWidth={1.5} /></Btn>
          <div className="flex h-8 items-center rounded-lg bg-slate-800 p-0.5">
            {[1, 2, 5, 10, 20].map(v => <button key={v} onClick={() => s.setSpeed(v)} className={`h-7 rounded-md px-2 font-mono text-[11px] transition-colors duration-150 ${s.speed === v ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{v}×</button>)}
          </div>
          <div className="w-[76px] text-right font-mono text-sm text-accent" title="시뮬레이션 시계">{eng ? fmtClock(eng.t) : '--:--:--'}</div>
        </div>
      )}

      <div className="ml-auto flex items-center gap-1">
        {([['showHeat', '병목 히트맵', <Thermometer size={14} strokeWidth={1.5} />, '히트맵'], ['showNav', 'AMR 주행 가능 영역', <MapIcon size={14} strokeWidth={1.5} />, '주행영역'], ['showPorts', '포트 표시', <Cable size={14} strokeWidth={1.5} />, '포트'], ['showWarn', '경고 레이어', <Layers size={14} strokeWidth={1.5} />, '경고']] as const).map(([k, t, ic, l]) => (
          <Btn key={k} tone={s[k] ? 'on' : 'ghost'} onClick={() => s.toggle(k)} title={t}>{ic}{l}</Btn>
        ))}
        <span className="mx-2 h-5 w-px bg-white/[0.08]" />
        <Btn tone="ghost" onClick={exportJson} title="레이아웃 JSON 내보내기"><Download size={14} strokeWidth={1.5} />내보내기</Btn>
        <Btn tone="ghost" onClick={() => fileRef.current?.click()} title="레이아웃 JSON 불러오기"><FileUp size={14} strokeWidth={1.5} />불러오기</Btn>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
        <select title="샘플 레이아웃" value="" onChange={e => { if (e.target.value) s.loadSample(e.target.value as 'virtual' | 'basic') }} className="h-8 rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-xs text-slate-300">
          <option value="">샘플 불러오기</option><option value="virtual">가상 DXF 센터</option><option value="basic">기본 샘플 (AMR·소터)</option>
        </select>
      </div>
    </div>
  )
}

/** 좌측 아이콘 내비게이션 레일. 활성 항목은 바닥 라인 테이프처럼 앰버 띠로 표시 */
export function NavRail() {
  const mode = useWos(s => s.mode)
  const setMode = useWos(s => s.setMode)
  return (
    <nav className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-white/[0.06] bg-slate-950 py-3" aria-label="시스템 메뉴">
      <div className="mb-4 flex h-8 w-8 items-center justify-center" title="WOS · Warehouse Orchestration">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-label="WOS">
          <rect x="1" y="1" width="9" height="9" rx="2" fill="#ededed" />
          <rect x="12" y="1" width="9" height="9" rx="2" fill="none" stroke="#ededed" strokeWidth="1.5" />
          <rect x="1" y="12" width="9" height="9" rx="2" fill="none" stroke="#ededed" strokeWidth="1.5" />
          <rect x="12" y="12" width="9" height="9" rx="2" fill="#f2a516" />
        </svg>
      </div>
      {MODES.map(m => {
        const on = mode === m.id
        return (
          <button key={m.id} onClick={() => setMode(m.id)} aria-label={m.label} aria-current={on ? 'page' : undefined}
            className={`group relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors duration-150 ${on ? 'bg-slate-800 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]' : 'text-slate-500 hover:bg-slate-900 hover:text-slate-200'}`}>
            {on && <span className="absolute -left-2 top-2 bottom-2 w-[3px] rounded-r bg-accent" />}
            {m.icon}
            <span className="pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-lg border border-white/[0.08] bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">{m.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
