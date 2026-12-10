export type EquipType =
  | 'ASRS_SHUTTLE' | 'MANUAL_ZONE' | 'AGV_FLEET' | 'CONVEYOR' | 'SORTER'
  | 'GTP_STATION' | 'QPS_ZONE' | 'PACKING' | 'PALLETIZER' | 'CHARGER'
  | 'PALLET_RACK' | 'WORKBENCH' | 'DPS_ZONE' | 'DAS_WALL' | 'GTP_AMR' | 'PICK_CREW'

export type Category = 'STORAGE' | 'MANUAL' | 'TRANSPORT' | 'SORT' | 'PICK' | 'PACK' | 'AUX'
export type Rotation = 0 | 90 | 180 | 270
export type Params = Record<string, number | string | boolean>

export type Carrier = 'TOTE' | 'CARTON' | 'PALLET' | 'POD' | 'ANY'
export interface Port { portId: string; direction: 'IN' | 'OUT'; offsetX: number; offsetY: number; carrier?: Carrier }
export interface Obstacle { id: string; type: 'PILLAR'; x: number; y: number; w: number; h: number }
export interface Wall { x1: number; y1: number; x2: number; y2: number }

export interface HealthInit { status?: HealthLevel; vibrationLevel?: number; predictedRulHours?: number; score?: number }
export type HealthLevel = 'OK' | 'WARNING' | 'CRITICAL' | 'FAULT'

export interface EquipNode {
  id: string; type: EquipType; name: string
  modelId: string                // 제조사 모델 ID (레지스트리)
  x: number; y: number; rotation: Rotation
  ports: Port[]
  parameters: Params
  health?: HealthInit
}
export interface Edge { id: string; fromNode: string; fromPort: string; toNode: string; toPort: string; snapped: boolean }

export interface Background { dataUrl: string; widthPx: number; heightPx: number; metersPerPixel: number; opacity: number }

export interface WarehouseLayout {
  scaleMeterPerPixel: number
  widthMeters: number; heightMeters: number
  minAisleMeters: number
  obstacles: Obstacle[]
  walls: Wall[]
  nodes: EquipNode[]
  edges: Edge[]
  background?: Background
}

export type PreemptMode = 'IMMEDIATE_INTERRUPT' | 'SEQUENTIAL'
export interface GlobalParams {
  autoZoneRatioPct: number; manualZoneRatioPct: number
  subWaveSize: number; nextWaveReleasePct: number
  urgentBufferPct: number; urgentPreemptMode: PreemptMode
  // 교통 규칙 (작업자·지게차·AMR 공용 통로)
  aisleCapPerson?: number; aisleCapVehicle?: number; noMixAisle?: boolean; deadlockSec?: number; replanSec?: number
  // 근무 조건 (시각은 자정 기준 분)
  shiftStartMin?: number; shiftEndMin?: number
  breaks?: BreakSlot[]; breakMode?: 'ALL' | 'STAGGER'
  // 현장 보정·가용도
  laborEffPct?: number            // 작업 효율 계수(%) — 현장 실적 보정 결과. 100 = 모델 표준시간
  mtbfH?: number; mttrMin?: number // 자동 설비 무작위 정지: 평균 고장 간격(시간)·평균 복구(분). 0 = 미반영
}
/** 휴게: ALL = 전원 동시, STAGGER = 절반씩 교대 */
export interface BreakSlot { startMin: number; durMin: number; label?: string }
export interface CarrierCut { name: string; cutoffMin: number; sharePct: number }
/** 오더 프로파일: 고객 출고 특성 요약 → 오더 생성 */
export interface OrderProfile {
  preset: string
  total: number; peakFactor: number
  lineMix: number[]              // 라인 수 1·2·3·4·5·6+ 비중(%)
  unitsPerLine: number
  abc: [number, number, number]  // A·B·C 등급 주문 비중(%)
  irregularPct: number; urgentPct: number
  preReleasedPct: number         // 근무 시작 전 누적 접수분(%)
  hourly: number[]               // 근무 시작부터 시간대별 유입 비중
  carriers: CarrierCut[]
  seed: number
}

export type OrderStatus = 'WAITING' | 'IN_PROGRESS' | 'DONE' | 'EXCEPTION'
export interface Order {
  orderId: string; priority: 'URGENT' | 'NORMAL'
  cutoffSec: number          // 시뮬레이션 시작 기준 마감(초)
  orderType: 'SINGLE' | 'MULTI_LINE'
  lines: number; units?: number; skuClass: 'A' | 'B' | 'C'; skuKey: number; boxType: number
  irregular: boolean; volumeL: number; weightKg: number
  batchNo: number
  arriveSec: number         // 시뮬레이션 내 하달 시각(정기=0, 긴급=수시)
  arriveAbs?: number; cutoffAbs?: number   // 자정 기준 초 (근무 시작 시각 변경 시 재계산 기준)
  carrier?: string
  assignedZone?: string
  status: OrderStatus
}

export interface BatchConfig { round: number; count: number; urgentPct: number; cutoffMin: number }

export type Mode = 'DESIGN' | 'CONFIG' | 'LIVE' | 'SIM'
export type ViewMode = '2D' | 'ISO'

export interface Alarm {
  id: number; t: number; level: 'INFO' | 'WARNING' | 'CRITICAL'
  nodeId?: string; msg: string; guide?: string; active: boolean
}
