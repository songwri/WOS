import type * as React from 'react'
import { crewPose, STATE_COLOR, STATE_KO } from '../crew'
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildNavGrid, clearancesOf, footprint, portWorld, rotLocal } from '../geometry'
import { portsOf, resolveSpec } from '../models/registry'
import type { EquipNode } from '../types'
import { activeEngine, useWos } from '../store'
import type { RT } from '../engine'

const C30 = 0.866
export type Proj = (x: number, y: number, z?: number) => [number, number]
const mk2d: Proj = (x, y) => [x, y]
const mkIso: Proj = (x, y, z = 0) => [(x - y) * C30, (x + y) * 0.5 - z * 0.75]

const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16)
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)))
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`
}
const heatColor = (p: number) => {
  const h = 130 - 130 * Math.min(1, Math.max(0, p))
  return `hsl(${h} 85% 50%)`
}
const poly = (pts: [number, number][]) => pts.map(p => p.join(',')).join(' ')

interface Drag { id: string; offX: number; offY: number; sx: number; sy: number; lx: number; ly: number; moved: boolean }

export default function Canvas() {
  const st = useWos()
  const { layout, view, mode, selected, issues, showHeat, showNav, showPorts, showWarn, calib, areaPick, rackArea } = st
  const svgRef = useRef<SVGSVGElement>(null)
  const [vp, setVp] = useState({ tx: 0, ty: 0, k: 10 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [dragBlocked, setDragBlocked] = useState(false)
  const pan = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null)
  const proj = view === 'ISO' ? mkIso : mk2d
  const eng = activeEngine()
  const t = eng?.t ?? 0

  // ── 화면 맞춤
  const fit = () => {
    const el = svgRef.current; if (!el) return
    const W = el.clientWidth, H = el.clientHeight
    const corners = [[0, 0], [layout.widthMeters, 0], [0, layout.heightMeters], [layout.widthMeters, layout.heightMeters]].map(([x, y]) => proj(x, y, 0))
    const zs = proj(0, 0, 8)
    const xs = corners.map(c => c[0]), ys = [...corners.map(c => c[1]), zs[1]]
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
    const k = Math.min((W - 40) / (maxX - minX), (H - 40) / (maxY - minY))
    setVp({ k, tx: (W - (maxX - minX) * k) / 2 - minX * k, ty: (H - (maxY - minY) * k) / 2 - minY * k })
  }
  useEffect(() => { const id = setTimeout(fit, 30); return () => clearTimeout(id) }, [view, layout.widthMeters, layout.heightMeters])
  useEffect(() => { const r = () => fit(); window.addEventListener('resize', r); return () => window.removeEventListener('resize', r) })

  const toWorld = (cx: number, cy: number) => {
    const el = svgRef.current!, r = el.getBoundingClientRect()
    const u = (cx - r.left - vp.tx) / vp.k, v = (cy - r.top - vp.ty) / vp.k
    if (view === '2D') return { x: u, y: v }
    const a = u / C30, b = 2 * v
    return { x: (a + b) / 2, y: (b - a) / 2 }
  }

  const onWheel = (e: React.WheelEvent) => {
    const el = svgRef.current!, r = el.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const f = e.deltaY < 0 ? 1.12 : 1 / 1.12
    const k = Math.max(2, Math.min(80, vp.k * f))
    setVp({ k, tx: mx - ((mx - vp.tx) / vp.k) * k, ty: my - ((my - vp.ty) / vp.k) * k })
  }

  const onBgDown = (e: React.PointerEvent) => {
    if (areaPick) { st.setAreaPick([...areaPick, toWorld(e.clientX, e.clientY)]); return }
    if (calib.calibrating > 0) {
      const w = toWorld(e.clientX, e.clientY)
      const pts = [...calib.pts, w]
      st.setCalib({ pts, calibrating: pts.length >= 2 ? 2 : 1 })
      return
    }
    st.select(null)
    pan.current = { x: e.clientX, y: e.clientY, tx: vp.tx, ty: vp.ty }
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    if (drag) {
      const w = toWorld(e.clientX, e.clientY)
      const nx = w.x - drag.offX, ny = w.y - drag.offY
      const r = st.moveNode(drag.id, nx, ny, false)
      setDragBlocked(r.blocked.length > 0)
      setDrag({ ...drag, lx: nx, ly: ny, moved: true })
    } else if (pan.current) {
      setVp({ ...vp, tx: pan.current.tx + e.clientX - pan.current.x, ty: pan.current.ty + e.clientY - pan.current.y })
    }
  }
  const onUp = () => {
    if (drag) {
      if (drag.moved) {
        const r = st.moveNode(drag.id, drag.lx, drag.ly, true)
        if (r.blocked.length) st.placeRaw(drag.id, drag.sx, drag.sy)
      }
      setDrag(null); setDragBlocked(false)
    }
    pan.current = null
  }
  const onNodeDown = (e: React.PointerEvent, n: EquipNode) => {
    e.stopPropagation()
    if (calib.calibrating > 0 || areaPick) return onBgDown(e)
    st.select(n.id)
    if (mode !== 'DESIGN') return
    const w = toWorld(e.clientX, e.clientY)
    setDrag({ id: n.id, offX: w.x - n.x, offY: w.y - n.y, sx: n.x, sy: n.y, lx: n.x, ly: n.y, moved: false })
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const modelId = e.dataTransfer.getData('equip/model')
    if (!modelId || mode !== 'DESIGN') return
    const w = toWorld(e.clientX, e.clientY)
    st.addNode(modelId, w.x, w.y)
  }

  // ── 정적 레이어
  const nav = useMemo(() => (showNav ? buildNavGrid(layout) : null), [showNav, layout.nodes, layout.obstacles, layout.walls, layout.widthMeters, layout.heightMeters])
  const navPath = useMemo(() => {
    if (!nav) return ''
    let d = ''
    for (let y = 0; y < nav.rows; y++) for (let x = 0; x < nav.cols; x++) if (nav.free[y * nav.cols + x]) {
      const p = [proj(x, y), proj(x + 1, y), proj(x + 1, y + 1), proj(x, y + 1)]
      d += `M${p[0]}L${p[1]}L${p[2]}L${p[3]}Z`
    }
    return d
  }, [nav, view])

  const issueNodes = useMemo(() => new Set(issues.flatMap(i => i.nodeIds)), [issues])
  const sorted = useMemo(() => [...layout.nodes].sort((a, b) => {
    const ra = footprint(a), rb = footprint(b)
    return (ra.x + ra.w / 2 + ra.y + ra.h / 2) - (rb.x + rb.w / 2 + rb.y + rb.h / 2)
  }), [layout.nodes])

  const W = layout.widthMeters, H = layout.heightMeters
  const floor = [proj(0, 0), proj(W, 0), proj(W, H), proj(0, H)]
  const prism = (x0: number, y0: number, x1: number, y1: number, z: number, color: string, extra?: { opacity?: number; stroke?: string; sw?: number; cls?: string }) => {
    const o = extra?.opacity ?? 1
    if (view === '2D') return <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill={color} fillOpacity={o} stroke={extra?.stroke ?? shade(color.startsWith('#') ? color : '#888888', 0.6)} strokeWidth={(extra?.sw ?? 1) / vp.k * 1.4} className={extra?.cls} />
    const top = poly([proj(x0, y0, z), proj(x1, y0, z), proj(x1, y1, z), proj(x0, y1, z)])
    const right = poly([proj(x1, y0, 0), proj(x1, y1, 0), proj(x1, y1, z), proj(x1, y0, z)])
    const front = poly([proj(x0, y1, 0), proj(x1, y1, 0), proj(x1, y1, z), proj(x0, y1, z)])
    const c = color.startsWith('#') ? color : '#888888'
    return (<g opacity={o} className={extra?.cls}>
      <polygon points={right} fill={shade(c, 0.6)} /><polygon points={front} fill={shade(c, 0.78)} />
      <polygon points={top} fill={color} stroke={extra?.stroke ?? shade(c, 0.5)} strokeWidth={(extra?.sw ?? 1) / vp.k * 1.2} />
    </g>)
  }

  // ── 동적 토큰
  const tokens: React.ReactElement[] = []
  const badges: React.ReactElement[] = []
  if (eng && mode !== 'DESIGN') {
    for (const n of layout.nodes) {
      const rt: RT | undefined = eng.rt.get(n.id); if (!rt) continue
      const spec = resolveSpec(n), r = footprint(n)
      const ports = portsOf(n)
      const ins = ports.filter(p => p.direction === 'IN').map(p => portWorld(n, p)), outs = ports.filter(p => p.direction === 'OUT').map(p => portWorld(n, p))
      const a = ins[0] ?? { x: r.x + 0.3, y: r.y + r.h / 2 }, b = outs[0] ?? { x: r.x + r.w - 0.3, y: r.y + r.h / 2 }
      if (n.type === 'AGV_FLEET' || n.type === 'GTP_AMR') {
        const cnt = Math.min(n.type === 'GTP_AMR' ? 24 : 14, Math.max(1, Math.round((n.parameters.robotCount ?? n.parameters.robots ?? 8) as number)))
        const busy = rt.serving.length
        for (let i = 0; i < cnt; i++) {
          const ph = t * 0.15 * (1 + (i % 3) * 0.2) + i * 1.7
          const x = r.x + r.w / 2 + (r.w / 2 - 0.9) * Math.sin(ph), y = r.y + r.h / 2 + (r.h / 2 - 0.9) * Math.sin(ph * 1.3 + i)
          const [px, py] = proj(x, y, 0.6)
          const active = i < busy
          tokens.push(<circle key={`${n.id}r${i}`} cx={px} cy={py} r={0.42} fill={active ? '#059669' : '#94a3b8'} stroke="#fff" strokeWidth={0.1} />)
        }
        continue
      }
      if (n.type === 'PICK_CREW' && rt.crew) {
        // 작업자 에이전트: 남은 동선(점선) + 작업자(상태색) + 끌고 가는 카트
        const c = rt.crew, focus = selected === n.id
        c.workers.forEach(w => {
          const pts = w.segs.filter(q => q.path && q.t1 > eng.t).flatMap(q => q.path!)
          if (pts.length > 1) tokens.push(<polyline key={`${n.id}p${w.idx}`} points={pts.map(p => proj(p.x, p.y, 0.05).join(',')).join(' ')} fill="none" stroke="#ff6d0f" strokeOpacity={focus ? 0.6 : 0.22} strokeWidth={focus ? 0.16 : 0.1} strokeDasharray="0.5 0.35" strokeLinejoin="round" />)
        })
        c.workers.forEach(w => {
          const p = crewPose(w, eng.t, c.home)
          if (p.cart) {
            const cx = p.x - p.hx * 0.95, cy = p.y - p.hy * 0.95, ax = p.hx * 0.5, ay = p.hy * 0.5, bx = -p.hy * 0.32, by = p.hx * 0.32
            const q = [[cx + ax + bx, cy + ay + by], [cx + ax - bx, cy + ay - by], [cx - ax - bx, cy - ay - by], [cx - ax + bx, cy - ay + by]].map(([x, y]) => proj(x, y, 0.5).join(',')).join(' ')
            tokens.push(<polygon key={`${n.id}c${w.idx}`} points={q} fill="#cbd5e1" stroke="#283044" strokeWidth={0.06} />)
            if (w.tasks.length) { const [tx, ty] = proj(cx, cy, 0.9); tokens.push(<text key={`${n.id}ct${w.idx}`} x={tx} y={ty + 0.25} textAnchor="middle" fontSize={0.6} fontWeight={700} fill="#0c111d" style={{ pointerEvents: 'none' }}>{w.tasks.length}</text>) }
          }
          const [fx, fy] = proj(p.x, p.y, 0), [bx2, by2] = proj(p.x, p.y, 1.0)
          if (view === 'ISO') tokens.push(<line key={`${n.id}l${w.idx}`} x1={fx} y1={fy} x2={bx2} y2={by2} stroke="#283044" strokeWidth={0.16} />)
          tokens.push(<circle key={`${n.id}w${w.idx}`} cx={bx2} cy={by2} r={0.38} fill={STATE_COLOR[p.state]} stroke="#fff" strokeWidth={0.1}><title>{`작업자 ${w.idx + 1} · ${STATE_KO[p.state]}`}</title></circle>)
        })
      }
      const wkParam = (n.parameters.workers ?? n.parameters.zones ?? n.parameters.assignedWorkers) as number | undefined
      if (wkParam && n.type !== 'PICK_CREW') {
        // 작업자: 모델의 WORKER 클리어런스 안에, 자세(입식 ●/좌식 ■)로 표시
        const wk = Math.min(12, Math.round(wkParam))
        const busy = Math.min(wk, Math.ceil(rt.serving.length / (n.type === 'ASRS_SHUTTLE' ? 3 : 1)))
        const zone = clearancesOf(n).find(c => c.kind === 'WORKER')?.rect ?? { x: r.x, y: r.y + r.h + 0.1, w: r.w, h: 1 }
        const seated = spec.workstation?.posture === 'SITTING'
        const horiz = zone.w >= zone.h
        for (let i = 0; i < wk; i++) {
          const f = (i + 0.5) / wk
          const [px, py] = proj(horiz ? zone.x + zone.w * f : zone.x + zone.w / 2, horiz ? zone.y + zone.h / 2 : zone.y + zone.h * f, 0.2)
          const fill = i < busy ? '#f59e0b' : '#cbd5e1'
          tokens.push(seated
            ? <rect key={`${n.id}w${i}`} x={px - 0.3} y={py - 0.3} width={0.6} height={0.6} rx={0.12} fill={fill} stroke="#78350f" strokeWidth={0.06} />
            : <circle key={`${n.id}w${i}`} cx={px} cy={py} r={0.32} fill={fill} stroke="#78350f" strokeWidth={0.06} />)
        }
      }
      let k = 0
      for (const s of rt.serving.slice(0, 36)) {
        const f = s.blocked ? 1 : Math.min(1, (eng.t - s.start) / Math.max(0.5, s.finish - s.start))
        const jitter = ((k++ * 37) % 7 - 3) * 0.12
        const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
        const x = a.x + (b.x - a.x) * f + (horizontal ? 0 : jitter), y = a.y + (b.y - a.y) * f + (horizontal ? jitter : 0)
        const [px, py] = proj(x, y, spec.z + 0.2)
        tokens.push(<circle key={`${n.id}s${s.task.id}`} cx={px} cy={py} r={s.task.urgent ? 0.38 : 0.28} fill={s.task.urgent ? '#ef4444' : s.blocked ? '#f97316' : '#0f172a'} stroke="#fff" strokeWidth={0.07} />)
      }
      const ql = rt.queue.length
      for (let i = 0; i < Math.min(ql, 10); i++) {
        const [px, py] = proj(a.x - 0.5 - i * 0.55, a.y + (i % 2 ? 0.3 : -0.3), 0.3)
        tokens.push(<circle key={`${n.id}q${i}`} cx={px} cy={py} r={0.22} fill={rt.queue[i].urgent ? '#ef4444' : '#64748b'} opacity={0.8} />)
      }
      if (spec.category !== 'AUX') {
        const [bx, by] = proj(r.x + r.w / 2, r.y, spec.z + 1.6)
        const lvl = rt.h.level
        badges.push(
          <g key={`bd${n.id}`} transform={`translate(${bx},${by})`} style={{ pointerEvents: 'none' }}>
            <rect x={n.type === 'DAS_WALL' || n.type === 'PICK_CREW' ? -3.6 : -2.6} y={-1.15} width={n.type === 'DAS_WALL' || n.type === 'PICK_CREW' ? 7.2 : 5.2} height={1.5} rx={0.35} fill={lvl === 'FAULT' ? '#dc2626' : lvl === 'CRITICAL' ? '#ea580c' : lvl === 'WARNING' ? '#d97706' : '#0f172a'} opacity={0.88} />
            <text textAnchor="middle" y={-0.1} fontSize={0.95} fill="#fff" fontWeight={600}>{lvl === 'FAULT' ? '정지' : rt.sleeping ? '절전' : n.type === 'DAS_WALL' ? `셀 ${rt.slotsUsed}/${n.parameters.slots}${rt.held.length ? ` · 대기${rt.held.length}` : ''}` : n.type === 'PICK_CREW' && rt.crew ? `작업 ${rt.crew.workers.filter(w => w.segs.length).length}/${rt.crew.workers.length} · Q${ql}` : `Q${ql} · ${(rt.emaUtil * 100).toFixed(0)}%`}</text>
          </g>)
      }
    }
    for (const tr of eng.transits) {
      const A = layout.nodes.find(n => n.id === tr.from), B = layout.nodes.find(n => n.id === tr.to); if (!A || !B) continue
      const ra = footprint(A), rb = footprint(B)
      const f = Math.min(1, (eng.t - tr.depart) / Math.max(1, tr.arrive - tr.depart))
      let x = ra.x + ra.w / 2 + (rb.x + rb.w / 2 - ra.x - ra.w / 2) * f, y = ra.y + ra.h / 2 + (rb.y + rb.h / 2 - ra.y - ra.h / 2) * f
      if (tr.loop) { x = ra.x + ra.w / 2 + Math.cos(f * 6.28) * ra.w * 0.4; y = ra.y + ra.h / 2 + Math.sin(f * 6.28) * ra.h * 0.4 }
      const [px, py] = proj(x, y, tr.loop ? 2 : 1)
      tokens.push(<circle key={`tr${tr.task.id}`} cx={px} cy={py} r={0.32} fill={tr.loop ? '#8b5cf6' : '#2563eb'} stroke="#fff" strokeWidth={0.08} />)
    }
  }

  const bg = layout.background
  const cursor = calib.calibrating > 0 || areaPick ? 'crosshair' : drag ? 'grabbing' : 'default'

  return (
    <div className="relative w-full h-full">
    <svg ref={svgRef} className="w-full h-full select-none" style={{ cursor, background: '#0a0e18', touchAction: 'none' }}
      onWheel={onWheel} onPointerDown={onBgDown} onPointerMove={onMove} onPointerUp={onUp}
      onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      <g transform={`translate(${vp.tx},${vp.ty}) scale(${vp.k})`}>
        <polygon points={poly(floor as [number, number][])} fill="#f3f5f8" stroke="#7a8296" strokeWidth={0.12} />
        {bg && (
          <image href={bg.dataUrl} x={0} y={0} width={bg.widthPx * bg.metersPerPixel} height={bg.heightPx * bg.metersPerPixel} opacity={bg.opacity}
            transform={view === 'ISO' ? `matrix(${C30},0.5,${-C30},0.5,0,0)` : undefined} preserveAspectRatio="none" />
        )}
        {/* 5m 그리드 */}
        <g stroke="#dde1ea" strokeWidth={0.04} opacity={0.8}>
          {Array.from({ length: Math.floor(W / 5) + 1 }, (_, i) => { const [a, b] = proj(i * 5, 0), [c, d] = proj(i * 5, H); return <line key={`gx${i}`} x1={a} y1={b} x2={c} y2={d} /> })}
          {Array.from({ length: Math.floor(H / 5) + 1 }, (_, i) => { const [a, b] = proj(0, i * 5), [c, d] = proj(W, i * 5); return <line key={`gy${i}`} x1={a} y1={b} x2={c} y2={d} /> })}
        </g>
        {nav && <path d={navPath} fill="#10b981" opacity={0.16} />}
        {layout.walls.map((w, i) => { const [a, b] = proj(w.x1, w.y1), [c, d] = proj(w.x2, w.y2); return <line key={`w${i}`} x1={a} y1={b} x2={c} y2={d} stroke="#2b2b2e" strokeWidth={0.28} strokeLinecap="round" /> })}
        {layout.obstacles.map(o => <g key={o.id}>{prism(o.x, o.y, o.x + o.w, o.y + o.h, 4, '#4a4a4f', { stroke: '#232325' })}</g>)}

        {(mode === 'DESIGN' || mode === 'CONFIG') && layout.nodes.flatMap(n => clearancesOf(n).map((c, i) => {
          const q = c.rect, pts = [proj(q.x, q.y), proj(q.x + q.w, q.y), proj(q.x + q.w, q.y + q.h), proj(q.x, q.y + q.h)]
          return <polygon key={`cl${n.id}${i}`} points={poly(pts as [number, number][])} fill={CL_COLOR[c.kind]} fillOpacity={0.14} stroke={CL_COLOR[c.kind]} strokeWidth={0.06} strokeDasharray="0.4 0.25" style={{ pointerEvents: 'none' }} />
        }))}
        {mode === 'DESIGN' && rackArea && (() => { const q = rackArea, pts = [proj(q.x, q.y), proj(q.x + q.w, q.y), proj(q.x + q.w, q.y + q.h), proj(q.x, q.y + q.h)]; return <polygon points={poly(pts as [number, number][])} fill="#1e8fff" fillOpacity={0.08} stroke="#1570d6" strokeWidth={0.12} strokeDasharray="0.8 0.4" style={{ pointerEvents: 'none' }} /> })()}
        {areaPick?.map((p, i) => { const [px, py] = proj(p.x, p.y); return <circle key={`ap${i}`} cx={px} cy={py} r={0.5} fill="#1570d6" /> })}
        {sorted.map(n => {
          const s = resolveSpec(n), r = footprint(n)
          const rt = eng?.rt.get(n.id)
          const sel = selected === n.id
          const bad = issueNodes.has(n.id) && mode === 'DESIGN'
          const dragging = drag?.id === n.id
          const ghostBad = dragging && dragBlocked
          const pr = eng && rt ? eng.pressure(n.id) : 0
          const lvl = rt?.h.level
          const [lx, ly] = proj(r.x + r.w / 2, r.y + r.h / 2, s.z)
          return (
            <g key={n.id} onPointerDown={e => onNodeDown(e, n)} style={{ cursor: mode === 'DESIGN' ? 'grab' : 'pointer' }}>
              {prism(r.x, r.y, r.x + r.w, r.y + r.h, s.z, ghostBad || bad ? '#ef4444' : s.color, { stroke: sel ? '#0f172a' : undefined, sw: sel ? 3 : 1, opacity: ghostBad ? 0.75 : 1 })}
              {showHeat && eng && prism(r.x, r.y, r.x + r.w, r.y + r.h, s.z + 0.05, heatColor(pr), { opacity: 0.72, stroke: 'none' })}
              {showWarn && eng && lvl && lvl !== 'OK' && (
                <g style={{ pointerEvents: 'none' }}>
                  {prism(r.x - 0.7, r.y - 0.7, r.x + r.w + 0.7, r.y + r.h + 0.7, 0.05, lvl === 'WARNING' ? '#f59e0b' : '#ef4444', { opacity: 0.32, cls: 'warn-pulse', stroke: lvl === 'WARNING' ? '#d97706' : '#b91c1c' })}
                </g>
              )}
              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(1.3, Math.max(0.7, Math.min(Math.min(r.w, r.h) / 4.2, (Math.max(r.w, r.h) - 0.6) / (s.short.length * 1.05))))} fill="#fff" fontWeight={700} style={{ pointerEvents: 'none', paintOrder: 'stroke', stroke: 'rgba(0,0,0,.35)', strokeWidth: 0.12 }}>{s.short}</text>
              {n.type === 'PALLET_RACK' && <RackLines n={n} proj={proj} z={s.z} k={vp.k} />}
              {showPorts && portsOf(n).map(p => {
                const w = portWorld(n, p), [px, py] = proj(w.x, w.y, 0.05)
                return <circle key={p.portId} cx={px} cy={py} r={0.38} fill={p.direction === 'IN' ? '#22c55e' : '#f97316'} stroke={p.carrier && p.carrier !== 'ANY' ? CARRIER_COLOR[p.carrier] : '#fff'} strokeWidth={p.carrier && p.carrier !== 'ANY' ? 0.18 : 0.1} style={{ pointerEvents: 'none' }}><title>{`${p.portId} ${p.direction} · ${p.carrier ?? 'ANY'}`}</title></circle>
              })}
              {bad && <text x={lx} y={ly - 1.4} textAnchor="middle" fontSize={0.9} fill="#b91c1c" fontWeight={700} style={{ pointerEvents: 'none' }}>배치 오류</text>}
            </g>
          )
        })}
        {/* 연결선 */}
        {layout.edges.map(e => {
          const a = layout.nodes.find(n => n.id === e.fromNode), b = layout.nodes.find(n => n.id === e.toNode); if (!a || !b) return null
          const pa = portsOf(a).find(p => p.portId === e.fromPort); if (!pa) return null
          const w = portWorld(a, pa), [px, py] = proj(w.x, w.y, 0.1)
          return <circle key={e.id} cx={px} cy={py} r={0.55} fill="none" stroke="#16a34a" strokeWidth={0.13} style={{ pointerEvents: 'none' }} />
        })}
        {tokens}
        {badges}
        {/* 이슈 영역 (기둥 간섭 등) */}
        {mode === 'DESIGN' && issues.filter(i => i.rect).map(i => { const q = i.rect!; return <g key={i.id} style={{ pointerEvents: 'none' }}>{prism(q.x - 0.3, q.y - 0.3, q.x + q.w + 0.3, q.y + q.h + 0.3, 0.1, '#ef4444', { opacity: 0.4, stroke: '#b91c1c' })}</g> })}
        {calib.pts.map((p, i) => { const [px, py] = proj(p.x, p.y); return <circle key={i} cx={px} cy={py} r={0.5} fill="#1570d6" stroke="#fff" strokeWidth={0.12} /> })}
        {calib.pts.length === 2 && (() => { const [a, b] = proj(calib.pts[0].x, calib.pts[0].y), [c, d] = proj(calib.pts[1].x, calib.pts[1].y); return <line x1={a} y1={b} x2={c} y2={d} stroke="#1570d6" strokeWidth={0.18} strokeDasharray="0.6 0.4" /> })()}
      </g>
      <g className="pointer-events-none">
        <text x={16} y={24} fontSize={12} fill="#7a8296" fontWeight={500}>{view === 'ISO' ? '2.5D 아이소메트릭' : '2D 평면'} · {W}m × {H}m · 축척 1m = {(vp.k).toFixed(0)}px</text>
      </g>
    </svg>
      <div className="absolute right-4 top-4 flex gap-1">
        <button onClick={fit} className="h-8 rounded-lg border border-white/[0.08] bg-slate-800 px-3 text-xs text-slate-100 transition-colors duration-150 hover:bg-slate-700">화면 맞춤</button>
      </div>
    </div>
  )
}

const CL_COLOR: Record<string, string> = { WORKER: '#0284c7', MAINT: '#64748b', FORKLIFT: '#d97706', SAFETY: '#dc2626' }
const CARRIER_COLOR: Record<string, string> = { TOTE: '#2563eb', CARTON: '#a16207', PALLET: '#7c2d12', POD: '#0d9488' }

/** 팔레트랙 베이 구분선 (상면) */
function RackLines({ n, proj, z, k }: { n: import('../types').EquipNode; proj: Proj; z: number; k: number }) {
  const s = resolveSpec(n)
  const bays = Math.round(n.parameters.bays as number), bw = n.parameters.bayWidthM as number
  const lines: React.ReactElement[] = []
  for (let i = 1; i < bays; i++) {
    const a = rotLocal(n, i * bw, 0), b = rotLocal(n, i * bw, s.h)
    const [x1, y1] = proj(n.x + a.x, n.y + a.y, z), [x2, y2] = proj(n.x + b.x, n.y + b.y, z)
    lines.push(<line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(0,0,0,.35)" strokeWidth={1.2 / k} />)
  }
  if (n.parameters.backToBack) {
    const a = rotLocal(n, 0, s.h / 2), b = rotLocal(n, s.w, s.h / 2)
    const [x1, y1] = proj(n.x + a.x, n.y + a.y, z), [x2, y2] = proj(n.x + b.x, n.y + b.y, z)
    lines.push(<line key="flue" x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(0,0,0,.45)" strokeWidth={1.6 / k} />)
  }
  return <g style={{ pointerEvents: 'none' }}>{lines}</g>
}
