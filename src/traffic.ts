/**
 * 교통 관제 — 작업자·지게차·AMR이 같은 바닥을 공유할 때의 충돌 회피와 혼잡
 *
 * 매 초, 이동 중인 에이전트를 우선순위 순으로 한 칸씩 전진시키며 다음 위치를 예약한다.
 *  - 교차로 우선권: 작업자 > 적재 차량 > 공차, 동순위는 오래 기다린 쪽
 *  - 앞 공간이 다른 에이전트의 점유 반경과 겹치면 정지(시간표 전체 지연)
 *  - 통로 구역 용량: 작업자 n명·차량 m대 초과 시 입구에서 대기, 사람·차량 혼재 금지 옵션
 *  - 정지 상대에 막히면 재탐색으로 우회, 교착이 계속되면 일정 시간 후 강제 해소
 */
import { crewPose, cumLen, pathLen, type AgentKind, type CrewWorker, type FloorNav, type Pose, type Pt } from './crew'
import { footprint } from './geometry'
import type { WarehouseLayout } from './types'

export const RADIUS: Record<AgentKind, number> = { PERSON: 0.35, FORK: 0.8, AMR: 0.45 }
export const KIND_KO: Record<AgentKind, string> = { PERSON: '작업자', FORK: '지게차', AMR: 'AMR' }

export interface Aisle { id: number; x: number; y: number; w: number; h: number; occP: number; occV: number }
export interface TrafficRules { aisleCapPerson: number; aisleCapVehicle: number; noMixAisle: boolean; deadlockSec: number; replanSec: number }
export interface TrafficStats {
  holdSec: number; yields: number; aisleWaits: number; deadlocks: number; replans: number
  blockedNow: number; movingNow: number; agentsNow: number; peakBlocked: number
}
export const newTrafficStats = (): TrafficStats => ({ holdSec: 0, yields: 0, aisleWaits: 0, deadlocks: 0, replans: 0, blockedNow: 0, movingNow: 0, agentsNow: 0, peakBlocked: 0 })

export interface TrafficEntry {
  w: CrewWorker<unknown>; home: Pt; nodeId: string
  nav: FloorNav | null      // 바닥 그리드를 쓰는 에이전트만 재탐색 가능
  frozen: boolean           // 소속 설비 고장 → 제자리 정지
  selfPass?: boolean        // 구역 내 표현용 주행(이송 플릿): 같은 플릿끼리는 충돌 판정 생략, 교착 확률은 엔진 모델로 반영
}

/** 랙(또는 수작업 존) 사이의 빈 공간을 통로 구역으로 추출 */
export const deriveAisles = (layout: WarehouseLayout): Aisle[] => {
  const rs = layout.nodes.filter(n => n.type === 'PALLET_RACK' || n.type === 'MANUAL_ZONE').map(footprint)
  const out: Aisle[] = []
  const add = (x: number, y: number, w: number, h: number) => {
    if (out.some(a => Math.abs(a.x - x) < 0.5 && Math.abs(a.y - y) < 0.5 && Math.abs(a.w - w) < 0.5 && Math.abs(a.h - h) < 0.5)) return
    out.push({ id: out.length, x, y, w, h, occP: 0, occV: 0 })
  }
  for (let i = 0; i < rs.length; i++) for (let j = 0; j < rs.length; j++) {
    if (i === j) continue
    const a = rs[i], b = rs[j]
    const ox0 = Math.max(a.x, b.x), ox1 = Math.min(a.x + a.w, b.x + b.w), gy = b.y - (a.y + a.h)
    if (ox1 - ox0 > 2 && gy > 0.8 && gy <= 6) {
      const between = rs.some((c, k) => k !== i && k !== j && c.y < b.y && c.y + c.h > a.y + a.h && c.x < ox1 && c.x + c.w > ox0)
      if (!between) add(ox0, a.y + a.h, ox1 - ox0, gy)
    }
    const oy0 = Math.max(a.y, b.y), oy1 = Math.min(a.y + a.h, b.y + b.h), gx = b.x - (a.x + a.w)
    if (oy1 - oy0 > 2 && gx > 0.8 && gx <= 6) {
      const between = rs.some((c, k) => k !== i && k !== j && c.x < b.x && c.x + c.w > a.x + a.w && c.y < oy1 && c.y + c.h > oy0)
      if (!between) add(a.x + a.w, oy0, gx, oy1 - oy0)
    }
  }
  return out
}

const inside = (a: Aisle, p: Pt) => p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** 남은 시간표 전체를 dt만큼 뒤로 미룸 (현재 위치에서 정지) */
export const holdAgent = (w: CrewWorker<unknown>, t: number, dt: number) => {
  for (const q of w.segs) if (q.t1 > t) { q.t0 += dt; q.t1 += dt }
}

interface P { e: TrafficEntry; a: Pose; b: Pose; moving: boolean; idle: boolean; r: number; veh: boolean; pri: number }

/** 1초 교통 해석. 반환: 설비별 이번 스텝 대기 초 */
export function resolveTraffic(entries: TrafficEntry[], t: number, dt: number, aisles: Aisle[], rules: TrafficRules, st: TrafficStats): Map<string, number> {
  const held = new Map<string, number>()
  const ps: P[] = entries.map(e => {
    const w = e.w, kind = w.kind ?? 'PERSON'
    const a = crewPose(w, t, e.home), b = crewPose(w, t + dt, e.home)
    const idle = a.state === 'IDLE' && b.state === 'IDLE'
    const moving = !e.frozen && !w.waiting && dist(a, b) > 0.01
    const loaded = a.cart || w.tasks.length > 0
    const r = RADIUS[kind] + (kind === 'PERSON' && a.cart ? 0.2 : 0)
    return { e, a, b, moving, idle, r, veh: kind !== 'PERSON', pri: kind === 'PERSON' ? 3 : loaded ? 2 : 1 }
  })
  // 고장 설비 소속은 제자리 정지
  for (const p of ps) if (p.e.frozen && !p.idle) holdAgent(p.e.w, t, dt)
  const pos: Pt[] = ps.map(p => ({ x: p.a.x, y: p.a.y }))
  const order = ps.map((_, i) => i).filter(i => ps[i].moving)
    .sort((i, j) => ps[j].pri - ps[i].pri || (ps[j].e.w.hold ?? 0) - (ps[i].e.w.hold ?? 0) || ps[i].e.w.idx - ps[j].e.w.idx)
  let blocked = 0
  for (const i of order) {
    const p = ps[i], w = p.e.w
    let blocker = -1, aisleBlock = false
    if ((w.hold ?? 0) >= rules.deadlockSec) {
      st.deadlocks++                                        // 교착 강제 해소: 이번 스텝은 충돌 판정 없이 통과
    } else {
      for (let j = 0; j < ps.length; j++) {
        if (j === i || ps[j].idle) continue
        if (p.e.selfPass && ps[j].e.nodeId === p.e.nodeId) continue
        const q = pos[j], gap = p.r + ps[j].r
        const dn = dist(p.b, q)
        // 마주 오는 상대는 우측 통행 차선으로 교행 (정면 교착 방지)
        if (ps[j].moving && p.a.hx * ps[j].a.hx + p.a.hy * ps[j].a.hy < -0.7) continue
        if (dn < gap && dn < dist(p.a, q) - 0.01) { blocker = j; break }
      }
      if (blocker < 0) for (const ai of aisles) {
        if (!inside(ai, p.b) || inside(ai, p.a)) continue
        let np = 0, nv = 0
        for (let j = 0; j < ps.length; j++) if (j !== i && !ps[j].idle && inside(ai, pos[j])) { if (ps[j].veh) nv++; else np++ }
        const full = p.veh ? nv >= rules.aisleCapVehicle || (rules.noMixAisle && np > 0) : np >= rules.aisleCapPerson || (rules.noMixAisle && nv > 0)
        if (full) { aisleBlock = true; break }
      }
    }
    if (blocker < 0 && !aisleBlock) { pos[i] = { x: p.b.x, y: p.b.y }; w.hold = 0; continue }
    // 정지
    holdAgent(w, t, dt)
    if (!w.hold) { st.yields++; if (aisleBlock) st.aisleWaits++ }
    w.hold = (w.hold ?? 0) + dt; w.holdTot = (w.holdTot ?? 0) + dt
    st.holdSec += dt; blocked++
    held.set(p.e.nodeId, (held.get(p.e.nodeId) ?? 0) + dt)
    // 정지한 상대에 막힌 경우: 우회 경로 재탐색 (1회)
    if (blocker >= 0 && p.e.nav && w.hold >= rules.replanSec && !ps[blocker].moving) {
      const cur = w.segs.find(q => q.t0 <= t + dt && t + dt < q.t1)
      if (cur?.path && !cur.replanned) {
        const end = cur.path[cur.path.length - 1]
        const np = p.e.nav.pathAvoid({ x: p.a.x, y: p.a.y }, end, [pos[blocker]], ps[blocker].r + p.r + 0.3)
        cur.replanned = true
        if (np) {
          const oldRemain = cur.cum![cur.cum!.length - 1] * (cur.t1 - (t + dt)) / Math.max(1e-6, cur.t1 - cur.t0)
          const len = pathLen(np)
          if (len < oldRemain * 2.5 + 6) {
            const v = cur.cum![cur.cum!.length - 1] / Math.max(1e-6, cur.t1 - cur.t0)
            const t1 = t + dt + len / Math.max(0.1, v), delta = t1 - cur.t1
            const k = w.segs.indexOf(cur)
            w.segs[k] = { ...cur, t0: t + dt, t1, path: np, cum: cumLen(np), replanned: true }
            for (let m = k + 1; m < w.segs.length; m++) { w.segs[m].t0 += delta; w.segs[m].t1 += delta }
            w.hold = 0; st.replans++
          }
        }
      }
    }
  }
  st.blockedNow = blocked; st.movingNow = order.length; st.agentsNow = ps.filter(p => !p.idle).length
  st.peakBlocked = Math.max(st.peakBlocked, blocked)
  for (const ai of aisles) {
    ai.occP = 0; ai.occV = 0
    ps.forEach((p, i) => { if (!p.idle && inside(ai, pos[i])) { if (p.veh) ai.occV++; else ai.occP++ } })
  }
  return held
}
