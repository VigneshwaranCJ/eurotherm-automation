// Reports tab: the current run or a day opened from History, or a summary of a date range.
import { useState } from 'react'
import type { DateFilterValue, HistoryEntry, Outcome, Status } from '../types'
import { Icon } from '../lib/icons'
import { useApp } from '../state/app'
import { hasRun, progress } from '../lib/status'
import { elapsed, showDate, showStamp } from '../lib/time'
import { RECORD } from '../lib/channels'
import { historyEntry } from '../services/local'
import { buildPdf, copyText, saveFile } from '../lib/export'
import { DateFilter, FilterSummary, HistBadge } from '../components/runs'
import { HIST_COLS, histCells, histKey, inRange, lastDay, notesText, pdfFooter, rangeError, rangeLabel, statsText } from '../lib/runs'

type Mode = 'day' | 'range'
interface ModeProps { mode: Mode; setMode: (m: Mode) => void }

/** What the day view shows: the server's current run or a history entry, in one shape. */
interface RunInfo {
  live: boolean; date: string; outcome: Outcome; start: string; end: string; done: number; total: number
  duration: string; started: string; folder: string | null; stats: HistoryEntry['stats']; skipped: boolean; error: string | null
}

function runInfo(st: Status | null, view: HistoryEntry | null): RunInfo | null {
  if (view) {
    return { live: false, date: view.date, outcome: view.outcome, start: view.start, end: view.end, done: view.pdfs[0], total: view.pdfs[1],
      duration: `${view.mins} min`, started: view.started, folder: view.folder, stats: view.stats, skipped: view.note === 'skipped', error: view.error }
  }
  if (!hasRun(st)) return null
  const e = historyEntry(st)
  return { live: true, date: st.end.slice(0, 10), outcome: st.outcome, start: st.start, end: st.end, done: st.reportsDone, total: progress(st).total,
    duration: elapsed(st.elapsedSeconds), started: st.startedAt, folder: st.folder, stats: e?.stats || null, skipped: !!st.messagesSkipped, error: st.error }
}

function ModeSeg({ mode, setMode }: ModeProps) {
  return (
    <div className="seg mode-seg" role="group" aria-label="Show reports for">
      <button type="button" aria-pressed={mode === 'day'} onClick={() => setMode('day')}>Single day</button>
      <button type="button" aria-pressed={mode === 'range'} onClick={() => setMode('range')}>Date range</button>
    </div>
  )
}

function DayView({ mode, setMode }: ModeProps) {
  const { st, history, view, setView, runner, toast, user } = useApp()
  const r = runInfo(st, view)
  const pick = (v: string) => setView(v === 'current' ? null : history.find((h) => h.id === v) || null)
  const pdf = () => {
    if (!r) return
    saveFile(buildPdf({ title: `Reports - ${showDate(r.date)}`, subtitle: `${RECORD} - ${showStamp(r.start)} -> ${showStamp(r.end)} IST`, footer: pdfFooter(user),
      meta: [`Outcome: ${r.outcome} - PDFs: ${r.done} of ${r.total} - Duration: ${r.duration} - Started ${r.started}`, r.folder ? `Output folder: ${r.folder}` : ''].filter(Boolean),
      sections: [{ heading: 'Run summary', columns: [{ h: 'Item', w: 0.25 }, { h: 'Value', w: 0.75 }], rows: [
        ['Report day', `${showStamp(r.start)} -> ${showStamp(r.end)} IST`], ['Outcome', r.outcome], ['PDFs', `${r.done} of ${r.total}${r.skipped ? ' (message logs skipped: no messages)' : ''}`],
        ['Statistics', r.stats ? (r.stats.differ ? `${r.stats.differ} of ${r.stats.channels} channels differ from Reviewer` : `All ${r.stats.channels} channels match Reviewer`) : 'Not reported'],
        ['Duration', r.duration], ['Started', r.started], ['Output folder', r.folder || '-'], ...(r.error ? [['Error', r.error]] : [])] }] }), `Reports_${r.date}.pdf`)
    toast('Downloaded the run summary as PDF')
  }
  const bar = (
    <div className="rep-bar"><ModeSeg mode={mode} setMode={setMode} />
      <label className="field" htmlFor="rRun">Report day
        <select id="rRun" value={view && !(hasRun(st) && view.id === st.startedAt) ? view.id : st?.outcome ? 'current' : ''} onChange={(e) => pick(e.target.value)}>
          {!st?.outcome && !view && <option value="" disabled>Choose a report day…</option>}
          {hasRun(st) && <option value="current">Current run · {showDate(st.end.slice(0, 10))} · {st.outcome}</option>}
          {history.filter((h) => !(st?.outcome && !st.running && h.id === st.startedAt)).map((h) => <option key={h.id} value={h.id}>{showDate(h.date)} · {h.outcome} · started {h.started.slice(11)}</option>)}
        </select></label>
      <span className="spacer" />
      {r && <>
        {r.live && r.folder && r.done > 0 && <button type="button" className="btn secondary" disabled={runner.pending} onClick={runner.openFolder}><Icon name="folder" />Open folder</button>}
        <button type="button" className="btn secondary" onClick={() => window.print()}><Icon name="printer" />Print</button>
        <button type="button" className="btn primary" onClick={pdf}><Icon name="pdf" />Download PDF</button>
      </>}
    </div>
  )
  if (!r) {
    return <>{bar}<section className="card"><div className="empty"><Icon name="file" className="ic-lg" /><p style={{ marginTop: 8 }}><strong>No reports to show</strong></p><p>Run a report day, or choose a day above.</p></div></section></>
  }
  const outTone = r.outcome === 'Completed' ? 'ok' : r.outcome === 'Failed' ? 'bad' : r.outcome === 'Running' ? '' : 'warn'
  const statsK = r.stats ? (r.stats.differ ? ['warn', r.stats.channels - r.stats.differ, `${r.stats.differ} channel${r.stats.differ > 1 ? 's' : ''} differ from Reviewer`] : ['ok', r.stats.channels, 'All channels match Reviewer']) : ['', null, 'Not reported for this run']
  return (
    <>
      {bar}
      <div className="kpis">
        <div className={`kpi ${outTone}`}><span className="k"><Icon name={r.outcome === 'Completed' ? 'check' : r.outcome === 'Failed' ? 'x' : r.outcome === 'Running' ? 'spinner' : 'pause'} />Outcome</span><span className="v">{r.outcome}</span><span className="d">{showStamp(r.start)} → {showStamp(r.end)}</span></div>
        <div className="kpi"><span className="k"><Icon name="file" />PDFs</span><span className="v num">{r.done}<small> / {r.total}</small></span><span className="d">{r.skipped ? 'Message logs skipped (no messages)' : 'Channel, pen and message logs'}</span></div>
        <div className="kpi"><span className="k"><Icon name="clock" />Duration</span><span className="v num">{r.duration}</span><span className="d">Started {r.started}</span></div>
        <div className={`kpi ${statsK[0]}`}><span className="k"><Icon name="check" />Statistics match</span><span className="v num">{statsK[1] === null ? '—' : <>{statsK[1]}<small> / {r.stats?.channels}</small></>}</span><span className="d">{statsK[2]}</span></div>
      </div>
      <section className="card">
        <div className="card-head"><h2>Report files <span className="tag">Needs a server update</span></h2></div>
        <div className="empty"><Icon name="folder" className="ic-lg" />
          <p style={{ marginTop: 8 }}><strong>The file list is in the output folder</strong></p>
          <p>The Report Runner server does not list a run&apos;s files yet. The PDFs and the statistics summary (Excel, CSV, PDF) are in the run&apos;s folder.</p>
          {r.folder && <>
            <p className="path">{r.folder}</p>
            <div className="actions" style={{ justifyContent: 'center' }}>
              {r.live && <button type="button" className="btn secondary" disabled={runner.pending} onClick={runner.openFolder}><Icon name="folder" />Open output folder</button>}
              <button type="button" className="btn secondary" onClick={async () => toast(await copyText(r.folder ?? '') ? 'Folder path copied' : 'Could not copy. Select the text and press Ctrl+C.')}><Icon name="copy" />Copy path</button>
            </div>
          </>}
        </div>
      </section>
      {r.error && <section className="card"><div className="card-head"><h2>Error</h2></div><pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{r.error}</pre></section>}
    </>
  )
}

function RangeView({ mode, setMode }: ModeProps) {
  const { history, setView, toast, user } = useApp()
  const [f, setF] = useState<DateFilterValue>(() => { const last = lastDay(); return { from: '', to: last } })
  const err = rangeError(f), rows = err ? [] : history.filter((h) => inRange(h.date, f))
  const made = rows.reduce((a, h) => a + h.pdfs[0], 0), done = rows.filter((h) => h.outcome === 'Completed')
  const problems = rows.filter((h) => histKey(h) !== 'completed').length
  const days = new Set(done.map((h) => h.date)).size
  const avg = done.length ? Math.round(done.reduce((a, h) => a + h.mins, 0) / done.length) : 0
  const pdf = () => {
    const cols = HIST_COLS.filter((c) => c.h !== 'Window (IST)').map((c) => ({ ...c, w: c.h === 'Notes' ? 0.37 : c.w }))
    saveFile(buildPdf({ title: 'Reports summary', subtitle: `${RECORD} - ${rangeLabel(f)}`, meta: [`${rows.length} runs - ${made} PDFs made`], footer: pdfFooter(user),
      sections: [{ columns: cols, rows: rows.map((h) => histCells(h).filter((_, k) => k !== 1)), empty: 'No runs in this date range.' }] }),
    `Reports-summary_${f.from || 'start'}_to_${f.to || lastDay()}.pdf`)
    toast('Downloaded the summary as PDF')
  }
  return (
    <>
      <div className="rep-bar"><ModeSeg mode={mode} setMode={setMode} /><span className="spacer" />
        <button type="button" className="btn secondary" onClick={() => window.print()}><Icon name="printer" />Print</button>
        <button type="button" className="btn primary" onClick={pdf}><Icon name="pdf" />Download PDF</button></div>
      <section className="card filter-card" aria-label="Date range"><div className="filter-bar"><DateFilter prefix="rep" f={f} onChange={setF} /></div>{err && <p className="message">{err}</p>}</section>
      <div className="kpis">
        <div className="kpi"><span className="k"><Icon name="calendar" />Report days complete</span><span className="v num">{days}</span><span className="d">{rangeLabel(f)}</span></div>
        <div className="kpi"><span className="k"><Icon name="play" />Runs</span><span className="v num">{rows.length}</span><span className="d">{done.length} completed</span></div>
        <div className="kpi"><span className="k"><Icon name="file" />PDFs made</span><span className="v num">{made.toLocaleString('en-GB')}</span><span className="d">Across all runs in the range</span></div>
        <div className={`kpi ${problems ? 'warn' : 'ok'}`}><span className="k"><Icon name={problems ? 'alert' : 'check'} />Need a look</span><span className="v num">{problems}</span><span className="d">Failed, stopped or statistics warning</span></div>
        <div className="kpi"><span className="k"><Icon name="clock" />Average duration</span><span className="v num">{avg ? `${avg} min` : '—'}</span><span className="d">Completed runs</span></div>
      </div>
      <section className="card"><div className="card-head"><h2>Runs in this range</h2><FilterSummary rows={rows} f={f} total={history.length} /></div>
        <div className="table-wrap scroll-y" style={{ maxHeight: 520 }}><table><caption className="sr-only">Runs in the date range</caption>
          <thead><tr><th>Report day</th><th>Outcome</th><th className="r">PDFs</th><th className="r">Duration</th><th>Statistics</th><th>Started</th><th>Notes</th><th className="r"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}><td className="nowrap num"><strong>{showDate(h.date)}</strong></td><td><HistBadge h={h} /></td><td className="r num nowrap">{h.pdfs[0]} / {h.pdfs[1]}</td>
                <td className="r num nowrap">{h.mins} min</td><td className="nowrap">{statsText(h)}</td><td className="num nowrap">{h.started}</td><td className="muted">{notesText(h)}</td>
                <td className="r"><button type="button" className="row-act" aria-label={`Open reports of ${showDate(h.date)}`} onClick={() => { setView(h); setMode('day') }}>Open</button></td></tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">No runs in this date range.</td></tr>}
          </tbody></table></div></section>
    </>
  )
}

export default function ReportsPage() {
  const [mode, setMode] = useState<Mode>('day')
  return (
    <section id="panel-reports" className="panel active" role="tabpanel" aria-labelledby="tab-reports" tabIndex={0}>
      <div className="page-head"><div><h1>Reports</h1><p>The current run, or a day opened from History.</p></div></div>
      <div className="stack">{mode === 'day' ? <DayView mode={mode} setMode={setMode} /> : <RangeView mode={mode} setMode={setMode} />}</div>
    </section>
  )
}
