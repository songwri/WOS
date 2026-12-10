import { create } from 'zustand'
import { DEFAULT_GLOBAL } from './catalog'
import { parseDxf } from './dxf'
import { dxfToLayout, type BlockRule, type ImportReport } from './dxfImport'
import { applyVirtualOverrides, virtualDxfText } from './dxfSample'
import { Engine } from './engine'
import { deriveEdges, findSnap, isBlocked, makeFromModel, rotateNode, validateLayout, type Issue, type Rect } from './geometry'
import { getModel, onRegistryChange, portsOf, registerModel, resolveSpec } from './models/registry'
import { defaultProfile, generateBatch, generateFromProfile, makeUrgent, parseCsv, parseOrderRows, profileFromOrders, rebaseOrders, setShiftStart, type ImportResult } from './orders'
import { summarize, type RepSummary } from './stats'
import { calibrate, DEFAULT_ROI, runOf, runReps, runScenario, seedsOf, sizeSweep, type CalResult, type Roi, type Scenario, type SizingResult } from './runner'
import { generateRacks } from './rackgen'
import { buildSampleLayout } from './sample'
import type { BatchConfig, EquipNode, GlobalParams, Mode, Order, OrderProfile, ViewMode, WarehouseLayout } from './types'

export interface DxfState { name: string; text: string; virtual: boolean; report: ImportReport | null }

export interface SimReport { report: ReturnType<Engine['report']>; at: number; reps?: RepSummary }
type Pending = { calibrating: 0 | 1 | 2; pts: { x: number; y: number }[] }

interface State {
  mode: Mode; view: ViewMode
  layout: WarehouseLayout
  global: GlobalParams
  orders: Order[]; batches: BatchConfig[]
  profile: OrderProfile; orderSource: 'profile' | 'imported' | 'batch'
  importInfo: (Omit<ImportResult, 'orders'> & { name: string; count: number }) | null
  reps: number
  wizard: boolean; reportOpen: boolean
  selected: string | null
  toast: string | null
  issues: Issue[]
  // 캔버스 표시 옵션
  showHeat: boolean; showNav: boolean; showPorts: boolean; showWarn: boolean
  // 시뮬레이션
  live: Engine | null; sim: Engine | null
  running: boolean; speed: number; tick: number
  frac: number                       // 다음 1초 스텝까지의 진행분 (렌더 보간)
  cam: { yaw: number; pitch: number } // 2.5D 카메라 (도)
  accel: number; autoReroute: boolean
  simReport: SimReport | null; simProgress: number | null
  calib: Pending
  modelsVer: number
  rackArea: Rect | null; areaPick: { x: number; y: number }[] | null
  // 설득 기능: 시나리오 비교 · 현장 보정 · 소요 산정
  scenarios: Scenario[]; roi: Roi; compareOpen: boolean
  fieldCal: CalResult | null; sizing: SizingResult | null
  busy: { label: string; pct: number } | null
  dxf: DxfState | null; dxfRules: BlockRule[]; dxfRackModel: string; dxfKeepNodes: boolean

  setMode: (m: Mode) => void
  setView: (v: ViewMode) => void
  toastMsg: (m: string) => void
  select: (id: string | null) => void
  addNode: (modelId: string, x: number, y: number) => void
  swapModel: (id: string, modelId: string) => void
  genRacks: (area: Rect, modelId: string, aisleM?: number) => string
  importDxfText: (text: string, name: string, virtual?: boolean) => void
  loadVirtualDxf: () => void
  reimportDxf: () => void
  setDxfOpt: (p: Partial<Pick<State, 'dxfRules' | 'dxfRackModel' | 'dxfKeepNodes'>>) => void
  uploadModel: (json: unknown) => string[] | null
  loadSample: (kind: 'virtual' | 'basic') => void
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
  setBackground: (b: WarehouseLayout['background']) => void
  toggle: (k: 'showHeat' | 'showNav' | 'showPorts' | 'showWarn') => void
  revalidate: () => void

  addBatch: (c: BatchConfig) => void
  setProfile: (p: Partial<OrderProfile>) => void
  importOrders: (f: File) => Promise<void>
  setReps: (n: number) => void
  setWizard: (b: boolean) => void
  setReportOpen: (b: boolean) => void
  clearOrders: () => void
  injectUrgent: (n: number) => void

  initEngine: (kind: 'live' | 'sim') => void
  play: (b?: boolean) => void
  setSpeed: (s: number) => void
  advance: (frameDt: number) => void
  seek: (toSec: number) => void
  setCam: (c: Partial<{ yaw: number; pitch: number }>) => void
  fastRun: () => void
  release: () => void
  fault: (id: string) => void
  comm: (id: string) => void
  repair: (id: string) => void
  setAccel: (a: number) => void
  setReroute: (b: boolean) => void
  setCalib: (c: Partial<Pending>) => void
  setRackArea: (r: Rect | null) => void
  setAreaPick: (p: { x: number; y: number }[] | null) => void
  saveScenario: (role: Scenario['role'], name?: string) => void
  loadScenario: (id: string) => void
  updateScenario: (id: string, p: Partial<Pick<Scenario, 'name' | 'capexEok' | 'role'>>) => void
  removeScenario: (id: string) => void
  runCompare: () => Promise<void>
  setRoi: (p: Partial<Roi>) => void
  setCompareOpen: (b: boolean) => void
  runCalibration: (targetUph: number) => Promise<void>
  runSizing: (nodeId: string, key: string, values: number[]) => Promise<void>
  cancelBusy: () => void
}

/** 단일 실행 결과도 같은 형식으로 */
const single = (r: ReturnType<Engine['report']>, g: GlobalParams): SimReport => ({ report: r, at: r.t, reps: summarize([runOf(r, g, 0)], Object.fromEntries(r.rows.map(x => [x.id, [x.util]]))) })

/** 비동기 작업 식별자: 새 작업이 시작되거나 취소되면 이전 작업은 스스로 멈춘다 */
let jobSeq = 0

const refresh = (l: WarehouseLayout): WarehouseLayout => ({ ...l, edges: deriveEdges(l.nodes) })

const virtualLayout = () => {
  const text = virtualDxfText()
  const r = dxfToLayout(parseDxf(text), { rackModelId: 'vc.rack.double-deep' })
  return { layout: applyVirtualOverrides(r.layout), report: r.report, text }
}

export const useWos = create<State>((set, get) => {
  const v0 = virtualLayout()
  const sample = v0.layout
  onRegistryChange(() => set({ modelsVer: get().modelsVer + 1, layout: { ...get().layout, nodes: [...get().layout.nodes] } }))
  setShiftStart(DEFAULT_GLOBAL.shiftStartMin ?? 540)
  const prof0 = defaultProfile('ecommerce', 1500)
  const initOrders = generateFromProfile(prof0, DEFAULT_GLOBAL.shiftStartMin ?? 540)
  return {
    mode: 'DESIGN', view: '2D',
    layout: sample, global: { ...DEFAULT_GLOBAL },
    orders: initOrders, batches: [],
    profile: prof0, orderSource: 'profile', importInfo: null, reps: 5, wizard: false, reportOpen: false,
    selected: null, toast: null, issues: [],
    showHeat: false, showNav: false, showPorts: true, showWarn: true,
    live: null, sim: null, running: false, speed: 10, tick: 0, frac: 0, cam: { yaw: 0, pitch: 48 }, accel: 1, autoReroute: true,
    simReport: null, simProgress: null, calib: { calibrating: 0, pts: [] },
    modelsVer: 0, rackArea: { x: 4, y: 54, w: 44, h: 9.6 }, areaPick: null,
    scenarios: [], roi: { ...DEFAULT_ROI }, compareOpen: false, fieldCal: null, sizing: null, busy: null,
    dxf: { name: 'virtual-center.dxf (가상)', text: v0.text, virtual: true, report: v0.report }, dxfRules: [], dxfRackModel: 'vc.rack.double-deep', dxfKeepNodes: false,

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
    addNode: (modelId, x, y) => {
      const { layout } = get()
      let node = makeFromModel(modelId, 0, 0, 0, undefined, undefined, layout.nodes)
      const s = resolveSpec(node)
      node = { ...node, x: Math.round((x - s.w / 2) * 2) / 2, y: Math.round((y - s.h / 2) * 2) / 2 }
      const snap = findSnap(node, layout.nodes, layout.edges)
      if (snap) node = { ...node, x: node.x + snap.dx, y: node.y + snap.dy }
      const blocked = isBlocked(layout, node)
      if (blocked.length) { get().toastMsg('배치 차단: ' + blocked[0].msg); return }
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
        if (blocked.length) { get().toastMsg('배치 차단: ' + blocked[0].msg); return { snapped: !!snap, blocked } }
        const nodes = layout.nodes.map(q => (q.id === id ? cand : q))
        set({ layout: refresh({ ...layout, nodes }) })
        get().revalidate()
        if (snap) get().toastMsg(`포트 결합: ${n.name} → ${layout.nodes.find(q => q.id === snap.toNode)?.name}`)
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
      if (b.length) { get().toastMsg('회전 불가: ' + b[0].msg); return }
      set({ layout: refresh({ ...layout, nodes: layout.nodes.map(q => (q.id === selected ? cand : q)) }) })
      get().revalidate()
    },
    swapModel: (id, modelId) => {
      const { layout } = get()
      const n = layout.nodes.find(q => q.id === id); const m = getModel(modelId)
      if (!n || !m || m.class !== n.type) return
      // 제조사 모델 교체: 모델 기본값으로 재설정하되 사용자가 바꾼 공통 파라미터(인원 등)는 유지
      const prevModel = getModel(n.modelId)
      const userOver = Object.fromEntries(Object.entries(n.parameters).filter(([k, v]) => prevModel && prevModel.params[k] !== undefined ? prevModel.params[k] !== v : false))
      const cand: EquipNode = { ...n, modelId, parameters: { ...n.parameters, ...m.params, ...userOver } }
      cand.ports = portsOf(cand).map(p => ({ ...p }))
      const b = isBlocked(layout, cand)
      set({ layout: refresh({ ...layout, nodes: layout.nodes.map(q => (q.id === id ? cand : q)) }), live: null, sim: null })
      get().revalidate()
      get().toastMsg(b.length ? `모델 교체됨, 확인 필요: ${b[0].msg}` : `모델 교체: ${n.name} → ${m.vendor} ${m.name}`)
    },
    genRacks: (area, modelId, aisleM) => {
      try {
        const { layout } = get()
        const r = generateRacks(layout, area, modelId, { aisleM, prefix: `rack_${Date.now() % 10000}` })
        set({ layout: refresh({ ...layout, nodes: [...layout.nodes, ...r.nodes] }), live: null, sim: null })
        get().revalidate()
        return `랙 ${r.nodes.length}개 생성 · ${r.rows}열 · ${r.bays}베이 · 약 ${r.positions.toLocaleString()} 팔레트 위치${r.skipped ? ` · 기둥/설비 회피 구간 ${r.skipped}` : ''}`
      } catch (e) { return '생성 실패: ' + (e as Error).message }
    },
    importDxfText: (text, name, virtual = false) => {
      try {
        const { dxfRules, dxfRackModel, dxfKeepNodes, layout } = get()
        const d = parseDxf(text)
        const r = dxfToLayout(d, { rules: dxfRules, rackModelId: dxfRackModel, keepNodes: dxfKeepNodes ? layout.nodes : [] })
        const l = virtual ? applyVirtualOverrides(r.layout) : r.layout
        set({ layout: l, dxf: { name, text, virtual, report: r.report }, selected: null, live: null, sim: null, simReport: null })
        get().revalidate()
        get().toastMsg(`DXF: 설비 ${r.report.placed}개 자동 배치 · 랙 ${r.report.rackNodes}열 · 미매핑 ${r.report.unmatched.length}종 (${r.report.unit})`)
      } catch (e) { get().toastMsg('DXF 오류: ' + (e as Error).message) }
    },
    loadVirtualDxf: () => get().importDxfText(virtualDxfText(), 'virtual-center.dxf (가상)', true),
    reimportDxf: () => { const d = get().dxf; if (d) get().importDxfText(d.text, d.name, d.virtual) },
    setDxfOpt: p => set(p),
    uploadModel: json => {
      const arr = Array.isArray(json) ? json : [json]
      const errs: string[] = []
      for (const m of arr) { const r = registerModel(m); if (!r.ok) errs.push(...r.errors.map(e => `${(m as { modelId?: string })?.modelId ?? '?'} → ${e}`)) }
      return errs.length ? errs : null
    },
    loadSample: kind => {
      if (kind === 'virtual') { get().loadVirtualDxf(); return }
      set({ layout: buildSampleLayout(), selected: null, live: null, sim: null, simReport: null, dxf: null })
      get().revalidate()
    },
    deleteSel: () => {
      const { layout, selected } = get(); if (!selected) return
      set({ layout: refresh({ ...layout, nodes: layout.nodes.filter(n => n.id !== selected) }), selected: null })
      get().revalidate()
    },
    setParam: (id, key, v) => {
      const { layout } = get()
      const nodes = layout.nodes.map(n => (n.id === id ? { ...n, parameters: { ...n.parameters, [key]: v } } : n))
      const n = nodes.find(q => q.id === id)
      if (n?.type === 'PALLET_RACK') {           // 파라메트릭 형상 → 포트·엣지·검증 갱신
        n.ports = portsOf(n).map(p => ({ ...p }))
        set({ layout: refresh({ ...layout, nodes }) }); get().revalidate(); return
      }
      set({ layout: { ...layout, nodes } })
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
      const shift = p.shiftStartMin !== undefined && p.shiftStartMin !== get().global.shiftStartMin
      set({ global: g })
      if (shift) {
        // 근무 시작 시각 변경: 시계 기준 이동 + 오더의 접수·마감 상대 시각 재계산
        setShiftStart(g.shiftStartMin!)
        const { orderSource, profile, orders } = get()
        set({ orders: orderSource === 'profile' ? generateFromProfile(profile, g.shiftStartMin!) : rebaseOrders(orders, g.shiftStartMin!), live: null, sim: null, simReport: null, running: false })
      }
    },
    setLayoutProp: p => { set({ layout: { ...get().layout, ...p } }); get().revalidate() },
    loadLayout: l => { set({ layout: refresh(l), selected: null, live: null, sim: null }); get().revalidate() },
    resetSample: () => get().loadSample('virtual'),
    setBackground: b => set({ layout: { ...get().layout, background: b } }),
    toggle: k => set({ [k]: !get()[k] } as Partial<State>),

    addBatch: c => {
      const { orders, batches } = get()
      const added = generateBatch(c, orders.length)
      set({ orders: [...orders, ...added], batches: [...batches, c], live: null, sim: null })
    },
    clearOrders: () => set({ orders: [], batches: [], live: null, sim: null }),
    setProfile: p => {
      const profile = { ...get().profile, ...p }
      if (p.preset === undefined && get().profile.preset !== 'imported') profile.preset = Object.keys(p).some(k => !['total', 'peakFactor', 'seed'].includes(k)) ? 'custom' : profile.preset
      set({ profile, orderSource: 'profile', orders: generateFromProfile(profile, get().global.shiftStartMin ?? 540), live: null, sim: null, simReport: null, running: false })
    },
    importOrders: async f => {
      try {
        const g = get().global, start = g.shiftStartMin ?? 540
        let rows: (string | number | boolean | Date | null)[][]
        if (/\.xlsx?$/i.test(f.name)) { const { readSheet } = await import('read-excel-file/browser'); rows = await readSheet(f) as typeof rows }
        else rows = parseCsv(await f.text())
        const r = parseOrderRows(rows, start, get().profile.carriers)
        if (!r.orders.length) throw new Error('오더 행이 없습니다')
        const hours = Math.max(1, Math.ceil(((g.shiftEndMin ?? 1080) - start) / 60))
        const profile = profileFromOrders(r.orders, start, get().profile.carriers, hours)
        set({ orders: r.orders, orderSource: 'imported', profile, importInfo: { name: f.name, count: r.orders.length, level: r.level, rows: r.rows, mapped: r.mapped, warnings: r.warnings }, live: null, sim: null, simReport: null, running: false })
        get().toastMsg(`오더 ${r.orders.length.toLocaleString()}건 가져옴 (${r.level === 'LINE' ? '라인 단위 집계' : '오더 단위'})`)
      } catch (err) { get().toastMsg('가져오기 실패: ' + (err as Error).message) }
    },
    setReps: n => set({ reps: n }),
    setWizard: b => set({ wizard: b }),
    setReportOpen: b => set({ reportOpen: b }),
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
      // 배속 = 실시간 1초당 시뮬레이션 초. 소수분은 누적해 렌더 보간에 사용
      const acc = get().frac + frameDt * speed
      const steps = Math.min(3000, Math.floor(acc))
      for (let i = 0; i < steps; i++) e.step(1)
      const done = e.isFinished()
      if (done && mode === 'SIM') set({ running: false, simReport: single(e.report(), global) })
      set({ tick: get().tick + 1, frac: done ? 0 : acc - Math.floor(acc) })
    },
    seek: toSec => {
      const { mode, live, sim, layout, global } = get()
      const e = mode === 'LIVE' ? live : mode === 'SIM' ? sim : null
      if (!e || toSec <= e.t) return
      e.sync(layout, global)
      while (e.t < toSec && !e.isFinished()) e.step(1)
      set({ tick: get().tick + 1, frac: 0 })
      if (e.isFinished() && mode === 'SIM') set({ running: false, simReport: single(e.report(), global) })
    },
    setCam: c => set({ cam: { ...get().cam, ...c } }),
    fastRun: () => {
      // 같은 오더·레이아웃으로 난수 시드만 바꿔 N회 완주 → 평균과 95% 신뢰구간
      set({ running: false, simProgress: 0, simReport: null })
      get().initEngine('sim')
      const { layout, global, orders, accel, autoReroute } = get()
      const job = ++jobSeq
      runReps({
        layout, orders, global, seeds: seedsOf(get().reps),
        prep: e => { e.accel = accel; e.autoReroute = autoReroute },
        onProgress: f => set({ simProgress: Math.round(f * 100), tick: get().tick + 1 }),
        alive: () => job === jobSeq && get().mode === 'SIM',
      }).then(rr => {
        if (!rr) { set({ simProgress: null }); return }
        // 화면에는 첫 시드 결과를 재생용으로 유지
        set({ sim: rr.firstEng, simProgress: null, simReport: { report: rr.first, at: rr.first.t, reps: rr.sum }, showHeat: true, tick: get().tick + 1 })
      })
    },
    release: () => {
      get().initEngine('live')
      set({ mode: 'LIVE', running: true, selected: null })
      get().toastMsg('현장 작업 지시(Release) 실행 · 현재 파라미터로 관제를 시작합니다')
    },
    fault: id => { get().live?.injectFault(id); get().sim?.injectFault(id); set({ tick: get().tick + 1 }) },
    comm: id => { (get().mode === 'SIM' ? get().sim : get().live)?.injectComm(id); set({ tick: get().tick + 1 }) },
    repair: id => { (get().mode === 'SIM' ? get().sim : get().live)?.repair(id); set({ tick: get().tick + 1 }) },
    setAccel: a => set({ accel: a }),
    setReroute: b => set({ autoReroute: b }),
    setCalib: c => set({ calib: { ...get().calib, ...c } }),
    setRackArea: r => set({ rackArea: r }),
    setAreaPick: p => {
      if (p && p.length >= 2) {
        const [a, b] = p
        const r = { x: +Math.min(a.x, b.x).toFixed(1), y: +Math.min(a.y, b.y).toFixed(1), w: +Math.abs(a.x - b.x).toFixed(1), h: +Math.abs(a.y - b.y).toFixed(1) }
        set({ areaPick: null, rackArea: r }); return
      }
      set({ areaPick: p })
    },
    saveScenario: (role, name) => {
      const { layout, global, scenarios } = get()
      const n = scenarios.filter(x => x.role === role).length
      const sc: Scenario = {
        id: `sc${Date.now().toString(36)}`, role, name: name ?? (role === 'ASIS' ? '현행' : `개선안 ${String.fromCharCode(65 + n)}`),
        layout: structuredClone(layout), global: structuredClone(global), capexEok: 0, savedAt: Date.now(),
      }
      // 현행(As-Is)은 하나만 유지
      set({ scenarios: role === 'ASIS' ? [sc, ...scenarios.filter(x => x.role !== 'ASIS')] : [...scenarios, sc] })
      get().toastMsg(`${sc.name} 시나리오로 저장했습니다`)
    },
    loadScenario: id => {
      const sc = get().scenarios.find(x => x.id === id); if (!sc) return
      get().loadLayout(structuredClone(sc.layout))
      get().setGlobal(structuredClone(sc.global))
      set({ simReport: null })
      get().toastMsg(`${sc.name} 구성을 불러왔습니다`)
    },
    updateScenario: (id, p) => set({ scenarios: get().scenarios.map(x => (x.id === id ? { ...x, ...p } : x)) }),
    removeScenario: id => set({ scenarios: get().scenarios.filter(x => x.id !== id) }),
    runCompare: async () => {
      const { scenarios, orders, reps } = get()
      if (!scenarios.length) return
      const job = ++jobSeq, seeds = seedsOf(Math.min(reps, 5))
      for (let i = 0; i < scenarios.length; i++) {
        const sc = get().scenarios.find(x => x.id === scenarios[i].id); if (!sc) continue
        set({ busy: { label: `${sc.name} 실행 중 (${i + 1}/${scenarios.length})`, pct: Math.round((i / scenarios.length) * 100) } })
        const res = await runScenario(sc, orders, seeds, f => set({ busy: { label: `${sc.name} 실행 중 (${i + 1}/${scenarios.length})`, pct: Math.round(((i + f) / scenarios.length) * 100) } }), () => job === jobSeq)
        if (!res) { set({ busy: null }); return }
        set({ scenarios: get().scenarios.map(x => (x.id === sc.id ? { ...x, result: res } : x)) })
      }
      set({ busy: null })
    },
    setRoi: p => set({ roi: { ...get().roi, ...p } }),
    setCompareOpen: b => set({ compareOpen: b }),
    runCalibration: async targetUph => {
      const { layout, orders, global } = get()
      const job = ++jobSeq
      set({ busy: { label: '현장 실적 보정 중', pct: 0 } })
      const r = await calibrate({ layout, orders, global, targetUph, onProgress: f => set({ busy: { label: '현장 실적 보정 중', pct: Math.round(f * 100) } }), alive: () => job === jobSeq })
      set({ busy: null })
      if (!r) return
      set({ fieldCal: r })
      if (r.status === 'ok') { get().setGlobal({ laborEffPct: r.effPct }); set({ live: null, sim: null, simReport: null }) }
    },
    runSizing: async (nodeId, key, values) => {
      const { layout, orders, global } = get()
      const job = ++jobSeq
      set({ busy: { label: '소요 산정 중', pct: 0 }, sizing: null })
      const r = await sizeSweep({ layout, orders, global, nodeId, key, values, seeds: seedsOf(Math.min(get().reps, 3)), onProgress: f => set({ busy: { label: '소요 산정 중', pct: Math.round(f * 100) } }), alive: () => job === jobSeq })
      set({ busy: null })
      if (r) set({ sizing: r })
    },
    cancelBusy: () => { jobSeq++; set({ busy: null, simProgress: null }) },
  }
})

export const activeEngine = (): Engine | null => {
  const s = useWos.getState()
  return s.mode === 'LIVE' ? s.live : s.mode === 'SIM' ? s.sim : null
}
