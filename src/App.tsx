import { useEffect } from 'react'
import Canvas from './components/Canvas'
import Dashboard from './components/Dashboard'
import Inspector from './components/Inspector'
import LeftPanel from './components/LeftPanel'
import Report from './components/Report'
import CompareModal from './components/Compare'
import StatusBar from './components/StatusBar'
import Wizard from './components/Wizard'
import Toolbar, { NavRail } from './components/Toolbar'
import { useWos } from './store'

export default function App() {
  const running = useWos(s => s.running)
  const mode = useWos(s => s.mode)
  const toast = useWos(s => s.toast)

  useEffect(() => { useWos.getState().revalidate() }, [])
  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const id = setInterval(() => { const now = performance.now(); useWos.getState().advance(Math.min(0.25, (now - last) / 1000)); last = now }, 50)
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
        </div>
        <Inspector />
      </div>
      {(mode === 'LIVE' || mode === 'SIM') && <Dashboard />}
      <StatusBar />
      </div>
      <Wizard />
      <Report />
      <CompareModal />
    </div>
  )
}
