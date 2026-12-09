import { CATALOG, EQUIP_ORDER, type ParamDef } from '../catalog'
import type { EquipNode, EquipType, Port } from '../types'
import { validateModel, type Clearance, type ModelDef, type ModelInput, type OutputRule, type ProcessStep, type Workstation } from './schema'
import vaJson from './vendors/va-automation.json'
import vbJson from './vendors/vb-robotics.json'
import vcJson from './vendors/vc-systems.json'

/**
 * 3계층 설비 모델
 *  ① 클래스(catalog.ts, 엔진 거동 코드)  ② 제조사 모델(JSON, 이 레지스트리)  ③ 인스턴스(EquipNode, 위치·파라미터 오버라이드)
 */
const models = new Map<string, ModelDef>()
export const loadErrors: { modelId: string; errors: string[] }[] = []
let version = 0
const listeners = new Set<() => void>()
export const registryVersion = () => version
export const onRegistryChange = (f: () => void) => { listeners.add(f); return () => listeners.delete(f) }
const bump = () => { version++; listeners.forEach(f => f()) }

export const genericId = (t: EquipType) => `generic.${t.toLowerCase().replace(/_/g, '-')}`

const DEFAULT_RULE: Partial<Record<EquipType, OutputRule>> = {
  DAS_WALL: { kind: 'DAS', slotAssign: 'ORDER_FIXED', releaseMode: 'SLOT_COMPLETE', batchSize: 12, slotClearSec: 20, overflow: 'WAIT', lightMode: 'PUT_TO_LIGHT' },
  DPS_ZONE: { kind: 'DPS', zoneSkip: true, relaySec: 4, splitOnFull: false, toteCapacityL: 40, splitPenaltySec: 12 },
}

const genericModel = (t: EquipType): ModelInput => {
  const c = CATALOG[t]
  return {
    modelId: genericId(t), class: t, vendor: '표준 (벤더 중립)', name: c.label, virtual: true,
    description: '클래스 기본값으로 생성된 벤더 중립 모델',
    dxfAliases: [],
    geometry: { w: c.w, h: c.h, z: c.z, color: c.color },
    ports: c.ports.map(p => ({ ...p, carrier: p.carrier ?? 'ANY' })),
    workstation: c.workstation, process: c.process, outputRule: DEFAULT_RULE[t],
    params: { ...c.params },
    provenance: { source: '클래스 기본값', confidence: 'ASSUMED' },
  }
}

export const registerModel = (json: unknown, opts: { silent?: boolean } = {}): { ok: true; model: ModelDef } | { ok: false; errors: string[] } => {
  const r = validateModel(json)
  if (r.ok) { models.set(r.model.modelId, r.model); if (!opts.silent) bump() }
  return r
}

// 초기 로드: 클래스 기본 모델 + 제조사(가상) 모델
for (const t of EQUIP_ORDER) {
  const r = registerModel(genericModel(t), { silent: true })
  if (!r.ok) loadErrors.push({ modelId: genericId(t), errors: r.errors })
}
for (const arr of [vaJson, vbJson, vcJson] as unknown[][]) for (const m of arr) {
  const r = registerModel(m, { silent: true })
  if (!r.ok) loadErrors.push({ modelId: (m as { modelId?: string }).modelId ?? '?', errors: r.errors })
}

export const listModels = () => [...models.values()]
export const getModel = (id: string) => models.get(id)
export const modelsForClass = (t: EquipType) => listModels().filter(m => m.class === t)
export const vendors = () => [...new Set(listModels().map(m => m.vendor))]

// ───────── 형상 해석 (인스턴스 → 실제 치수·포트·클리어런스)
export interface ResolvedSpec {
  type: EquipType; model: ModelDef
  label: string; short: string; category: (typeof CATALOG)[EquipType]['category']; color: string
  w: number; h: number; z: number
  ports: Port[]; clearances: Clearance[]
  schema: ParamDef[]
  workstation?: Workstation; process?: ProcessStep[]; outputRule?: OutputRule
}

/** 팔레트랙: 파라미터 → 치수/포트/지게차 통로 클리어런스 */
export const rackGeometry = (p: Record<string, unknown>) => {
  const n = (k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d)
  const rows = p.backToBack ? 2 : 1
  const depth = n('depthM', 1.1), aisle = n('aisleM', 3.2)
  const w = Math.max(1, Math.round(n('bays', 10))) * n('bayWidthM', 2.7)
  const h = depth * rows + (rows - 1) * 0.3
  const z = Math.max(1, Math.round(n('levels', 5))) * n('levelHeightM', 1.5)
  const clearances: Clearance[] = [{ kind: 'FORKLIFT', x: 0, y: h, w, h: aisle }]
  if (rows === 2) clearances.push({ kind: 'FORKLIFT', x: 0, y: -aisle, w, h: aisle })
  const ports: Port[] = [
    { portId: 'p_in_1', direction: 'IN', offsetX: 0, offsetY: h / 2, carrier: 'PALLET' },
    { portId: 'p_out_1', direction: 'OUT', offsetX: w, offsetY: h / 2, carrier: 'PALLET' },
  ]
  return { w, h, z, ports, clearances }
}

const cache = new WeakMap<EquipNode, { v: number; spec: ResolvedSpec }>()
export const resolveSpec = (n: EquipNode): ResolvedSpec => {
  const hit = cache.get(n)
  if (hit && hit.v === version) return hit.spec
  const cls = CATALOG[n.type]
  const model = models.get(n.modelId) ?? models.get(genericId(n.type))!
  let geo = { w: model.geometry.w, h: model.geometry.h, z: model.geometry.z, ports: model.ports as Port[], clearances: model.clearances }
  if (n.type === 'PALLET_RACK') geo = rackGeometry({ ...model.params, ...n.parameters })
  const schema = cls.schema.map(d => {
    const r = model.paramRanges[d.key]
    return r ? { ...d, min: r.min ?? d.min, max: r.max ?? d.max, help: [d.help, r.source && `범위 출처: ${r.source}`].filter(Boolean).join(' · ') } : d
  })
  const spec: ResolvedSpec = {
    type: n.type, model, label: model.name, short: cls.short, category: cls.category, color: model.geometry.color ?? cls.color,
    ...geo, schema, workstation: model.workstation, process: model.process, outputRule: model.outputRule ?? DEFAULT_RULE[n.type],
  }
  cache.set(n, { v: version, spec })
  return spec
}
export const portsOf = (n: EquipNode) => resolveSpec(n).ports

/** 포트 운반체 호환 (ANY는 모두 허용) */
export const carrierCompatible = (a?: string, b?: string) => !a || !b || a === 'ANY' || b === 'ANY' || a === b

/** 새 모델 템플릿 (사용자 업로드용 예시) */
export const modelTemplate = (): ModelInput => ({
  modelId: 'myvendor.das.custom', class: 'DAS_WALL', vendor: '내 제조사', name: '사용자 DAS 월', virtual: true,
  dxfAliases: ['MY-DAS*'],
  geometry: { w: 8, h: 2, z: 2.2 },
  ports: [
    { portId: 'p_in_1', direction: 'IN', offsetX: 0, offsetY: 1, carrier: 'TOTE' },
    { portId: 'p_out_1', direction: 'OUT', offsetX: 8, offsetY: 1, carrier: 'TOTE' },
  ],
  clearances: [{ kind: 'WORKER', x: 0, y: 2, w: 8, h: 1.2 }],
  workstation: { posture: 'STANDING', workersPerStation: 1, inductionSide: 'FRONT' },
  process: [{ step: 'SCAN', perUnitSec: 1.3 }, { step: 'PUT', perUnitSec: 2.2 }],
  outputRule: { kind: 'DAS', slotAssign: 'ORDER_FIXED', releaseMode: 'SLOT_COMPLETE', slotClearSec: 20, overflow: 'WAIT' },
  params: { workers: 2, slots: 64 },
  provenance: { source: '제조사 카탈로그 p.00', confidence: 'DATASHEET' },
})
