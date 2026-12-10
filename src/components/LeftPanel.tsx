import { ChevronRight, Download, FileText, FileCode2, FilePlus2, FileUp, Image as ImageIcon, Rocket, Ruler, Siren, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { CATALOG, EQUIP_ORDER } from '../catalog'
import { virtualDxfText } from '../dxfSample'
import { listModels, loadErrors, modelTemplate, vendors } from '../models/registry'
import type { OutputRule } from '../models/schema'
import { fmtClock, fmtDur, profileSummary } from '../orders'
import { activeEngine, useWos } from '../store'
import { STATE_COLOR, STATE_KO } from '../crew'
import { ProfileEditor, ShiftEditor } from './OrderSetup'
import { CalibPanel, ScenarioPanel, SizingPanel } from './Persuade'
import { Btn, FileBtn, KV, Meta, NumInput, Section, Slider, Tabs, selectCls } from './ui'

const TABS = {
  DESIGN: [['lib', '라이브러리'], ['import', '도면'], ['space', '공간·랙']],
  CONFIG: [['input', '오더'], ['shift', '근무'], ['calib', '보정'], ['profile', '요약'], ['list', '목록']],
  SIM: [['run', '실행'], ['compare', '비교'], ['sizing', '산정'], ['bottleneck', '병목'], ['advice', '개선안']],
  LIVE: [['ops', '운영'], ['log', '이벤트']],
} as const

export default function LeftPanel() {
  const mode = useWos(s => s.mode)
  const [tab, setTab] = useState<Record<string, string>>({ DESIGN: 'lib', CONFIG: 'input', SIM: 'run', LIVE: 'ops' })
  const t = tab[mode]
  return (
    <div className="flex w-[288px] shrink-0 flex-col border-r border-white/[0.06] bg-slate-900 text-slate-100">
      <Tabs<string> items={TABS[mode]} value={t} onChange={v => setTab({ ...tab, [mode]: v })} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === 'DESIGN' && (t === 'lib' ? <Library /> : t === 'import' ? <><DxfSection /><ImageSection /></> : <><SpaceSection /><RackGen /></>)}
        {mode === 'CONFIG' && <Config tab={t} />}
        {mode === 'SIM' && <Sim tab={t} />}
        {mode === 'LIVE' && <Live tab={t} />}
      </div>
    </div>
  )
}

function ImageSection() {
  const s = useWos()
  const [dist, setDist] = useState(10)
  const bg = s.layout.background
  const onImage = (f: File) => {
    const r = new FileReader()
    r.onload = () => {
      const url = r.result as string
      const img = new Image()
      img.onload = () => {
        const mpp = s.layout.widthMeters / img.width
        s.setBackground({ dataUrl: url, widthPx: img.width, heightPx: img.height, metersPerPixel: mpp, opacity: 0.55 })
        s.toastMsg('배경 이미지 불러옴 · 2점 축척 보정 필요')
      }
      img.src = url
    }
    r.readAsDataURL(f)
  }
  const applyCalib = () => {
    if (!bg || s.calib.pts.length < 2) return
    const [a, b] = s.calib.pts
    const px = Math.hypot(a.x - b.x, a.y - b.y) / bg.metersPerPixel
    s.setBackground({ ...bg, metersPerPixel: dist / px })
    s.setCalib({ calibrating: 0, pts: [] })
    s.toastMsg(`축척 보정 완료: 1px = ${(dist / px).toFixed(4)}m`)
  }
  return (
    <Section title="배경 이미지 · 축척">
      <div className="flex flex-col gap-2">
        <div className="flex gap-1"><FileBtn accept="image/*" onFile={onImage} title="PNG/JPG 도면 (PDF는 PNG로 변환)"><ImageIcon size={14} strokeWidth={1.5} />이미지 불러오기</FileBtn>
          {bg && <Btn tone="ghost" onClick={() => s.setBackground(undefined)} title="배경 제거"><Trash2 size={14} strokeWidth={1.5} /></Btn>}</div>
        {bg && (
          <>
            <KV k="축척" v={`${bg.metersPerPixel.toFixed(4)} m/px`} />
            <Slider label="불투명도" value={bg.opacity} min={0.1} max={1} step={0.05} pct onChange={v => s.setBackground({ ...bg, opacity: v })} />
            {s.calib.calibrating === 0 ? (
              <Btn className="w-full" onClick={() => s.setCalib({ calibrating: 1, pts: [] })}><Ruler size={14} strokeWidth={1.5} />2점 축척 보정</Btn>
            ) : (
              <div className="space-y-2">
                <KV k="보정 기준점" v={`${s.calib.pts.length} / 2`} tone={s.calib.pts.length < 2 ? 'warn' : 'good'} />
                <NumInput label="실측 거리 (m)" value={dist} onChange={setDist} min={0.1} step={0.5} />
                <div className="flex gap-1"><Btn tone="primary" className="flex-1" disabled={s.calib.pts.length < 2} onClick={applyCalib}>적용</Btn><Btn tone="ghost" onClick={() => s.setCalib({ calibrating: 0, pts: [] })}>취소</Btn></div>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  )
}

function SpaceSection() {
  const s = useWos()
  return (
    <Section title="공간">
      <div className="space-y-2">
        <NumInput label="가로 (m)" value={s.layout.widthMeters} min={20} max={300} onChange={v => s.setLayoutProp({ widthMeters: v })} />
        <NumInput label="세로 (m)" value={s.layout.heightMeters} min={20} max={300} onChange={v => s.setLayoutProp({ heightMeters: v })} />
        <NumInput label="최소 로봇 통로 (m)" value={s.layout.minAisleMeters} min={1} max={6} step={0.1} onChange={v => s.setLayoutProp({ minAisleMeters: v })} />
      </div>
    </Section>
  )
}

const POSTURE: Record<string, string> = { STANDING: '입식', SITTING: '좌식', NONE: '' }
const CONF: Record<string, string> = { DATASHEET: '데이터시트', FIELD_MEASURED: '현장 실측', ASSUMED: '가정값' }

function Library() {
  const s = useWos()
  void s.modelsVer
  const [vendor, setVendor] = useState('ALL')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({ DAS_WALL: true, DPS_ZONE: true, GTP_STATION: true })
  const [errs, setErrs] = useState<string[] | null>(null)
  const all = listModels()
  const shown = all.filter(m => (vendor === 'ALL' || m.vendor === vendor) && (!q || `${m.name} ${m.vendor} ${m.modelId}`.toLowerCase().includes(q.toLowerCase())))
  const onModel = async (f: File) => {
    try { const e = s.uploadModel(JSON.parse(await f.text())); setErrs(e); if (!e) s.toastMsg('모델 등록 완료 · 스키마 검증 통과') } catch (e) { setErrs([(e as Error).message]) }
  }
  const dlTemplate = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(modelTemplate(), null, 2)], { type: 'application/json' })); a.download = 'model-template.json'; a.click()
  }
  return (
    <Section title="설비 모델" right={<span className="font-mono font-normal text-slate-500">{shown.length} / {all.length}</span>}>
      <div className="mb-2 flex gap-1">
        <select value={vendor} onChange={e => setVendor(e.target.value)} className={`w-[46%] ${selectCls}`}>
          <option value="ALL">전체 제조사</option>{vendors().map(v => <option key={v}>{v}</option>)}
        </select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="검색" className="h-8 w-[54%] rounded-lg border border-white/[0.08] bg-slate-800 px-2 text-xs placeholder:text-slate-500 focus:border-white/20 focus:outline-none" />
      </div>
      <div className="space-y-1">
        {EQUIP_ORDER.map(t => {
          const ms = shown.filter(m => m.class === t)
          if (!ms.length) return null
          const isOpen = open[t] ?? !!q
          return (
            <div key={t}>
              <button onClick={() => setOpen({ ...open, [t]: !isOpen })} className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-slate-200 transition-colors duration-150 hover:bg-slate-800">
                <ChevronRight size={14} strokeWidth={1.5} className={`text-slate-500 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} /><span className="h-2 w-2 rounded-sm" style={{ background: CATALOG[t].color }} />{CATALOG[t].label}<span className="ml-auto font-mono text-[11px] font-normal text-slate-500">{ms.length}</span>
              </button>
              {isOpen && (
                <div className="ml-4 space-y-1 py-1">
                  {ms.map(m => {
                    const ins = m.ports.filter(p => p.direction === 'IN').map(p => p.carrier), outs = m.ports.filter(p => p.direction === 'OUT').map(p => p.carrier)
                    return (
                      <div key={m.modelId} draggable onDragStart={e => e.dataTransfer.setData('equip/model', m.modelId)}
                        onClick={() => s.addNode(m.modelId, s.layout.widthMeters / 2, s.layout.heightMeters / 2)} title={m.description}
                        className="cursor-grab rounded-lg border border-white/[0.06] bg-slate-800 px-3 py-2 text-[11px] transition-colors duration-150 hover:border-white/20 active:cursor-grabbing">
                        <div className="text-xs font-medium leading-4 text-slate-100">{m.name}</div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
                          <span>{m.vendor}</span>
                          <span className="text-slate-500">{m.class === 'PALLET_RACK' ? '파라메트릭' : `${m.geometry.w}×${m.geometry.h}m`}</span>
                          {m.workstation && POSTURE[m.workstation.posture] && <Meta>{POSTURE[m.workstation.posture]}</Meta>}
                          {(ins.length > 0 || outs.length > 0) && <Meta>{ins.join('/') || '-'} → {outs.join('/') || '-'}</Meta>}
                          {m.outputRule && m.outputRule.kind !== 'STANDARD' && <Meta>{ruleShort(m.outputRule)}</Meta>}
                          <span className="text-slate-500">{m.virtual ? '가상 데이터' : CONF[m.provenance.confidence]}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="mt-3 flex gap-1">
        <FileBtn accept=".json" onFile={onModel} title="제조사 모델 JSON 등록 (스키마 검증)"><FilePlus2 size={14} strokeWidth={1.5} />모델 등록</FileBtn>
        <Btn tone="ghost" onClick={dlTemplate} title="모델 JSON 템플릿"><Download size={14} strokeWidth={1.5} />템플릿</Btn>
      </div>
      {errs && <ul className="mt-2 space-y-0.5 rounded-lg border border-white/[0.06] bg-slate-800 p-3 text-[11px] text-[#ff8589]">{errs.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {loadErrors.length > 0 && <div className="mt-2 text-[11px] text-[#ff8589]">내장 모델 로드 오류 {loadErrors.length}건</div>}
    </Section>
  )
}
export const ruleShort = (r: OutputRule) =>
  r.kind === 'DAS' ? `${r.slotAssign === 'ORDER_FIXED' ? '셀고정' : '동적셀'}·${r.releaseMode === 'SLOT_COMPLETE' ? '즉시출고' : `일괄${r.batchSize}`}` :
  r.kind === 'DPS' ? `${r.zoneSkip ? '존스킵' : '전존통과'}${r.splitOnFull ? '·분할' : ''}` : r.queue

function DxfSection() {
  const s = useWos()
  void s.modelsVer
  const rep = s.dxf?.report
  const [pick, setPick] = useState<Record<string, string>>({})
  const racks = listModels().filter(m => m.class === 'PALLET_RACK')
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([s.dxf?.virtual || !s.dxf ? virtualDxfText() : s.dxf.text], { type: 'application/dxf' })); a.download = s.dxf?.virtual || !s.dxf ? 'virtual-center.dxf' : s.dxf.name; a.click()
  }
  const applyRule = (name: string) => {
    const modelId = pick[name]; if (!modelId) return
    s.setDxfOpt({ dxfRules: [...s.dxfRules.filter(r => r.pattern !== name), { pattern: name.replace(/^\[레이어\] EQ[-_]/i, ''), modelId }] })
    setTimeout(() => s.reimportDxf(), 0)
  }
  return (
    <Section title="DXF 가져오기">
      <div className="flex flex-col gap-2">
        <div className="flex gap-1">
          <FileBtn accept=".dxf" onFile={async f => s.importDxfText(await f.text(), f.name)} title="WALL·COL·DOOR 레이어, INSERT 블록, EQ-<별칭> 사각형, RACK_AREA 인식"><FileUp size={14} strokeWidth={1.5} />DXF 열기</FileBtn>
          <Btn onClick={s.loadVirtualDxf} title="가상 DXF 센터 (96×64m)"><FileCode2 size={14} strokeWidth={1.5} />가상 센터</Btn>
          <Btn tone="ghost" onClick={download} title="현재 DXF 내려받기"><Download size={14} strokeWidth={1.5} /></Btn>
        </div>
        <label className="block text-xs text-slate-400">RACK_AREA 랙 모델
          <select value={s.dxfRackModel} onChange={e => s.setDxfOpt({ dxfRackModel: e.target.value })} className={`mt-1 ${selectCls}`}>
            {racks.map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
          </select>
        </label>
        <label className="flex h-7 items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={s.dxfKeepNodes} onChange={e => s.setDxfOpt({ dxfKeepNodes: e.target.checked })} />기존 설비 유지</label>
      </div>
      {rep && (
        <div className="mt-3 rounded-lg border border-white/[0.06] bg-slate-800 px-3 py-2">
          <div className="mb-1 truncate text-xs font-medium text-slate-200">{s.dxf?.name}</div>
          <KV k="단위" v={rep.unit} />
          <KV k="블록 삽입" v={rep.inserts} />
          <KV k="자동 배치" v={rep.placed} />
          <KV k="별칭 · 규칙 · 키워드" v={`${rep.via.ALIAS} · ${rep.via.RULE} · ${rep.via.KEYWORD}`} />
          <KV k="랙" v={`${rep.rackNodes}열 · ${rep.rackPositions.toLocaleString()} PLT`} />
          <KV k="포트 연결 / 스냅" v={`${rep.edges} / ${rep.snapFixed}`} />
          <KV k="검증 이슈" v={rep.issues.length} tone={rep.issues.length ? 'bad' : 'good'} />
          {rep.unmatched.length > 0 && (
            <div className="mt-2 border-t border-white/[0.06] pt-2">
              <div className="mb-2 text-xs text-warn">미매핑 블록 {rep.unmatched.length}종</div>
              {rep.unmatched.map(u => (
                <div key={u.name} className="mb-1 flex items-center gap-1">
                  <span className="w-24 truncate font-mono text-[11px]" title={u.name}>{u.name}×{u.count}</span>
                  <select value={pick[u.name] ?? ''} onChange={e => setPick({ ...pick, [u.name]: e.target.value })} className={`min-w-0 flex-1 ${selectCls}`}>
                    <option value="">모델 선택</option>
                    {listModels().map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
                  </select>
                  <Btn tone="primary" className="!px-2" disabled={!pick[u.name]} onClick={() => applyRule(u.name)}>적용</Btn>
                </div>
              ))}
            </div>
          )}
          {s.dxfRules.length > 0 && <div className="mt-1 truncate font-mono text-[11px] text-slate-500" title={s.dxfRules.map(r => `${r.pattern}→${r.modelId}`).join(', ')}>규칙 {s.dxfRules.map(r => `${r.pattern}→${r.modelId}`).join(', ')}</div>}
          {rep.warnings.length > 0 && <ul className="mt-1 text-[11px] text-warn">{rep.warnings.slice(0, 4).map((w, i) => <li key={i}>{w}</li>)}</ul>}
        </div>
      )}
    </Section>
  )
}

function RackGen() {
  const s = useWos()
  const racks = listModels().filter(m => m.class === 'PALLET_RACK')
  const [model, setModel] = useState(racks[0]?.modelId ?? '')
  const [aisle, setAisle] = useState(3.2)
  const [msg, setMsg] = useState('')
  const a = s.rackArea ?? { x: 0, y: 0, w: 20, h: 10 }
  const set = (p: Partial<typeof a>) => s.setRackArea({ ...a, ...p })
  return (
    <Section title="팔레트랙 생성">
      <select value={model} onChange={e => setModel(e.target.value)} className={`mb-2 ${selectCls}`}>
        {racks.map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <NumInput label="X" value={a.x} step={0.5} onChange={v => set({ x: v })} /><NumInput label="Y" value={a.y} step={0.5} onChange={v => set({ y: v })} />
        <NumInput label="폭" value={a.w} step={0.5} onChange={v => set({ w: v })} /><NumInput label="높이" value={a.h} step={0.5} onChange={v => set({ h: v })} />
      </div>
      <div className="mt-2"><NumInput label="지게차 통로 (m)" value={aisle} min={1.8} max={5} step={0.1} onChange={setAisle} /></div>
      <div className="mt-3 flex gap-1">
        <Btn tone={s.areaPick ? 'on' : 'default'} className="flex-1" onClick={() => s.setAreaPick(s.areaPick ? null : [])} title="캔버스에서 두 모서리 클릭"><Ruler size={14} strokeWidth={1.5} />{s.areaPick ? `모서리 ${s.areaPick.length + 1} / 2` : '영역 지정'}</Btn>
        <Btn tone="primary" className="flex-1" onClick={() => setMsg(s.genRacks(a, model, aisle))}>생성</Btn>
      </div>
      {msg && <div className="mt-2 font-mono text-[11px] text-slate-400">{msg}</div>}
    </Section>
  )
}

function Config({ tab }: { tab: string }) {
  const s = useWos()
  const prof = profileSummary(s.orders)
  const normal = s.orders.filter(o => o.priority === 'NORMAL').length
  const waves = Math.ceil(normal / Math.max(10, s.global.subWaveSize))
  if (tab === 'shift') return <ShiftEditor />
  if (tab === 'calib') return <CalibPanel />
  if (tab === 'profile') {
    const byCar = new Map<string, number>()
    for (const o of s.orders) byCar.set(o.carrier ?? '-', (byCar.get(o.carrier ?? '-') ?? 0) + 1)
    const pre = s.orders.filter(o => o.arriveSec <= 0).length
    return (<>
      <Section title="오더 구성">
        <KV k="총 오더" v={prof.total.toLocaleString()} />
        <KV k="총 라인 · 오더당" v={`${prof.lines.toLocaleString()} · ${(prof.lines / Math.max(1, prof.total)).toFixed(2)}`} />
        <KV k="단품 · 합포장" v={`${prof.single.toLocaleString()} · ${prof.multi.toLocaleString()}`} />
        <KV k="이형 (수작업 전용)" v={prof.irregular.toLocaleString()} />
        <KV k="긴급" v={prof.urgent.toLocaleString()} tone={prof.urgent ? 'warn' : undefined} />
        <KV k="근무 전 누적 접수" v={`${pre.toLocaleString()} (${((pre / Math.max(1, prof.total)) * 100).toFixed(0)}%)`} />
        <KV k="서브 웨이브" v={`${waves}개 × ${s.global.subWaveSize}건`} />
      </Section>
      <Section title="마감별 물량">
        {[...byCar.entries()].map(([k, v]) => <KV key={k} k={k} v={`${v.toLocaleString()}건 · ${((v / Math.max(1, prof.total)) * 100).toFixed(0)}%`} />)}
      </Section>
    </>)
  }
  if (tab === 'list') return (
    <div className="px-4 py-3 text-xs">
      <table className="w-full">
        <thead><tr className="h-8 text-left text-[11px] text-slate-500"><th className="font-normal">오더</th><th className="font-normal">접수</th><th className="font-normal">마감</th><th className="font-normal">구성</th><th className="text-right font-normal">등급</th></tr></thead>
        <tbody>{s.orders.slice(0, 200).map(o => (
          <tr key={o.orderId} className="h-7 border-t border-white/[0.06] text-slate-300">
            <td className="max-w-[72px] truncate font-mono">{o.orderId.slice(-8)}</td>
            <td className="font-mono text-slate-400">{fmtClock(o.arriveSec).slice(0, 5)}</td>
            <td className="font-mono text-slate-400">{fmtClock(o.cutoffSec).slice(0, 5)}</td>
            <td>{o.orderType === 'SINGLE' ? '단품' : `${o.lines}라인`}</td>
            <td className={`text-right ${o.priority === 'URGENT' ? 'text-[#ff8589]' : o.irregular ? 'text-warn' : ''}`}>{o.priority === 'URGENT' ? '긴급' : o.irregular ? '이형' : o.skuClass}</td>
          </tr>))}</tbody>
      </table>
      {s.orders.length > 200 && <div className="mt-2 font-mono text-[11px] text-slate-500">상위 200 / {s.orders.length.toLocaleString()}건</div>}
    </div>
  )
  return <ProfileEditor />
}

function Live({ tab }: { tab: string }) {
  const s = useWos()
  const e = activeEngine()
  void s.tick
  const k = e?.kpi()
  const [n, setN] = useState(10)
  if (tab === 'log') return (
    <ul className="px-4 py-3 text-xs text-slate-300">
      {(e?.log ?? []).length === 0 && <li className="text-slate-500">기록 없음</li>}
      {(e?.log ?? []).map((l, i) => <li key={i} className="flex gap-3 border-b border-white/[0.06] py-1.5"><span className="shrink-0 font-mono text-[11px] text-slate-500">{fmtClock(l.t)}</span><span>{l.msg}</span></li>)}
    </ul>
  )
  return (
    <>
      <Section title="웨이브">
        <KV k="릴리즈" v={k ? `${k.waveReleased} / ${k.waveTotal}` : '-'} />
        <div className="mb-1 h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-accent" style={{ width: `${k ? (k.waveReleased / Math.max(1, k.waveTotal)) * 100 : 0}%` }} /></div>
        <KV k="자동화 배분" v={e ? e.assigned.auto.toLocaleString() : '-'} />
        <KV k="수작업 배분" v={e ? e.assigned.manual.toLocaleString() : '-'} />
      </Section>
      <Section title="긴급 오더">
        <NumInput label="건수" value={n} min={1} max={200} onChange={setN} />
        <KV k="개입 방식" v={s.global.urgentPreemptMode === 'IMMEDIATE_INTERRUPT' ? '강제' : '순차'} />
        <Btn tone="danger" className="mt-2 w-full" onClick={() => s.injectUrgent(n)}><Siren size={14} strokeWidth={1.5} />긴급 투입</Btn>
      </Section>
      <Section title="PHM">
        <div className="mb-2 text-xs text-slate-400">열화 가속</div>
        <div className="flex h-8 items-center rounded-lg bg-slate-800 p-0.5">{[1, 20, 100, 400].map(a => <button key={a} onClick={() => s.setAccel(a)} className={`h-7 flex-1 rounded-md font-mono text-[11px] transition-colors duration-150 ${s.accel === a ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>×{a}</button>)}</div>
        <label className="mt-2 flex h-7 items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={s.autoReroute} onChange={ev => s.setReroute(ev.target.checked)} />고장 시 자동 우회</label>
      </Section>
    </>
  )
}

function Sim({ tab }: { tab: string }) {
  const s = useWos()
  const r = s.simReport?.report, rp = s.simReport?.reps
  void s.tick
  const empty = <div className="px-4 py-4 text-xs text-slate-500">결과 없음</div>
  if (tab === 'compare') return <ScenarioPanel />
  if (tab === 'sizing') return <SizingPanel />
  if (tab === 'bottleneck') return !r ? empty : (
    <>
      <Section title="병목 순위">
        <div className="space-y-2">
          {r.ranked.slice(0, 8).map((b, i) => (
            <div key={b.id} className="text-xs">
              <div className="flex items-baseline gap-2"><span className="w-4 font-mono text-[11px] text-slate-500">{i + 1}</span><span className="min-w-0 flex-1 truncate">{b.name}</span><span className="shrink-0 font-mono text-slate-400">Q {b.avgQ.toFixed(1)}</span><span className="w-9 shrink-0 text-right font-mono">{(b.util * 100).toFixed(0)}%</span></div>
              <div className="ml-6 mt-1 h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full" style={{ width: `${Math.min(100, b.util * 100)}%`, background: b.util >= 0.85 ? '#e5484d' : '#7a8296' }} /></div>
            </div>))}
        </div>
      </Section>
      {r.rows.flatMap(x => (x.crew && x.crew.trips > 0 ? [{ ...x, crew: x.crew }] : [])).map(x => (
        <Section key={x.id} title={`작업자 동선 · ${x.name}`}>
          <div className="mb-2 flex h-2 overflow-hidden rounded-full">{(['CART', 'PICK', 'DROP', 'WAIT', 'WALK', 'IDLE'] as const).map(k => <div key={k} title={`${STATE_KO[k]} ${((x.crew.share[k] ?? 0) * 100).toFixed(0)}%`} style={{ width: `${(x.crew.share[k] ?? 0) * 100}%`, background: STATE_COLOR[k] }} />)}</div>
          <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">{(['CART', 'PICK', 'DROP', 'WAIT', 'WALK', 'IDLE'] as const).map(k => <span key={k} className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: STATE_COLOR[k] }} />{STATE_KO[k]} {((x.crew.share[k] ?? 0) * 100).toFixed(0)}%</span>)}</div>
          <KV k="작업자 · 운행" v={`${x.crew.workers}명 · ${x.crew.trips}회`} />
          <KV k="처리 오더 · 피킹 로케이션" v={`${x.crew.orders} · ${x.crew.picks}`} />
          <KV k="총 이동 (카트 / 빈손)" v={`${((x.crew.cartM + x.crew.walkM) / 1000).toFixed(2)} km (${(x.crew.cartM / 1000).toFixed(2)} / ${(x.crew.walkM / 1000).toFixed(2)})`} />
          <KV k="오더당 이동거리" v={`${x.crew.mPerOrder.toFixed(1)} m`} tone="signal" />
          <KV k="오더당 작업시간" v={`${x.crew.secPerOrder.toFixed(0)} s`} />
        </Section>
      ))}
      {r.rows.some(x => (x.das || x.dps) && x.done > 0) && (
        <Section title="출고 규칙 (DAS · DPS)">
          {r.rows.filter(x => (x.das || x.dps) && x.done > 0).map(x => (
            <div key={x.id} className="mb-3 last:mb-0">
              <div className="mb-1 truncate text-xs font-medium text-slate-200">{x.name}</div>
              {x.das && <><KV k="셀 점유 평균 · 최대" v={`${(x.das.slotUtil * 100).toFixed(0)}% · ${x.das.slotPeak}/${x.das.slots}`} /><KV k="일괄 출고 · 우회" v={`${x.das.batches} · ${x.das.overflowRouted}`} /></>}
              {x.dps && <><KV k="평균 방문 존" v={x.dps.avgZones.toFixed(2)} /><KV k="토트 분할 · 넘침" v={`${x.dps.splits} · ${x.dps.toteOverflows}`} /></>}
              <KV k="처리 · 평균 공정" v={`${x.done} · ${x.avgProcSec.toFixed(1)}s`} />
            </div>))}
        </Section>
      )}
    </>
  )
  if (tab === 'advice') return !r ? empty : (
    <Section title="튜닝 제안" right={<span className="font-mono font-normal text-slate-500">{r.advice.length}</span>}>
      {r.advice.length === 0 ? <div className="text-xs text-slate-400">병목 없음</div> :
        <ul className="space-y-2 text-xs text-slate-300">{r.advice.map((a, i) => <li key={i} className="flex gap-2"><span className="w-4 shrink-0 font-mono text-[11px] text-slate-500">{i + 1}</span>{a}</li>)}</ul>}
    </Section>
  )
  return (
    <>
      <Section title="실험">
        <div className="mb-2 text-xs text-slate-400">반복 횟수</div>
        <div className="mb-3 flex h-8 items-center rounded-lg bg-slate-800 p-0.5">{[1, 3, 5, 10].map(n => <button key={n} onClick={() => s.setReps(n)} className={`h-7 flex-1 rounded-md font-mono text-[11px] transition-colors duration-150 ${s.reps === n ? 'bg-slate-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{n}회</button>)}</div>
        <Btn tone="run" className="w-full" disabled={s.simProgress !== null || s.orders.length === 0} onClick={s.fastRun} title="같은 오더로 난수만 바꿔 반복 완주 → 평균과 95% 신뢰구간"><Zap size={14} strokeWidth={1.75} />완주 실행</Btn>
        {s.simProgress !== null && <div className="mt-2"><div className="h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-signal" style={{ width: `${s.simProgress}%` }} /></div><div className="mt-1 text-right font-mono text-[11px] text-slate-400">{s.simProgress}%</div></div>}
      </Section>
      <Section title="결과" right={rp && rp.finish.n > 1 ? <span className="font-normal text-slate-500">{rp.finish.n}회 평균 ± 95%</span> : undefined}>
        {!r ? <div className="text-xs text-slate-500">결과 없음</div> : rp ? <>
          <KV k="완료 시각" v={`${fmtClock(rp.finish.mean).slice(0, 5)}${rp.finish.n > 1 ? ` ± ${Math.round(rp.finish.ci / 60)}분` : ''}`} />
          {rp.finish.n > 1 && <KV k="범위" v={`${fmtClock(rp.finish.lo).slice(0, 5)} ~ ${fmtClock(rp.finish.hi).slice(0, 5)}`} />}
          <KV k="평균 UPH" v={`${rp.uph.mean.toFixed(0)}${rp.uph.n > 1 ? ` ± ${rp.uph.ci.toFixed(0)}` : ''}`} tone="signal" />
          <KV k="마감 준수율" v={`${rp.onTime.mean.toFixed(1)}%`} tone={rp.onTime.mean >= 99.5 ? 'good' : rp.onTime.mean >= 97 ? 'warn' : 'bad'} />
          <KV k="마감 초과" v={`${rp.late.mean.toFixed(1)}건 (최대 ${rp.late.hi})`} tone={rp.late.hi ? 'bad' : 'good'} />
          <KV k="연장 근무" v={rp.overtime.mean > 0 ? `${Math.round(rp.overtime.mean / 60)}분` : '없음'} tone={rp.overtime.mean > 0 ? 'warn' : 'good'} />
          <KV k="리젝트" v={`${r.kpi.exceptions}건`} tone={r.kpi.exceptions ? 'warn' : undefined} />
          <Btn tone="primary" className="mt-3 w-full" onClick={() => s.setReportOpen(true)}><FileText size={14} strokeWidth={1.5} />보고서</Btn>
        </> : null}
      </Section>
      {r && <div className="px-4 py-4"><Btn tone="primary" className="w-full" onClick={s.release} title="현재 파라미터로 관제 시작"><Rocket size={14} strokeWidth={1.5} />현장 릴리즈</Btn></div>}
    </>
  )
}
