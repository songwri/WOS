import { AlertTriangle, ChevronRight, Download, FileCode2, FilePlus2, Image as ImageIcon, Ruler, Siren, Rocket, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { CATALOG, EQUIP_ORDER } from '../catalog'
import { virtualDxfText } from '../dxfSample'
import { listModels, loadErrors, modelTemplate, vendors } from '../models/registry'
import type { OutputRule } from '../models/schema'
import { fmtClock, fmtDur, profileSummary } from '../orders'
import { activeEngine, useWos } from '../store'
import { Btn, Meta, NumInput, Section, selectCls } from './ui'

export default function LeftPanel() {
  const mode = useWos(s => s.mode)
  return (
    <div className="w-[288px] shrink-0 overflow-y-auto border-r border-white/[0.06] bg-slate-900 text-slate-100">
      {mode === 'DESIGN' && <Design />}
      {mode === 'CONFIG' && <Config />}
      {mode === 'LIVE' && <Live />}
      {mode === 'SIM' && <Sim />}
    </div>
  )
}

function Design() {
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
        s.toastMsg('도면 이미지를 불러왔습니다. 기준 구간 2점을 찍어 축척을 보정하세요.')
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
    <>
      <Library />
      <DxfSection />
      <RackGen />
      <Section title="도면 이미지 · 축척">
        <div className="flex flex-col gap-2">
          <label className="flex h-8 cursor-pointer items-center gap-2 rounded-lg bg-slate-700 px-3 text-xs font-medium transition-colors duration-150 hover:bg-slate-600"><ImageIcon size={14} />PNG/JPG 도면 업로드
            <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onImage(f); e.target.value = '' }} /></label>
          <p className="text-[11px] text-slate-500">PDF는 PNG로 변환 후 업로드하세요.</p>
          {bg && (
            <div className="rounded-lg bg-slate-800 p-2">
              <div className="mb-1 flex justify-between text-xs"><span>축척</span><span className="font-mono text-slate-100">{bg.metersPerPixel.toFixed(4)} m/px</span></div>
              <input type="range" className="w-full" min={0.1} max={1} step={0.05} value={bg.opacity} onChange={e => s.setBackground({ ...bg, opacity: +e.target.value })} />
              {s.calib.calibrating === 0 ? (
                <Btn className="mt-1 w-full" onClick={() => s.setCalib({ calibrating: 1, pts: [] })}><Ruler size={14} strokeWidth={1.5} />기준 구간 2점 지정</Btn>
              ) : (
                <div className="mt-1 space-y-1.5">
                  <div className="text-[11px] text-accent">{s.calib.pts.length < 2 ? `캔버스에서 ${s.calib.pts.length + 1}번째 점을 클릭 (예: 기둥 간격)` : '실측 거리를 입력하세요'}</div>
                  <NumInput label="실측 거리(m)" value={dist} onChange={setDist} min={0.1} step={0.5} />
                  <div className="flex gap-1"><Btn tone="primary" disabled={s.calib.pts.length < 2} onClick={applyCalib}>축척 적용</Btn><Btn tone="ghost" onClick={() => s.setCalib({ calibrating: 0, pts: [] })}>취소</Btn></div>
                </div>
              )}
              <Btn tone="ghost" className="mt-1" onClick={() => s.setBackground(undefined)}><Trash2 size={14} strokeWidth={1.5} />배경 제거</Btn>
            </div>
          )}
        </div>
      </Section>
      <Section title="공간 설정">
        <div className="space-y-1.5">
          <NumInput label="가로(m)" value={s.layout.widthMeters} min={20} max={300} onChange={v => s.setLayoutProp({ widthMeters: v })} />
          <NumInput label="세로(m)" value={s.layout.heightMeters} min={20} max={300} onChange={v => s.setLayoutProp({ heightMeters: v })} />
          <NumInput label="최소 로봇 통로(m)" value={s.layout.minAisleMeters} min={1} max={6} step={0.1} onChange={v => s.setLayoutProp({ minAisleMeters: v })} />
        </div>
      </Section>
      <Section title={`배치 검증 (${s.issues.length})`}>
        {s.issues.length === 0 ? <div className="flex items-center gap-2 text-xs text-slate-300"><span className="h-2 w-2 rounded-full bg-good" />간섭·통로·클리어런스 위반 없음</div> : (
          <ul className="space-y-1 text-[11px]">{s.issues.map(i => <li key={i.id} className="flex gap-1.5 text-[#ff8589]"><AlertTriangle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />{i.msg}</li>)}</ul>
        )}
      </Section>
    </>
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
    try { const e = s.uploadModel(JSON.parse(await f.text())); setErrs(e); if (!e) s.toastMsg('모델 등록 완료 (스키마 검증 통과)') } catch (e) { setErrs([(e as Error).message]) }
  }
  const dlTemplate = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(modelTemplate(), null, 2)], { type: 'application/json' })); a.download = 'model-template.json'; a.click()
  }
  return (
    <Section title={`설비 모델 라이브러리 (${all.length})`} right={<span className="font-normal text-slate-500">드래그 또는 클릭</span>}>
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
      <div className="mt-2 flex gap-1">
        <label className="flex flex-1 h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-slate-700 px-3 text-xs font-medium transition-colors duration-150 hover:bg-slate-600"><FilePlus2 size={14} strokeWidth={1.5} />모델 JSON 등록
          <input type="file" accept=".json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onModel(f); e.target.value = '' }} /></label>
        <Btn tone="ghost" onClick={dlTemplate} title="모델 JSON 템플릿 다운로드"><Download size={14} strokeWidth={1.5} />템플릿</Btn>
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
    <Section title="DXF 도면 → 설비 자동 배치">
      <div className="flex flex-col gap-1.5">
        <Btn tone="primary" onClick={s.loadVirtualDxf}><FileCode2 size={14} strokeWidth={1.5} />가상 DXF 센터 불러오기</Btn>
        <div className="flex gap-1">
          <label className="flex flex-1 h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-slate-700 px-3 text-xs font-medium transition-colors duration-150 hover:bg-slate-600"><Ruler size={14} strokeWidth={1.5} />DXF 업로드
            <input type="file" accept=".dxf" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) s.importDxfText(await f.text(), f.name); e.target.value = '' }} /></label>
          <Btn tone="ghost" onClick={download}><Download size={14} strokeWidth={1.5} />DXF 받기</Btn>
        </div>
        <label className="text-[11px] text-slate-300">RACK_AREA 레이어 → 랙 모델
          <select value={s.dxfRackModel} onChange={e => s.setDxfOpt({ dxfRackModel: e.target.value })} className={`mt-0.5 w-full ${selectCls}`}>
            {racks.map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-300"><input type="checkbox" checked={s.dxfKeepNodes} onChange={e => s.setDxfOpt({ dxfKeepNodes: e.target.checked })} />현재 배치된 설비 유지</label>
        <p className="text-[11px] leading-relaxed text-slate-500">인식: 벽(WALL)·기둥(COL)·문(DOOR) 레이어, INSERT 블록(모델 별칭 → 블록명 규칙 → 키워드 순 매핑), EQ-&lt;별칭&gt; 레이어 사각형, RACK_AREA 영역. 단위는 $INSUNITS 기준.</p>
      </div>
      {rep && (
        <div className="mt-2 rounded-lg border border-white/[0.06] bg-slate-800 p-2 text-[11px]">
          <div className="mb-1 font-semibold text-slate-200">{s.dxf?.name}</div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-300">
            <span>단위</span><span className="text-right font-mono">{rep.unit}</span>
            <span>블록 삽입</span><span className="text-right font-mono">{rep.inserts}</span>
            <span>자동 배치</span><span className="text-right font-mono text-good">{rep.placed}</span>
            <span className="pl-2 text-slate-500">별칭/규칙/키워드</span><span className="text-right font-mono text-slate-400">{rep.via.ALIAS}/{rep.via.RULE}/{rep.via.KEYWORD}</span>
            <span>랙 생성</span><span className="text-right font-mono">{rep.rackNodes}열 · {rep.rackPositions.toLocaleString()}PLT</span>
            <span>포트 연결 / 스냅 보정</span><span className="text-right font-mono">{rep.edges} / {rep.snapFixed}</span>
            <span>검증 이슈</span><span className={`text-right font-mono ${rep.issues.length ? 'text-[#ff8589]' : 'text-good'}`}>{rep.issues.length}</span>
          </div>
          {rep.unmatched.length > 0 && (
            <div className="mt-2 border-t border-white/[0.06] pt-2">
              <div className="mb-1 text-accent">미매핑 블록 {rep.unmatched.length}종 → 모델 지정</div>
              {rep.unmatched.map(u => (
                <div key={u.name} className="mb-1 flex items-center gap-1">
                  <span className="w-24 truncate font-mono text-[11px]" title={u.name}>{u.name}×{u.count}</span>
                  <select value={pick[u.name] ?? ''} onChange={e => setPick({ ...pick, [u.name]: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-slate-900 px-1 py-0.5 text-[11px]">
                    <option value="">모델 선택…</option>
                    {listModels().map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
                  </select>
                  <Btn tone="primary" className="!px-1.5 !py-0.5" disabled={!pick[u.name]} onClick={() => applyRule(u.name)}>적용</Btn>
                </div>
              ))}
            </div>
          )}
          {s.dxfRules.length > 0 && <div className="mt-1 text-[11px] text-slate-400">사용자 매핑 규칙: {s.dxfRules.map(r => `${r.pattern}→${r.modelId}`).join(', ')}</div>}
          {rep.warnings.length > 0 && <ul className="mt-1 text-[11px] text-accent">{rep.warnings.slice(0, 4).map((w, i) => <li key={i}>{w}</li>)}</ul>}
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
    <Section title="팔레트랙 자동 생성 (파라메트릭)">
      <select value={model} onChange={e => setModel(e.target.value)} className={`mb-1.5 w-full ${selectCls}`}>
        {racks.map(m => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-1">
        <NumInput label="X" value={a.x} step={0.5} onChange={v => set({ x: v })} /><NumInput label="Y" value={a.y} step={0.5} onChange={v => set({ y: v })} />
        <NumInput label="폭" value={a.w} step={0.5} onChange={v => set({ w: v })} /><NumInput label="높이" value={a.h} step={0.5} onChange={v => set({ h: v })} />
      </div>
      <div className="mt-1"><NumInput label="지게차 통로(m)" value={aisle} min={1.8} max={5} step={0.1} onChange={setAisle} /></div>
      <div className="mt-1.5 flex gap-1">
        <Btn tone={s.areaPick ? 'primary' : 'default'} onClick={() => s.setAreaPick(s.areaPick ? null : [])}><Ruler size={14} strokeWidth={1.5} />{s.areaPick ? `영역 ${s.areaPick.length + 1}번째 점 클릭…` : '캔버스에서 영역 지정'}</Btn>
        <Btn tone="primary" onClick={() => setMsg(s.genRacks(a, model, aisle))}>생성</Btn>
      </div>
      {msg && <div className="mt-1.5 text-[11px] text-slate-300">{msg}</div>}
      <p className="mt-1 text-[11px] text-slate-500">영역을 가로 열로 채우고, 기둥·설비와 (통로 포함) 겹치는 구간은 분할합니다. 생성된 랙은 선택 후 베이·단 수를 바꾸면 형상이 즉시 갱신됩니다.</p>
    </Section>
  )
}

function Config() {
  const s = useWos()
  const [f, setF] = useState({ round: s.batches.length + 1, count: 1500, urgentPct: 3, cutoffMin: 180 })
  const prof = profileSummary(s.orders)
  const normal = s.orders.filter(o => o.priority === 'NORMAL').length
  const waves = Math.ceil(normal / Math.max(10, s.global.subWaveSize))
  return (
    <>
      <Section title="일 N회 정기 오더 투입 (WMS 수신 모사)">
        <div className="space-y-1.5">
          <NumInput label="회차" value={f.round} min={1} onChange={v => setF({ ...f, round: v })} />
          <NumInput label="오더 건수" value={f.count} min={10} max={8000} step={100} onChange={v => setF({ ...f, count: v })} />
          <NumInput label="긴급 오더 비율(%)" value={f.urgentPct} min={0} max={30} onChange={v => setF({ ...f, urgentPct: v })} />
          <NumInput label="출고 마감(분 후)" value={f.cutoffMin} min={30} max={600} step={10} onChange={v => setF({ ...f, cutoffMin: v })} />
        </div>
        <div className="mt-2 flex gap-1.5"><Btn tone="primary" onClick={() => s.addBatch(f)}>배치 추가</Btn><Btn tone="ghost" onClick={s.clearOrders}><Trash2 size={14} strokeWidth={1.5} />전체 삭제</Btn></div>
      </Section>
      <Section title="오더 프로파일링 (1단계)">
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          {[['총 오더', prof.total], ['총 라인', prof.lines], ['단품', prof.single], ['합포장(다품목)', prof.multi], ['이형(수작업 전용)', prof.irregular], ['긴급', prof.urgent]].map(([k, v]) => (
            <div key={k as string} className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">{k}</div><div className="font-mono text-sm">{(v as number).toLocaleString()}</div></div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-400">서브 웨이브 {waves}개 (웨이브당 {s.global.subWaveSize}건). 마감 구간별로 SKU 등급·단/합포장을 교차 배열(평준화)한 뒤 분할합니다.</p>
      </Section>
      <Section title="배치 이력">
        {s.batches.length === 0 && <div className="text-xs text-slate-500">배치가 없습니다.</div>}
        {s.batches.map((b, i) => <div key={i} className="flex justify-between text-xs text-slate-300"><span>{b.round}회차</span><span className="font-mono">{b.count.toLocaleString()}건 · 긴급 {b.urgentPct}% · 마감 {b.cutoffMin}분</span></div>)}
      </Section>
      <Section title="오더 미리보기 (상위 40건)">
        <div className="max-h-64 overflow-y-auto text-[11px]">
          <table className="w-full"><tbody>
            {s.orders.slice(0, 40).map(o => (
              <tr key={o.orderId} className="border-b border-white/[0.06] text-slate-300">
                <td className="py-0.5 font-mono">{o.orderId.slice(-8)}</td>
                <td>{o.orderType === 'SINGLE' ? '단품' : `${o.lines}라인`}</td>
                <td className={o.priority === 'URGENT' ? 'text-[#ff8589]' : o.irregular ? 'text-accent' : ''}>{o.priority === 'URGENT' ? '긴급' : o.irregular ? '이형' : o.skuClass}</td>
              </tr>))}
          </tbody></table>
        </div>
      </Section>
    </>
  )
}

function Live() {
  const s = useWos()
  const e = activeEngine()
  void s.tick
  const k = e?.kpi()
  const [n, setN] = useState(10)
  return (
    <>
      <Section title="웨이브 현황">
        {k ? (
          <>
            <div className="mb-1 flex justify-between text-xs"><span>릴리즈 웨이브</span><span className="font-mono">{k.waveReleased} / {k.waveTotal}</span></div>
            <div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full bg-accent" style={{ width: `${(k.waveReleased / Math.max(1, k.waveTotal)) * 100}%` }} /></div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">자동화 배분</div><div className="font-mono">{e!.assigned.auto}</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">수작업 배분</div><div className="font-mono">{e!.assigned.manual}</div></div>
            </div>
          </>
        ) : <div className="text-xs text-slate-500">시작을 눌러 관제를 개시하세요.</div>}
      </Section>
      <Section title="긴급 오더 투입">
        <div className="flex items-center gap-2"><NumInput label="건수" value={n} min={1} max={200} onChange={setN} /><Btn tone="danger" onClick={() => s.injectUrgent(n)}><Siren size={14} strokeWidth={1.5} />긴급 투입</Btn></div>
        <p className="mt-1.5 text-[11px] text-slate-400">진행 중인 웨이브를 중단하지 않고 파생 작업만 각 설비 대기열 최상단에 삽입합니다 (개입 방식: {s.global.urgentPreemptMode === 'IMMEDIATE_INTERRUPT' ? '강제' : '순차'}).</p>
      </Section>
      <Section title="PHM 시나리오">
        <div className="mb-2 text-[11px] text-slate-400">열화 가속 (예지정비 알람 확인용)</div>
        <div className="flex gap-1">{[1, 20, 100, 400].map(a => <Btn key={a} tone={s.accel === a ? 'primary' : 'default'} onClick={() => s.setAccel(a)}>×{a}</Btn>)}</div>
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={s.autoReroute} onChange={ev => s.setReroute(ev.target.checked)} />고장 시 자동 우회 재할당</label>
        <p className="mt-1.5 text-[11px] text-slate-400">설비를 클릭한 뒤 우측 인스펙터에서 <b>고장 주입</b>을 눌러 우회 할당을 검증하세요.</p>
      </Section>
      <Section title="이벤트 로그">
        <ul className="max-h-56 space-y-1 overflow-y-auto text-[11px] text-slate-300">
          {(e?.log ?? []).map((l, i) => <li key={i}><span className="mr-1 font-mono text-slate-500">{fmtClock(l.t)}</span> {l.msg}</li>)}
        </ul>
      </Section>
    </>
  )
}

function Sim() {
  const s = useWos()
  const r = s.simReport?.report
  void s.tick
  return (
    <>
      <Section title="What-if 시뮬레이션">
        <p className="mb-2 text-[11px] leading-relaxed text-slate-400">현재 레이아웃·오더·제어 파라미터로 이산사건 시뮬레이션(DES)을 구동합니다. 우측 인스펙터에서 AMR 가중치·투입 인원 등을 바꾸고 다시 실행해 결과를 비교하세요.</p>
        <div className="flex flex-col gap-1.5">
          <Btn tone="primary" disabled={s.simProgress !== null || s.orders.length === 0} onClick={s.fastRun}><Zap size={14} strokeWidth={1.5} />즉시 완주 실행 (결과 리포트)</Btn>
          <div className="text-[11px] text-slate-500">또는 상단 툴바에서 1~20배속 애니메이션으로 관찰할 수 있습니다.</div>
        </div>
        {s.simProgress !== null && <div className="mt-2"><div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full bg-slate-100" style={{ width: `${s.simProgress}%` }} /></div><div className="mt-1 text-[11px] text-slate-400">{s.simProgress}% 처리중…</div></div>}
      </Section>
      {r && (
        <>
          <Section title="시뮬레이션 리포트">
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">예상 완료 시각</div><div className="font-mono text-sm">{fmtClock(r.t)}</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">소요 시간</div><div className="font-mono text-sm">{fmtDur(r.t)}</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">평균 UPH</div><div className="font-mono text-sm">{r.avgUph.toFixed(0)}</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">최고 UPH</div><div className="font-mono text-sm">{r.peakUph.toFixed(0)}</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">마감 초과</div><div className={`font-mono text-sm ${r.kpi.late ? 'text-[#ff8589]' : 'text-good'}`}>{r.kpi.late}건</div></div>
              <div className="rounded-lg bg-slate-800 px-3 py-2"><div className="text-[11px] text-slate-400">리젝트</div><div className={`font-mono text-sm ${r.kpi.exceptions ? 'text-accent' : ''}`}>{r.kpi.exceptions}건</div></div>
            </div>
          </Section>
          <Section title="병목 순위">
            <div className="space-y-1.5">
              {r.ranked.slice(0, 6).map(b => (
                <div key={b.id} className="text-xs">
                  <div className="flex justify-between"><span className="truncate pr-2">{b.name}</span><span className="shrink-0 whitespace-nowrap font-mono text-slate-400">대기 {b.avgQ.toFixed(1)} · {(b.util * 100).toFixed(0)}%</span></div>
                  <div className="h-1.5 overflow-hidden rounded bg-slate-700"><div className="h-full" style={{ width: `${Math.min(100, b.util * 100)}%`, background: b.util >= 0.85 ? '#e5484d' : '#a1a1a6' }} /></div>
                </div>))}
            </div>
          </Section>
          {r.rows.some(x => (x.das || x.dps) && x.done > 0) && (
            <Section title="출고 규칙 지표 (DAS / DPS)">
              <ul className="space-y-1.5 text-[11px] text-slate-300">
                {r.rows.filter(x => (x.das || x.dps) && x.done > 0).map(x => (
                  <li key={x.id}><div className="truncate font-semibold text-slate-200">{x.name}</div>
                    {x.das && <div className="text-slate-400">셀 점유 평균 {(x.das.slotUtil * 100).toFixed(0)}% · 최대 {x.das.slotPeak}/{x.das.slots} · 일괄출고 {x.das.batches}회 · 오버플로 우회 {x.das.overflowRouted}건</div>}
                    {x.dps && <div className="text-slate-400">평균 방문 존 {x.dps.avgZones.toFixed(2)} · 토트 분할 {x.dps.splits} · 넘침 예외 {x.dps.toteOverflows}</div>}
                    <div className="text-slate-500">처리 {x.done}건 · 평균 공정 {x.avgProcSec.toFixed(1)}초 · 가동률 {(x.util * 100).toFixed(0)}%</div>
                  </li>))}
              </ul>
            </Section>
          )}
          <Section title="튜닝 제안">
            {r.advice.length === 0 ? <div className="text-xs text-good">현재 파라미터로 병목이 감지되지 않았습니다.</div> :
              <ul className="space-y-1.5 text-[11px] text-slate-300">{r.advice.map((a, i) => <li key={i} className="flex gap-1.5"><ChevronRight size={14} strokeWidth={1.5} className="mt-px shrink-0 text-slate-500" />{a}</li>)}</ul>}
            <Btn tone="primary" className="mt-3 w-full" onClick={s.release}><Rocket size={14} strokeWidth={1.5} />현장 작업 지시(Release) 실행</Btn>
          </Section>
        </>
      )}
    </>
  )
}
