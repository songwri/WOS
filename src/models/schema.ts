import { z } from 'zod'

/** 설비 클래스 = 엔진 거동 원형(코드). 모델 JSON은 반드시 이 중 하나를 지정 */
export const EQUIP_CLASSES = [
  'ASRS_SHUTTLE', 'MANUAL_ZONE', 'AGV_FLEET', 'CONVEYOR', 'SORTER', 'GTP_STATION', 'QPS_ZONE', 'PACKING', 'PALLETIZER', 'CHARGER',
  'PALLET_RACK', 'WORKBENCH', 'DPS_ZONE', 'DAS_WALL', 'GTP_AMR', 'PICK_CREW',
] as const

const num = z.number().finite()
export const CarrierZ = z.enum(['TOTE', 'CARTON', 'PALLET', 'POD', 'ANY'])

export const PortZ = z.object({
  portId: z.string().min(1),
  direction: z.enum(['IN', 'OUT']),
  offsetX: num, offsetY: num,
  carrier: CarrierZ.default('ANY'),
  heightM: num.optional(),                       // 이송 높이(연결 호환성 참고)
})

export const ClearanceZ = z.object({
  kind: z.enum(['WORKER', 'MAINT', 'FORKLIFT', 'SAFETY']),
  x: num, y: num, w: num.positive(), h: num.positive(),   // 모델 로컬 좌표(비회전), 외곽으로 나가도 됨
})

export const WorkstationZ = z.object({
  posture: z.enum(['STANDING', 'SITTING', 'NONE']),
  workersPerStation: z.number().int().min(0).default(1),
  inductionSide: z.enum(['FRONT', 'BACK', 'LEFT', 'RIGHT']).default('FRONT'),   // 작업자가 서는 면(로컬 기준 FRONT = +y)
  workHeightM: num.optional(),
  reachM: num.optional(),
})

export const ProcessStepZ = z.object({
  step: z.string().min(1), label: z.string().optional(),
  fixedSec: num.min(0).default(0),
  perLineSec: num.min(0).default(0),
  perUnitSec: num.min(0).default(0),
  cv: num.min(0).max(1.5).default(0.2),          // 변동계수(로그정규)
})

const DasRuleZ = z.object({
  kind: z.literal('DAS'),
  slotAssign: z.enum(['ORDER_FIXED', 'DYNAMIC']),          // 도착 즉시 셀 예약 vs 작업 시작 시 할당
  releaseMode: z.enum(['SLOT_COMPLETE', 'WALL_BATCH']),    // 셀별 즉시 출고 vs 일정 수 모아 일괄 출고
  batchSize: z.number().int().min(1).default(12),
  slotClearSec: num.min(0).default(20),                    // 완료 셀 비우기(포장 인계) 시간
  overflow: z.enum(['WAIT', 'NEXT_WALL', 'MANUAL']),       // 셀 부족 시 처리
  lightMode: z.enum(['PUT_TO_LIGHT', 'SCAN_ONLY']).default('PUT_TO_LIGHT'),
})
const DpsRuleZ = z.object({
  kind: z.literal('DPS'),
  zoneSkip: z.boolean(),                                   // 피킹 없는 존 건너뜀
  relaySec: num.min(0).default(4),                         // 존 간 토트 릴레이 시간
  splitOnFull: z.boolean(),                                // 토트 용량 초과 시 분할
  toteCapacityL: num.positive().default(40),
  splitPenaltySec: num.min(0).default(12),
})
const StdRuleZ = z.object({ kind: z.literal('STANDARD'), queue: z.enum(['FIFO', 'PRIORITY']).default('FIFO') })
export const OutputRuleZ = z.discriminatedUnion('kind', [DasRuleZ, DpsRuleZ, StdRuleZ])

export const ModelZ = z.object({
  modelId: z.string().regex(/^[a-z0-9._-]+$/, '소문자·숫자·._- 만 허용'),
  class: z.enum(EQUIP_CLASSES),
  vendor: z.string().min(1),
  name: z.string().min(1),
  version: z.string().default('1.0'),
  virtual: z.boolean().default(false),                     // 가상(예시) 데이터 여부
  description: z.string().optional(),
  dxfAliases: z.array(z.string()).default([]),             // DXF 블록명 매핑(글롭 * 허용)
  geometry: z.object({ w: num.positive(), h: num.positive(), z: num.positive(), color: z.string().optional() }),
  ports: z.array(PortZ),
  clearances: z.array(ClearanceZ).default([]),
  workstation: WorkstationZ.optional(),
  process: z.array(ProcessStepZ).optional(),
  outputRule: OutputRuleZ.optional(),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
  paramRanges: z.record(z.string(), z.object({ min: num.optional(), max: num.optional(), source: z.string().optional() })).default({}),
  provenance: z.object({
    source: z.string(),
    confidence: z.enum(['DATASHEET', 'FIELD_MEASURED', 'ASSUMED']),
    note: z.string().optional(),
  }),
}).superRefine((m, ctx) => {
  const ids = new Set<string>()
  m.ports.forEach((p, i) => {
    if (ids.has(p.portId)) ctx.addIssue({ code: 'custom', path: ['ports', i, 'portId'], message: `포트 ID 중복: ${p.portId}` })
    ids.add(p.portId)
    const onEdge = Math.abs(p.offsetX) < 1e-6 || Math.abs(p.offsetX - m.geometry.w) < 1e-6 || Math.abs(p.offsetY) < 1e-6 || Math.abs(p.offsetY - m.geometry.h) < 1e-6
    if (!onEdge && m.class !== 'PALLET_RACK') ctx.addIssue({ code: 'custom', path: ['ports', i], message: `포트 ${p.portId}가 외곽선 위에 있지 않음` })
  })
  if (m.outputRule?.kind === 'DAS' && m.class !== 'DAS_WALL') ctx.addIssue({ code: 'custom', path: ['outputRule'], message: 'DAS 규칙은 DAS_WALL 클래스 전용' })
  if (m.outputRule?.kind === 'DPS' && m.class !== 'DPS_ZONE') ctx.addIssue({ code: 'custom', path: ['outputRule'], message: 'DPS 규칙은 DPS_ZONE 클래스 전용' })
})

export type ModelDef = z.output<typeof ModelZ>
export type ModelInput = z.input<typeof ModelZ>
export type ProcessStep = z.input<typeof ProcessStepZ>
export type Workstation = z.input<typeof WorkstationZ>
export type Clearance = z.output<typeof ClearanceZ>
export type OutputRule = z.output<typeof OutputRuleZ>

export const validateModel = (json: unknown): { ok: true; model: ModelDef } | { ok: false; errors: string[] } => {
  const r = ModelZ.safeParse(json)
  if (r.success) return { ok: true, model: r.data }
  return { ok: false, errors: r.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`) }
}
