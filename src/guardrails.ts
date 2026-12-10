/**
 * 입력 가드레일 — 현실 범위를 벗어난 파라미터·운영 조건을 실행 전에 경고
 * 범위 근거: 모델 JSON의 paramRanges(제조사 사양) 우선, 없으면 업계 일반값
 */
import { resolveSpec } from './models/registry'
import { fmtHM } from './orders'
import type { EquipNode, GlobalParams, Order, OrderProfile } from './types'

export interface Guard { level: 'warn' | 'bad'; nodeId?: string; key?: string; msg: string; range?: string }

/** 업계 일반값 [하한, 상한, 근거] */
export const TYPICAL: Record<string, [number, number, string]> = {
  walkSpeedMps: [0.9, 1.4, '보행 속도 일반값'],
  cartSpeedMps: [0.6, 1.1, '카트 견인 보행'],
  forkSpeedMps: [1.5, 3.0, '리치트럭 창고 내 주행'],
  liftSpeedMps: [0.2, 0.6, '리치트럭 적재 인상'],
  maxSpeedMps: [0.8, 2.0, '창고용 AMR 운행 속도'],
  pickSecPerLine: [8, 25, '카트 피킹 라인당'],
  pickSecPerUnit: [1, 5, '낱개 집품'],
  handlingSec: [15, 60, '팔레트 하역'],
  fatiguePct: [0, 25, '하루 누적 피로 저하'],
  workerCycleTimeSec: [6, 20, '셔틀 포트 작업 사이클'],
  throughputPerMin: [30, 200, '소터 분당 처리'],
  secPerOrder: [30, 180, '수작업 존 오더당'],
}
const SEC_PER_BOX: Partial<Record<EquipNode['type'], [number, number]>> = { PACKING: [6, 25], GTP_STATION: [8, 30], QPS_ZONE: [6, 25] }

export const typicalOf = (n: EquipNode, key: string): [number, number, string] | null => {
  const r = resolveSpec(n).model.paramRanges[key]
  if (r?.min !== undefined && r?.max !== undefined) return [r.min, r.max, r.source ?? '제조사 사양']
  if (key === 'secPerBox') { const b = SEC_PER_BOX[n.type]; return b ? [b[0], b[1], '박스당 작업 일반값'] : null }
  return TYPICAL[key] ?? null
}

export const checkInputs = (nodes: EquipNode[], g: GlobalParams, orders: Order[], prof: OrderProfile | null): Guard[] => {
  const out: Guard[] = []
  for (const n of nodes) {
    for (const [k, v] of Object.entries(n.parameters)) {
      if (typeof v !== 'number') continue
      const t = typicalOf(n, k); if (!t) continue
      const span = t[1] - t[0]
      const lb = resolveSpec(n).schema.find(d => d.key === k)?.label ?? k
      if (v < t[0] - span * 0.5 || v > t[1] + span * 0.5) out.push({ level: 'bad', nodeId: n.id, key: k, msg: `${n.name}: ${lb} ${v} — 일반 범위를 크게 벗어남`, range: `${t[0]}~${t[1]} (${t[2]})` })
      else if (v < t[0] || v > t[1]) out.push({ level: 'warn', nodeId: n.id, key: k, msg: `${n.name}: ${lb} ${v} — 일반 범위 밖`, range: `${t[0]}~${t[1]} (${t[2]})` })
    }
  }
  // 근거 없는 가정값 모델은 한 줄로 묶어 표시
  const assumed = nodes.filter(n => resolveSpec(n).category !== 'AUX' && (resolveSpec(n).model.virtual || resolveSpec(n).model.provenance?.confidence === 'ASSUMED'))
  if (assumed.length) out.push({ level: 'warn', nodeId: assumed[0].id, msg: `제조사 사양 미확인 모델 ${assumed.length}개 (가정·가상 데이터)`, range: `${[...new Set(assumed.map(n => resolveSpec(n).model.name))].slice(0, 4).join(', ')}${assumed.length > 4 ? ' 외' : ''} — 제안 전 실제 모델로 교체 권장` })
  const s = g.shiftStartMin ?? 540, e = g.shiftEndMin ?? 1080, len = (e - s) / 60
  if (e <= s) out.push({ level: 'bad', msg: `근무 종료 ${fmtHM(e)}가 시작 ${fmtHM(s)}보다 빠름` })
  if (len > 12) out.push({ level: 'warn', msg: `근무 ${len.toFixed(1)}시간 — 12시간 초과` })
  const brk = (g.breaks ?? []).reduce((a, b) => a + b.durMin, 0)
  if (len >= 8 && brk < 60) out.push({ level: 'warn', msg: `휴게 ${brk}분 — 8시간 근무 기준 60분 미만 (근로기준법)` })
  for (const b of g.breaks ?? []) if (b.startMin < s || b.startMin + b.durMin > e) out.push({ level: 'warn', msg: `휴게 ${fmtHM(b.startMin)}이 근무 시간 밖` })
  if (!orders.length) out.push({ level: 'bad', msg: '오더 없음' })
  const late = orders.filter(o => o.priority === 'NORMAL' && o.cutoffSec < o.arriveSec + 1800).length
  if (late > orders.length * 0.05) out.push({ level: 'warn', msg: `접수 후 30분 안에 마감인 오더 ${late}건 — 마감 시각 확인` })
  const cutAfter = orders.filter(o => o.cutoffAbs !== undefined && o.cutoffAbs < 86400 && o.cutoffAbs / 60 > e).length
  if (cutAfter) out.push({ level: 'warn', msg: `근무 종료 이후 마감 오더 ${cutAfter}건 — 연장근무 전제` })
  if (prof) {
    const sum = prof.lineMix.reduce((a, b) => a + b, 0)
    if (Math.abs(sum - 100) > 5) out.push({ level: 'warn', msg: `라인 수 비중 합계 ${sum}% (100% 기준으로 정규화)` })
    if (prof.peakFactor > 2.5) out.push({ level: 'warn', msg: `물량 배수 ×${prof.peakFactor} — 일반 피크(×1.5~2.0) 초과` })
    if (prof.hourly.length && prof.hourly.length < len - 1) out.push({ level: 'warn', msg: `시간대 유입이 ${prof.hourly.length}시간분 — 근무 ${len.toFixed(0)}시간보다 짧음` })
  }
  const eff = g.laborEffPct ?? 100
  if (eff < 70 || eff > 130) out.push({ level: 'warn', msg: `작업 효율 계수 ${eff}% — 표준 대비 차이가 큼`, range: '현장 실측·인원 데이터 확인 권장' })
  if ((g.mtbfH ?? 0) > 0 && (g.mtbfH ?? 0) < 8) out.push({ level: 'warn', msg: `설비 고장 간격 ${g.mtbfH}시간 — 자동 설비 일반값(50~500시간)보다 짧음` })
  if (g.subWaveSize > orders.length) out.push({ level: 'warn', msg: `서브 웨이브 ${g.subWaveSize}건 > 총 오더 ${orders.length}건 — 웨이브 1개` })
  return out
}
