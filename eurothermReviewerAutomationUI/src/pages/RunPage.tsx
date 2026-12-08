// Run tab: choose the report day, start or stop the run, follow its progress and see the result.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { HistoryEntry, Outcome, ReqLevel, Requirement, RunStatus, Status, TypeKey } from '../types'
import { Icon } from '../lib/icons'
import { useApp } from '../state/app'
import { CONNECTION_ERROR, connectionText, friendly, hasRun, nowLine, OTHER_ACTIVE, progress } from '../lib/status'
import { addDays, availability, dateValue, dayEnded, elapsed, showDate, showStamp, weekday } from '../lib/time'
import { latestRun } from '../lib/runs'
import { NAME, RECORD } from '../lib/channels'
import { historyEntry } from '../services/local'
import { copyText } from '../lib/export'
import { daysText, emailList, nextRun, schedOk } from '../lib/schedule'

const STALE_LOCK = 'An interrupted run left the automation lock behind. Clear it to run again; finished reports are kept.'
const resumable = (e: string | null | undefined) => /Timeout|crashed|ended unexpectedly/.test(e || '')
const runDate = (st: Status | null) => st?.end?.slice(0, 10) ?? ''
const typeNames = (types: TypeKey[]) => types.map((k) => NAME[k].replace(' log', '')).join(', ')

/** Whether the run on screen can continue the chosen day, or was a finished run of it. */
function sameDay(st: Status | null, date: string) {
  const mine = st && !st.running && st.outcome && runDate(st) === date
  return {
    resume: !!mine && st.outcome !== 'Completed' && (st.outcome === 'Stopped' || resumable(st.error)),
    done: !!mine && st.outcome === 'Completed',
  }
}

/** [colour class, icon, label] of a day in the recent-days strip. */
type DayState = [string, string, string]
function dayStatus(date: string, st: Status | null, history: HistoryEntry[]): DayState {
  if (st?.outcome && runDate(st) === date) {
    if (st.running) return ['c-info', 'spinner', 'Running']
    const e = historyEntry(st)
    if (st.outcome === 'Completed') return e?.note === 'mismatch' ? ['c-warn', 'alert', 'Check'] : ['c-ok', 'check', 'Done']
    if (st.outcome === 'Stopped') return ['c-warn', 'pause', 'Part']
    return ['c-bad', 'x', 'Failed']
  }
  const h = history.find((x) => x.date === date)
  if (!h) return ['c-muted', 'circle', 'No run'] // none recorded in this browser
  if (h.outcome === 'Failed') return ['c-bad', 'x', 'Failed']
  if (h.outcome === 'Stopped') return ['c-warn', 'pause', 'Part']
  if (h.note === 'mismatch') return ['c-warn', 'alert', 'Check']
  return ['c-ok', 'check', 'Done']
}

function Hero() {
  const { st, conn, runner, fails, reqs, day, per, estMins, ui, setUiKey } = useApp()
  let tone = 'neutral', icon = 'ready', title, text, meta = null
  if (!conn) { tone = 'bad'; icon = 'offline'; title = runner.connectionError === CONNECTION_ERROR ? 'Server not reachable' : 'Server error'; text = `${connectionText(runner.connectionError)} This page reconnects by itself every 3 seconds; a run in progress keeps going.` }
  else if (!st) { title = 'Connecting…'; text = 'Asking the Report Runner server for its status.' }
  else if (st.running && hasRun(st)) {
    const p = progress(st)
    tone = st.outcome === 'Stopping' ? 'warn' : 'info'; icon = st.outcome === 'Stopping' ? 'pause' : 'spinner'
    title = st.outcome === 'Stopping' ? 'Stopping after the current report…' : `Running — ${st.currentProfile || 'preparing'}${st.currentChannel ? ' · ' + st.currentChannel : ''}`
    text = `Report day ${showStamp(st.start)} → ${showStamp(st.end)} IST · started ${st.startedAt}`
    meta = <><strong className="num">{p.pct}%</strong><span className="num">{st.reportsDone} of {p.total} · {elapsed(st.elapsedSeconds)}</span></>
  } else if (st.lock === 'active') { tone = 'warn'; icon = 'lock'; title = 'Another run is active'; text = OTHER_ACTIVE }
  else if (st.lock === 'stale') { tone = 'warn'; icon = 'lock'; title = 'Blocked — an interrupted run left a lock'; text = 'Clear the lock under Report day, then run again. Finished reports are kept.' }
  else if (hasRun(st)) {
    const p = progress(st), e = historyEntry(st)
    meta = <><strong className="num">{st.reportsDone} / {p.total}</strong><span>PDFs · {elapsed(st.elapsedSeconds)}</span></>
    text = `Report day ${showStamp(st.start)} → ${showStamp(st.end)} IST · started ${st.startedAt}`
    if (st.outcome === 'Completed') {
      const warn = e?.note === 'mismatch'
      tone = warn ? 'warn' : 'ok'; icon = warn ? 'alert' : 'check'
      title = warn ? 'Completed with a statistics warning' : st.messagesSkipped ? 'Completed — message logs skipped (no messages)' : 'Completed — all reports saved'
    } else if (st.outcome === 'Stopped') { tone = 'warn'; icon = 'pause'; title = 'Stopped — finished reports are kept' }
    else { tone = 'bad'; icon = 'x'; title = 'Failed'; text = friendly(st.error || '', st.dataRange) }
  } else if (fails.length) { tone = 'warn'; icon = 'alert'; title = 'Not ready to run'; text = `Fix: ${fails.map((f) => f.label).join(', ')}.` }
  else {
    tone = 'ok'; title = 'Ready'
    text = day ? `Report day ${showStamp(day.start)} → ${showStamp(day.end)} IST · ${per} PDFs, about ${estMins} min` : 'Choose a report date.'
    meta = <button type="button" className="btn link" aria-expanded={ui.reqOpen} onClick={() => setUiKey('reqOpen', (v) => !v)}>{ui.reqOpen ? 'Hide checks' : `All ${reqs.length} checks passed`}</button>
  }
  return (
    <div className={`hero tone-${tone}`}>
      <div className="hero-ic"><Icon name={icon} className={`ic-lg${icon === 'spinner' ? ' spin' : ''}`} /></div>
      <div style={{ minWidth: 0 }}><h2>{title}</h2><p className="hero-text">{text}</p></div>
      <div className="hero-meta">{meta}</div>
    </div>
  )
}

function Recent() {
  const { st, conn, date, setDate, history, now } = useApp()
  const last = addDays(dateValue(now), -1), days = []
  for (let i = 6; i >= 0; i--) days.push(addDays(last, -i))
  return (
    <div className="recent" role="group" aria-label="Last 7 report days">
      {days.map((d) => {
        const [c, i, t] = dayStatus(d, st, history)
        return (
          <button key={d} type="button" className="day-chip" aria-pressed={d === date} disabled={!!st?.running || !conn} aria-label={`${showDate(d)}: ${t === 'No run' ? 'no run recorded in this browser' : t}`} onClick={() => setDate(d)}>
            <span>{weekday(d)}</span><strong className="num">{d.slice(8)}</strong>
            <span className={`st ${c}`}><Icon name={i} className={i === 'spinner' ? 'spin' : ''} /><span className="lbl">{t}</span></span>
          </button>
        )
      })}
    </div>
  )
}

function ConfirmRun({ dialogRef, onStart }: { dialogRef: RefObject<HTMLDialogElement | null>; onStart: () => void }) {
  const { date, day, per, estMins, saved, previewTypes } = useApp()
  return (
    <dialog ref={dialogRef} className="confirm" aria-labelledby="crTitle" onClose={(e) => { if (e.currentTarget.returnValue === 'start') onStart(); else document.getElementById('runBtn')?.focus() }}>
      <form method="dialog">
        <h2 id="crTitle">Start the run?</h2>
        <dl className="facts">
          <dt>Report day</dt><dd>{day ? `${showDate(date)} · ${showStamp(day.start)} → ${showStamp(day.end)} IST` : ''}</dd>
          <dt>Reports</dt><dd>{per} PDFs{previewTypes.length ? ` · ${previewTypes.map((k) => NAME[k]).join(', ')}` : ''}</dd>
          <dt>Takes</dt><dd>about {estMins} min</dd>
          <dt>Chrome</dt><dd>{saved.showBrowser ? 'Opens and works by itself; do not click in it' : 'Works in the background, no window'}</dd>
        </dl>
        <p className="hint">You can stop it at any time; the report being made finishes first.</p>
        <div className="actions">
          <button type="submit" value="cancel" className="btn secondary">Cancel</button>
          <button type="submit" value="start" className="btn primary"><Icon name="play" />Start run</button>
        </div>
      </form>
    </dialog>
  )
}

function DayCard({ askRun }: { askRun: (resume: boolean) => void }) {
  const app = useApp()
  const { st, conn, runner, date, setDate, day, fails, per, estMins, saved, setRunOption, notify, setNotify, dirty, goto, now } = app
  const running = !!st?.running, off = !conn
  const dateRef = useRef<HTMLInputElement>(null)
  const max = addDays(dateValue(now), -1)
  const next = date && addDays(date, 1)
  const { resume, done } = sameDay(st, date)
  const av = conn && st?.dataRange ? availability(st.dataRange, date) : null
  let why
  if (running) why = 'The current report finishes first; finished reports are kept.'
  else if (off) why = 'Run is disabled: the Report Runner server is not reachable.'
  else if (fails.length) why = `Run is disabled: ${fails.map((f) => f.detail.replace(/\.$/, '')).join('; ')}.`
  else why = `${per} PDFs · about ${estMins} min${resume ? ' · finished reports are reused' : ''}`
  async function toggleNotify(on: boolean) {
    setNotify(on)
    if (on && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission() } catch { /* the toast is used instead */ }
    }
  }
  return (
    <section className="card" data-order="" style={{ '--o': 1 }} aria-labelledby="dayTitle">
      <div className="card-head"><h2 id="dayTitle">Report day</h2><span className="pill">Standard 24 h · 23:58 → 23:58 IST</span></div>
      <div className="daypick">
        <button className="icon-btn" type="button" aria-label="Previous day" disabled={off || running || !date} onClick={() => setDate(addDays(date, -1))}><Icon name="left" /></button>
        <label className="sr-only" htmlFor="reportDate">Report date</label>
        <input ref={dateRef} type="date" id="reportDate" required value={date} max={max} disabled={off || running} onChange={(e) => setDate(e.target.value)} />
        <button className="icon-btn" type="button" aria-label="Next day" title={next && !dayEnded(next, now) ? `${showDate(next)} has not finished yet` : 'Next day'}
          disabled={off || running || !next || !dayEnded(next, now)} onClick={() => setDate(next)}><Icon name="right" /></button>
      </div>
      <Recent />
      <p className="summary num">{day ? <><Icon name="circle" /><span>{showStamp(day.start)} to {showStamp(day.end)} IST (24 h)</span></> : 'Choose a date.'}</p>
      <div className="run-row">
        {!running && <button type="button" className="btn primary big" id="runBtn" disabled={off || fails.length > 0 || runner.pending} onClick={() => askRun(resume)}>
          <Icon name="play" /><span>{resume ? 'Continue run' : done ? 'Run again' : 'Run'}</span></button>}
        {running && <button type="button" className="btn secondary big" disabled={off || st.outcome === 'Stopping' || runner.pending} onClick={runner.stop}>
          <Icon name="stop" /><span>{st.outcome === 'Stopping' ? 'Stopping…' : 'Stop after current report'}</span></button>}
      </div>
      <p className="why">{why}</p>
      <p className="message" role="alert">{runner.actionError}</p>
      {conn && !running && st?.lock === 'stale' && <div className="notice warn"><Icon name="lock" /><div className="body"><p>{STALE_LOCK}</p>
        <button type="button" className="btn secondary" disabled={runner.pending} onClick={runner.clearLock}>Clear lock</button></div></div>}
      {conn && !running && st?.lock === 'active' && <div className="notice info"><Icon name="info" /><div className="body"><p>{OTHER_ACTIVE}</p></div></div>}
      {dirty && !running && conn && <div className="notice warn"><Icon name="alert" /><div className="body"><p>You have unsaved setup changes. Save them in Setup; this run uses the saved setup.</p>
        <button type="button" className="btn link" onClick={() => goto('io')}>Review setup</button></div></div>}
      {av && <p className={`avail${av.outside ? ' outside' : ''}`}><Icon name={av.outside ? 'alert' : 'info'} /><span>{av.text}</span></p>}
      <details className="more">
        <summary>More options <span className="muted more-sum">· standard 24 h window · browser {saved.showBrowser ? 'shown' : 'hidden'} · notify {notify ? 'on' : 'off'}</span></summary>
        <div className="time-box">
          <label className="check">
            <input type="checkbox" disabled />
            <span><span className="t">Custom time window <span className="tag">Needs a server update</span></span>
              <span className="d">A report day runs 23:58 → 23:58 IST. A different window needs a change to the Report Runner server.</span></span>
          </label>
        </div>
        <p className="opt-head">Run options</p>
        <label className="check">
          <input type="checkbox" checked={saved.showBrowser} disabled={off || running} onChange={(e) => setRunOption('showBrowser', e.target.checked)} />
          <span><span className="t">Show browser window while it runs</span>
            {saved.showBrowser && <span className="d">A Chrome window will open and work by itself. Don&apos;t close it or click in it until the run finishes.</span>}</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={notify} onChange={(e) => toggleNotify(e.target.checked)} />
          <span><span className="t">Notify me when it finishes</span>
            <span className="d">A desktop notification, so you can work in other windows while it runs. This page must stay open.</span></span>
        </label>
      </details>
    </section>
  )
}

function FolderButtons({ st }: { st: RunStatus }) {
  const { runner, toast } = useApp()
  if (!st.folder || !st.reportsDone) return null
  return (
    <>
      <div className="actions">
        <button type="button" className="btn secondary" disabled={runner.pending} onClick={runner.openFolder}><Icon name="folder" />Open output folder</button>
        <button type="button" className="btn secondary" onClick={async () => toast(await copyText(st.folder ?? '') ? 'Folder path copied' : 'Could not copy. Select the text and press Ctrl+C.')}><Icon name="copy" />Copy path</button>
      </div>
      <p className="path">{st.folder}</p>
    </>
  )
}

function Result({ runAgain }: { runAgain: () => void }) {
  const { st, conn, selectTab } = useApp()
  if (!conn || !hasRun(st) || st.running) return null
  const p = progress(st), e = historyEntry(st), date = runDate(st)
  let tone: string, icon: string, title: string, extra: ReactNode
  const items: [string, string, ReactNode][] = []
  if (st.outcome === 'Completed') {
    const warn = e?.note === 'mismatch'
    tone = warn ? 'warn' : 'ok'; icon = warn ? 'alert' : 'check'; title = `${st.reportsDone} PDFs saved`
    if (e?.stats) items.push(warn ? ['warn', 'alert', <>Statistics saved, but {e.stats.differ} of {e.stats.channels} channels differ from Reviewer. <button type="button" className="btn link" onClick={() => selectTab('reports')}>See the run</button></>]
      : ['ok', 'check', `Statistics match Reviewer for all ${e.stats.channels} channels (Excel, CSV, PDF)`])
    if (st.messagesSkipped) items.push(['info', 'info', 'Message log skipped: Reviewer has no messages for this day. This is normal.'])
    items.push(['ok', 'check', 'Every PDF passed the title, instrument, channel, timestamp and page-count checks'])
    extra = <p className="hint">Running {showDate(date)} again reuses these files and creates nothing new.</p>
  } else if (st.outcome === 'Stopped') {
    tone = 'warn'; icon = 'pause'; title = `Stopped after ${st.reportsDone} of ${p.total} reports`
    items.push(['info', 'info', 'Run the same date again to continue. Finished reports are reused.'])
    extra = <div className="actions"><button type="button" className="btn primary" onClick={runAgain}><Icon name="play" />Continue {showDate(date)}</button></div>
  } else {
    tone = 'bad'; icon = 'x'; title = 'Run failed'
    items.push(['bad', 'x', friendly(st.error || '', st.dataRange)])
    if (st.reportsDone) items.push(['info', 'info', `${st.reportsDone} of ${p.total} reports were finished and are kept.`])
    extra = <>
      {resumable(st.error) && st.lock !== 'stale' && <div className="actions"><button type="button" className="btn primary" onClick={runAgain}><Icon name="play" />Run again with same date</button></div>}
      <details><summary>Technical details</summary><pre>{st.error || ''}{st.logFile ? `\n\nLog file: ${st.logFile}` : ''}</pre></details>
    </>
  }
  return (
    <section className={`card result tone-${tone}`} data-order="" style={{ '--o': 2 }}>
      <h2><Icon name={icon} />{title}</h2>
      <p className="muted" style={{ marginTop: 4 }}>{showStamp(st.start)} → {showStamp(st.end)} IST · {st.dataRange?.record || RECORD}</p>
      <ul>{items.map(([c, i, t], k) => <li key={k} className={c}><Icon name={i} /><span>{t}</span></li>)}</ul>
      {extra}<FolderButtons st={st} />
    </section>
  )
}

type LogClass = '' | 'bad' | 'warn' | 'ok'
const logClass = (l: string): LogClass => (/FAILED|failed/.test(l) ? 'bad' : /Warning:|retrying|differ/.test(l) ? 'warn' : /Finished|match Reviewer|saved/.test(l) ? 'ok' : '')
const LOG_IC: Record<LogClass, string> = { '': '', bad: 'x', warn: 'alert', ok: 'check' }
const BADGE: Record<Outcome, [string, string]> = { Running: ['b-info', 'spinner'], Stopping: ['b-warn', 'pause'], Completed: ['b-ok', 'check'], Stopped: ['b-warn', 'pause'], Failed: ['b-bad', 'x'] }

function Progress() {
  const { st, conn, ui, setUiKey, toast } = useApp()
  const logRef = useRef<HTMLUListElement>(null), follow = useRef(true)
  const lines = st?.activity || []
  // Follow new lines only while the reader is at the bottom; otherwise keep their place.
  useEffect(() => { const el = logRef.current; if (el && follow.current) el.scrollTop = el.scrollHeight }, [lines.length, lines[lines.length - 1]]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!conn || !hasRun(st)) return null
  const p = progress(st), badge = BADGE[st.outcome] || BADGE.Running
  const barTone = st.outcome === 'Failed' ? 'bad' : st.outcome === 'Completed' ? 'ok' : st.outcome === 'Running' ? '' : 'warn'
  const problems = lines.filter((l) => ['bad', 'warn'].includes(logClass(l)))
  const shown = ui.logFilter === 'all' ? lines : problems
  return (
    <section className="card" data-order="" style={{ '--o': 3 }} aria-labelledby="progTitle">
      <div className="card-head"><h2 id="progTitle">Progress</h2><span className={`badge ${badge[0]}`}><Icon name={badge[1]} className={st.outcome === 'Running' ? 'spin' : ''} />{st.outcome}</span></div>
      <div className={`bar ${barTone}`} role="progressbar" aria-label="Reports finished" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct}><div className="bar-fill" style={{ width: `${p.pct}%` }} /></div>
      <p className="counts num">{p.counts}</p>
      <p className="now">{nowLine(st)}</p>
      <div className="grid-head"><h3>Activity</h3>
        <div className="log-tools">
          <div className="seg" role="group" aria-label="Activity filter">
            <button type="button" aria-pressed={ui.logFilter === 'all'} onClick={() => setUiKey('logFilter', 'all')}>All</button>
            <button type="button" aria-pressed={ui.logFilter === 'problems'} onClick={() => setUiKey('logFilter', 'problems')}>Problems ({problems.length})</button>
          </div>
          <button type="button" className="btn secondary sm" onClick={async () => toast(await copyText(lines.join('\n')) ? `Copied ${lines.length} log lines` : 'Could not copy. Select the text and press Ctrl+C.')}><Icon name="copy" />Copy</button>
        </div></div>
      <ul className="log" ref={logRef} aria-label="Activity log" onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>
        {shown.length ? shown.map((l, k) => { const c = logClass(l); return <li key={k} className={c}>{LOG_IC[c] && <Icon name={LOG_IC[c]} />}<span>{l}</span></li> })
          : <li>{ui.logFilter === 'all' ? 'No activity yet.' : 'No warnings or failures.'}</li>}
      </ul>
      <p className="hint">The last {lines.length || 12} lines. The whole log is in {st.logFile ? <span className="mono">{st.logFile}</span> : 'the run\'s log file'}.</p>
      {st.running && st.folder && st.reportsDone > 0 && <p className="path">{st.folder}</p>}
    </section>
  )
}

function LastRun() {
  const { st, conn, history, setView, selectTab } = useApp()
  if (!conn || st?.outcome || !history.length) return null
  const h = latestRun(history)!, [c, i] = dayStatus(h.date, null, history)
  return (
    <section className="card" data-order="" style={{ '--o': 4 }}>
      <div className="card-head"><h2>Last run</h2></div>
      <div className="last-run"><span className={c}><Icon name={i} className="ic-lg" /></span>
        <div className="body"><strong>{showDate(h.date)} · {h.outcome}</strong>
          <p className="muted" style={{ fontSize: '.88rem' }}>{h.pdfs[0]} PDFs · {h.mins} min · started {h.started}{h.stats ? ` · ${h.stats.differ ? `${h.stats.differ} of ${h.stats.channels} channels differ` : 'statistics match Reviewer'}` : ''}</p></div>
        <button type="button" className="btn secondary" onClick={() => { setView(h); selectTab('reports') }}>Open reports</button></div>
    </section>
  )
}

function SchedCard() {
  const { conn, saved, settings, schedPaused, setSchedPaused, goto, setScheduleEnabled, toast } = useApp()
  if (!conn) return null
  const sc = saved.schedule, n = nextRun(sc)
  const dirty = JSON.stringify(settings.schedule) !== JSON.stringify(sc)
  const inTxt = n ? (n.mins >= 1440 ? `in ${Math.floor(n.mins / 1440)} d ${Math.round((n.mins % 1440) / 60)} h` : `in ${Math.floor(n.mins / 60)} h ${n.mins % 60} min`) : ''
  const toggle = () => {
    const on = !sc.enabled
    setScheduleEnabled(on)
    setSchedPaused(!on); toast(on ? 'Daily run resumed' : 'Daily run paused')
  }
  return (
    <section className="card" data-order="" style={{ '--o': 5 }} aria-labelledby="schedCardTitle">
      <div className="card-head"><h2 id="schedCardTitle">Automatic daily run <span className="tag">Preview</span></h2>
        <span className={`badge ${sc.enabled ? 'b-ok' : schedPaused ? 'b-warn' : 'b-neutral'}`}>{sc.enabled ? <><Icon name="check" />On</> : schedPaused ? <><Icon name="pause" />Paused</> : 'Off'}</span></div>
      <div className="sched-body"><span className={`sched-ic ${sc.enabled ? 'on' : ''}`}><Icon name="calendar" /></span><div style={{ minWidth: 0 }}>
        {sc.enabled && n && schedOk(sc) ? <>
          <strong>Next: {n.wd} {showDate(n.date)} at {n.time} IST</strong>
          <p className="muted">{inTxt} · reports for {showDate(n.report)} · runs {daysText(sc.days)}{sc.retry !== '0' ? ` · retries once after ${sc.retry === '60' ? '1 hour' : sc.retry + ' min'}` : ''}</p>
          <p className="muted"><Icon name="mail" /> {sc.email.on ? `Email to ${emailList(sc.email.to).join(', ')}${sc.email.when === 'problems' ? ' (only when something needs attention)' : ''}` : 'No email notification'}</p>
        </> : sc.enabled ? <><strong>Schedule needs attention</strong><p className="muted">Choose a time and at least one day.</p></>
          : schedPaused ? <><strong>Paused</strong><p className="muted">Set to {sc.time} IST, {daysText(sc.days)}. Nothing runs until you resume it.</p></>
            : <><strong>Not set up</strong><p className="muted">Kept in this browser only: the Report Runner server has no scheduler yet, so nothing runs by itself.</p></>}
        {dirty && <p className="muted" style={{ color: 'var(--warn)' }}>You have unsaved schedule changes in Setup.</p>}
      </div></div>
      <div className="actions">{sc.enabled
        ? <><button type="button" className="btn secondary" onClick={() => goto('sched')}>Edit schedule</button><button type="button" className="btn secondary" onClick={toggle}><Icon name="pause" />Pause</button></>
        : schedPaused ? <><button type="button" className="btn primary" onClick={toggle}><Icon name="play" />Resume</button><button type="button" className="btn secondary" onClick={() => goto('sched')}>Edit schedule</button></>
          : <button type="button" className="btn primary" onClick={() => goto('sched')}><Icon name="calendar" />Set up daily run</button>}</div>
    </section>
  )
}

const FIX: Record<string, [string | null, string]> = { input: ['io', 'Choose input'], channels: ['io', 'Check setup'], day: [null, 'Change date'] }
const REQ_IC: Record<ReqLevel, string> = { ok: 'check', warn: 'alert', fail: 'x', na: 'circle' }
const REQ_SR: Record<ReqLevel, string> = { ok: 'ready', warn: 'warning', fail: 'not ready', na: 'unknown' }

function ReqCard() {
  const { reqs, st, conn, ui, setUiKey, runner, goto } = useApp()
  const ok = reqs.filter((r) => r.level === 'ok').length, problems = reqs.filter((r) => r.level !== 'ok')
  const fails = reqs.filter((r) => r.level === 'fail').length, open = ui.reqOpen
  if (!problems.length && !open) return null
  const shown = open ? reqs : problems
  const fix = (r: Requirement) => {
    if (r.id === 'lock' && st?.lock === 'stale') return <button type="button" className="btn link fix" disabled={runner.pending} onClick={runner.clearLock}>Clear lock</button>
    const f = FIX[r.id]; if (!f || r.level === 'ok' || !conn) return null
    return <button type="button" className="btn link fix" onClick={() => (f[0] ? goto(f[0]) : document.getElementById('reportDate')?.focus())}>{f[1]}</button>
  }
  return (
    <section className="card" data-order="" style={{ '--o': 5 }} aria-labelledby="reqTitle">
      <div className="card-head"><h2 id="reqTitle">Requirements</h2>
        <span className={`badge ${fails ? 'b-bad' : problems.length ? 'b-warn' : 'b-ok'}`}><Icon name={fails ? 'x' : problems.length ? 'alert' : 'check'} />{ok} of {reqs.length} ready</span></div>
      <ul className="req">{shown.map((r) => (
        <li key={r.id}><span className={r.level}><Icon name={REQ_IC[r.level]} /></span>
          <div><div className="rl">{r.label} <span className="sr-only">{REQ_SR[r.level]}</span></div><div className="rd">{r.detail}</div>{fix(r)}</div></li>
      ))}</ul>
      <div className="actions" style={{ marginTop: 8 }}><button type="button" className="btn link" aria-expanded={open} onClick={() => setUiKey('reqOpen', !open)}>{open ? 'Hide passed checks' : `Show all ${reqs.length} checks`}</button></div>
    </section>
  )
}

function SetupSum() {
  const { st, conn, saved, previewTypes, channelsTotal, ui, setUiKey, goto } = useApp()
  const inOk = conn && st ? !st.inputProblem : null
  const chOk = conn && st ? st.channels > 0 : null
  const allOk = inOk !== false && chOk !== false, open = ui.sumOpen || !allOk
  const row = (ok: boolean | null, label: string, body: ReactNode) => (
    <div className="sum-row"><span className={ok === true ? 'c-ok' : ok === false ? 'c-bad' : 'c-muted'}><Icon name={ok === true ? 'check' : ok === false ? 'x' : 'circle'} /></span><dt>{label}</dt><dd>{body}</dd></div>
  )
  const head = (
    <div className="card-head"><h2 id="sumTitle">Setup for this run</h2><span className="actions" style={{ margin: 0 }}>
      {allOk && <button type="button" className="btn link" aria-expanded={open} onClick={() => setUiKey('sumOpen', !open)}>{open ? 'Hide details' : 'Show details'}</button>}
      <button type="button" className="btn secondary" disabled={!conn} onClick={() => goto('io')}>Edit setup</button></span></div>
  )
  const preview = <span className="tag">Preview</span>
  return (
    <section className="card" data-order="" style={{ '--o': 6 }} aria-labelledby="sumTitle">
      {head}
      {!open ? (
        <p className="summary" style={{ marginTop: 0 }}><Icon name="check" className="c-ok" />
          <span>{st ? `${st.channels} channels · ${st.reportsPerDay} PDFs · ${st.inputFile || 'the only .uhh file'}` : 'Waiting for the server'}</span></p>
      ) : (
        <dl className="sum-list">
          {row(inOk, 'Input', !st ? 'Unknown while the server is not reachable' : inOk ? <><span className="mono">{st.inputFile || 'The only .uhh file'}</span> in <span className="mono">{st.inputFolder}</span></> : st.inputProblem)}
          {row(chOk, 'Channels', !st ? 'Unknown' : st.channels ? `${st.channels} channels → ${st.reportsPerDay} PDFs per day (from the workflow file)` : 'The workflow file has no channels')}
          {row(null, 'Output', <><span className="mono">{saved.outputFolder}</span> {preview}</>)}
          {row(null, 'Reports', <>{typeNames(previewTypes) || 'None'} · {saved.split ? 'one PDF per channel' : 'one PDF per type'} · {saved.channels.length} of {channelsTotal} channels {preview}</>)}
          {row(null, 'Window', 'Standard · 23:58 → 23:58 IST')}
          {row(null, 'Schedule', saved.schedule.enabled && schedOk(saved.schedule) ? <>Daily run on · {saved.schedule.time} IST, {daysText(saved.schedule.days)} {preview}</> : 'Off · runs only when you press Run')}
        </dl>
      )}
    </section>
  )
}

export default function RunPage() {
  const { st, runner, date, setDate, saved, toast } = useApp()
  const dlg = useRef<HTMLDialogElement>(null)
  const start = async (d = date) => {
    if (await runner.run({ date: d, showBrowser: saved.showBrowser })) toast(`Run started for ${showDate(d)}`)
  }
  const askRun = (resume: boolean) => { if (resume) start(); else if (dlg.current) { dlg.current.returnValue = ''; dlg.current.showModal(); dlg.current.querySelector<HTMLButtonElement>('button[value=start]')?.focus() } }
  const runAgain = () => { const d = runDate(st); setDate(d); start(d) }
  useEffect(() => {
    const on = () => { const b = document.getElementById('runBtn') as HTMLButtonElement | null; if (b && !b.disabled) b.click() }
    addEventListener('rr-run', on); return () => removeEventListener('rr-run', on)
  }, [])
  return (
    <section id="panel-run" className="panel active" role="tabpanel" aria-labelledby="tab-run" tabIndex={0}>
      <div className="page-head"><div><h1>Run reports</h1><p>Make the PDF reports for one report day from Eurotherm Reviewer.</p></div></div>
      <Hero />
      <div className="cols">
        <div className="col"><DayCard askRun={askRun} /><SetupSum /></div>
        <div className="col"><Result runAgain={runAgain} /><Progress /><LastRun /><SchedCard /><ReqCard /></div>
      </div>
      <ConfirmRun dialogRef={dlg} onStart={() => start()} />
    </section>
  )
}
