import type { Category, EquipType, GlobalParams, Params, Port } from './types'
import type { ProcessStep, Workstation } from './models/schema'

export interface ParamDef {
  key: string; label: string; group: string
  kind: 'slider' | 'select' | 'toggle'
  min?: number; max?: number; step?: number; unit?: string
  options?: { value: string; label: string }[]
  help?: string
}
export interface EquipSpec {
  type: EquipType; label: string; short: string; category: Category
  w: number; h: number; z: number            // 가로·세로·높이(m)
  color: string
  ports: Port[]                              // 비회전 로컬 좌표
  params: Params
  schema: ParamDef[]
  process?: ProcessStep[]                    // 클래스 기본 공정(모델이 덮어씀)
  workstation?: Workstation
  parametric?: boolean                       // 파라미터로 형상이 결정됨(팔레트랙)
}

const inP = (id: string, y: number): Port => ({ portId: id, direction: 'IN', offsetX: 0, offsetY: y })
const outP = (id: string, x: number, y: number): Port => ({ portId: id, direction: 'OUT', offsetX: x, offsetY: y })

const LEVELS = [
  { value: 'JUNIOR', label: '초급 (×0.7)' }, { value: 'MID', label: '중급 (×1.0)' }, { value: 'SENIOR', label: '숙련 (×1.25)' },
]
export const levelFactor = (v: unknown) => (v === 'JUNIOR' ? 0.7 : v === 'SENIOR' ? 1.25 : 1)

export const CATALOG: Record<EquipType, EquipSpec> = {
  ASRS_SHUTTLE: {
    type: 'ASRS_SHUTTLE', label: '4-Way 셔틀 랙 (AS/RS)', short: 'AS/RS', category: 'STORAGE',
    w: 12, h: 8, z: 6, color: '#3b82f6',
    ports: [inP('p_in_1', 4), outP('p_out_1', 12, 2.5), outP('p_out_2', 12, 5.5)],
    params: { abcSlottingStrictness: 0.8, honeycombRatio: 0.3, dualCycleRatio: 0.7, assignedWorkers: 4, workerCycleTimeSec: 12, bufferPauseThreshold: 15, fatiguePct: 15 },
    schema: [
      { key: 'abcSlottingStrictness', label: 'ABC 존 할당 강도', group: '적치/입출고', kind: 'slider', min: 0, max: 1, step: 0.05, help: '높을수록 고회전 SKU를 입출고 포트 가까이 집중' },
      { key: 'honeycombRatio', label: '통로 분산 적치 비율', group: '적치/입출고', kind: 'slider', min: 0, max: 1, step: 0.05, help: '동일 SKU 분산(허니콤 방지). 높을수록 충돌↓ 이동거리↑' },
      { key: 'dualCycleRatio', label: '듀얼 사이클 비율', group: '적치/입출고', kind: 'slider', min: 0, max: 1, step: 0.05, help: '입고 후 공차 복귀 대신 연속 출고' },
      { key: 'assignedWorkers', label: '투입 인원', group: '인력 연계(HITL)', kind: 'slider', min: 1, max: 12, step: 1, unit: '명' },
      { key: 'workerCycleTimeSec', label: '작업자 표준 처리속도', group: '인력 연계(HITL)', kind: 'slider', min: 4, max: 40, step: 1, unit: '초/박스' },
      { key: 'bufferPauseThreshold', label: '버퍼 일시정지 임계치', group: '인력 연계(HITL)', kind: 'slider', min: 3, max: 60, step: 1, unit: '건', help: '하류 재공이 임계치를 넘으면 신규 출고 정지' },
      { key: 'fatiguePct', label: '시간대별 피로도 보정', group: '인력 연계(HITL)', kind: 'slider', min: 0, max: 40, step: 1, unit: '%', help: '4시간 경과 시 처리시간 증가율' },
    ],
  },
  MANUAL_ZONE: {
    type: 'MANUAL_ZONE', label: '수작업 피킹 존', short: '수작업', category: 'MANUAL',
    w: 8, h: 8, z: 0.6, color: '#f59e0b',
    ports: [inP('p_in_1', 4), outP('p_out_1', 8, 4)],
    params: { workers: 8, secPerOrder: 55, workerLevel: 'MID', wipLimit: 60 },
    schema: [
      { key: 'workers', label: '배치 인원', group: '인력', kind: 'slider', min: 1, max: 30, step: 1, unit: '명' },
      { key: 'secPerOrder', label: '오더당 표준 시간', group: '인력', kind: 'slider', min: 15, max: 150, step: 1, unit: '초' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'wipLimit', label: '존 최대 재공(WIP)', group: '제한', kind: 'slider', min: 10, max: 200, step: 5, unit: '건' },
    ],
  },
  AGV_FLEET: {
    type: 'AGV_FLEET', label: '이송 AMR/AGV 그룹', short: 'AMR', category: 'TRANSPORT',
    w: 8, h: 6, z: 0.3, color: '#10b981',
    ports: [inP('p_in_1', 1.5), { portId: 'p_in_2', direction: 'IN', offsetX: 4, offsetY: 6 }, outP('p_out_1', 8, 3)],
    params: { robotCount: 12, weightDistance: 0.4, weightStationVisit: 0.3, weightWaitTime: 0.3, maxSpeedMps: 1.5, deadlockSensitivity: 0.5, crossPriority: 'LOADED', chargeThresholdPct: 20, peakChargeThresholdPct: 15 },
    schema: [
      { key: 'robotCount', label: '로봇 대수', group: '플릿', kind: 'slider', min: 1, max: 40, step: 1, unit: '대' },
      { key: 'maxSpeedMps', label: '최대 속도', group: '플릿', kind: 'slider', min: 0.5, max: 3, step: 0.1, unit: 'm/s' },
      { key: 'weightDistance', label: '동선 최소화 가중치', group: '작업 할당 (합계 100%)', kind: 'slider', min: 0, max: 1, step: 0.05, help: '합계 100% 자동 정규화' },
      { key: 'weightStationVisit', label: '스테이션 방문 최소화', group: '작업 할당 (합계 100%)', kind: 'slider', min: 0, max: 1, step: 0.05 },
      { key: 'weightWaitTime', label: '대기시간 최소화', group: '작업 할당 (합계 100%)', kind: 'slider', min: 0, max: 1, step: 0.05, help: '스테이션 대기열이 짧은 쪽으로 우회' },
      { key: 'deadlockSensitivity', label: '교착 회피 민감도', group: '트래픽/배터리', kind: 'slider', min: 0, max: 1, step: 0.05, help: '높을수록 교착↓ 속도↓' },
      { key: 'crossPriority', label: '교차로 통행 우선순위', group: '트래픽/배터리', kind: 'select', options: [{ value: 'LOADED', label: '적재 로봇 우선' }, { value: 'DEADLINE', label: '마감 임박 우선' }] },
      { key: 'chargeThresholdPct', label: '충전 복귀 임계치(평시)', group: '트래픽/배터리', kind: 'slider', min: 5, max: 50, step: 1, unit: '%' },
      { key: 'peakChargeThresholdPct', label: '충전 복귀 임계치(피크)', group: '트래픽/배터리', kind: 'slider', min: 5, max: 50, step: 1, unit: '%' },
    ],
  },
  CONVEYOR: {
    type: 'CONVEYOR', label: '이송 컨베이어 (6m)', short: '컨베이어', category: 'TRANSPORT',
    w: 6, h: 1.2, z: 0.8, color: '#64748b',
    ports: [inP('p_in_1', 0.6), outP('p_out_1', 6, 0.6)],
    params: { speedMps: 1.2, maxCapacity: 50, sleepTimeoutSec: 30 },
    schema: [
      { key: 'speedMps', label: '벨트 속도', group: '운전', kind: 'slider', min: 0.3, max: 3, step: 0.1, unit: 'm/s' },
      { key: 'maxCapacity', label: '구간 최대 적재', group: '운전', kind: 'slider', min: 5, max: 100, step: 1, unit: '건' },
      { key: 'sleepTimeoutSec', label: '무화물 절전 전환', group: '운전', kind: 'slider', min: 5, max: 120, step: 5, unit: '초' },
    ],
  },
  SORTER: {
    type: 'SORTER', label: '루프 소터', short: '소터', category: 'SORT',
    w: 14, h: 14, z: 1.5, color: '#8b5cf6',
    ports: [inP('p_in_1', 1.5), inP('p_in_2', 12.5), outP('p_out_1', 14, 2), outP('p_out_2', 14, 7), outP('p_out_3', 14, 12)],
    params: { throughputPerMin: 90, chuteCapacity: 20, chuteWarnPct: 85, chuteSwitchPct: 95, maxRecirculation: 3, sleepTimeoutSec: 30 },
    schema: [
      { key: 'throughputPerMin', label: '처리 능력', group: '분류', kind: 'slider', min: 20, max: 240, step: 5, unit: '건/분' },
      { key: 'chuteCapacity', label: '슈트 용량', group: '슈트', kind: 'slider', min: 5, max: 60, step: 1, unit: '건' },
      { key: 'chuteWarnPct', label: '슈트 만재 경고', group: '슈트', kind: 'slider', min: 50, max: 99, step: 1, unit: '%' },
      { key: 'chuteSwitchPct', label: '대체 슈트 전환', group: '슈트', kind: 'slider', min: 50, max: 100, step: 1, unit: '%' },
      { key: 'maxRecirculation', label: '최대 루프 재순환', group: '리젝트', kind: 'slider', min: 0, max: 10, step: 1, unit: '회', help: '초과 시 리젝트 라인 배출' },
      { key: 'sleepTimeoutSec', label: '무화물 절전 전환', group: '운전', kind: 'slider', min: 5, max: 120, step: 5, unit: '초' },
    ],
  },
  GTP_STATION: {
    type: 'GTP_STATION', label: 'GTP 피킹 스테이션', short: 'GTP', category: 'PICK',
    workstation: { posture: 'STANDING', workersPerStation: 1, inductionSide: 'FRONT' },
    w: 6, h: 5, z: 2, color: '#ec4899',
    ports: [inP('p_in_1', 2.5), outP('p_out_1', 6, 2.5)],
    params: { workers: 6, secPerBox: 18, workerLevel: 'MID', wipLimit: 40, wCutoff: 0.4, wSameSku: 0.3, wBoxSpec: 0.3 },
    schema: [
      { key: 'workers', label: '배치 인원', group: '인력', kind: 'slider', min: 1, max: 20, step: 1, unit: '명' },
      { key: 'secPerBox', label: '표준 처리속도', group: '인력', kind: 'slider', min: 5, max: 60, step: 1, unit: '초/박스' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'wipLimit', label: '존 최대 재공(WIP)', group: '제한', kind: 'slider', min: 5, max: 120, step: 1, unit: '건' },
      { key: 'wCutoff', label: '배칭: 마감 임박순', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
      { key: 'wSameSku', label: '배칭: 동일 SKU 집중', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
      { key: 'wBoxSpec', label: '배칭: 박스 규격순', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
    ],
  },
  QPS_ZONE: {
    type: 'QPS_ZONE', label: 'QPS/DPS 피킹 존', short: 'QPS', category: 'PICK',
    w: 6, h: 5, z: 1.4, color: '#d946ef',
    ports: [inP('p_in_1', 2.5), outP('p_out_1', 6, 2.5)],
    params: { workers: 6, secPerBox: 22, workerLevel: 'MID', wipLimit: 40, wCutoff: 0.4, wSameSku: 0.3, wBoxSpec: 0.3 },
    schema: [
      { key: 'workers', label: '배치 인원', group: '인력', kind: 'slider', min: 1, max: 20, step: 1, unit: '명' },
      { key: 'secPerBox', label: '표준 처리속도', group: '인력', kind: 'slider', min: 5, max: 60, step: 1, unit: '초/박스' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'wipLimit', label: '존 최대 재공(WIP)', group: '제한', kind: 'slider', min: 5, max: 120, step: 1, unit: '건' },
      { key: 'wCutoff', label: '배칭: 마감 임박순', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
      { key: 'wSameSku', label: '배칭: 동일 SKU 집중', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
      { key: 'wBoxSpec', label: '배칭: 박스 규격순', group: '오더 배칭 가중치', kind: 'slider', min: 0, max: 1, step: 0.05 },
    ],
  },
  PACKING: {
    type: 'PACKING', label: '제함/오토배거', short: '포장', category: 'PACK',
    w: 7, h: 3, z: 1.8, color: '#14b8a6',
    ports: [inP('p_in_1', 1.5), outP('p_out_1', 7, 1.5)],
    params: { lanes: 3, secPerBox: 9, boxRule: 'MIN_VOLUME', materialWarnPct: 15 },
    schema: [
      { key: 'lanes', label: '포장 라인 수', group: '운전', kind: 'slider', min: 1, max: 8, step: 1, unit: '라인' },
      { key: 'secPerBox', label: '박스당 포장 시간', group: '운전', kind: 'slider', min: 3, max: 40, step: 1, unit: '초' },
      { key: 'boxRule', label: '박스 추천 기준', group: '박스/포장재', kind: 'select', options: [{ value: 'MIN_VOLUME', label: '최소 체적 우선 (+포장시간)' }, { value: 'STANDARD', label: '표준 박스 고정 우선' }] },
      { key: 'materialWarnPct', label: '포장재 잔량 경고', group: '박스/포장재', kind: 'slider', min: 5, max: 50, step: 1, unit: '%' },
    ],
  },
  PALLETIZER: {
    type: 'PALLETIZER', label: '로봇 팔레타이저', short: '팔레타이저', category: 'PACK',
    w: 6, h: 6, z: 2.5, color: '#f97316',
    ports: [inP('p_in_1', 3), outP('p_out_1', 6, 3)],
    params: { pattern: 'CROSS', maxHeightM: 1.8, maxWeightKg: 800, mixedAllowed: true, secPerBox: 8 },
    schema: [
      { key: 'secPerBox', label: '박스당 적재 시간', group: '운전', kind: 'slider', min: 3, max: 30, step: 1, unit: '초' },
      { key: 'pattern', label: '적재 패턴', group: '적재', kind: 'select', options: [{ value: 'CROSS', label: '교차 적재 (안정)' }, { value: 'COLUMN', label: '수직 적재 (고속)' }] },
      { key: 'maxHeightM', label: '최대 적재 높이', group: '적재', kind: 'slider', min: 0.8, max: 2.4, step: 0.1, unit: 'm' },
      { key: 'maxWeightKg', label: '최대 적재 중량', group: '적재', kind: 'slider', min: 200, max: 1500, step: 50, unit: 'kg' },
      { key: 'mixedAllowed', label: '혼적 허용', group: '적재', kind: 'toggle' },
    ],
  },
  PALLET_RACK: {
    type: 'PALLET_RACK', label: '팔레트랙 (파라메트릭)', short: '랙', category: 'STORAGE',
    w: 27, h: 2.5, z: 7.5, color: '#a16207', parametric: true,
    ports: [],
    params: { bays: 10, bayWidthM: 2.7, depthM: 1.1, backToBack: true, levels: 5, levelHeightM: 1.5, aisleM: 3.2, forklifts: 2, forkSpeedMps: 2.2, liftSpeedMps: 0.4, handlingSec: 30 },
    schema: [
      { key: 'bays', label: '베이 수', group: '랙 형상', kind: 'slider', min: 1, max: 40, step: 1, unit: '베이' },
      { key: 'bayWidthM', label: '베이 폭', group: '랙 형상', kind: 'slider', min: 1.8, max: 3.6, step: 0.1, unit: 'm' },
      { key: 'depthM', label: '랙 깊이', group: '랙 형상', kind: 'slider', min: 0.8, max: 1.6, step: 0.05, unit: 'm' },
      { key: 'backToBack', label: '복열(Back-to-Back)', group: '랙 형상', kind: 'toggle' },
      { key: 'levels', label: '단 수', group: '랙 형상', kind: 'slider', min: 1, max: 10, step: 1, unit: '단' },
      { key: 'levelHeightM', label: '단 높이', group: '랙 형상', kind: 'slider', min: 0.8, max: 2.5, step: 0.1, unit: 'm' },
      { key: 'aisleM', label: '지게차 통로 폭', group: '랙 형상', kind: 'slider', min: 1.8, max: 5, step: 0.1, unit: 'm', help: '정면 FORKLIFT 클리어런스로 검증' },
      { key: 'forklifts', label: '지게차/오더피커 대수', group: '운영', kind: 'slider', min: 1, max: 10, step: 1, unit: '대' },
      { key: 'forkSpeedMps', label: '주행 속도', group: '운영', kind: 'slider', min: 0.8, max: 4, step: 0.1, unit: 'm/s' },
      { key: 'liftSpeedMps', label: '리프트 속도', group: '운영', kind: 'slider', min: 0.1, max: 1, step: 0.05, unit: 'm/s' },
      { key: 'handlingSec', label: '하역 처리 시간', group: '운영', kind: 'slider', min: 5, max: 120, step: 5, unit: '초' },
    ],
  },
  WORKBENCH: {
    type: 'WORKBENCH', label: '작업대 (검수/합포)', short: '작업대', category: 'PICK',
    w: 3, h: 1.5, z: 0.9, color: '#0ea5e9',
    ports: [{ portId: 'p_in_1', direction: 'IN', offsetX: 0, offsetY: 0.75 }, { portId: 'p_out_1', direction: 'OUT', offsetX: 3, offsetY: 0.75 }],
    params: { workers: 2, workerLevel: 'MID', fatiguePct: 12, wipLimit: 20 },
    schema: [
      { key: 'workers', label: '작업 위치(인원) 수', group: '인력', kind: 'slider', min: 1, max: 12, step: 1, unit: '명', help: '노드 1개를 동일 작업대 N면의 뱅크로 취급' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'fatiguePct', label: '피로도 보정(4h)', group: '인력', kind: 'slider', min: 0, max: 40, step: 1, unit: '%' },
      { key: 'wipLimit', label: '최대 재공', group: '제한', kind: 'slider', min: 2, max: 80, step: 1, unit: '건' },
    ],
    process: [{ step: 'SCAN', label: '스캔', fixedSec: 3 }, { step: 'CHECK', label: '검수', perUnitSec: 2.5 }, { step: 'HANDOVER', label: '인계', fixedSec: 4 }],
    workstation: { posture: 'STANDING', workersPerStation: 1, inductionSide: 'FRONT' },
  },
  DPS_ZONE: {
    type: 'DPS_ZONE', label: 'DPS 피킹 존 (릴레이)', short: 'DPS', category: 'PICK',
    w: 12, h: 3, z: 2, color: '#e11d48',
    ports: [{ portId: 'p_in_1', direction: 'IN', offsetX: 0, offsetY: 1.5 }, { portId: 'p_out_1', direction: 'OUT', offsetX: 12, offsetY: 1.5 }],
    params: { zones: 4, workerLevel: 'MID', fatiguePct: 10, wipLimit: 30 },
    schema: [
      { key: 'zones', label: '존(작업자) 수', group: '구성', kind: 'slider', min: 1, max: 12, step: 1, unit: '존' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'fatiguePct', label: '피로도 보정(4h)', group: '인력', kind: 'slider', min: 0, max: 40, step: 1, unit: '%' },
      { key: 'wipLimit', label: '최대 재공', group: '제한', kind: 'slider', min: 5, max: 120, step: 1, unit: '토트' },
    ],
    process: [{ step: 'LIGHT_PICK', label: '표시기 피킹', perLineSec: 6, perUnitSec: 1.2 }, { step: 'CONFIRM', label: '완료 버튼', fixedSec: 1 }],
    workstation: { posture: 'STANDING', workersPerStation: 1, inductionSide: 'FRONT' },
  },
  DAS_WALL: {
    type: 'DAS_WALL', label: 'DAS 분배 월 (Put Wall)', short: 'DAS', category: 'SORT',
    w: 6, h: 2, z: 2.2, color: '#7c3aed',
    ports: [{ portId: 'p_in_1', direction: 'IN', offsetX: 0, offsetY: 1 }, { portId: 'p_out_1', direction: 'OUT', offsetX: 6, offsetY: 1 }],
    params: { workers: 2, slots: 48, workerLevel: 'MID', fatiguePct: 10, wipLimit: 60 },
    schema: [
      { key: 'workers', label: '투입 인원', group: '인력', kind: 'slider', min: 1, max: 8, step: 1, unit: '명' },
      { key: 'slots', label: '슬롯(오더 셀) 수', group: '구성', kind: 'slider', min: 8, max: 200, step: 4, unit: '셀' },
      { key: 'workerLevel', label: '숙련도 등급', group: '인력', kind: 'select', options: LEVELS },
      { key: 'fatiguePct', label: '피로도 보정(4h)', group: '인력', kind: 'slider', min: 0, max: 40, step: 1, unit: '%' },
      { key: 'wipLimit', label: '최대 재공', group: '제한', kind: 'slider', min: 5, max: 200, step: 1, unit: '건' },
    ],
    process: [{ step: 'SCAN', label: '상품 스캔', perUnitSec: 1.5 }, { step: 'PUT', label: '셀 투입(표시등)', perUnitSec: 2.5 }],
    workstation: { posture: 'STANDING', workersPerStation: 1, inductionSide: 'FRONT' },
  },
  GTP_AMR: {
    type: 'GTP_AMR', label: 'GTP AMR (선반 운반형)', short: 'GTP-AMR', category: 'STORAGE',
    w: 16, h: 12, z: 2.2, color: '#0d9488',
    ports: [{ portId: 'p_out_1', direction: 'OUT', offsetX: 16, offsetY: 6 }],
    params: { robots: 20, pods: 300, podHitRate: 1.6, maxSpeedMps: 1.5, podLiftSec: 4 },
    schema: [
      { key: 'robots', label: '로봇 대수', group: '플릿', kind: 'slider', min: 1, max: 80, step: 1, unit: '대' },
      { key: 'pods', label: '선반(포드) 수', group: '보관', kind: 'slider', min: 20, max: 1500, step: 10, unit: '개' },
      { key: 'podHitRate', label: '포드당 히트 라인', group: '보관', kind: 'slider', min: 1, max: 5, step: 0.1, help: '한 번 가져온 선반에서 처리되는 평균 라인 수 (슬로팅 품질)' },
      { key: 'maxSpeedMps', label: '최대 속도', group: '플릿', kind: 'slider', min: 0.5, max: 3, step: 0.1, unit: 'm/s' },
      { key: 'podLiftSec', label: '선반 리프트 시간', group: '플릿', kind: 'slider', min: 1, max: 15, step: 0.5, unit: '초' },
    ],
  },
  CHARGER: {
    type: 'CHARGER', label: '로봇 충전소', short: '충전소', category: 'AUX',
    w: 4, h: 3, z: 0.5, color: '#22c55e',
    ports: [],
    params: { chargerSlots: 6 },
    schema: [{ key: 'chargerSlots', label: '충전 슬롯 수', group: '충전', kind: 'slider', min: 1, max: 20, step: 1, unit: '개' }],
  },
  PICK_CREW: {
    type: 'PICK_CREW', label: '카트 피킹 작업조', short: '작업조', category: 'MANUAL',
    w: 4, h: 3, z: 1.1, color: '#14b8a6',
    ports: [outP('p_out_1', 4, 1.5)],
    params: { workers: 6, walkSpeedMps: 1.25, cartSpeedMps: 0.85, cartCapacity: 4, batchWaitSec: 45, pickSecPerLine: 14, pickSecPerUnit: 2.5, dropSecPerOrder: 8, dropFixedSec: 20, routing: 'NEAREST', workerLevel: 'MID', fatiguePct: 12 },
    schema: [
      { key: 'workers', label: '작업자 수', group: '인력', kind: 'slider', min: 1, max: 24, step: 1, unit: '명' },
      { key: 'workerLevel', label: '숙련도', group: '인력', kind: 'select', options: LEVELS },
      { key: 'fatiguePct', label: '피로 저하 (4h)', group: '인력', kind: 'slider', min: 0, max: 30, step: 1, unit: '%' },
      { key: 'walkSpeedMps', label: '보행 속도 (빈손)', group: '이동', kind: 'slider', min: 0.6, max: 1.6, step: 0.05, unit: 'm/s' },
      { key: 'cartSpeedMps', label: '카트 견인 속도', group: '이동', kind: 'slider', min: 0.4, max: 1.4, step: 0.05, unit: 'm/s' },
      { key: 'routing', label: '피킹 동선', group: '이동', kind: 'select', options: [{ value: 'NEAREST', label: '최근접 순회' }, { value: 'S_SHAPE', label: 'S자 통로 순회' }] },
      { key: 'pickSecPerLine', label: '로케이션 체류 (라인당)', group: '체류', kind: 'slider', min: 4, max: 60, step: 1, unit: '초' },
      { key: 'pickSecPerUnit', label: '집품 (개당)', group: '체류', kind: 'slider', min: 0.5, max: 10, step: 0.5, unit: '초' },
      { key: 'dropFixedSec', label: '인계 고정 시간', group: '체류', kind: 'slider', min: 0, max: 120, step: 5, unit: '초' },
      { key: 'dropSecPerOrder', label: '인계 (오더당)', group: '체류', kind: 'slider', min: 0, max: 30, step: 1, unit: '초' },
      { key: 'cartCapacity', label: '카트 적재 오더 수', group: '배치', kind: 'slider', min: 1, max: 12, step: 1, unit: '건' },
      { key: 'batchWaitSec', label: '배치 대기 한도', group: '배치', kind: 'slider', min: 0, max: 300, step: 5, unit: '초' },
    ],
    workstation: { posture: 'STANDING', inductionSide: 'FRONT' },
  },
}

export const EQUIP_ORDER: EquipType[] = ['PALLET_RACK', 'ASRS_SHUTTLE', 'GTP_AMR', 'MANUAL_ZONE', 'PICK_CREW', 'AGV_FLEET', 'CHARGER', 'CONVEYOR', 'SORTER', 'GTP_STATION', 'QPS_ZONE', 'DPS_ZONE', 'DAS_WALL', 'WORKBENCH', 'PACKING', 'PALLETIZER']

export const DEFAULT_GLOBAL: GlobalParams = {
  autoZoneRatioPct: 75, manualZoneRatioPct: 25, subWaveSize: 500, nextWaveReleasePct: 80,
  urgentBufferPct: 10, urgentPreemptMode: 'IMMEDIATE_INTERRUPT',
  aisleCapPerson: 4, aisleCapVehicle: 1, noMixAisle: true, deadlockSec: 15, replanSec: 4,
  shiftStartMin: 540, shiftEndMin: 1080, breakMode: 'ALL', laborEffPct: 100, mtbfH: 0, mttrMin: 15,
  breaks: [{ startMin: 720, durMin: 60, label: '점심' }, { startMin: 900, durMin: 10, label: '휴게' }],
}

export const HEALTH_BASE: Record<EquipType, { vib: number; cur: number; temp: number }> = {
  ASRS_SHUTTLE: { vib: 2.2, cur: 14, temp: 46 }, MANUAL_ZONE: { vib: 0, cur: 0, temp: 25 },
  AGV_FLEET: { vib: 1.4, cur: 9, temp: 38 }, CONVEYOR: { vib: 2.0, cur: 6, temp: 42 },
  SORTER: { vib: 2.6, cur: 18, temp: 48 }, GTP_STATION: { vib: 1.2, cur: 5, temp: 35 },
  QPS_ZONE: { vib: 0.8, cur: 3, temp: 30 }, PACKING: { vib: 1.8, cur: 8, temp: 40 },
  PALLETIZER: { vib: 2.4, cur: 22, temp: 50 }, CHARGER: { vib: 0, cur: 3, temp: 30 },
  PALLET_RACK: { vib: 0, cur: 0, temp: 25 }, WORKBENCH: { vib: 0.4, cur: 1, temp: 28 }, DPS_ZONE: { vib: 0.6, cur: 2, temp: 30 },
  DAS_WALL: { vib: 0.5, cur: 2, temp: 30 }, GTP_AMR: { vib: 1.5, cur: 10, temp: 38 }, PICK_CREW: { vib: 0, cur: 0, temp: 25 },
}
