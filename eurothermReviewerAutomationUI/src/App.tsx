// Report Runner: the page frame, keyboard shortcuts and the four tabs.
import { useEffect, useRef, useState } from 'react'
import { AppProvider, TABS, useApp, type Tab } from './state/app'
import { CompanyLogo, Footer, Header, HelpDrawer, Login, Sidebar, Toast } from './components/Shell'
import { Icon } from './lib/icons'
import { connectionText, hasRun, progress } from './lib/status'
import { RECORD } from './lib/channels'
import { genStamp } from './lib/runs'
import RunPage from './pages/RunPage'
import SetupPage from './pages/SetupPage'
import ReportsPage from './pages/ReportsPage'
import HistoryPage from './pages/HistoryPage'
import * as local from './services/local'

const TITLES: Record<Tab, string> = { run: 'Run reports', setup: 'Setup', reports: 'Reports', history: 'Run history' }
const PAGES: Record<Tab, () => React.JSX.Element> = { run: RunPage, setup: SetupPage, reports: ReportsPage, history: HistoryPage }
const ANNOUNCE: Record<string, string> = { offline: 'Server not reachable', Running: 'Run started', Stopping: 'Stopping after the current report', Completed: 'Run completed', Stopped: 'Run stopped', Failed: 'Run failed', other: 'Another automation run is active' }

function Frame() {
  const { user, st, conn, runner, tab, selectTab, dirty } = useApp()
  const [navCollapsed, setNavCollapsed] = useState(() => local.loadFlag('rr-nav-collapsed'))
  const help = useRef<HTMLDialogElement>(null), helpOpener = useRef<HTMLElement | null>(null)

  useEffect(() => { document.body.classList.toggle('signed-out', !user) }, [user])
  useEffect(() => { document.body.classList.toggle('nav-collapsed', navCollapsed); local.saveFlag('rr-nav-collapsed', navCollapsed) }, [navCollapsed])
  useEffect(() => {
    const p = hasRun(st) && st.running ? `${progress(st).pct}% · ` : st?.outcome === 'Completed' ? '✓ ' : st?.outcome === 'Failed' ? '✗ ' : ''
    document.title = `${p}Report Runner`
  }, [st])
  // A warning before leaving with unsaved setup changes.
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn)
  }, [dirty])

  const openHelp = () => { helpOpener.current = document.activeElement as HTMLElement | null; help.current?.showModal() }
  const toggleNav = () => setNavCollapsed((c) => !c)

  // Shortcuts: Shift+R run, 1–4 tabs, ? help, [ menu. Ignored while typing or while a dialog is open.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!user || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      const t = e.target as HTMLElement
      if (t.closest?.('input, select, textarea, [contenteditable="true"]')) return
      if (e.key === 'R' && e.shiftKey) { if (tab === 'run') { e.preventDefault(); dispatchEvent(new Event('rr-run')) } return }
      if (e.key === '?') { e.preventDefault(); openHelp(); return }
      if (e.key === '[') { e.preventDefault(); toggleNav(); return }
      const n = Number(e.key)
      if (n >= 1 && n <= TABS.length) { e.preventDefault(); selectTab(TABS[n - 1]) }
    }
    addEventListener('keydown', on); return () => removeEventListener('keydown', on)
  }, [user, tab, selectTab])

  const key = !conn ? 'offline' : st?.outcome || (st?.lock === 'active' ? 'other' : 'idle')
  if (!user) return <><Login /><Toast /></>
  const Page = PAGES[tab]
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <Header navCollapsed={navCollapsed} onToggleNav={toggleNav} onHelp={openHelp} />
      <div className="shell">
        <Sidebar navCollapsed={navCollapsed} onToggleNav={toggleNav} onHelp={openHelp} />
        <main id="main" className="wrap" tabIndex={-1}>
          <div className="print-head" aria-hidden="true">
            <div className="ph-l"><span><CompanyLogo /></span><div><strong>Report Runner</strong><span> · {TITLES[tab]} · {st?.dataRange?.record || RECORD}</span></div></div>
            <div className="ph-r">Printed {genStamp()} by {user} · times in IST</div>
          </div>
          {!conn && tab !== 'run' && <div className="banner bad" role="alert"><Icon name="offline" /><span>{connectionText(runner.connectionError)} Retrying every 3 seconds…</span></div>}
          <Page />
          <Footer />
        </main>
      </div>
      <p className="sr-only" aria-live="polite">{ANNOUNCE[key] || ''}</p>
      <HelpDrawer dialogRef={help} onClosed={() => helpOpener.current?.focus()} />
      <Toast />
    </>
  )
}

export default function App() {
  return <AppProvider><Frame /></AppProvider>
}
