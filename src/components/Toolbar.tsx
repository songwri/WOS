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

const MODES: { id: Mode; label: string; icon: React.ReactElement }[] = [
  { id: 'DESIGN', label: '레이아웃 빌더', icon: <LayoutGrid size={15} /> },
  { id: 'CONFIG', label: '오더·파라미터', icon: <Settings2 size={15} /> },
  { id: 'LIVE', label: '실시간 관제·PHM', icon: <Gauge size={15} /> },
  { id: 'SIM', label: '고속 시뮬레이션', icon: <Zap size={15} /> },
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

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-700 bg-slate-900 px-3 text-slate-100">
      <div className="flex items-center gap-2 pr-2">
        <div className="flex h-7 w-7 items-center justify-center rounded bg-blue-600 text-xs font-black">W</div>
        <div className="leading-tight"><div className="text-sm font-bold">WOS</div><div className="text-[9px] text-slate-400 -mt-0.5">Warehouse Orchestration</div></div>
      </div>
      <div className="flex rounded-md bg-slate-800 p-0.5">
        {MODES.map(m => (
          <button key={m.id} onClick={() => s.setMode(m.id)} className={`flex items-center gap-1.5 whitespace-nowrap rounded px-3 py-1.5 text-xs font-semibold transition ${s.mode === m.id ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>{m.icon}{m.label}</button>
        ))}
      </div>
      <div className="flex rounded-md bg-slate-800 p-0.5">
        <button onClick={() => s.setView('2D')} className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs ${s.view === '2D' ? 'bg-slate-600' : 'text-slate-400'}`}><Square size={13} />2D</button>
        <button onClick={() => s.setView('ISO')} className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-xs ${s.view === 'ISO' ? 'bg-slate-600' : 'text-slate-400'}`}><Box size={13} />2.5D</button>
      </div>

      {isRun && (
        <div className="flex items-center gap-2 rounded-md bg-slate-800 px-2 py-1">
          <Btn tone={s.running ? 'default' : 'primary'} onClick={() => s.play()}>{s.running ? <><Pause size={13} />일시정지</> : <><Play size={13} />시작</>}</Btn>
          <Btn tone="ghost" title="초기화" onClick={() => { s.initEngine(s.mode === 'LIVE' ? 'live' : 'sim'); s.play(false) }}><RotateCcw size={13} /></Btn>
          <div className="flex gap-0.5">
            {[1, 2, 5, 10, 20].map(v => <button key={v} onClick={() => s.setSpeed(v)} className={`rounded px-1.5 py-1 text-[11px] font-mono ${s.speed === v ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}>{v}x</button>)}
          </div>
          <div className="font-mono text-xs text-sky-300 w-[86px] text-right" title="시뮬레이션 시계">{eng ? fmtClock(eng.t) : '--:--:--'}</div>
        </div>
      )}

      <div className="ml-auto flex items-center gap-1 [&_button]:px-2">
        <Btn tone={s.showHeat ? 'primary' : 'ghost'} onClick={() => s.toggle('showHeat')} title="병목 히트맵"><Thermometer size={13} />히트맵</Btn>
        <Btn tone={s.showNav ? 'primary' : 'ghost'} onClick={() => s.toggle('showNav')} title="AMR 주행 가능 영역(NavGrid)"><MapIcon size={13} />주행영역</Btn>
        <Btn tone={s.showPorts ? 'primary' : 'ghost'} onClick={() => s.toggle('showPorts')} title="포트 표시"><Cable size={13} />포트</Btn>
        <Btn tone={s.showWarn ? 'primary' : 'ghost'} onClick={() => s.toggle('showWarn')} title="경고 레이어"><Layers size={13} />경고레이어</Btn>
        <span className="mx-1 h-5 w-px bg-slate-700" />
        <Btn onClick={exportJson}><Download size={13} />JSON</Btn>
        <Btn onClick={() => fileRef.current?.click()}><FileUp size={13} />불러오기</Btn>
        <input ref={fileRef} type="file" accept=".json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
        <select title="샘플 레이아웃" value="" onChange={e => { if (e.target.value) s.loadSample(e.target.value as 'virtual' | 'basic') }} className="rounded bg-slate-800 px-1.5 py-1.5 text-xs text-slate-300">
          <option value="">샘플…</option><option value="virtual">가상 DXF 센터</option><option value="basic">기본 샘플(AMR·소터)</option>
        </select>
      </div>
    </div>
  )
}
