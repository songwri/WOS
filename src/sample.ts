import { deriveEdges, makeFromModel, makeNode, portWorld, resetIdSeq } from './geometry'
import { genericId } from './models/registry'
import type { EquipNode, EquipType, Rotation, WarehouseLayout } from './types'

/** 기존 노드의 OUT 포트에 새 노드의 IN 포트가 정확히 일치하도록 배치(자석 결합). typeOrModel: 클래스 또는 모델 ID */
export const attach = (nodes: EquipNode[], id: string, typeOrModel: EquipType | string, from: EquipNode, fromPort: string, toPort: string, rot: Rotation = 0, name?: string, overrides: Record<string, number | string | boolean> = {}) => {
  const fp = from.ports.find(p => p.portId === fromPort)
  if (!fp) throw new Error(`${from.id}에 포트 ${fromPort} 없음`)
  const w = portWorld(from, fp)
  const modelId = typeOrModel.includes('.') ? typeOrModel : genericId(typeOrModel as EquipType)
  const tmp = makeFromModel(modelId, 0, 0, rot, id, name, nodes, overrides)
  const tp = tmp.ports.find(p => p.portId === toPort)
  if (!tp) throw new Error(`${modelId}에 포트 ${toPort} 없음`)
  const o = portWorld(tmp, tp)
  tmp.x = +(w.x - o.x).toFixed(3); tmp.y = +(w.y - o.y).toFixed(3)
  nodes.push(tmp)
  return tmp
}

export const buildSampleLayout = (): WarehouseLayout => {
  resetIdSeq()
  const nodes: EquipNode[] = []
  const place = (type: EquipType, x: number, y: number, id: string, name: string, rot: Rotation = 0) => { const n = makeNode(type, x, y, rot, id, name); nodes.push(n); return n }

  // 라인 A : AS/RS → AMR → GTP → 컨베이어 → 소터 → 포장(3) / 팔레타이저
  const asrs1 = place('ASRS_SHUTTLE', 4, 2, 'eq_asrs_01', '4-Way 셔틀 랙 1호기')
  const agv = attach(nodes, 'eq_agv_fleet_01', 'AGV_FLEET', asrs1, 'p_out_1', 'p_in_1', 0, '이송 AMR 그룹 A')
  const gtp1 = attach(nodes, 'eq_gtp_01', 'GTP_STATION', agv, 'p_out_1', 'p_in_1', 0, 'GTP 스테이션 1')
  const conv1 = attach(nodes, 'eq_conveyor_01', 'CONVEYOR', gtp1, 'p_out_1', 'p_in_1', 0, '메인 이송 컨베이어 1')
  const sorter = attach(nodes, 'eq_sorter_01', 'SORTER', conv1, 'p_out_1', 'p_in_1', 0, '루프 소터 1')
  attach(nodes, 'eq_packing_01', 'PACKING', sorter, 'p_out_1', 'p_in_1', 0, '제함기/오토배거 1')
  attach(nodes, 'eq_packing_02', 'PACKING', sorter, 'p_out_2', 'p_in_1', 0, '제함기/오토배거 2')
  const pack3 = attach(nodes, 'eq_packing_03', 'PACKING', sorter, 'p_out_3', 'p_in_1', 0, '제함기/오토배거 3')
  attach(nodes, 'eq_palletizer_01', 'PALLETIZER', pack3, 'p_out_1', 'p_in_1', 0, '로봇 팔레타이저 1')

  // 라인 B : 수작업 존 → 컨베이어 → 소터 입력2
  const sIn2 = sorter.ports.find(p => p.portId === 'p_in_2')!
  const sw = portWorld(sorter, sIn2)
  const conv3 = makeNode('CONVEYOR', sw.x - 6, sw.y - 0.6, 0, 'eq_conveyor_03', '수작업 합류 컨베이어')
  nodes.push(conv3)
  const manual = makeNode('MANUAL_ZONE', conv3.x - 8, sw.y - 4, 0, 'eq_manual_01', '수작업 피킹 존 1')
  nodes.push(manual)

  // 라인 C : AS/RS 2호기 → 컨베이어 → QPS → 포장 (독립 라인)
  const asrs2 = place('ASRS_SHUTTLE', 4, 32, 'eq_asrs_02', '4-Way 셔틀 랙 2호기')
  const conv2 = attach(nodes, 'eq_conveyor_02', 'CONVEYOR', asrs2, 'p_out_1', 'p_in_1', 0, '이송 컨베이어 2')
  const qps = attach(nodes, 'eq_qps_01', 'QPS_ZONE', conv2, 'p_out_1', 'p_in_1', 0, 'QPS 피킹 존 1')
  attach(nodes, 'eq_packing_04', 'PACKING', qps, 'p_out_1', 'p_in_1', 0, '제함기/오토배거 4')
  place('CHARGER', 17, 12, 'eq_charger_01', 'AMR 충전소')

  nodes.find(n => n.id === 'eq_conveyor_01')!.health = { status: 'WARNING', vibrationLevel: 4.8, predictedRulHours: 18, score: 52 }

  return {
    scaleMeterPerPixel: 0.05, widthMeters: 80, heightMeters: 50, minAisleMeters: 2.5,
    obstacles: [
      { id: 'col_01', type: 'PILLAR', x: 20, y: 24, w: 1.2, h: 1.2 },
      { id: 'col_02', type: 'PILLAR', x: 40, y: 24, w: 1.2, h: 1.2 },
      { id: 'col_03', type: 'PILLAR', x: 60, y: 24, w: 1.2, h: 1.2 },
      { id: 'col_04', type: 'PILLAR', x: 20, y: 44, w: 1.2, h: 1.2 },
      { id: 'col_05', type: 'PILLAR', x: 60, y: 44, w: 1.2, h: 1.2 },
    ],
    walls: [
      { x1: 0, y1: 0, x2: 80, y2: 0 }, { x1: 80, y1: 0, x2: 80, y2: 50 },
      { x1: 80, y1: 50, x2: 0, y2: 50 }, { x1: 0, y1: 50, x2: 0, y2: 0 },
    ],
    nodes, edges: deriveEdges(nodes),
  }
}
