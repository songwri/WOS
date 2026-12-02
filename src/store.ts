import { create } from 'zustand'
import { CATALOG, DEFAULT_GLOBAL } from './catalog'
import { Engine } from './engine'
import { deriveEdges, findSnap, isBlocked, makeNode, rotateNode, validateLayout, type Issue } from './geometry'
import { generateBatch, makeUrgent } from './orders'
import { buildSampleLayout } from './sample'
import type { BatchConfig, EquipNode, EquipType, GlobalParams, Mode, Order, ViewMode, WarehouseLayout } from './types'
import type { DxfResult } from './dxf'

export interface SimReport { report: ReturnType<Engine['report']>; at: number }
type Pending = { calibrating: 0 | 1 | 2; pts: { x: number; y: number }[] }

interface State {
  mode: Mode; view: ViewMode
  layout: WarehouseLayout
  global: GlobalParams
  orders: Order[]; batches: BatchConfig[]
  selected: string | null
  toast: string | null
  issues: Issue[]
  // 캔버스 표시 옵션
  showHeat: boolean; showNav: boolean; showPorts: boolean; showWarn: boolean
  // 시뮬레이션
  live: Engine | null; sim: Engine | null
  running: boolean; speed: number; tick: number
  accel: number; autoReroute: boolean
  simReport: SimReport | null; simProgress: number | null
  calib: Pending

  setMode: (m: Mode) => void
  setView: (v: ViewMode) => void
  toastMsg: (m: string) => void
  select: (id: string | null) => void
  addNode: (type: EquipType, x: number, y: number) => void
  moveNode: (id: string, x: number, y: number, commit: boolean) => { snapped: boolean; blocked: Issue[] }
  placeRaw: (id: string, x: number, y: number) => void
  rotateSel: () => void
  deleteSel: () => void
  setParam: (id: string, key: string, v: number | string | boolean) => void
  setAgvWeight: (id: string, key: string, v: number) => void
  setGlobal: (p: Partial<GlobalParams>) => void
  setLayoutProp: (p: Partial<WarehouseLayout>) => void
  loadLayout: (l: WarehouseLayout) => void
  resetSample: () => void
  applyDxf: (d: DxfResult) => void
  setBackground: (b: WarehouseLayout['background']) => void
  toggle: (k: 'showHeat' | 'showNav' | 'showPorts' | 'showWarn') => void
  revalidate: () => void

  addBatch: (c: BatchConfig) => void
  clearOrders: () => void
  injectUrgent: (n: number) => void

  initEngine: (kind: 'live' | 'sim') => void
  play: (b?: boolean) => void
  setSpeed: (s: number) => void
  advance: (frameDt: number) => void
  fastRun: () => void
  release: () => void
  fault: (id: string) => void
  comm: (id: string) => void
  repair: (id: string) => void
  setAccel: (a: number) => void
  setReroute: (b: boolean) => void
  setCalib: (c: Partial<Pending>) => void
}

const refresh = (l: WarehouseLayout): WarehouseLayout => ({ ...l, edges: deriveEdges(l.nodes) })

export const useWos = create<State>((set, get) => {
  const sample = buildSampleLayout()
  const initOrders = generateBatch({ round: 1, count: 1500, urgentPct: 3, cutoffMin: 180 }, 0)
  return {
    mode: 'DESIGN', view: '2D',
    layout: sample, global: { ...DEFAULT_GLOBAL },
    orders: initOrders, batches: [{ round: 1, count: 1500, urgentPct: 3, cutoffMin: 180 }],
    selected: null, toast: null, issues: [],
    showHeat: false, showNav: false, showPorts: true, showWarn: true,
    live: null, sim: null, running: false, speed: 10, tick: 0, accel: 1, autoReroute: true,
    simReport: null, simProgress: null, calib: { calibrating: 0, pts: [] },

    setMode: m => {
      set({ mode: m, running: false, selected: null })
      if (m === 'LIVE' && !get().live) get().initEngine('live')
      if (m === 'SIM' && !get().sim) get().initEngine('sim')
      get().revalidate()
    },
    setView: v => set({ view: v }),
    toastMsg: m => { set({ toast: m }); setTimeout(() => { if (get().toast === m) set({ toast: null }) }, 2800) },
    select: id => set({ selected: id }),
    revalidate: () => {
      set({ issues: validateLayout(get().layout) })
    },
    addNode: (type, x, y) => {
      const { layout } = get()
      const s = CATALOG[type]
      let node = makeNode(type, Math.round((x - s.w / 2) * 2) / 2, Math.round((y - s.h / 2) * 2) / 2, 0, undefined, undefined, layout.nodes)
      const snap = findSnap(node, layout.nodes, layout.edges)
      if (snap) node = { ...node, x: node.x + snap.dx, y: node.y + snap.dy }
      const blocked = isBlocked(layout, node)
      if (blocked.length) { get().toastMsg('⛔ 배치 차단: ' + blocked[0].msg); return }
      const nodes = [...layout.nodes, node]
      set({ layout: refresh({ ...layout, nodes }), selected: node.id })
      get().revalidate()
    },
    moveNode: (id, x, y, commit) => {
      const { layout } = get()
      const n = layout.nodes.find(q => q.id === id); if (!n) return { snapped: false, blocked: [] }
      let cand: EquipNode = { ...n, x: Math.round(x * 4) / 4, y: Math.round(y * 4) / 4 }
      const rest = layout.nodes.filter(q => q.id !== id)
      const snap = findSnap(cand, rest, deriveEdges(rest))
      if (snap) cand = { ...cand, x: cand.x + snap.dx, y: cand.y + snap.dy }
      const blocked = isBlocked({ ...layout, edges: deriveEdges(rest) }, cand)
      if (commit) {
        if (blocked.length) { get().toastMsg('⛔ 배치 차단: ' + blocked[0].msg); return { snapped: !!snap, blocked } }
        const nodes = layout.nodes.map(q => (q.id === id ? cand : q))
        set({ layout: refresh({ ...layout, nodes }) })
        get().revalidate()
        if (snap) get().toastMsg(`🧲 포트 결합: ${n.name} → ${layout.nodes.find(q => q.id === snap.toNode)?.name}`)
      } else {
        const nodes = layout.nodes.map(q => (q.id === id ? cand : q))
        set({ layout: { ...layout, nodes } })
      }
      return { snapped: !!snap, blocked }
    },
    placeRaw: (id, x, y) => {
      const { layout } = get()
      set({ layout: refresh({ ...layout, nodes: layout.nodes.map(n => (n.id === id ? { ...n, x, y } : n)) }) })
      get().revalidate()
    },
    rotateSel: () => {
      const { layout, selected } = get(); if (!selected) return
      const n = layout.nodes.find(q => q.id === selected)!
      const cand = { ...n, rotation: rotateNode(n) }
      const b = isBlocked(layout, cand)
      if (b.length) { get().toastMsg('⛔ 회전 불가: ' + b[0].msg); return }
      set({ layout: refresh({ ...layout, nodes: layout.nodes.map(q => (q.id === selected ? cand : q)) }) })
      get().revalidate()
    },
    deleteSel: () => {
      const { layout, selected } = get(); if (!selected) return
      set({ layout: refresh({ ...layout, nodes: layout.nodes.filter(n => n.id !== selected) }), selected: null })
      get().revalidate()
    },
    setParam: (id, key, v) => {
      const { layout } = get()
      set({ layout: { ...layout, nodes: layout.nodes.map(n => (n.id === id ? { ...n, parameters: { ...n.parameters, [key]: v } } : n)) } })
    },
    setAgvWeight: (id, key, v) => {
      const { layout } = get()
      const keys = ['weightDistance', 'weightStationVisit', 'weightWaitTime']
      set({
        layout: {
          ...layout, nodes: layout.nodes.map(n => {
            if (n.id !== id) return n
            const p = { ...n.parameters }
            const others = keys.filter(k => k !== key)
            const rest = 1 - v
            const sum = others.reduce((s, k) => s + (p[k] as number), 0)
            others.forEach(k => { p[k] = sum > 0 ? +(((p[k] as number) / sum) * rest).toFixed(3) : +(rest / 2).toFixed(3) })
            p[key] = v
            return { ...n, parameters: p }
          }),
        },
      })
    },
    setGlobal: p => {
      const g = { ...get().global, ...p }
      if (p.autoZoneRatioPct !== undefined) g.manualZoneRatioPct = 100 - p.autoZoneRatioPct
      set({ global: g })
    },
    setLayoutProp: p => { set({ layout: { ...get().layout, ...p } }); get().revalidate() },
    loadLayout: l => { set({ layout: refresh(l), selected: null, live: null, sim: null }); get().revalidate() },
    resetSample: () => { set({ layout: buildSampleLayout(), selected: null, live: null, sim: null, simReport: null }); get().revalidate() },
    applyDxf: d => {
      const { layout } = get()
      const nodes = layout.nodes
      set({ layout: refresh({ ...layout, walls: d.walls, obstacles: d.pillars, widthMeters: Math.max(20, d.widthMeters), heightMeters: Math.max(20, d.heightMeters), nodes, background: undefined }) })
      get().revalidate()
    },
    setBackground: b => set({ layout: { ...get().layout, background: b } }),
    toggle: k => set({ [k]: !get()[k] } as Partial<State>),

    addBatch: c => {
      const { orders, batches } = get()
      const added = generateBatch(c, orders.length)
      set({ orders: [...orders, ...added], batches: [...batches, c], live: null, sim: null })
    },
    clearOrders: () => set({ orders: [], batches: [], live: null, sim: null }),
    injectUrgent: n => {
      const { mode, live, sim } = get()
      const e = mode === 'SIM' ? sim : live
      if (!e) { get().toastMsg('관제 또는 시뮬레이션 모드에서 긴급 오더를 투입할 수 있습니다'); return }
      e.injectUrgent(makeUrgent(n, e.t, e.tasks.length, Math.floor(e.t) + n))
      set({ tick: get().tick + 1 })
    },

    initEngine: kind => {
      const { layout, orders, global, accel, autoReroute } = get()
      const e = new Engine(structuredClone(layout), orders, { ...global }, kind === 'live' ? 7 : 11)
      e.accel = accel; e.autoReroute = autoReroute
      e.sync(layout, global)
      set(kind === 'live' ? { live: e, tick: get().tick + 1 } : { sim: e, tick: get().tick + 1, simReport: null })
    },
    play: b => {
      const { mode, live, sim } = get()
      if ((mode === 'LIVE' && !live) || (mode === 'SIM' && !sim)) get().initEngine(mode === 'LIVE' ? 'live' : 'sim')
      set({ running: b ?? !get().running })
    },
    setSpeed: s => set({ speed: s }),
    advance: frameDt => {
      const { mode, live, sim, layout, global, speed, accel, autoReroute } = get()
      const e = mode === 'LIVE' ? live : mode === 'SIM' ? sim : null
      if (!e) return
      e.sync(layout, global); e.accel = accel; e.autoReroute = autoReroute
      const steps = Math.max(1, Math.round(frameDt * speed))
      for (let i = 0; i < steps; i++) e.step(1)
      if (e.isFinished() && mode === 'SIM') set({ running: false, simReport: { report: e.report(), at: e.t } })
      set({ tick: get().tick + 1 })
    },
    fastRun: () => {
      get().initEngine('sim')
      const e = get().sim!
      set({ running: false, simProgress: 0 })
      const total = e.tasks.length
      const loop = () => {
        const { layout, global, mode } = get()
        e.sync(layout, global)
        const fin = e.runToEnd(14 * 3600, 1500)
        set({ simProgress: Math.round((e.doneCount / total) * 100), tick: get().tick + 1 })
        if (fin || mode !== 'SIM') { set({ simProgress: null, simReport: { report: e.report(), at: e.t }, showHeat: true }); return }
        setTimeout(loop, 0)
      }
      setTimeout(loop, 0)
    },
    release: () => {
      get().initEngine('live')
      set({ mode: 'LIVE', running: true, selected: null })
      get().toastMsg('🚀 현장 작업 지시(Release) 실행 — 현재 제어 파라미터로 관제를 시작합니다')
    },
    fault: id => { get().live?.injectFault(id); get().sim?.injectFault(id); set({ tick: get().tick + 1 }) },
    comm: id => { (get().mode === 'SIM' ? get().sim : get().live)?.injectComm(id); set({ tick: get().tick + 1 }) },
    repair: id => { (get().mode === 'SIM' ? get().sim : get().live)?.repair(id); set({ tick: get().tick + 1 }) },
    setAccel: a => set({ accel: a }),
    setReroute: b => set({ autoReroute: b }),
    setCalib: c => set({ calib: { ...get().calib, ...c } }),
  }
})

export const activeEngine = (): Engine | null => {
  const s = useWos.getState()
  return s.mode === 'LIVE' ? s.live : s.mode === 'SIM' ? s.sim : null
}
