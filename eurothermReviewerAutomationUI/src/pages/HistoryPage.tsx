// History tab: the runs this browser has seen finish (the server keeps only the current run).
import { useState } from 'react'
import type { DateFilterValue, HistoryEntry } from '../types'
import { Icon } from '../lib/icons'
import { useApp } from '../state/app'
import { showDate } from '../lib/time'
import { INSTRUMENT, RECORD } from '../lib/channels'
import { buildPdf, saveCsv, saveFile } from '../lib/export'
import { DateFilter, FilterSummary, HistBadge } from '../components/runs'
import { HIST_COLS, HIST_OUT, histCells, histKey, inRange, lastDay, notesText, pdfFooter, rangeError, rangeLabel, statsText, windowText } from '../lib/runs'

interface Filter extends DateFilterValue { outcome: keyof typeof HIST_OUT; q: string }
const EMPTY: Filter = { from: '', to: '', outcome: 'all', q: '' }

export default function HistoryPage() {
  const { history, setView, selectTab, toast, user } = useApp()
  const [f, setF] = useState(EMPTY)
  const err = rangeError(f), q = f.q.trim().toLowerCase()
  const rows = err ? [] : history.filter((h) => inRange(h.date, f) && (f.outcome === 'all' || histKey(h) === f.outcome)
    && (!q || `${showDate(h.date)} ${h.outcome} ${notesText(h)} ${statsText(h)}`.toLowerCase().includes(q)))
  const active = f.from || f.to || f.outcome !== 'all' || f.q
  const open = (h: HistoryEntry) => { setView(h); selectTab('reports') }
  const fileStem = `Run-history_${f.from || 'start'}_to_${f.to || lastDay()}`
  const pdf = () => {
    const filt = [rangeLabel(f), f.outcome !== 'all' ? HIST_OUT[f.outcome] : '', f.q ? `search "${f.q}"` : ''].filter(Boolean).join(' - ')
    saveFile(buildPdf({ title: 'Run history', subtitle: `${RECORD} - ${INSTRUMENT}`, meta: [`Filter: ${filt}`, `${rows.length} of ${history.length} runs`], footer: pdfFooter(user),
      sections: [{ columns: HIST_COLS, rows: rows.map(histCells), empty: 'No runs match these filters.' }] }), `${fileStem}.pdf`)
    toast(`Downloaded ${rows.length} runs as PDF`)
  }
  const csv = () => { saveCsv(HIST_COLS.map((c) => c.h), rows.map(histCells), `${fileStem}.csv`); toast('Downloaded the history list as CSV') }
  return (
    <section id="panel-history" className="panel active" role="tabpanel" aria-labelledby="tab-history" tabIndex={0}>
      <div className="page-head"><div><h1>Run history</h1><p>Every run this browser has seen finish. Filter by date or outcome, then print or download the list.</p></div>
        <div className="page-actions">
          <button type="button" className="btn secondary" onClick={csv}><span className="nav-ic"><Icon name="download" /></span>CSV</button>
          <button type="button" className="btn secondary" onClick={() => window.print()}><span className="nav-ic"><Icon name="printer" /></span>Print</button>
          <button type="button" className="btn primary" onClick={pdf}><span className="nav-ic"><Icon name="pdf" /></span>Download PDF</button>
        </div></div>
      <div className="stack">
        <section className="card filter-card" aria-label="Filters">
          <div className="filter-bar">
            <DateFilter prefix="hist" f={f} onChange={setF} />
            <label className="field" htmlFor="histOutcome">Outcome
              <select id="histOutcome" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value as Filter['outcome'] })}>
                {Object.entries(HIST_OUT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
            <label className="field grow" htmlFor="histQ">Search<input type="search" id="histQ" placeholder="Date or note, e.g. timed out" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></label>
            {active && <button type="button" className="btn link" onClick={() => setF(EMPTY)}>Clear filters</button>}
          </div>
          {err && <p className="message">{err}</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Report days <span className="tag">Kept in this browser</span></h2>
            <FilterSummary rows={rows} f={f} total={history.length} extra={f.outcome !== 'all' ? ' · ' + HIST_OUT[f.outcome] : ''} /></div>
          <div className="table-wrap"><table><caption className="sr-only">Run history</caption>
            <thead><tr><th>Report day</th><th>Window (IST)</th><th>Outcome</th><th className="r">PDFs</th><th className="r">Duration</th><th>Statistics</th><th>Started</th><th>Notes</th></tr></thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.id} className="click" tabIndex={0} aria-label={`Open reports of ${showDate(h.date)}`} onClick={() => open(h)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(h) } }}>
                  <td className="nowrap num"><strong>{showDate(h.date)}</strong></td><td className="nowrap num">{windowText(h)}</td><td><HistBadge h={h} /></td>
                  <td className="r num nowrap">{h.pdfs[0]} / {h.pdfs[1]}</td><td className="r num nowrap">{h.mins} min</td><td className="nowrap">{statsText(h)}</td>
                  <td className="num nowrap">{h.started}</td><td className="muted">{notesText(h)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="empty">{history.length ? <>No runs match these filters. <button type="button" className="btn link" onClick={() => setF(EMPTY)}>Clear filters</button></>
                : 'No runs recorded yet. A run appears here when it finishes while this page is open.'}</td></tr>}
            </tbody></table></div>
          <div className="tbl-foot"><span>Select a row to open its reports.</span><span>Times in IST (UTC+05:30)</span></div>
        </section>
      </div>
    </section>
  )
}
