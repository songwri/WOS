import { useEffect } from 'react'
import Canvas from './components/Canvas'
import Dashboard from './components/Dashboard'
import Inspector from './components/Inspector'
import LeftPanel from './components/LeftPanel'
import Toolbar, { NavRail } from './components/Toolbar'
import { useWos } from './store'

export default function App() {
  const running = useWos(s => s.running)
  const mode = useWos(s => s.mode)
  const toast = useWos(s => s.toast)
  const issues = useWos(s => s.issues.length)

  useEffect(() => { useWos.getState().revalidate() }, [])
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => useWos.getState().advance(0.1), 100)
    return () => clearInterval(id)
  }, [running])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useWos.getState()
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return
      if (s.mode === 'DESIGN' && (e.key === 'Delete' || e.key === 'Backspace')) s.deleteSel()
      if (s.mode === 'DESIGN' && e.key.toLowerCase() === 'r') s.rotateSel()
      if (e.key === ' ' && (s.mode === 'LIVE' || s.mode === 'SIM')) { e.preventDefault(); s.play() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="flex h-full">
      <NavRail />
      <div className="flex min-w-0 flex-1 flex-col">
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <LeftPanel />
        <div className="relative min-w-0 flex-1">
          <Canvas />
          {toast && <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-lg border border-white/[0.08] bg-slate-800 px-4 py-2 text-sm text-slate-100 shadow-lg">{toast}</div>}
          {mode === 'DESIGN' && issues > 0 && <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-lg border border-white/[0.08] bg-slate-800 px-3 py-1.5 text-xs text-slate-100"><span className="h-2 w-2 rounded-full bg-bad" />배치 오류 {issues}건</div>}
        </div>
        <Inspector />
      </div>
      {(mode === 'LIVE' || mode === 'SIM') && <Dashboard />}
      </div>
    </div>
  )
}
