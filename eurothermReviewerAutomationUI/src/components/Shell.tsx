// Page frame: header, sidebar, footer, toast, help drawer, company logo and the sign-in page.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { Icon } from '../lib/icons'
import { useApp, TABS, type Tab } from '../state/app'
import { hasRun, progress } from '../lib/status'
import { RECORD } from '../lib/channels'
import { showDate } from '../lib/time'
import { latestRun } from '../lib/runs'
import * as local from '../services/local'

export const VERSION = '1.0.0'
// A copy of the Spinos logo served with the page (public/company-logo.png), so it works without internet.
const DEFAULT_LOGO = '/company-logo.png'
const COMPANY = 'Spinos Life Science'

export function CompanyLogo() {
  const { logo } = useApp()
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const src = logo || DEFAULT_LOGO
  if (failedSrc === src) return <span className="co-name">{logo ? 'Company logo' : COMPANY}</span>
  return <img src={src} alt="Company logo" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
}

const initials = (u: string) => u.split(/[.\s_-]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('') || 'U'

interface NavProps { navCollapsed: boolean; onToggleNav: () => void; onHelp: () => void }

export function Header({ onToggleNav, navCollapsed, onHelp }: NavProps) {
  const { st, conn, user, setUser, toast } = useApp()
  return (
    <header className="appbar">
      <div className="topbar"><div className="wrap appbar-in">
        <div className="brand">
          <button className="icon-btn nav-toggle" type="button" aria-controls="sidebar" aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? 'Open menu' : 'Close menu'} title={navCollapsed ? 'Open menu ( [ )' : 'Close menu ( [ )'} onClick={onToggleNav}><Icon name="panel" /></button>
          <span className="logo"><Icon name="logo" /></span>
          <div style={{ minWidth: 0 }}>
            <span className="brand-name">Report Runner</span>
            <p className="sub">{`${st?.dataRange?.record || RECORD} · times in IST`}</p>
          </div>
          <span className="hdr-co"><CompanyLogo /></span>
        </div>
        <div className="appbar-tools">
          <span className={`conn${conn ? '' : ' off'}`}>{conn ? 'Connected' : 'Server not reachable'}</span>
          <button className="icon-btn" type="button" aria-label="Help and keyboard shortcuts" title="Help (?)" aria-haspopup="dialog" onClick={onHelp}><Icon name="help" /></button>
          <span className="tsep" aria-hidden="true" />
          <div className="user">
            <span className="avatar" aria-hidden="true">{initials(user || '')}</span>
            <span className="uname">{user}<small>Operator</small></span>
            <button className="icon-btn" type="button" aria-label="Sign out" title="Sign out" onClick={() => {
              local.clearUser(); setUser(null); toast(st?.running ? 'Signed out. The run keeps going.' : 'Signed out')
            }}><Icon name="logout" /></button>
          </div>
        </div>
      </div></div>
    </header>
  )
}

const NAV: [Tab, string, string][] = [['run', 'play', 'Run reports'], ['setup', 'gear', 'Setup'], ['reports', 'file', 'Reports'], ['history', 'clock', 'History']]

export function Sidebar({ navCollapsed, onToggleNav, onHelp }: NavProps) {
  const app = useApp()
  const { st, conn, tab, selectTab, history, saved, schedPaused, dirty, fails } = app
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const setupBad = conn && fails.some((f) => f.id === 'input' || f.id === 'channels')
  const keys = (e: KeyboardEvent, i: number) => {
    const k = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 } as Record<string, number>)[e.key]
    let n: number | null = null
    if (k) n = (i + k + TABS.length) % TABS.length
    if (e.key === 'Home') n = 0
    if (e.key === 'End') n = TABS.length - 1
    if (n !== null) { e.preventDefault(); selectTab(TABS[n]); tabRefs.current[n]?.focus() }
  }
  const lock = st?.running && st.ownRunActive ? ['info', 'This run'] : st?.lock === 'active' ? ['warn', 'Other run'] : st?.lock === 'stale' ? ['bad', 'Stale'] : ['', 'Free']
  let run
  const last = latestRun(history)
  if (!conn) run = <div className="ss-run"><strong>Unknown</strong><span>Server not reachable</span></div>
  else if (hasRun(st) && st.running) {
    const p = progress(st)
    run = <div className="ss-run"><strong>{st.outcome === 'Stopping' ? 'Stopping…' : 'Running'} · {p.pct}%</strong><div className="bar sm"><div className="bar-fill" style={{ width: `${p.pct}%` }} /></div><span>{showDate(st.end.slice(0, 10))} · {st.reportsDone} of {p.total} PDFs</span></div>
  } else if (hasRun(st)) run = <div className="ss-run"><strong>{st.outcome}</strong><span>{showDate(st.end.slice(0, 10))} · {st.reportsDone} PDFs</span></div>
  else run = <div className="ss-run"><strong>Idle</strong><span>{last ? `Last: ${showDate(last.date)} · ${last.outcome} · ${last.mins} min` : 'No run recorded yet'}</span></div>
  return (
    <aside className="sidebar" id="sidebar" aria-label="Navigation">
      <p className="side-label">Workspace</p>
      <nav aria-label="Main">
        <div className="tabs" role="tablist" aria-label="Sections" aria-orientation="vertical">
          {NAV.map(([id, icon, label], i) => (
            <button key={id} ref={(el) => { tabRefs.current[i] = el }} role="tab" type="button" id={`tab-${id}`} aria-controls={tab === id ? 'main' : undefined}
              aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} title={label} onClick={() => selectTab(id)} onKeyDown={(e) => keys(e, i)}>
              <span className="nav-ic"><Icon name={icon} /></span><span className="nav-t">{label}</span>
              {id === 'setup' && (setupBad || dirty) && <span className={`tab-dot${setupBad ? '' : ' warn'}`} title={setupBad ? 'Setup needs attention' : 'Unsaved changes'} />}
              {id === 'reports' && !!st?.reportsDone && <span className="count">{st.reportsDone}</span>}
              {id === 'history' && <span className="count">{history.length}</span>}
              <kbd className="nav-k">{i + 1}</kbd>
            </button>
          ))}
        </div>
      </nav>
      <div className="side-status">
        <p className="side-label">System</p>
        <div className="ss-row"><i className={`ss-dot ${conn ? '' : 'bad'}`} />Server<b>{conn ? 'Connected' : 'Offline'}</b></div>
        <div className="ss-row"><i className={`ss-dot ${!conn ? 'bad' : st?.dataRange ? '' : 'warn'}`} />Reviewer data<b>{!conn ? '—' : st?.dataRange ? `to ${showDate(st.dataRange.end.slice(0, 10)).slice(0, 5)}` : 'Not checked'}</b></div>
        <div className="ss-row"><i className={`ss-dot ${lock[0]}`} />Automation lock<b>{lock[1]}</b></div>
        <div className="ss-row"><i className={`ss-dot ${saved.schedule.enabled ? '' : 'warn'}`} style={saved.schedule.enabled ? undefined : { background: 'var(--line-strong)' }} />Daily run<b>{saved.schedule.enabled ? saved.schedule.time : schedPaused ? 'Paused' : 'Off'}</b></div>
        <p className="side-label" style={{ marginTop: 'var(--sp-3)' }}>Current run</p>{run}
      </div>
      <div className="side-foot">
        <button type="button" className="side-link" title="Help & shortcuts" onClick={onHelp}><span className="nav-ic"><Icon name="help" /></span><span className="nav-t">Help &amp; shortcuts</span></button>
        <button type="button" className="side-link" id="sideCollapse" aria-controls="sidebar" aria-expanded={!navCollapsed} title={navCollapsed ? 'Open menu' : 'Close menu'} onClick={onToggleNav}>
          <span className="nav-ic"><Icon name={navCollapsed ? 'chevR' : 'chevL'} /></span><span className="nav-t">{navCollapsed ? 'Open menu' : 'Close menu'}</span></button>
        <p className="side-ver">Report Runner {VERSION}</p>
      </div>
    </aside>
  )
}

export function Footer() {
  const { st, conn } = useApp()
  return (
    <p className="foot">
      <span>Report Runner {VERSION} <i className="sep">|</i> {st?.dataRange?.record || RECORD} <i className="sep">|</i> {st ? `${st.channels} channels · ${st.reportsPerDay} PDFs per day` : '—'} <i className="sep">|</i> Imports into Reviewer blocked</span>
      <span><i className="dot-ok" style={{ background: conn ? 'var(--ok)' : 'var(--bad)' }} />Server 127.0.0.1:8780 <i className="sep">|</i> IST (UTC+05:30)</span>
    </p>
  )
}

export function Toast() {
  const { toastMsg, toastShow } = useApp()
  return <div className={`toast${toastShow ? ' show' : ''}`} role="status" aria-live="polite">{toastMsg}</div>
}

export function HelpDrawer({ dialogRef, onClosed }: { dialogRef: RefObject<HTMLDialogElement | null>; onClosed: () => void }) {
  return (
    <dialog ref={dialogRef} className="drawer" aria-labelledby="helpTitle" onClose={onClosed}
      onClick={(e) => {
        // Close on a click on the backdrop, outside the drawer; not on blank space inside it.
        const r = e.currentTarget.getBoundingClientRect()
        if (e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) e.currentTarget.close()
      }}>
      <div className="dlg-head"><h2 id="helpTitle">How Report Runner works</h2>
        <button className="icon-btn" type="button" aria-label="Close help" onClick={() => dialogRef.current?.close()}><Icon name="x" /></button></div>
      <div className="dlg-body">
        <section><h3>A run in four steps</h3>
          <ol className="how">
            <li><strong>Choose the report day.</strong> A day runs from 23:58 IST the evening before to 23:58 IST on that date. Yesterday is chosen for you.</li>
            <li><strong>Check the setup.</strong> Input file, output folder, channels and report types. You only change these when something changes on site.</li>
            <li><strong>Press Run.</strong> Chrome opens Eurotherm Reviewer and makes each PDF by itself. Every PDF is checked before it is kept. A full day takes about 13 minutes.</li>
            <li><strong>Open the output folder.</strong> The PDFs are in channel, pen and message folders, with a statistics summary beside them.</li>
          </ol></section>
        <section><h3>Words used on this page</h3>
          <dl className="gloss">
            <dt>Channel log</dt><dd>A chart for each channel, with Min, Max and Avg on the next page.</dd>
            <dt>Pen log</dt><dd>The chart with the recorded values and messages.</dd>
            <dt>Message log</dt><dd>Alarms and other messages only. Skipped when the day has none; that is normal.</dd>
            <dt>Combined report</dt><dd>A room&apos;s humidity and temperature on one PDF, e.g. 07_AR.pdf.</dd>
            <dt>Statistics summary</dt><dd>Excel, CSV and PDF tables, checked against Reviewer&apos;s own numbers.</dd>
            <dt>Continue run</dt><dd>Running a day again keeps the finished PDFs and only makes the missing ones.</dd>
            <dt>Print / PDF</dt><dd>Reports and History can be printed, or downloaded as a PDF of exactly what the filters show.</dd>
            <dt>Lock</dt><dd>Stops two runs using Reviewer at once. A lock left by a crash can be cleared safely.</dd>
            <dt>Preview</dt><dd>A setting kept in this browser only; the server does not use it yet.</dd>
          </dl></section>
        <section><h3>Status colours</h3>
          <p className="legend-row"><span className="badge b-info">Running</span><span className="badge b-ok">Done</span><span className="badge b-warn">Needs a look</span><span className="badge b-bad">Failed</span><span className="badge b-neutral">Not run / skipped</span></p></section>
        <section><h3>Keyboard shortcuts</h3>
          <dl className="keys">
            <dt><kbd>Shift</kbd>+<kbd>R</kbd></dt><dd>Run the chosen day (on the Run tab)</dd>
            <dt><kbd>1</kbd>–<kbd>4</kbd></dt><dd>Run, Setup, Reports, History</dd>
            <dt><kbd>?</kbd></dt><dd>Open this help</dd>
            <dt><kbd>[</kbd></dt><dd>Open or close the menu</dd>
            <dt><kbd>Esc</kbd></dt><dd>Close this help</dd>
          </dl></section>
        <section><h3>Safe by design</h3>
          <ul className="how">
            <li>This page never imports files into Reviewer.</li>
            <li>Closing this page or the server window does not stop a run.</li>
            <li>Stop finishes the current report first; nothing is lost.</li>
          </ul></section>
      </div>
    </dialog>
  )
}

export function Login() {
  const { setUser } = useApp()
  const [name, setName] = useState('qa.operator')
  const [pw, setPw] = useState('demo1234')
  const [show, setShow] = useState(false)
  const [keep, setKeep] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const userRef = useRef<HTMLInputElement>(null), pwRef = useRef<HTMLInputElement>(null), btnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { btnRef.current?.focus() }, [])
  function submit(e: FormEvent) {
    e.preventDefault()
    const u = name.trim(), miss = [!u && 'username', !pw && 'password'].filter(Boolean)
    if (miss.length) { setErr(`Enter your ${miss.join(' and ')}.`); (u ? pwRef : userRef).current?.focus(); return }
    setErr(''); setBusy(true)
    setTimeout(() => { local.saveUser(u, keep); setBusy(false); setUser(u) }, 600)
  }
  return (
    <div className="login" id="login">
      <aside className="login-brand">
        <div className="brand"><span className="logo"><Icon name="logo" /></span><span className="brand-name">Report Runner <b>· Eurotherm Reviewer</b></span></div>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <h2>Daily data-logger reports, made and checked automatically.</h2>
          <p className="lead">Report Runner drives Eurotherm Reviewer to produce the channel, pen and message PDFs for every report day, with statistics checked against Reviewer.</p>
          <ul className="login-facts">
            {[['file', 'Channel, pen and message PDFs for every report day'], ['check', 'Every PDF checked before it is kept; statistics compared with Reviewer'], ['shield', 'Read-only: never imports or changes data in Reviewer']]
              .map(([i, t]) => <li key={i}><Icon name={i} /><span>{t}</span></li>)}
          </ul>
        </div>
        <p className="login-foot">Runs on this computer only · 127.0.0.1:8780 · Imports into Reviewer are blocked</p>
      </aside>
      <section className="login-main">
        <div className="login-card">
          <div className="co-logo"><CompanyLogo /></div>
          <p className="eyebrow">Report Runner</p>
          <h1>Sign in to your account</h1>
          <p className="muted">Enter your credentials to access the reporting console.</p>
          <form onSubmit={submit} noValidate>
            {err && <div className="login-err" role="alert"><Icon name="alert" /><span>{err}</span></div>}
            <label className="field" htmlFor="loginUser">Username
              <input ref={userRef} type="text" id="loginUser" autoComplete="username" spellCheck="false" placeholder="e.g. qa.operator"
                value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!err && !name.trim()} /></label>
            <label className="field" htmlFor="loginPass">Password
              <span className="pw"><input ref={pwRef} type={show ? 'text' : 'password'} id="loginPass" autoComplete="current-password"
                value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!err && !pw} />
                <button type="button" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}
                  onClick={() => { setShow(!show); pwRef.current?.focus() }}><Icon name={show ? 'eyeOff' : 'eye'} /></button></span></label>
            <div className="login-row">
              <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep me signed in</span></label>
              <span className="forgot">Forgot your password? Ask your site administrator.</span>
            </div>
            <button ref={btnRef} type="submit" className="btn primary" disabled={busy}>{busy ? <><Icon name="spinner" className="spin" />Signing in…</> : 'Sign in'}</button>
            <p className="demo-note"><Icon name="info" /><span>Demo account pre-filled (qa.operator). The server has no accounts yet: any credentials are accepted and nothing is sent.</span></p>
          </form>
          <div className="login-meta">
            <span><i className="dot-ok" />Server 127.0.0.1:8780</span>
            <span>Version {VERSION} · Authorised users only. Activity is logged.</span>
          </div>
        </div>
      </section>
    </div>
  )
}
