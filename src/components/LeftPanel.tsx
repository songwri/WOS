import { AlertTriangle, ChevronRight, Image as ImageIcon, Ruler, Siren, Rocket, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { CATALOG, EQUIP_ORDER } from '../catalog'
import { parseDxf } from '../dxf'
import { fmtClock, fmtDur, profileSummary } from '../orders'
import { activeEngine, useWos } from '../store'
import { Btn, NumInput, Section } from './ui'

export default function LeftPanel() {
  const mode = useWos(s => s.mode)
  return (
    <div className="w-[290px] shrink-0 overflow-y-auto border-r border-slate-700 bg-slate-900 text-slate-100">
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
  const onDxf = async (f: File) => {
    try {
      const d = parseDxf(await f.text())
      s.applyDxf(d)
      s.toastMsg(`DXF 파싱: 벽체 ${d.walls.length} · 기둥 ${d.pillars.length} · 문 ${d.doors.length} (${d.unit}) → ${d.widthMeters}×${d.heightMeters}m`)
    } catch (e) { s.toastMsg('DXF 오류: ' + (e as Error).message) }
  }
  const applyCalib = () => {
    if (!bg || s.calib.pts.length < 2) return
    const [a, b] = s.calib.pts
    const worldD = Math.hypot(a.x - b.x, a.y - b.y)
    const px = worldD / bg.metersPerPixel
    s.setBackground({ ...bg, metersPerPixel: dist / px })
    s.setCalib({ calibrating: 0, pts: [] })
    s.toastMsg(`축척 보정 완료: 1px = ${(dist / px).toFixed(4)}m`)
  }
  return (
    <>
      <Section title="설비 라이브러리 (드래그 또는 클릭)">
        <div className="grid grid-cols-2 gap-1.5">
          {EQUIP_ORDER.map(t => {
            const sp = CATALOG[t]
            return (
              <div key={t} draggable onDragStart={e => e.dataTransfer.setData('equip/type', t)}
                onClick={() => s.addNode(t, s.layout.widthMeters / 2, s.layout.heightMeters / 2)}
                className="cursor-grab rounded border border-slate-700 bg-slate-800 p-2 text-[11px] hover:border-sky-500 active:cursor-grabbing">
                <div className="mb-1 h-1.5 rounded" style={{ background: sp.color }} />
                <div className="font-semibold leading-tight">{sp.label}</div>
                <div className="text-slate-400">{sp.w}×{sp.h}m · 포트 {sp.ports.length}</div>
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">설비를 다른 설비의 포트 근처(1.6m)로 옮기면 <span className="text-emerald-400">IN/OUT 포트가 자석처럼 결합</span>되고 라우팅 엣지·인터락이 자동 생성됩니다. 기둥 간섭·겹침·로봇 통로 폭 미달 시 배치가 차단됩니다.</p>
      </Section>
      <Section title="도면 배경 · 축척">
        <div className="flex flex-col gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded bg-slate-800 px-2 py-1.5 text-xs hover:bg-slate-700"><ImageIcon size={14} />PNG/JPG 도면 업로드
            <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onImage(f); e.target.value = '' }} /></label>
          <label className="flex cursor-pointer items-center gap-2 rounded bg-slate-800 px-2 py-1.5 text-xs hover:bg-slate-700"><Ruler size={14} />DXF 도면 파싱 (벽·기둥·문 레이어)
            <input type="file" accept=".dxf" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onDxf(f); e.target.value = '' }} /></label>
          <p className="text-[10px] text-slate-500">PDF는 PNG로 변환 후 업로드하세요. DXF는 ASCII(LINE·LWPOLYLINE·CIRCLE), 밀리미터 도면은 자동 환산됩니다.</p>
          {bg && (
            <div className="rounded bg-slate-800 p-2">
              <div className="mb-1 flex justify-between text-xs"><span>축척</span><span className="font-mono text-sky-300">{bg.metersPerPixel.toFixed(4)} m/px</span></div>
              <input type="range" className="w-full" min={0.1} max={1} step={0.05} value={bg.opacity} onChange={e => s.setBackground({ ...bg, opacity: +e.target.value })} />
              {s.calib.calibrating === 0 ? (
                <Btn className="mt-1 w-full" onClick={() => s.setCalib({ calibrating: 1, pts: [] })}><Ruler size={13} />기준 구간 2점 지정</Btn>
              ) : (
                <div className="mt-1 space-y-1.5">
                  <div className="text-[11px] text-amber-300">{s.calib.pts.length < 2 ? `캔버스에서 ${s.calib.pts.length + 1}번째 점을 클릭 (예: 기둥 간격)` : '실측 거리를 입력하세요'}</div>
                  <NumInput label="실측 거리(m)" value={dist} onChange={setDist} min={0.1} step={0.5} />
                  <div className="flex gap-1"><Btn tone="primary" disabled={s.calib.pts.length < 2} onClick={applyCalib}>축척 적용</Btn><Btn tone="ghost" onClick={() => s.setCalib({ calibrating: 0, pts: [] })}>취소</Btn></div>
                </div>
              )}
              <Btn tone="ghost" className="mt-1" onClick={() => s.setBackground(undefined)}><Trash2 size={12} />배경 제거</Btn>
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
        {s.issues.length === 0 ? <div className="text-xs text-emerald-400">✔ 간섭·통로 위반 없음</div> : (
          <ul className="space-y-1 text-[11px]">{s.issues.map(i => <li key={i.id} className="flex gap-1.5 text-red-300"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{i.msg}</li>)}</ul>
        )}
      </Section>
    </>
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
        <div className="mt-2 flex gap-1.5"><Btn tone="primary" onClick={() => s.addBatch(f)}>배치 추가</Btn><Btn tone="ghost" onClick={s.clearOrders}><Trash2 size={12} />전체 삭제</Btn></div>
      </Section>
      <Section title="오더 프로파일링 (1단계)">
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          {[['총 오더', prof.total], ['총 라인', prof.lines], ['단품', prof.single], ['합포장(다품목)', prof.multi], ['이형(수작업 전용)', prof.irregular], ['긴급', prof.urgent]].map(([k, v]) => (
            <div key={k as string} className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">{k}</div><div className="font-mono text-sm">{(v as number).toLocaleString()}</div></div>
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
              <tr key={o.orderId} className="border-b border-slate-800 text-slate-300">
                <td className="py-0.5 font-mono">{o.orderId.slice(-8)}</td>
                <td>{o.orderType === 'SINGLE' ? '단품' : `${o.lines}라인`}</td>
                <td className={o.priority === 'URGENT' ? 'text-red-400' : o.irregular ? 'text-amber-300' : ''}>{o.priority === 'URGENT' ? '긴급' : o.irregular ? '이형' : o.skuClass}</td>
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
            <div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full bg-blue-500" style={{ width: `${(k.waveReleased / Math.max(1, k.waveTotal)) * 100}%` }} /></div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">자동화 배분</div><div className="font-mono">{e!.assigned.auto}</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">수작업 배분</div><div className="font-mono">{e!.assigned.manual}</div></div>
            </div>
          </>
        ) : <div className="text-xs text-slate-500">시작을 눌러 관제를 개시하세요.</div>}
      </Section>
      <Section title="긴급 오더 투입">
        <div className="flex items-center gap-2"><NumInput label="건수" value={n} min={1} max={200} onChange={setN} /><Btn tone="danger" onClick={() => s.injectUrgent(n)}><Siren size={13} />긴급 투입</Btn></div>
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
          {(e?.log ?? []).map((l, i) => <li key={i}><span className="font-mono text-sky-400">{fmtClock(l.t)}</span> {l.msg}</li>)}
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
          <Btn tone="primary" disabled={s.simProgress !== null || s.orders.length === 0} onClick={s.fastRun}><Zap size={13} />즉시 완주 실행 (결과 리포트)</Btn>
          <div className="text-[11px] text-slate-500">또는 상단 툴바에서 1~20배속 애니메이션으로 관찰할 수 있습니다.</div>
        </div>
        {s.simProgress !== null && <div className="mt-2"><div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full bg-emerald-500" style={{ width: `${s.simProgress}%` }} /></div><div className="mt-1 text-[11px] text-slate-400">{s.simProgress}% 처리중…</div></div>}
      </Section>
      {r && (
        <>
          <Section title="시뮬레이션 리포트">
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">예상 완료 시각</div><div className="font-mono text-sm">{fmtClock(r.t)}</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">소요 시간</div><div className="font-mono text-sm">{fmtDur(r.t)}</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">평균 UPH</div><div className="font-mono text-sm">{r.avgUph.toFixed(0)}</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">최고 UPH</div><div className="font-mono text-sm">{r.peakUph.toFixed(0)}</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">마감 초과</div><div className={`font-mono text-sm ${r.kpi.late ? 'text-red-400' : 'text-emerald-400'}`}>{r.kpi.late}건</div></div>
              <div className="rounded bg-slate-800 px-2 py-1.5"><div className="text-[10px] text-slate-400">리젝트</div><div className={`font-mono text-sm ${r.kpi.exceptions ? 'text-amber-300' : ''}`}>{r.kpi.exceptions}건</div></div>
            </div>
          </Section>
          <Section title="병목 순위">
            <div className="space-y-1.5">
              {r.ranked.slice(0, 6).map(b => (
                <div key={b.id} className="text-[11px]">
                  <div className="flex justify-between"><span className="truncate pr-2">{b.name}</span><span className="font-mono text-slate-400">대기 {b.avgQ.toFixed(1)} · {(b.util * 100).toFixed(0)}%</span></div>
                  <div className="h-1.5 overflow-hidden rounded bg-slate-700"><div className="h-full" style={{ width: `${Math.min(100, b.util * 100)}%`, background: `hsl(${130 - 130 * Math.min(1, b.util)} 80% 50%)` }} /></div>
                </div>))}
            </div>
          </Section>
          <Section title="튜닝 제안">
            {r.advice.length === 0 ? <div className="text-xs text-emerald-400">현재 파라미터로 병목이 감지되지 않았습니다.</div> :
              <ul className="space-y-1.5 text-[11px] text-slate-300">{r.advice.map((a, i) => <li key={i} className="flex gap-1"><ChevronRight size={12} className="mt-0.5 shrink-0 text-sky-400" />{a}</li>)}</ul>}
            <Btn tone="good" className="mt-3 w-full" onClick={s.release}><Rocket size={13} />현장 작업 지시(Release) 실행</Btn>
          </Section>
        </>
      )}
    </>
  )
}
