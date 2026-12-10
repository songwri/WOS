import { CATALOG, HEALTH_BASE, levelFactor } from './catalog'
import { footprint, portWorld } from './geometry'
import { portsOf, resolveSpec } from './models/registry'
import { crewPose, cumLen, dropPoint, FloorNav, newCrewStats, pathLen, pickFaces, type AgentKind, type CrewRT, type CrewWorker, type Pt, type Seg } from './crew'
import { deriveAisles, newTrafficStats, resolveTraffic, type Aisle, type TrafficEntry, type TrafficRules } from './traffic'
import { levelOrders, mulberry32 } from './orders'
import type { Alarm, EquipNode, GlobalParams, HealthLevel, Order, WarehouseLayout } from './types'

export interface Task {
  id: number; order: Order; urgent: boolean; loops: number; wave: number
  extra: number            // 선점 복귀 페널티(초)
  prefetched: boolean; enteredAt: number; exception: boolean
  doneAt?: number
  slot?: boolean           // DAS 셀 점유 중
}
interface Serving { task: Task; start: number; finish: number; blocked: boolean; endSeg?: Seg }
/** 차량 플릿(지게차·AMR): 서비스 1건 = 실제 주행 1회 */
export interface FleetRT { kind: AgentKind; agents: CrewWorker<Task>[]; home: Pt }
interface Transit { task: Task; from: string; to: string; depart: number; arrive: number; loop?: boolean }

export interface Health {
  wear: number; score: number; vib: number; cur: number; temp: number; gear: number
  cycles: number; level: HealthLevel; rulHours: number
  injected: boolean; comm: boolean; wearFactor: number; rate: number
}
export interface RT {
  id: string; type: EquipNode['type']
  queue: Task[]; serving: Serving[]
  busySec: number; blockedSec: number; done: number
  emaUtil: number; emaQ: number; peakQ: number; qInt: number; sleepSec: number; idleFor: number
  sleeping: boolean; lastSku: number; material: number; stoppedUntil: number; palletBoxes: number
  recirc: number; rejects: number; chutePeak: number
  // DAS: 셀(슬롯) 점유·일괄 출고 대기 / DPS: 분할·넘침
  slotsUsed: number; slotReleases: number[]; held: Task[]; heldSince: number; slotInt: number; slotPeak: number; batches: number; overflowRouted: number
  splits: number; toteOverflows: number; zoneVisits: number; procSec: number; procN: number
  crew?: CrewRT<Task>              // 카트 피킹 작업조: 작업자 에이전트
  fleet?: FleetRT                  // 지게차·AMR 에이전트
  arrived: number                  // 할당(투입)된 작업 누계
  byWave: Map<number, [number, number]>   // 웨이브별 [할당, 처리]
  tHold: number                    // 소속 에이전트 교통 대기 누계(초)
  h: Health
}
export interface Sample { t: number; progress: number; uph: number; wip: number; auto: number; manual: number; sorter: number; transport: number }
export interface Kpi {
  total: number; done: number; progress: number; uph: number; wip: number; exceptions: number; late: number
  etaSec: number; urgentDone: number; urgentTotal: number; urgentAvgLeadSec: number
  utilByCat: Record<string, number>; finishedAt: number | null; waveReleased: number; waveTotal: number
  waiting: number; queued: number; lastArrival: number; onBreak: boolean; lastCutoff: number; nextCutoff: number | null; workers: number
}

const EDGE_SPEED = 3.0
/** 휴게 시 작업이 멈추는 사람 운영 설비 */
const HUMAN = new Set<EquipNode['type']>(['MANUAL_ZONE', 'PICK_CREW', 'GTP_STATION', 'QPS_ZONE', 'WORKBENCH', 'DAS_WALL', 'DPS_ZONE', 'PACKING', 'PALLET_RACK', 'ASRS_SHUTTLE'])
/** 무작위 고장 대상 자동 설비 */
const AUTO_EQ = new Set<EquipNode['type']>(['CONVEYOR', 'SORTER', 'AGV_FLEET', 'GTP_AMR', 'ASRS_SHUTTLE', 'PALLETIZER'])
const AGENT_TYPES = new Set<EquipNode['type']>(['PICK_CREW', 'PALLET_RACK', 'AGV_FLEET', 'GTP_AMR'])
const FLEET_KIND: Partial<Record<EquipNode['type'], AgentKind>> = { PALLET_RACK: 'FORK', AGV_FLEET: 'AMR', GTP_AMR: 'AMR' }
const ids = (n: EquipNode) => n.id

export class Engine {
  t = 0
  layout!: WarehouseLayout
  gp!: GlobalParams
  accel = 1
  autoReroute = true
  rt = new Map<string, RT>()
  transits: Transit[] = []
  alarms: Alarm[] = []
  log: { t: number; msg: string }[] = []
  samples: Sample[] = []
  tasks: Task[] = []
  waves: Task[][] = []
  waveReleased = 0
  scheduled: Task[] = []             // 하달 대기 중인 긴급 오더
  pending: Task[] = []               // 웨이브는 릴리즈됐지만 아직 접수 전인 오더
  private breakOn = false
  doneTimes: number[] = []
  doneCount = 0; exceptionCount = 0; lateCount = 0
  urgentDone = 0; urgentLeadSum = 0
  assigned = { auto: 0, manual: 0 }
  finishedAt: number | null = null
  rnd: () => number
  private outs = new Map<string, string[]>()
  private nodeMap = new Map<string, EquipNode>()
  private edgeKey = ''
  private alarmSeq = 1
  private taskSeq = 1
  private activeKeys = new Map<string, number>()
  private lastSample = 0
  private blockedStreak = new Map<string, number>()
  nav: FloorNav | null = null
  private navKey = ''
  private faces = new Map<string, Pt[]>()
  aisles: Aisle[] = []
  traffic = newTrafficStats()

  constructor(layout: WarehouseLayout, orders: Order[], gp: GlobalParams, seed = 42) {
    this.rnd = mulberry32(seed)
    this.failRnd = mulberry32(seed * 7 + 9001)
    this.sync(layout, gp)
    const clone = orders.map(o => ({ ...o, status: 'WAITING' as const, assignedZone: undefined }))
    const normal: Task[] = [], urgent: Task[] = []
    for (const o of clone) {
      const task: Task = { id: this.taskSeq++, order: o, urgent: o.priority === 'URGENT', loops: 0, wave: 0, extra: 0, prefetched: false, enteredAt: 0, exception: false }
      this.tasks.push(task)
      ;(task.urgent ? urgent : normal).push(task)
    }
    // 전역 최적화: 평준화 후 서브 웨이브 분할
    // 접수 30분 구간별로 평준화 → 웨이브는 접수 순서를 따름
    const buckets = new Map<number, Order[]>()
    for (const t of normal.sort((a, b) => a.order.batchNo - b.order.batchNo || a.order.arriveSec - b.order.arriveSec)) {
      const k = t.order.batchNo * 1000 + Math.floor(t.order.arriveSec / 1800)
      if (!buckets.has(k)) buckets.set(k, []); buckets.get(k)!.push(t.order)
    }
    const leveled = [...buckets.keys()].sort((a, b) => a - b).flatMap(k => levelOrders(buckets.get(k)!))
    const byOrder = new Map(normal.map(t => [t.order.orderId, t]))
    const size = Math.max(10, gp.subWaveSize)
    for (let i = 0; i < leveled.length; i += size) {
      const w = leveled.slice(i, i + size).map(o => byOrder.get(o.orderId)!)
      w.forEach(t => (t.wave = this.waves.length))
      this.waves.push(w)
    }
    this.scheduled = urgent.sort((a, b) => a.order.arriveSec - b.order.arriveSec)
    this.prefetch()
  }

  // ───────── 레이아웃 동기화 (파라미터는 매 스텝 실시간 반영)
  sync(layout: WarehouseLayout, gp: GlobalParams) {
    this.layout = layout; this.gp = gp
    this.nodeMap = new Map(layout.nodes.map(n => [n.id, n]))
    const key = layout.edges.map(e => e.id).join(',')
    if (key !== this.edgeKey) {
      this.edgeKey = key
      this.outs.clear()
      for (const e of layout.edges) { if (!this.outs.has(e.fromNode)) this.outs.set(e.fromNode, []); this.outs.get(e.fromNode)!.push(e.toNode) }
    }
    const gk = layout.nodes.map(n => { const r = footprint(n); return `${n.id}:${r.x.toFixed(1)},${r.y.toFixed(1)},${r.w.toFixed(1)},${r.h.toFixed(1)}` }).join('|') + `|${layout.widthMeters}x${layout.heightMeters}`
    if (layout.nodes.some(n => AGENT_TYPES.has(n.type)) && gk !== this.navKey) { this.navKey = gk; this.nav = new FloorNav(layout); this.faces.clear(); this.aisles = deriveAisles(layout) }
    for (const n of layout.nodes) if (!this.rt.has(n.id)) this.rt.set(n.id, this.makeRT(n))
    for (const id of [...this.rt.keys()]) if (!this.nodeMap.has(id)) this.rt.delete(id)
  }

  private makeRT(n: EquipNode): RT {
    const init = n.health
    const wear = init?.score != null ? 100 - init.score : 3 + this.rnd() * 14
    const h: Health = {
      wear, score: 100 - wear, vib: 0, cur: 0, temp: 0, gear: 0, cycles: Math.floor(this.rnd() * 40000), level: 'OK', rulHours: 999,
      injected: false, comm: false, wearFactor: 0.7 + this.rnd() * 0.8, rate: 0,
    }
    const rt: RT = {
      id: n.id, type: n.type, queue: [], serving: [], busySec: 0, blockedSec: 0, done: 0, emaUtil: 0, emaQ: 0, peakQ: 0, qInt: 0,
      sleepSec: 0, idleFor: 0, sleeping: false, lastSku: -1, material: 100, stoppedUntil: 0, palletBoxes: 0, recirc: 0, rejects: 0, chutePeak: 0, h,
      slotsUsed: 0, slotReleases: [], held: [], heldSince: 0, slotInt: 0, slotPeak: 0, batches: 0, overflowRouted: 0, splits: 0, toteOverflows: 0, zoneVisits: 0, procSec: 0, procN: 0,
      arrived: 0, byWave: new Map(), tHold: 0,
    }
    this.updateHealth(n, rt, 0, true)
    return rt
  }

  // ───────── 설비별 용량/서비스타임 모델 (가변 파라미터 → 성능)
  private num(n: EquipNode, k: string, d = 0) { const v = n.parameters[k]; return typeof v === 'number' ? v : d }
  private fatigue(n: EquipNode) { return 1 + (this.num(n, 'fatiguePct', 8) / 100) * Math.min(1, this.t / 14400) }

  private agvEffective(n: EquipNode) {
    const robots = this.num(n, 'robotCount', 8)
    const chargers = this.layout.nodes.filter(x => x.type === 'CHARGER').reduce((s, c) => s + this.num(c, 'chargerSlots', 4), 0)
    const peak = this.activeLoad() > 0.7
    const thr = peak ? this.num(n, 'peakChargeThresholdPct', 15) : this.num(n, 'chargeThresholdPct', 20)
    // 임계치가 높을수록 자주 충전 복귀, 충전소 부족 시 대기 손실 증가
    const chargeFrac = chargers === 0 ? 0.25 : Math.min(0.35, (0.0035 * thr) * Math.max(0.6, robots / (chargers * 2.5)))
    return Math.max(1, robots * (1 - chargeFrac))
  }
  private _load = 0
  private activeLoad() { return this._load }

  /** 현재 휴게 중인 슬롯 */
  breakNow() {
    const clock = ((this.gp.shiftStartMin ?? 540) * 60 + this.t) / 60
    return (this.gp.breaks ?? []).find(b => clock >= b.startMin && clock < b.startMin + b.durMin) ?? null
  }
  onBreak(n: EquipNode) { return this.breakOn && HUMAN.has(n.type) }
  servers(n: EquipNode, rt: RT): number {
    const base = this.baseServers(n, rt)
    if (!base || !this.onBreak(n)) return base
    return this.gp.breakMode === 'STAGGER' ? Math.ceil(base / 2) : 0
  }
  private baseServers(n: EquipNode, rt: RT): number {
    if (rt.h.level === 'FAULT') return 0
    if (this.t < rt.stoppedUntil) return 0
    switch (n.type) {
      case 'ASRS_SHUTTLE': return Math.max(1, Math.floor(this.num(n, 'assignedWorkers', 2) * 3))
      case 'MANUAL_ZONE': return Math.max(1, Math.floor(this.num(n, 'workers', 4)))
      case 'AGV_FLEET': return Math.floor(this.agvEffective(n))
      case 'CONVEYOR': return Math.max(1, Math.floor(this.num(n, 'maxCapacity', 20)))
      case 'SORTER': return 8
      case 'GTP_STATION': case 'QPS_ZONE': return Math.max(1, Math.floor(this.num(n, 'workers', 4)))
      case 'PACKING': return Math.max(1, Math.floor(this.num(n, 'lanes', 2)))
      case 'PALLETIZER': return 1
      case 'PALLET_RACK': return Math.max(1, Math.floor(this.num(n, 'forklifts', 2)))
      case 'WORKBENCH': case 'DAS_WALL': return Math.max(1, Math.floor(this.num(n, 'workers', 1)))
      case 'DPS_ZONE': return Math.max(1, Math.floor(this.num(n, 'zones', 4)))
      case 'GTP_AMR': return Math.max(1, Math.floor(this.num(n, 'robots', 10) * 0.88))   // 충전·대기 손실 12%
      case 'PICK_CREW': return Math.max(1, Math.round(this.num(n, 'workers', 6)))
      default: return 0
    }
  }
  private reserved(n: EquipNode, srv: number) {
    if (!['SORTER', 'PACKING', 'GTP_STATION', 'QPS_ZONE', 'DAS_WALL', 'WORKBENCH'].includes(n.type)) return 0
    return Math.min(srv - 1, Math.round((srv * this.gp.urgentBufferPct) / 100))
  }

  /** 현장 보정 계수: 효율 100% = 표준시간, 120% = 20% 빠름 */
  effF() { return 100 / Math.max(30, this.gp.laborEffPct ?? 100) }
  /** 자동 설비 무작위 정지 (지수분포 고장 간격·복구 시간) */
  private failRnd = mulberry32(9001)
  stops = 0; stopSec = 0
  private randomStops(dt: number) {
    const mtbf = this.gp.mtbfH ?? 0, mttr = this.gp.mttrMin ?? 0
    if (mtbf <= 0 || mttr <= 0) return
    const p = dt / (mtbf * 3600)
    for (const n of this.layout.nodes) {
      if (!AUTO_EQ.has(n.type)) continue
      const rt = this.rt.get(n.id)
      if (!rt || this.t < rt.stoppedUntil || this.failRnd() >= p) continue
      const d = Math.max(60, -Math.log(Math.max(1e-6, this.failRnd())) * mttr * 60)
      rt.stoppedUntil = this.t + d; this.stops++; this.stopSec += d
      this.logEv(`${n.name} 일시 정지 ${Math.round(d / 60)}분 (무작위 고장)`)
    }
  }
  /** 로그정규 변동 (평균 1) */
  private noise(cv: number) {
    if (cv <= 0) return 1
    const sg = Math.sqrt(Math.log(1 + cv * cv)), mu = -sg * sg / 2
    const z = Math.sqrt(-2 * Math.log(Math.max(1e-9, this.rnd()))) * Math.cos(2 * Math.PI * this.rnd())
    return Math.exp(mu + sg * z)
  }
  units(t: Task) { return t.order.units ?? Math.max(t.order.lines, Math.round(t.order.lines * 1.6)) }
  /** 제조사 모델의 공정 단계 × 작업 자세 × 숙련도 × 피로도 */
  processTime(n: EquipNode, t: Task): number | null {
    const sp = resolveSpec(n)
    if (!sp.process?.length) return null
    const lines = t.order.lines, units = this.units(t)
    let base = 0
    for (const st of sp.process) base += ((st.fixedSec ?? 0) + (st.perLineSec ?? 0) * lines + (st.perUnitSec ?? 0) * units) * this.noise(st.cv ?? 0.2)
    const posture = sp.workstation?.posture ?? 'NONE'
    const postureF = posture === 'SITTING' ? 1.06 : 1                    // 좌식: 리치 제한으로 단위작업 +6%
    const fatigueW = posture === 'SITTING' ? 0.45 : posture === 'STANDING' ? 1 : 0.6   // 입식이 피로 누적 큼
    const fatigue = 1 + (this.num(n, 'fatiguePct', 10) / 100) * fatigueW * Math.min(1, this.t / 14400)
    return (base * postureF * fatigue) / levelFactor(n.parameters.workerLevel)
  }
  dasRule(n: EquipNode) { const r = resolveSpec(n).outputRule; return r?.kind === 'DAS' ? r : null }
  dpsRule(n: EquipNode) { const r = resolveSpec(n).outputRule; return r?.kind === 'DPS' ? r : null }

  svcTime(n: EquipNode, rt: RT, t: Task): number {
    const s0 = this.svcCore(n, rt, t) * (HUMAN.has(n.type) ? this.effF() : 1)
    rt.procSec += s0; rt.procN++
    return Math.max(0.5, s0 + t.extra)
  }
  private svcCore(n: EquipNode, rt: RT, t: Task): number {
    const proc = this.processTime(n, t)
    switch (n.type) {
      case 'WORKBENCH': return proc ?? 30
      case 'DAS_WALL': {
        const r = this.dasRule(n)
        return (proc ?? 3 * this.units(t)) * (r?.lightMode === 'SCAN_ONLY' ? 1.12 : 1)
      }
      case 'DPS_ZONE': {
        const r = this.dpsRule(n), zones = Math.max(1, Math.round(this.num(n, 'zones', 4)))
        // 존 스킵: 라인이 걸친 존만 방문 (기대 방문 존 수)
        const visited = r?.zoneSkip === false ? zones : zones * (1 - Math.pow(1 - 1 / zones, t.order.lines))
        rt.zoneVisits += visited
        let s = (proc ?? 6 * t.order.lines) + visited * (r?.relaySec ?? 4)
        const cap = r?.toteCapacityL ?? 40
        if (t.order.volumeL > cap) {
          if (r?.splitOnFull) { s += r.splitPenaltySec; rt.splits++ }
          else { s += 30; rt.toteOverflows++ }                  // 분할 규칙 없음 → 수작업 예외 처리
        }
        return s
      }
      case 'PALLET_RACK': {
        const sp = resolveSpec(n)
        const travel = ((sp.w / 2 + this.num(n, 'aisleM', 3)) / this.num(n, 'forkSpeedMps', 2)) * 2
        const lift = ((sp.z / 2) / this.num(n, 'liftSpeedMps', 0.4)) * 2
        return (travel + lift + this.num(n, 'handlingSec', 30)) * Math.sqrt(t.order.lines) * this.noise(0.2)
      }
      case 'GTP_AMR': {
        const sp = resolveSpec(n)
        const trips = Math.max(1, t.order.lines / this.num(n, 'podHitRate', 1.6))
        const leg = (Math.sqrt(sp.w * sp.h) * 0.9) / this.num(n, 'maxSpeedMps', 1.5)
        return trips * (leg * 2 + this.num(n, 'podLiftSec', 4) * 2) * this.noise(0.15)
      }
    }
    if ((n.type === 'GTP_STATION' || n.type === 'QPS_ZONE') && proc !== null) {
      const wS = this.num(n, 'wSameSku', 0.3), tot = (this.num(n, 'wCutoff', 0.3) + wS + this.num(n, 'wBoxSpec', 0.3)) || 1
      return proc * (1 - 0.2 * (wS / tot) * (t.order.skuKey === rt.lastSku ? 1 : 0))
    }
    return this.svcLegacy(n, rt, t)
  }
  private svcLegacy(n: EquipNode, rt: RT, t: Task): number {
    const lineF = Math.pow(t.order.lines, n.type === 'MANUAL_ZONE' ? 0.85 : 0.65)
    let s = 1
    switch (n.type) {
      case 'ASRS_SHUTTLE': {
        const abc = this.num(n, 'abcSlottingStrictness', 0.7), dual = this.num(n, 'dualCycleRatio', 0.5), hc = this.num(n, 'honeycombRatio', 0.3)
        s = this.num(n, 'workerCycleTimeSec', 12) * 3 * (1 - 0.25 * dual) * (1 + 0.3 * (1 - abc)) * (1 + 0.14 * hc) * (1 + 0.18 * (1 - hc) * abc) * this.fatigue(n) * lineF
        if (t.prefetched) s *= 0.7
        break
      }
      case 'MANUAL_ZONE': s = (this.num(n, 'secPerOrder', 60) / levelFactor(n.parameters.workerLevel)) * lineF * (1 + 0.12 * Math.min(1, this.t / 14400)); break
      case 'AGV_FLEET': {
        const a = this.num(n, 'weightDistance', 0.4), b = this.num(n, 'weightStationVisit', 0.3), c = this.num(n, 'weightWaitTime', 0.3)
        const sum = a + b + c || 1
        const dist = 65 * (1 - 0.35 * (a / sum)) * (1 - 0.22 * (b / sum))
        const sens = this.num(n, 'deadlockSensitivity', 0.5), robots = this.num(n, 'robotCount', 8)
        const speed = this.num(n, 'maxSpeedMps', 1.5) * (1 - 0.12 * sens)
        const pDead = 0.05 * Math.pow(robots / 12, 1.5) * (1 - 0.85 * sens) * (n.parameters.crossPriority === 'DEADLINE' && !t.urgent ? 1.15 : 1)
        s = dist / speed + 8 + (this.rnd() < pDead ? 22 : 0)
        break
      }
      case 'CONVEYOR': { const r = footprint(n); s = Math.max(r.w, r.h) / this.num(n, 'speedMps', 1.2) + (rt.sleeping ? 3 : 0); break }
      case 'SORTER': s = (8 * 60) / this.num(n, 'throughputPerMin', 90) + (rt.sleeping ? 3 : 0); break
      case 'GTP_STATION': case 'QPS_ZONE': {
        const wS = this.num(n, 'wSameSku', 0.3), tot = (this.num(n, 'wCutoff', 0.3) + wS + this.num(n, 'wBoxSpec', 0.3)) || 1
        const match = t.order.skuKey === rt.lastSku ? 1 : 0
        s = (this.num(n, 'secPerBox', 18) / levelFactor(n.parameters.workerLevel)) * lineF * (1 - 0.2 * (wS / tot) * match) * (1 + 0.1 * Math.min(1, this.t / 14400))
        break
      }
      case 'PACKING': s = this.num(n, 'secPerBox', 9) + (n.parameters.boxRule === 'MIN_VOLUME' ? 1.5 : 0) + (t.order.lines > 3 ? 2 : 0); break
      case 'PALLETIZER': {
        const perPallet = Math.max(6, Math.min(Math.floor(this.num(n, 'maxWeightKg', 800) / 12), Math.floor(this.num(n, 'maxHeightM', 1.8) / 0.3) * 8)) * (n.parameters.mixedAllowed ? 1 : 0.93)
        s = this.num(n, 'secPerBox', 8) + (n.parameters.pattern === 'CROSS' ? 1.2 : 0)
        if (++rt.palletBoxes >= perPallet) { rt.palletBoxes = 0; s += 40 }
        break
      }
    }
    return s
  }

  // ───────── 큐/라우팅
  private wip(rt: RT) { return rt.queue.length + rt.serving.length + (rt.crew?.carried ?? 0) }
  private load(n: EquipNode, rt: RT) { return this.wip(rt) / Math.max(1, this.servers(n, rt) || 0.5) }
  private healthy(rt: RT) { return rt.h.level !== 'FAULT' }
  private limit(n: EquipNode): number {
    const v = n.parameters.wipLimit
    if (typeof v === 'number') return v
    if (n.type === 'CONVEYOR') return this.num(n, 'maxCapacity', 20) + 8
    if (n.type === 'PACKING') return this.num(n, 'lanes', 2) * 6 + this.num(n, 'lanes', 2)
    return 40
  }
  private accepting(n: EquipNode, rt: RT, t: Task) {
    if (!this.healthy(rt)) return false
    const das = n.type === 'DAS_WALL' ? this.dasRule(n) : null
    if (das?.slotAssign === 'ORDER_FIXED' && rt.slotsUsed >= this.num(n, 'slots', 48)) return false   // 셀 고정 예약: 빈 셀 없으면 수락 불가
    if (t.urgent) return true
    return this.wip(rt) < this.limit(n)
  }

  enqueue(id: string, t: Task) {
    const n = this.nodeMap.get(id), rt = this.rt.get(id)
    if (!n || !rt) return
    t.enteredAt = this.t
    rt.arrived++
    const bw = rt.byWave.get(t.wave); if (bw) bw[0]++; else rt.byWave.set(t.wave, [1, 0])
    if (n.type === 'DAS_WALL' && this.dasRule(n)?.slotAssign === 'ORDER_FIXED') { rt.slotsUsed++; t.slot = true }
    if (rt.sleeping) { rt.sleeping = false }
    rt.idleFor = 0
    if (t.urgent) {
      let i = 0
      while (i < rt.queue.length && rt.queue[i].urgent) i++
      rt.queue.splice(i, 0, t)
      // 즉시 개입: 가장 오래 걸릴 일반 작업을 선점
      if (this.gp.urgentPreemptMode === 'IMMEDIATE_INTERRUPT' && ['ASRS_SHUTTLE', 'MANUAL_ZONE', 'GTP_STATION', 'QPS_ZONE', 'PACKING', 'AGV_FLEET'].includes(n.type)) {
        const srv = this.servers(n, rt)
        if (srv > 0 && rt.serving.length >= srv) {
          let vi = -1, best = -1
          rt.serving.forEach((s, k) => { if (!s.task.urgent && !s.blocked && s.finish - this.t > best) { best = s.finish - this.t; vi = k } })
          if (vi >= 0) {
            const v = rt.serving.splice(vi, 1)[0]
            v.task.extra = 5   // 현재 사이클 중단 복귀 페널티
            rt.queue.splice(i + 1, 0, v.task)
          }
        }
      }
    } else rt.queue.push(t)
    t.order.status = 'IN_PROGRESS'
  }

  private alternatives(from: EquipNode, avoid?: string): EquipNode[] {
    const cat = resolveSpec(from).category
    const cands = this.layout.nodes.filter(n => n.id !== from.id && n.id !== avoid && this.healthy(this.rt.get(n.id)!))
    const same = cands.filter(n => n.type === from.type)
    let list = same
    if (!list.length) {
      if (cat === 'STORAGE') list = cands.filter(n => n.type === 'MANUAL_ZONE')
      else if (cat === 'PICK') list = cands.filter(n => resolveSpec(n).category === 'PICK' || n.type === 'MANUAL_ZONE')
      else if (cat === 'PACK') list = cands.filter(n => n.type === 'PACKING')
      else if (from.type === 'DAS_WALL') list = cands.filter(n => n.type === 'WORKBENCH' || n.type === 'MANUAL_ZONE')
    }
    return list.sort((a, b) => this.load(a, this.rt.get(a.id)!) - this.load(b, this.rt.get(b.id)!))
  }

  private route(n: EquipNode, rt: RT, t: Task): { k: 'done' } | { k: 'to'; id: string } | { k: 'blocked' } | { k: 'loop' } | { k: 'reject' } {
    const outIds = this.outs.get(n.id) ?? []
    if (!outIds.length) return { k: 'done' }
    const targets = outIds.map(i => this.nodeMap.get(i)!).filter(Boolean)
    if (n.type === 'SORTER') {
      const cap = this.num(n, 'chuteCapacity', 20)
      const pref = targets[t.order.skuKey % targets.length]
      const occ = (x: EquipNode) => this.wip(this.rt.get(x.id)!) / cap
      const swPct = this.num(n, 'chuteSwitchPct', 95) / 100
      const ok = (x: EquipNode) => this.healthy(this.rt.get(x.id)!) && (t.urgent || occ(x) < swPct)
      let pick: EquipNode | undefined = ok(pref) ? pref : targets.filter(ok).sort((a, b) => occ(a) - occ(b))[0]
      if (!pick) {
        // 슈트 전체 만재 또는 고장 → 재순환, 한계 초과 시 리젝트
        if (targets.every(x => !this.healthy(this.rt.get(x.id)!)) && this.autoReroute) {
          const alt = this.alternatives(targets[0])[0]
          if (alt) return { k: 'to', id: alt.id }
        }
        if (t.loops >= this.num(n, 'maxRecirculation', 3)) return { k: 'reject' }
        return { k: 'loop' }
      }
      rt.chutePeak = Math.max(rt.chutePeak, occ(pick))
      return { k: 'to', id: pick.id }
    }
    const ok = targets.filter(x => this.accepting(x, this.rt.get(x.id)!, t))
    if (ok.length) {
      const wWait = n.type === 'AGV_FLEET' ? this.num(n, 'weightWaitTime', 0.3) : 1
      const pick = ok.sort((a, b) => this.load(a, this.rt.get(a.id)!) * (0.4 + wWait) - this.load(b, this.rt.get(b.id)!) * (0.4 + wWait))[0]
      return { k: 'to', id: pick.id }
    }
    // DAS 셀 부족 → 모델의 오버플로 규칙 (WAIT / NEXT_WALL / MANUAL)
    const das = targets.find(x => x.type === 'DAS_WALL' && this.healthy(this.rt.get(x.id)!))
    if (das) {
      const rule = this.dasRule(das)
      if (rule && rule.overflow !== 'WAIT') {
        const cand = rule.overflow === 'NEXT_WALL'
          ? this.layout.nodes.filter(x => x.type === 'DAS_WALL' && x.id !== das.id && (this.outs.get(x.id)?.length ?? 0) > 0)   // 하류 출구가 있는 월만
          : this.layout.nodes.filter(x => x.type === 'WORKBENCH' || x.type === 'MANUAL_ZONE')
        const alt = cand.filter(x => this.accepting(x, this.rt.get(x.id)!, t)).sort((a, b) => this.load(a, this.rt.get(a.id)!) - this.load(b, this.rt.get(b.id)!))[0]
        if (alt) { this.rt.get(das.id)!.overflowRouted++; return { k: 'to', id: alt.id } }
      }
    }
    // 하류 전체 고장 → 우회(Reroute)
    if (this.autoReroute && targets.every(x => !this.healthy(this.rt.get(x.id)!))) {
      const alt = this.alternatives(targets[0], n.id).find(a => this.accepting(a, this.rt.get(a.id)!, t))
      if (alt) return { k: 'to', id: alt.id }
    }
    return { k: 'blocked' }
  }

  // ───────── 오더 투입(전역 배분)
  private assignEntry(t: Task): string | null {
    const rtOf = (n: EquipNode) => this.rt.get(n.id)!
    // 자동화 입구: 셔틀·Kiva형 AMR / 수작업 입구: 수작업 존·DPS (팔레트랙은 대형·이형 전용)
    const o = t.order
    const autos = this.layout.nodes.filter(n => (n.type === 'ASRS_SHUTTLE' || n.type === 'GTP_AMR') && this.healthy(rtOf(n)))
    const racks = this.layout.nodes.filter(n => n.type === 'PALLET_RACK' && this.healthy(rtOf(n)))
    let mans = this.layout.nodes.filter(n => (n.type === 'MANUAL_ZONE' || n.type === 'DPS_ZONE' || n.type === 'PICK_CREW') && this.healthy(rtOf(n)))
    const bulky = o.irregular || o.volumeL > 60
    if (bulky && racks.length) mans = racks
    else if (!mans.length) mans = racks
    if (!autos.length && !mans.length) return null
    const total = this.assigned.auto + this.assigned.manual + 1
    let useAuto = autos.length > 0
    if (!mans.length) useAuto = true
    else if (!autos.length || bulky) useAuto = false          // 1단계: 이형·대형은 자동화 진입 불가
    else {
      useAuto = this.assigned.auto / total < this.gp.autoZoneRatioPct / 100   // 2단계: 설비군 비율
      // 3단계: 동적 부하 분산 (자동화 처리 한계 초과 시 수작업 존 우회)
      const aLoad = Math.min(...autos.map(a => this.load(a, rtOf(a)))), mLoad = Math.min(...mans.map(m => this.load(m, rtOf(m))))
      if (useAuto && aLoad > 30 && mLoad < aLoad * 0.5) useAuto = false
      if (!useAuto && mLoad > 30 && aLoad < mLoad * 0.5) useAuto = true
    }
    const group = useAuto ? autos : mans
    const pick = group.sort((a, b) => this.load(a, rtOf(a)) - this.load(b, rtOf(b)))[0]
    this.assigned[useAuto ? 'auto' : 'manual']++
    o.assignedZone = pick.id
    return pick.id
  }
  private prefetch() {
    const first = this.waves[0] ?? []
    let n = 0
    for (const t of first.slice(0, 60)) { t.prefetched = true; n++ }
    if (n) this.logEv(`사전 작업 준비(Pre-fetching): 고빈도 출고 예정 토트 ${n}개를 입출고 포트 버퍼로 선인출`)
  }
  private releaseWave(w: number) {
    let n = 0
    for (const t of this.waves[w]) {
      if (t.order.arriveSec > this.t) { this.pending.push(t); continue }   // 아직 접수 전 → 접수 시각에 투입
      const id = this.assignEntry(t); if (id) { this.enqueue(id, t); n++ } else t.order.status = 'WAITING'
    }
    this.pending.sort((a, b) => a.order.arriveSec - b.order.arriveSec)
    this.waveReleased = w + 1
    this.logEv(`웨이브 #${w + 1} 릴리즈 (${n}건)`)
  }
  injectUrgent(orders: Order[]) {
    for (const o of orders) {
      const t: Task = { id: this.taskSeq++, order: { ...o, status: 'WAITING' }, urgent: true, loops: 0, wave: -1, extra: 0, prefetched: false, enteredAt: this.t, exception: false }
      this.tasks.push(t); this.scheduled.push(t)
    }
    this.scheduled.sort((a, b) => a.order.arriveSec - b.order.arriveSec)
    this.finishedAt = null
    this.logEv(`긴급 오더 ${orders.length}건 수신 → 대기열 최상단 삽입 (${this.gp.urgentPreemptMode === 'IMMEDIATE_INTERRUPT' ? '강제 개입' : '순차 개입'})`)
  }

  // ───────── 고장/PHM
  injectFault(id: string) { const rt = this.rt.get(id); if (!rt || rt.h.injected) return; rt.h.injected = true; this.onFault(id); this.logEv(`${this.nodeMap.get(id)?.name} 고장 주입`) }
  injectComm(id: string) { const rt = this.rt.get(id); if (!rt) return; rt.h.comm = !rt.h.comm; if (rt.h.comm) this.onFault(id) }
  repair(id: string) {
    const rt = this.rt.get(id); if (!rt) return
    rt.h.injected = false; rt.h.comm = false; rt.h.wear = Math.min(rt.h.wear, 6)
    this.logEv(`${this.nodeMap.get(id)?.name} 정비 완료 · Health 회복`)
  }
  private onFault(id: string) {
    const n = this.nodeMap.get(id), rt = this.rt.get(id)
    if (!n || !rt) return
    this.updateHealth(n, rt, 0, true)
    if (!this.autoReroute) return
    const alts = this.alternatives(n)
    if (!alts.length) return
    const move = [...rt.queue, ...rt.serving.map(s => s.task), ...rt.held]
    rt.queue = []; rt.serving = []; rt.held = []; rt.slotsUsed = 0; rt.slotReleases = []
    move.forEach(tk => (tk.slot = false))
    // 잔여 작업 인접 설비/수작업 존으로 재할당
    move.forEach((tk, i) => {
      const a = alts[i % Math.min(alts.length, 3)]
      const d = this.dist(n, a)
      this.transits.push({ task: tk, from: id, to: a.id, depart: this.t, arrive: this.t + d / EDGE_SPEED + 4 })
    })
    this.raise(id, 'reroute', 'INFO', `${n.name}: 잔여 작업 ${move.length}건을 ${alts.slice(0, 3).map(a => a.name).join(', ')} 로 재할당`, '재할당된 작업의 이동 경로와 마감 영향도를 확인하세요.')
  }
  private dist(a: EquipNode, b: EquipNode) {
    const ra = footprint(a), rb = footprint(b)
    return Math.hypot(ra.x + ra.w / 2 - (rb.x + rb.w / 2), ra.y + ra.h / 2 - (rb.y + rb.h / 2))
  }

  private updateHealth(n: EquipNode, rt: RT, util: number, force = false) {
    const h = rt.h, base = HEALTH_BASE[n.type]
    if (!force) {
      const rate = 0.0006 * h.wearFactor * (0.3 + util) * this.accel
      h.wear = Math.min(100, h.wear + rate)
      h.rate = rate * 3600
      h.cycles += util > 0 ? util : 0
    }
    h.score = Math.max(0, 100 - h.wear)
    const noise = (this.rnd() - 0.5) * 0.12
    h.vib = base.vib * (1 + h.wear / 40 + 0.08 * util + noise)
    h.cur = base.cur * (1 + h.wear / 90 + 0.35 * util + noise / 2)
    h.temp = base.temp + h.wear * 0.25 + util * 8
    h.gear = Math.min(100, util * 100 * (1 + h.wear / 120))
    const hasPhm = n.type !== 'MANUAL_ZONE' && n.type !== 'CHARGER'
    let lvl: HealthLevel = 'OK'
    if (hasPhm) lvl = h.injected || h.comm || h.wear >= 97 ? 'FAULT' : h.score < 25 ? 'CRITICAL' : h.score < 55 ? 'WARNING' : 'OK'
    else if (h.injected || h.comm) lvl = 'FAULT'
    const prev = h.level
    h.level = lvl
    h.rulHours = h.rate > 0.0001 ? Math.min(999, Math.max(0, (h.score - 3) / (h.rate / Math.max(1, this.accel)) / Math.max(1, this.accel))) : 999
    if (n.health?.predictedRulHours && this.t === 0 && n.health.status === 'WARNING') h.rulHours = n.health.predictedRulHours
    if (prev !== lvl) this.onLevel(n, rt, prev, lvl)
  }
  private onLevel(n: EquipNode, rt: RT, prev: HealthLevel, lvl: HealthLevel) {
    if (this.t === 0 && lvl === 'OK') return
    if (lvl === 'WARNING') this.raise(n.id, 'phm', 'WARNING', `${n.name}: 고장 전조 감지 (진동 ${rt.h.vib.toFixed(1)} mm/s, Health ${rt.h.score.toFixed(0)})`, '비가동 시간대 예방 정비를 제안합니다. 감속기 윤활 및 체결부 점검 권고.')
    else if (lvl === 'CRITICAL') this.raise(n.id, 'phm', 'CRITICAL', `${n.name}: 고장 임박 (Health ${rt.h.score.toFixed(0)}, 잔여수명 ${rt.h.rulHours.toFixed(0)}h)`, '다음 웨이브 사이 유휴 구간에 정비를 수행하세요. 필요 시 부하를 인접 설비로 분산.')
    else if (lvl === 'FAULT') {
      this.raise(n.id, 'phm', 'CRITICAL', `${n.name}: ${rt.h.comm ? '통신 단절' : '설비 에러/정지'} 발생`, rt.h.comm ? 'PLC/게이트웨이 링크와 전원을 확인하세요. 복구 전까지 작업은 우회 할당됩니다.' : '비상정지 확인 → 현장 점검 → 리셋. 복구 전까지 작업은 인접 설비로 우회됩니다.')
      if (prev !== 'FAULT') this.onFault(n.id)
    } else if (lvl === 'OK') this.clear(n.id, 'phm')
    if (lvl !== 'FAULT') this.clear(n.id, 'reroute')
  }

  // ───────── 알람
  private raise(nodeId: string, kind: string, level: Alarm['level'], msg: string, guide?: string) {
    const key = `${nodeId}:${kind}`
    const old = this.activeKeys.get(key)
    if (old !== undefined) {
      const a = this.alarms.find(x => x.id === old)
      if (a && a.active && a.level === level) { a.msg = msg; return }   // 동일 알람은 문구만 갱신
      if (a) a.active = false
    }
    const id = this.alarmSeq++
    this.activeKeys.set(key, id)
    this.alarms.unshift({ id, t: this.t, level, nodeId, msg, guide, active: true })
    if (this.alarms.length > 80) this.alarms.length = 80
  }
  private clear(nodeId: string, kind: string) {
    const key = `${nodeId}:${kind}`, id = this.activeKeys.get(key)
    if (id === undefined) return
    const a = this.alarms.find(x => x.id === id); if (a) a.active = false
    this.activeKeys.delete(key)
  }
  private logEv(msg: string) { this.log.unshift({ t: this.t, msg }); if (this.log.length > 60) this.log.length = 60 }

  // ───────── 메인 스텝 (1초 이산 시간)
  step(dt = 1) {
    this.t += dt
    // 긴급 오더 하달
    while (this.scheduled.length && this.scheduled[0].order.arriveSec <= this.t) {
      const tk = this.scheduled.shift()!
      const id = this.assignEntry(tk)
      if (id) { tk.order.status = 'IN_PROGRESS'; this.enqueue(id, tk) } else this.scheduled.unshift(tk)
      if (!id) break
    }
    this.randomStops(dt)
    // 휴게
    const br = this.breakNow()
    if (!!br !== this.breakOn) { this.breakOn = !!br; this.logEv(br ? `${br.label ?? '휴게'} 시작 (${this.gp.breakMode === 'STAGGER' ? '절반 교대' : '전원'}, ${br.durMin}분)` : '휴게 종료 · 작업 재개') }
    // 접수 도착
    while (this.pending.length && this.pending[0].order.arriveSec <= this.t) {
      const tk = this.pending[0]
      const id = this.assignEntry(tk)
      if (!id) break
      this.pending.shift(); this.enqueue(id, tk)
    }
    // 웨이브 릴리즈 (이전 웨이브 중 접수된 오더의 진행률 기준)
    while (this.waveReleased < this.waves.length) {
      if (this.waveReleased > 0) {
        const prev = this.waves[this.waveReleased - 1].filter(t => t.order.arriveSec <= this.t)
        const prog = prev.length ? prev.filter(t => t.order.status === 'DONE' || t.order.status === 'EXCEPTION').length / prev.length * 100 : 100
        if (prog < this.gp.nextWaveReleasePct) break
        if (this.waves[this.waveReleased][0] && this.waves[this.waveReleased][0].order.arriveSec > this.t) break   // 다음 웨이브 첫 오더 접수 전
      }
      this.releaseWave(this.waveReleased)
    }
    // 이송 도착
    if (this.transits.length) {
      const rest: Transit[] = []
      for (const tr of this.transits) {
        if (tr.arrive <= this.t) {
          const to = this.rt.get(tr.to)
          if (to && (this.healthy(to) || !this.autoReroute)) this.enqueue(tr.to, tr.task)
          else { // 도착지도 고장 → 재우회
            const alt = this.alternatives(this.nodeMap.get(tr.to)!)[0]
            if (alt) rest.push({ ...tr, from: tr.to, to: alt.id, depart: this.t, arrive: this.t + 4 }); else this.enqueue(tr.to, tr.task)
          }
        } else rest.push(tr)
      }
      this.transits = rest
    }
    let busyTot = 0, srvTot = 0
    for (const n of this.layout.nodes) {
      const rt = this.rt.get(n.id)!
      const srv = this.servers(n, rt)
      const spec = resolveSpec(n)
      if (!srv && spec.category === 'AUX') continue
      if (n.type === 'PICK_CREW') {
        const busy = this.crewTick(n, rt, dt)
        rt.busySec += busy * dt; rt.qInt += rt.queue.length * dt
        rt.emaUtil += (busy / Math.max(1, srv) - rt.emaUtil) * 0.01; rt.emaQ += (rt.queue.length - rt.emaQ) * 0.01
        rt.peakQ = Math.max(rt.peakQ, rt.queue.length)
        busyTot += busy; srvTot += srv
        continue
      }
      const das = n.type === 'DAS_WALL' ? this.dasRule(n) : null
      if (das) this.dasTick(n, rt, das)
      // 고장 중: 진행 정지
      if (rt.h.level === 'FAULT') for (const s of rt.serving) s.finish += dt
      if (rt.fleet) { this.fleetSync(n, rt); for (const s of rt.serving) if (s.endSeg) s.finish = Math.max(s.finish, s.endSeg.t1) }
      // 포장재 소진
      if (n.type === 'PACKING' && rt.material <= 0 && this.t >= rt.stoppedUntil) { rt.material = 100; this.clear(n.id, 'material') }
      // 완료 처리
      if (rt.serving.length && rt.h.level !== 'FAULT') {
        for (let i = rt.serving.length - 1; i >= 0; i--) {
          const s = rt.serving[i]
          if (s.finish > this.t) continue
          if (das?.releaseMode === 'WALL_BATCH') {         // 셀 완료 → 일괄 출고 대기 (셀 계속 점유, 작업자는 해제)
            rt.serving.splice(i, 1); this.markDone(rt, s.task)
            if (!rt.held.length) rt.heldSince = this.t
            rt.held.push(s.task); continue
          }
          const r = this.route(n, rt, s.task)
          if (r.k === 'blocked') { s.blocked = true; rt.blockedSec += dt; continue }
          if (das) this.releaseSlot(rt, s.task, das.slotClearSec)
          rt.serving.splice(i, 1); this.markDone(rt, s.task)
          s.task.extra = 0
          if (n.type === 'PACKING') { rt.material -= 0.06; if (rt.material <= this.num(n, 'materialWarnPct', 15)) this.raise(n.id, 'material', 'WARNING', `${n.name}: 포장재 잔량 ${Math.max(0, rt.material).toFixed(0)}% (임계 ${this.num(n, 'materialWarnPct', 15)}%)`, '테이프/박스/비닐 보충 필요. 소진 시 라인이 정지됩니다.'); if (rt.material <= 0) rt.stoppedUntil = this.t + 90 }
          if (n.type === 'GTP_STATION' || n.type === 'QPS_ZONE') rt.lastSku = s.task.order.skuKey
          if (r.k === 'done') this.complete(s.task, false)
          else if (r.k === 'reject') { rt.rejects++; s.task.exception = true; this.complete(s.task, true) }
          else if (r.k === 'loop') { s.task.loops++; rt.recirc++; this.transits.push({ task: s.task, from: n.id, to: n.id, depart: this.t, arrive: this.t + 24, loop: true }) }
          else this.enqueue(r.id, s.task)
        }
      }
      // 작업 시작
      if (srv > 0 && rt.queue.length && !this.paused(n, rt)) {
        const resv = this.reserved(n, srv)
        while (rt.serving.length < srv && rt.queue.length) {
          if (!rt.queue[0].urgent && rt.serving.length >= srv - resv && resv > 0 && rt.serving.length >= Math.max(1, srv - resv)) break
          if (das?.slotAssign === 'DYNAMIC' && rt.slotsUsed >= this.num(n, 'slots', 48)) break   // 동적 할당: 빈 셀 없으면 대기
          const tk = this.takeNext(n, rt)
          if (das?.slotAssign === 'DYNAMIC') { rt.slotsUsed++; tk.slot = true }
          if (FLEET_KIND[n.type] && this.nav) {
            const seg = this.planVehicle(n, rt, tk)
            rt.procSec += seg.t1 - this.t; rt.procN++
            rt.serving.push({ task: tk, start: this.t, finish: seg.t1, blocked: false, endSeg: seg })
          } else rt.serving.push({ task: tk, start: this.t, finish: this.t + this.svcTime(n, rt, tk), blocked: false })
        }
      }
      // 통계
      const busy = rt.serving.filter(s => !s.blocked).length
      const util = srv > 0 ? Math.min(1, rt.serving.length / srv) : rt.h.level === 'FAULT' ? 0 : 0
      rt.busySec += busy * dt
      rt.qInt += rt.queue.length * dt
      rt.emaUtil += (util - rt.emaUtil) * 0.01
      rt.emaQ += (rt.queue.length - rt.emaQ) * 0.01
      rt.peakQ = Math.max(rt.peakQ, rt.queue.length)
      busyTot += rt.serving.length; srvTot += srv
      // 절전
      if (n.type === 'CONVEYOR' || n.type === 'SORTER') {
        if (rt.serving.length === 0 && rt.queue.length === 0) { rt.idleFor += dt; if (rt.idleFor > this.num(n, 'sleepTimeoutSec', 30)) { rt.sleeping = true; rt.sleepSec += dt } } else { rt.idleFor = 0 }
      }
      // PHM + 병목 알람
      if (this.t % 5 === 0) {
        this.updateHealth(n, rt, util)
        const stuck = rt.serving.length > 0 && rt.serving.every(s => s.blocked)
        const entry = spec.category === 'STORAGE' || spec.category === 'MANUAL' || n.type === 'DPS_ZONE'   // 입구 대기열은 웨이브 투입분이므로 병목 판정 제외
        const bn = entry ? stuck && rt.queue.length > 5 : (rt.queue.length > Math.max(12, srv * 4) && util > 0.9) || (stuck && rt.queue.length > 5)
        const streak = (this.blockedStreak.get(n.id) ?? 0) + (bn ? 5 : -5)
        this.blockedStreak.set(n.id, Math.max(0, Math.min(120, streak)))
        if (streak >= 60) this.raise(n.id, 'bottleneck', 'WARNING', `${n.name}: 병목 임계치 초과 (대기 ${rt.queue.length}건, 가동률 ${(util * 100).toFixed(0)}%)`, '투입 인원/처리속도 파라미터 상향 또는 상류 투입 비율을 조정하세요.')
        else if (streak <= 0) this.clear(n.id, 'bottleneck')
        if (n.type === 'PACKING' && this.outsOf(n.id).length === 0) { /* terminal */ }
        if (n.type === 'SORTER') {
          const warn = this.num(n, 'chuteWarnPct', 85) / 100, cap = this.num(n, 'chuteCapacity', 20)
          const worst = (this.outs.get(n.id) ?? []).map(i => this.wip(this.rt.get(i)!) / cap).sort((a, b) => b - a)[0] ?? 0
          if (worst >= warn) this.raise(n.id, 'chute', 'WARNING', `${n.name}: 슈트 만재 ${(worst * 100).toFixed(0)}% (경고 ${(warn * 100).toFixed(0)}%)`, `${this.num(n, 'chuteSwitchPct', 95)}% 도달 시 대체 슈트로 자동 전환됩니다.`)
          else this.clear(n.id, 'chute')
        }
      }
    }
    this._load = srvTot ? busyTot / srvTot : 0
    this.trafficTick(dt)

    // 샘플링
    if (this.t - this.lastSample >= 30) {
      this.lastSample = this.t
      const k = this.kpi()
      this.samples.push({ t: this.t, progress: k.progress, uph: k.uph, wip: k.wip, auto: k.utilByCat.auto, manual: k.utilByCat.manual, sorter: k.utilByCat.sorter, transport: k.utilByCat.transport })
    }
    if (this.finishedAt === null && this.isFinished()) { this.finishedAt = this.t; this.logEv('전체 오더 처리 완료') }
  }
  // ───────── 카트 피킹 작업조 (작업자 에이전트)
  private crewHome(n: EquipNode): Pt {
    const r = footprint(n)
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 }
    const sn = this.nav?.snap(c)
    return sn && this.nav ? this.nav.center(sn) : c
  }
  /** 하역 대상: 연결된 하류 설비, 없으면 가장 가까운 작업대·포장·컨베이어 */
  private crewDest(n: EquipNode): EquipNode | null {
    const outIds = this.outs.get(n.id) ?? []
    if (outIds.length) return this.nodeMap.get(outIds[0]) ?? null
    const r = footprint(n)
    const cand = this.layout.nodes.filter(x => ['WORKBENCH', 'PACKING', 'CONVEYOR', 'DAS_WALL'].includes(x.type) && this.healthy(this.rt.get(x.id)!))
    return cand.sort((a, b) => { const ra = footprint(a), rb = footprint(b); return Math.hypot(ra.x - r.x, ra.y - r.y) - Math.hypot(rb.x - r.x, rb.y - r.y) })[0] ?? null
  }
  /** 작업자 1명 1회 운행 계획: 카트 이동 → 로케이션 체류 → 하역 인계 → 빈손 복귀 */
  private planTrip(n: EquipNode, crew: CrewRT<Task>, w: CrewWorker<Task>, tasks: Task[]) {
    const nav = this.nav!, home = crew.home
    if (!this.faces.has(n.id)) this.faces.set(n.id, pickFaces(this.layout, nav, home))
    const faces = this.faces.get(n.id)!
    const N = faces.length
    const band = { A: [0, 0.3], B: [0.25, 0.7], C: [0.6, 1] } as const
    const lvl = levelFactor(n.parameters.workerLevel)
    const fat = 1 + (this.num(n, 'fatiguePct', 12) / 100) * Math.min(1, this.t / 14400)
    const walkV = this.num(n, 'walkSpeedMps', 1.25) / (1 + (fat - 1) * 0.5), cartV = this.num(n, 'cartSpeedMps', 0.85) / (1 + (fat - 1) * 0.5)
    // 라인별 로케이션 (ABC 슬로팅: A급은 스테이션 가까운 30% 구간)
    const stops: { p: Pt; dwell: number }[] = []
    for (const tk of tasks) {
      const [lo, hi] = band[tk.order.skuClass] ?? band.B
      const uPerLine = this.units(tk) / Math.max(1, tk.order.lines)
      for (let l = 0; l < tk.order.lines; l++) {
        const p = faces[Math.min(N - 1, Math.floor(N * (lo + (hi - lo) * this.rnd())))]
        const dwell = (this.num(n, 'pickSecPerLine', 14) + uPerLine * this.num(n, 'pickSecPerUnit', 2.5)) * this.noise(0.25) * fat / lvl * this.effF()
        const same = stops.find(q => q.p === p)
        if (same) same.dwell += dwell * 0.6; else stops.push({ p, dwell })
      }
    }
    // 동선: 최근접 순회 / S자 통로 순회
    let order: typeof stops
    if (n.parameters.routing === 'S_SHAPE') {
      const ys = [...new Set(stops.map(q => Math.round(q.p.y)))].sort((a, b) => a - b)
      order = ys.flatMap((y, i) => stops.filter(q => Math.round(q.p.y) === y).sort((a, b) => (i % 2 ? b.p.x - a.p.x : a.p.x - b.p.x)))
    } else {
      order = []; const rest = [...stops]; let cur = home
      while (rest.length) { let bi = 0, bd = Infinity; rest.forEach((q, i) => { const d = Math.abs(q.p.x - cur.x) + Math.abs(q.p.y - cur.y); if (d < bd) { bd = d; bi = i } }); const q = rest.splice(bi, 1)[0]; order.push(q); cur = q.p }
    }
    const dest = this.crewDest(n)
    const dp = dest ? dropPoint(dest) : home
    const segs: Seg[] = []
    let t = this.t, cur: Pt = home
    const move = (to: Pt, kind: 'CART' | 'WALK') => {
      const path = nav.path(cur, to), len = pathLen(path)
      const dur = len / (kind === 'CART' ? cartV : walkV)
      segs.push({ kind, t0: t, t1: t + Math.max(0.5, dur), path, cum: cumLen(path) })
      t += Math.max(0.5, dur); cur = to
      if (kind === 'CART') crew.stats.cartM += len; else crew.stats.walkM += len
    }
    for (const q of order) { move(q.p, 'CART'); segs.push({ kind: 'PICK', t0: t, t1: t + q.dwell, at: q.p }); t += q.dwell }
    move(dp, 'CART')
    const drop = (this.num(n, 'dropFixedSec', 20) + this.num(n, 'dropSecPerOrder', 8) * tasks.length) / lvl
    segs.push({ kind: 'DROP', t0: t, t1: t + drop, at: dp }); t += drop
    move(home, 'WALK')
    w.segs = segs; w.tasks = tasks; w.dest = dest?.id ?? null; w.waiting = false
    crew.carried += tasks.length; crew.stats.trips++; crew.stats.picks += stops.length
  }
  /** 매 스텝: 작업자별 타임라인 진행, 인계, 다음 운행 배정. 반환 = 작업 중 인원 */
  private crewTick(n: EquipNode, rt: RT, dt: number): number {
    if (!this.nav) { this.nav = new FloorNav(this.layout); this.faces.clear() }
    const crew = (rt.crew ??= { workers: [], stats: newCrewStats(), carried: 0, home: this.crewHome(n) })
    const want = this.servers(n, rt)
    while (crew.workers.length < want) crew.workers.push({ idx: crew.workers.length, segs: [], tasks: [], dest: null, waiting: false, lastPose: crew.home, kind: 'PERSON' })
    if (crew.workers.length > want) crew.workers = crew.workers.filter((w, i) => i < want || w.segs.length > 0)
    const cap = Math.max(1, Math.round(this.num(n, 'cartCapacity', 4)))
    const waitLim = this.num(n, 'batchWaitSec', 45)
    let busy = 0
    for (const w of crew.workers) {
      // 끝난 구간 정리 + 인계 처리
      while (w.segs.length && w.segs[0].t1 <= this.t) {
        const sg = w.segs[0]
        if (sg.kind === 'DROP' && w.tasks.length) {
          const dest = w.dest ? this.nodeMap.get(w.dest) : null
          const drt = dest ? this.rt.get(dest.id) : null
          if (dest && drt && !w.tasks.every(tk => this.accepting(dest, drt, tk))) {
            // 하류 만재 → 카트 옆 인계 대기 (이후 일정 전체 지연)
            w.waiting = true
            for (const q of w.segs) { if (q !== sg) q.t0 += dt; q.t1 += dt }
            break
          }
          w.waiting = false
          for (const tk of w.tasks) { if (dest) this.enqueue(dest.id, tk); else this.complete(tk, false) }
          crew.carried -= w.tasks.length; crew.stats.orders += w.tasks.length; for (const tk of w.tasks) this.markDone(rt, tk)
          w.tasks = []
        }
        w.segs.shift()
      }
      // 다음 운행: 카트 적재 수만큼 모이거나 대기 한도 초과 / 긴급 포함 시 출발
      if (!w.segs.length && rt.queue.length && crew.workers.indexOf(w) < want) {
        const oldest = Math.min(...rt.queue.slice(0, cap).map(q => q.enteredAt))
        if (rt.queue.length >= cap || this.t - oldest >= waitLim || rt.queue.some(q => q.urgent)) {
          rt.queue.sort((a, b) => Number(b.urgent) - Number(a.urgent))
          this.planTrip(n, crew, w, rt.queue.splice(0, cap))
        }
      }
      const cur = w.segs.find(q => q.t0 <= this.t && this.t < q.t1)
      const st = w.waiting ? 'WAIT' : cur ? (cur.path && w.hold ? 'HOLD' : cur.kind) : 'IDLE'
      crew.stats.sec[st] += dt
      if (st !== 'IDLE') busy++
    }
    return busy
  }

  private markDone(rt: RT, tk: Task) {
    rt.done++
    const bw = rt.byWave.get(tk.wave); if (bw) bw[1]++
  }

  // ───────── 차량 플릿 (지게차·이송 AMR·GTP AMR): 실제 주행 경로 = 서비스 시간
  trafficRules(): TrafficRules {
    const g = this.gp
    return { aisleCapPerson: g.aisleCapPerson ?? 4, aisleCapVehicle: g.aisleCapVehicle ?? 1, noMixAisle: g.noMixAisle ?? true, deadlockSec: g.deadlockSec ?? 15, replanSec: g.replanSec ?? 4 }
  }
  private fleetCount(n: EquipNode) {
    const v = n.type === 'PALLET_RACK' ? this.num(n, 'forklifts', 2) : n.type === 'AGV_FLEET' ? this.num(n, 'robotCount', 8) : this.num(n, 'robots', 10)
    return Math.max(1, Math.min(60, Math.round(v)))
  }
  private inward(n: EquipNode, p: Pt, d: number): Pt {
    const r = footprint(n), cx = r.x + r.w / 2, cy = r.y + r.h / 2
    const dx = cx - p.x, dy = cy - p.y, l = Math.hypot(dx, dy) || 1
    return { x: p.x + (dx / l) * d, y: p.y + (dy / l) * d }
  }
  private snapPt(p: Pt): Pt { const s = this.nav?.snap(p); return s && this.nav ? this.nav.center(s) : p }
  private parkSpot(n: EquipNode, i: number): Pt {
    const r = footprint(n)
    if (n.type === 'PALLET_RACK') {
      const horiz = r.w >= r.h, gap = 2.4
      const ends: Pt[] = horiz ? [{ x: r.x - 1.6, y: r.y + r.h / 2 }, { x: r.x + r.w + 1.6, y: r.y + r.h / 2 }] : [{ x: r.x + r.w / 2, y: r.y - 1.6 }, { x: r.x + r.w / 2, y: r.y + r.h + 1.6 }]
      const e = ends.find(p => this.nav?.isFree(p)) ?? ends[0]
      const sgn = e === ends[0] ? -1 : 1
      return this.snapPt(horiz ? { x: e.x + sgn * gap * i, y: e.y } : { x: e.x, y: e.y + sgn * gap * i })
    }
    if (n.type === 'AGV_FLEET') {
      const cols = Math.max(1, Math.floor((r.w - 1) / 1.4))
      return { x: r.x + 0.8 + (i % cols) * 1.4, y: r.y + r.h - 0.8 - Math.floor(i / cols) * 1.4 }
    }
    const rows = Math.max(1, Math.floor((r.h - 1) / 1.2))
    return { x: r.x + 0.7 + Math.floor(i / rows) * 1.2, y: r.y + 0.7 + (i % rows) * 1.2 }
  }
  private ensureFleet(n: EquipNode, rt: RT) {
    const kind = FLEET_KIND[n.type]!
    const f = (rt.fleet ??= { kind, agents: [], home: this.parkSpot(n, 0) })
    const want = this.fleetCount(n)
    while (f.agents.length < want) { const i = f.agents.length, park = this.parkSpot(n, i); f.agents.push({ idx: i, segs: [], tasks: [], dest: null, waiting: false, lastPose: park, kind, park }) }
    if (f.agents.length > want) f.agents = f.agents.filter((a, i) => i < want || a.segs.length > 0)
    return f
  }
  private fleetSync(n: EquipNode, rt: RT) {
    const f = this.ensureFleet(n, rt)
    for (const w of f.agents) while (w.segs.length && w.segs[0].t1 <= this.t) {
      const q = w.segs.shift()!
      w.lastPose = q.at ?? q.path![q.path!.length - 1]
      if (q.kind === 'DROP' && !q.ret) w.tasks = []
    }
  }
  /** 랙 정면(통로 쪽) 베이 위치 */
  private rackBays(n: EquipNode): Pt[] {
    const hit = this.faces.get(n.id); if (hit) return hit
    const r = footprint(n), horiz = r.w >= r.h, off = Math.min(1.6, this.num(n, 'aisleM', 3.2) / 2)
    const step = Math.max(1.8, this.num(n, 'bayWidthM', 2.7)), len = horiz ? r.w : r.h
    const pts: Pt[] = []
    for (let s = step / 2; s < len; s += step) {
      const sides: Pt[] = horiz ? [{ x: r.x + s, y: r.y - off }, { x: r.x + s, y: r.y + r.h + off }] : [{ x: r.x - off, y: r.y + s }, { x: r.x + r.w + off, y: r.y + s }]
      for (const p of sides) if (this.nav?.isFree(p)) pts.push(p)
    }
    if (!pts.length) pts.push(this.parkSpot(n, 0))
    this.faces.set(n.id, pts)
    return pts
  }
  private planVehicle(n: EquipNode, rt: RT, tk: Task): Seg {
    const f = this.ensureFleet(n, rt)
    // 복귀 중이거나 대기 중인 차량을 우선 배차
    let w = f.agents.find(a => a.segs.every(q => q.ret))
    let t = this.t, cur: Pt
    if (w) {
      if (w.segs.length) { const p = crewPose(w, this.t, f.home); w.segs = []; cur = { x: p.x, y: p.y } } else cur = w.park ?? w.lastPose
    } else {
      w = f.agents.reduce((a, b) => (a.segs.at(-1)?.t1 ?? 0) <= (b.segs.at(-1)?.t1 ?? 0) ? a : b)
      const last = w.segs.at(-1)!
      t = Math.max(t, last.t1); cur = last.at ?? last.path![last.path!.length - 1]
    }
    const r = footprint(n), useNav = n.type !== 'GTP_AMR' && !!this.nav
    const segs: Seg[] = []
    const move = (to: Pt, kind: 'WALK' | 'CART', v: number, ret = false) => {
      // GTP 필드: 격자 주행. 스테이션 진입은 수평 마지막(세로 먼저), 이탈은 수평 먼저 → 스테이션 열을 막지 않음
      const yFirst = to.x >= r.x + r.w - 1.5 ? true : cur.x >= r.x + r.w - 1.5 ? false : w!.idx % 2 === 0
      const path = useNav ? this.nav!.path(cur, to) : (yFirst ? [cur, { x: cur.x, y: to.y }, to] : [cur, { x: to.x, y: cur.y }, to])
      const dur = Math.max(0.5, pathLen(path) / v)
      segs.push({ kind, t0: t, t1: t + dur, path, cum: cumLen(path), ret, nav: useNav })
      t += dur; cur = to
    }
    const dwell = (kind: 'PICK' | 'DROP', sec: number, ret = false) => { const q: Seg = { kind, t0: t, t1: t + sec, at: cur, ret }; segs.push(q); t += sec; return q }
    let end: Seg
    if (n.type === 'PALLET_RACK') {
      const v = this.num(n, 'forkSpeedMps', 2.2) * 0.8
      const lift = ((this.num(n, 'levels', 5) * this.num(n, 'levelHeightM', 1.5)) / 2 / this.num(n, 'liftSpeedMps', 0.4)) * 2
      const bays = this.rackBays(n), stops = Math.max(1, Math.min(3, Math.round(Math.sqrt(tk.order.lines))))
      for (let i = 0; i < stops; i++) {
        move(bays[Math.floor(this.rnd() * bays.length)], i ? 'CART' : 'WALK', v)
        dwell('PICK', (lift + this.num(n, 'handlingSec', 30)) * this.noise(0.2) * (i ? 0.7 : 1))
      }
      move(w.park!, 'CART', v)
      end = dwell('DROP', 8)
    } else if (n.type === 'AGV_FLEET') {
      const sens = this.num(n, 'deadlockSensitivity', 0.5), v = this.num(n, 'maxSpeedMps', 1.5) * (1 - 0.12 * sens)
      const ports = portsOf(n)
      const pin = ports.filter(p => p.direction === 'IN'), pout = ports.find(p => p.direction === 'OUT')
      const a = pin.length ? this.inward(n, portWorld(n, pin[tk.id % pin.length]), 0.9) : { x: r.x + 1, y: r.y + r.h / 2 }
      const b = pout ? this.inward(n, portWorld(n, pout), 0.9) : { x: r.x + r.w - 1, y: r.y + r.h / 2 }
      move(a, 'WALK', v); dwell('PICK', 4)
      // 이송 구간 거리: 할당 가중치(동선·방문 최소화)가 반영된 경로 길이. 구역 안에서는 순환 주행으로 표현
      const aw = this.num(n, 'weightDistance', 0.4), bw = this.num(n, 'weightStationVisit', 0.3), sum = aw + bw + this.num(n, 'weightWaitTime', 0.3) || 1
      const route = 65 * (1 - 0.35 * (aw / sum)) * (1 - 0.22 * (bw / sum))
      const t0 = t, s0 = segs.length
      for (let k = 0; k < 2; k++) move({ x: r.x + 1 + this.rnd() * (r.w - 2), y: r.y + 1 + this.rnd() * (r.h - 2) }, 'CART', v)
      move(b, 'CART', v)
      const need = route / v, got = t - t0
      if (got < need) { const f = need / got; let tt = t0; for (const q of segs.slice(s0)) { const d = (q.t1 - q.t0) * f; q.t0 = tt; q.t1 = tt + d; tt += d } t = tt }
      const pDead = 0.05 * Math.pow(this.num(n, 'robotCount', 8) / 12, 1.5) * (1 - 0.85 * sens)
      if (this.rnd() < pDead) dwell('PICK', 22)        // 교차로 교착 해소 대기
      end = dwell('DROP', 4)
      move(w.park!, 'WALK', v, true)
    } else {
      const v = this.num(n, 'maxSpeedMps', 1.5), liftS = this.num(n, 'podLiftSec', 4)
      const pout = portsOf(n).find(p => p.direction === 'OUT')
      const stn = pout ? this.inward(n, portWorld(n, pout), 1.0) : { x: r.x + r.w - 1, y: r.y + r.h / 2 }
      const trips = Math.max(1, Math.min(3, Math.round(tk.order.lines / this.num(n, 'podHitRate', 1.6))))
      const lane = (x: number, y: number): Pt => ({ x: r.x + 2.6 + Math.round(x * (r.w - 4.4) / 1.2) * 1.2, y: r.y + 1 + Math.round(y * (r.h - 2) / 1.2) * 1.2 })
      end = segs[0]
      for (let i = 0; i < trips; i++) {
        move(lane(this.rnd(), this.rnd()), 'WALK', v); dwell('PICK', liftS)
        const spots = Math.max(1, Math.floor((r.h - 1.2) / 1.3)), k = (w.idx + i) % spots
        move({ x: stn.x, y: r.y + 0.6 + 0.65 + k * 1.3 }, 'CART', v)
        end = dwell('DROP', 6 + liftS * this.noise(0.15))
      }
      move(w.park!, 'WALK', v, true)
    }
    w.segs.push(...segs); w.tasks = [tk]
    return end
  }
  private trafficTick(dt: number) {
    const entries: TrafficEntry[] = []
    for (const n of this.layout.nodes) {
      const rt = this.rt.get(n.id); if (!rt) continue
      if (rt.crew) for (const w of rt.crew.workers) entries.push({ w, home: rt.crew.home, nodeId: n.id, nav: this.nav, frozen: false })
      if (rt.fleet) for (const w of rt.fleet.agents) entries.push({ w, home: rt.fleet.home, nodeId: n.id, nav: n.type === 'GTP_AMR' ? null : this.nav, frozen: rt.h.level === 'FAULT', selfPass: n.type === 'AGV_FLEET' })
    }
    if (!entries.length) return
    const held = resolveTraffic(entries, this.t, dt, this.aisles, this.trafficRules(), this.traffic)
    for (const [id, sec] of held) { const r = this.rt.get(id); if (r) r.tHold += sec }
  }

  private releaseSlot(rt: RT, t: Task, clearSec: number) {
    if (!t.slot) return
    t.slot = false
    rt.slotReleases.push(this.t + clearSec)           // 셀 비우기(포장 인계) 후 재사용
  }
  /** DAS: 셀 해제·일괄 출고 처리 */
  private dasTick(n: EquipNode, rt: RT, r: NonNullable<ReturnType<Engine['dasRule']>>) {
    if (rt.slotReleases.length) {
      const keep: number[] = []
      for (const at of rt.slotReleases) { if (at <= this.t) rt.slotsUsed = Math.max(0, rt.slotsUsed - 1); else keep.push(at) }
      rt.slotReleases = keep
    }
    rt.slotInt += rt.slotsUsed; rt.slotPeak = Math.max(rt.slotPeak, rt.slotsUsed)
    if (r.releaseMode !== 'WALL_BATCH' || !rt.held.length || rt.h.level === 'FAULT') return
    const idle = rt.queue.length === 0 && rt.serving.length === 0
    const due = rt.held.length >= r.batchSize || (idle && this.t - rt.heldSince > 90) || rt.slotsUsed >= this.num(n, 'slots', 48)
    if (!due) return
    const remain: Task[] = []
    for (const tk of rt.held) {
      const rr = this.route(n, rt, tk)
      if (rr.k === 'blocked' || rr.k === 'loop') { remain.push(tk); continue }
      this.releaseSlot(rt, tk, r.slotClearSec)
      if (rr.k === 'done') this.complete(tk, false)
      else if (rr.k === 'reject') { tk.exception = true; this.complete(tk, true) }
      else this.enqueue(rr.id, tk)
    }
    if (remain.length < rt.held.length) rt.batches++
    rt.held = remain
    rt.heldSince = this.t
  }
  private outsOf(id: string) { return this.outs.get(id) ?? [] }
  private paused(n: EquipNode, rt: RT) {
    if (n.type === 'ASRS_SHUTTLE') {
      const th = this.num(n, 'bufferPauseThreshold', 15)
      const o = this.outs.get(n.id) ?? []
      if (o.length) {
        const w = o.reduce((s, i) => s + this.wip(this.rt.get(i)!), 0)
        if (w > th * o.length && !(rt.queue[0]?.urgent)) return true
      }
    }
    return false
  }
  private takeNext(n: EquipNode, rt: RT): Task {
    if ((n.type === 'GTP_STATION' || n.type === 'QPS_ZONE') && rt.queue.length > 1 && !rt.queue[0].urgent) {
      const wc = this.num(n, 'wCutoff', 0.3), ws = this.num(n, 'wSameSku', 0.3), wb = this.num(n, 'wBoxSpec', 0.3)
      const tot = wc + ws + wb || 1
      let best = 0, bs = -Infinity
      const lim = Math.min(rt.queue.length, 40), lastBox = rt.serving.length ? rt.serving[rt.serving.length - 1].task.order.boxType : -1
      for (let i = 0; i < lim; i++) {
        const t = rt.queue[i]
        if (t.urgent) { best = i; break }
        const urg = 1 - Math.min(1, Math.max(0, (t.order.cutoffSec - this.t) / 3600))
        const sc = (wc * urg + ws * (t.order.skuKey === rt.lastSku ? 1 : 0) + wb * (t.order.boxType === lastBox ? 1 : 0)) / tot
        if (sc > bs) { bs = sc; best = i }
      }
      return rt.queue.splice(best, 1)[0]
    }
    return rt.queue.shift()!
  }
  private complete(t: Task, exception: boolean) {
    t.order.status = exception ? 'EXCEPTION' : 'DONE'
    t.doneAt = this.t
    this.doneCount++; this.doneTimes.push(this.t)
    if (exception) this.exceptionCount++
    if (this.t > t.order.cutoffSec) this.lateCount++
    if (t.urgent) { this.urgentDone++; this.urgentLeadSum += this.t - t.order.arriveSec }
  }
  isFinished() { return this.doneCount >= this.tasks.length && this.scheduled.length === 0 }

  // ───────── KPI / 리포트
  kpi(): Kpi {
    const total = this.tasks.length
    let lo = this.doneTimes.length
    const window = 600, from = this.t - window
    let i = lo
    while (i > 0 && this.doneTimes[i - 1] >= from) i--
    const recent = lo - i
    const uph = this.t < 120 ? 0 : (recent / Math.min(window, this.t)) * 3600
    const wip = this.tasks.length - this.doneCount - this.waves.slice(this.waveReleased).reduce((s, w) => s + w.length, 0) - this.scheduled.length - this.pending.length
    const cat = (f: (n: EquipNode) => boolean) => {
      const ns = this.layout.nodes.filter(f); if (!ns.length) return 0
      return (ns.reduce((s, n) => s + this.rt.get(n.id)!.emaUtil, 0) / ns.length) * 100
    }
    const uTotal = this.doneCount
    return {
      total, done: this.doneCount, progress: total ? (uTotal / total) * 100 : 0, uph, wip: Math.max(0, wip),
      exceptions: this.exceptionCount, late: this.lateCount,
      etaSec: uph > 0 ? Math.max(((total - this.doneCount) / uph) * 3600, (this._lastArr ?? 0) - this.t + 300) : Infinity,
      urgentDone: this.urgentDone, urgentTotal: this.tasks.filter(t => t.urgent).length,
      urgentAvgLeadSec: this.urgentDone ? this.urgentLeadSum / this.urgentDone : 0,
      utilByCat: { auto: cat(n => n.type === 'ASRS_SHUTTLE' || n.type === 'GTP_AMR'), manual: cat(n => n.type === 'MANUAL_ZONE' || n.type === 'PALLET_RACK' || n.type === 'PICK_CREW'), sorter: cat(n => n.type === 'SORTER' || n.type === 'DAS_WALL'), transport: cat(n => n.type === 'AGV_FLEET' || n.type === 'CONVEYOR'), pick: cat(n => ['GTP_STATION', 'QPS_ZONE', 'DPS_ZONE', 'WORKBENCH'].includes(n.type)), pack: cat(n => n.type === 'PACKING' || n.type === 'PALLETIZER') },
      finishedAt: this.finishedAt, waveReleased: this.waveReleased, waveTotal: this.waves.length,
      waiting: this.waves.slice(this.waveReleased).reduce((s, w) => s + w.length, 0) + this.scheduled.length + this.pending.length,
      lastArrival: this._lastArr ??= Math.max(0, ...this.tasks.map(t => t.order.arriveSec)),
      onBreak: this.breakOn,
      queued: [...this.rt.values()].reduce((s, r) => s + r.queue.length, 0),
      lastCutoff: this._cut.last, nextCutoff: this.nextCutoff(),
      workers: this.layout.nodes.reduce((s, n) => s + (['MANUAL_ZONE', 'PICK_CREW', 'GTP_STATION', 'QPS_ZONE', 'WORKBENCH', 'DAS_WALL'].includes(n.type) ? this.num(n, 'workers', 0) : n.type === 'ASRS_SHUTTLE' ? this.num(n, 'assignedWorkers', 0) : n.type === 'DPS_ZONE' ? this.num(n, 'zones', 0) : n.type === 'PALLET_RACK' ? this.num(n, 'forklifts', 0) : n.type === 'PACKING' ? this.num(n, 'lanes', 0) : 0), 0),
    }
  }

  private _lastArr: number | undefined
  private _cut = { last: 0, ver: -1 }
  /** 미완료 오더 중 가장 가까운 마감 */
  private nextCutoff(): number | null {
    if (this._cut.ver !== this.tasks.length) { this._cut = { last: Math.max(0, ...this.tasks.map(t => t.order.cutoffSec)), ver: this.tasks.length } }
    let m = Infinity
    for (const t of this.tasks) if (t.order.status !== 'DONE' && t.order.status !== 'EXCEPTION' && t.order.cutoffSec < m) m = t.order.cutoffSec
    return isFinite(m) ? m : null
  }
  /** 병목 압력(0~1): 히트맵용 */
  pressure(id: string): number {
    const rt = this.rt.get(id), n = this.nodeMap.get(id)
    if (!rt || !n) return 0
    const srv = Math.max(1, this.servers(n, rt))
    const el = Math.max(1, this.t)
    const avgUtil = rt.busySec / (srv * el), avgQ = rt.qInt / el
    const entry = ['STORAGE', 'MANUAL'].includes(resolveSpec(n).category) || n.type === 'DPS_ZONE'
    const qw = entry ? 0.15 : 0.5
    const recent = rt.emaUtil * (1 - qw) + Math.min(1, rt.emaQ / (srv * 3 + 6)) * qw
    const overall = Math.min(1, avgUtil * (1 - qw) + Math.min(1, avgQ / (srv * 3 + 6)) * qw)
    return Math.min(1, this.isFinished() ? overall : Math.max(recent, overall * 0.8))
  }

  runToEnd(maxSec = 14 * 3600, chunk = Infinity): boolean {
    let c = 0
    while (!this.isFinished() && this.t < maxSec && c++ < chunk) this.step(1)
    return this.isFinished() || this.t >= maxSec
  }

  report() {
    const k = this.kpi()
    const rows = this.layout.nodes.filter(n => resolveSpec(n).category !== 'AUX').map(n => {
      const rt = this.rt.get(n.id)!, srv = Math.max(1, this.servers(n, rt))
      const el = Math.max(1, this.t)
      const slots = this.num(n, 'slots', 48)
      return {
        id: n.id, name: n.name, type: n.type, modelId: n.modelId, util: rt.busySec / (srv * el), avgQ: rt.qInt / el, peakQ: rt.peakQ, blockedSec: rt.blockedSec, done: rt.done, pressure: this.pressure(n.id), rejects: rt.rejects, recirc: rt.recirc,
        avgProcSec: rt.procN ? rt.procSec / rt.procN : 0,
        das: n.type === 'DAS_WALL' ? { slotUtil: rt.slotInt / (slots * el), slotPeak: rt.slotPeak, slots, batches: rt.batches, overflowRouted: rt.overflowRouted } : undefined,
        dps: n.type === 'DPS_ZONE' ? { splits: rt.splits, toteOverflows: rt.toteOverflows, avgZones: rt.procN ? rt.zoneVisits / rt.procN : 0 } : undefined,
        traffic: rt.fleet || rt.crew ? { agents: (rt.fleet?.agents.length ?? rt.crew?.workers.length ?? 0), holdSec: rt.tHold, kind: rt.fleet?.kind ?? 'PERSON' } : undefined,
        arrived: rt.arrived,
        crew: rt.crew ? (() => { const c = rt.crew!.stats, tot = Object.values(c.sec).reduce((a, b) => a + b, 0) || 1; return { workers: rt.crew!.workers.length, trips: c.trips, orders: c.orders, picks: c.picks, walkM: c.walkM, cartM: c.cartM, mPerOrder: c.orders ? (c.walkM + c.cartM) / c.orders : 0, secPerOrder: c.orders ? (tot - c.sec.IDLE) / c.orders : 0, share: Object.fromEntries(Object.entries(c.sec).map(([k, v]) => [k, v / tot])) as Record<string, number> } })() : undefined,
      }
    })
    const entryIds = new Set(this.layout.nodes.filter(n => ['STORAGE', 'MANUAL'].includes(resolveSpec(n).category) || n.type === 'DPS_ZONE').map(n => n.id))
    const score = (r: { id: string; avgQ: number; util: number }) => (entryIds.has(r.id) ? r.avgQ * 0.1 : r.avgQ) + r.util * 10
    const ranked = [...rows].filter(r => r.done > 0).sort((a, b) => score(b) - score(a))
    const advice: string[] = []
    for (const b of ranked.slice(0, 3)) {
      if ((entryIds.has(b.id) ? 0 : b.avgQ) < 1.5 && b.util < 0.85) continue
      const n = this.nodeMap.get(b.id)!
      const tip = n.type === 'ASRS_SHUTTLE' ? '투입 인원 증원 / 듀얼사이클 비율 상향' : n.type === 'PICK_CREW' ? '작업자 증원, 카트 적재 오더 수 상향 또는 A급 SKU를 스테이션 가까이 재배치' : n.type === 'MANUAL_ZONE' ? '배치 인원 증원 또는 수작업 배분 비율 하향' : n.type === 'AGV_FLEET' ? '로봇 대수 증설 또는 대기시간 가중치 상향' : n.type === 'SORTER' ? '처리 능력/슈트 용량 상향, 재순환 한도 조정' : n.type === 'PACKING' ? '포장 라인 수 증설' : n.type === 'GTP_STATION' || n.type === 'QPS_ZONE' ? '작업자 증원/숙련도 상향' : n.type === 'PALLETIZER' ? '적재 패턴을 수직으로 변경 또는 중량 상한 조정' : '용량 파라미터 상향'
      advice.push(`${n.name}: 평균 대기 ${b.avgQ.toFixed(1)}건 · 가동률 ${(b.util * 100).toFixed(0)}% → ${tip}`)
    }
    if (this.exceptionCount) advice.push(`소터 리젝트 ${this.exceptionCount}건: 슈트 용량 또는 최대 재순환 횟수를 상향하세요.`)
    if (this.lateCount) advice.push(`마감 초과 ${this.lateCount}건: 배분 비율·웨이브 크기를 조정하거나 병목 설비 용량을 늘리세요.`)
    return { kpi: k, rows, ranked, advice, traffic: { ...this.traffic, aisles: this.aisles.length }, finishedAt: this.finishedAt, t: this.t, avgUph: this.t > 0 ? (this.doneCount / this.t) * 3600 : 0, peakUph: Math.max(0, ...this.samples.map(s => s.uph)), stops: this.stops, stopSec: this.stopSec }
  }
}
