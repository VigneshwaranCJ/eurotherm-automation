import { availability, summarize } from '../lib/time'

export default function ReportDayCard({
  date, onDate, showBrowser, onShowBrowser, status, pending, message, onRun, onStop, onClearLock,
}) {
  const running = !!status?.running
  const cut = status?.dayCut
  const summary = summarize(date, cut)
  const available = availability(status?.dataRange, date, cut)

  return (
    <section className="card" aria-labelledby="rangeTitle">
      <h2 id="rangeTitle">Report day</h2>
      <div className="grid">
        <fieldset>
          <legend>Day (fixed 24 hours)</legend>
          <label htmlFor="reportDate">Date
            <input type="date" id="reportDate" required value={date} disabled={running} onChange={(e) => onDate(e.target.value)} />
          </label>
        </fieldset>
      </div>
      {available && <p className={`available${available.outside ? ' outside' : ''}`}>{available.text}</p>}
      <label className="check">
        <input type="checkbox" checked={showBrowser} disabled={running} onChange={(e) => onShowBrowser(e.target.checked)} />
        Show browser window while it runs
      </label>
      {showBrowser && <p className="hint">A Chrome window will open and work by itself. Don't close it or click in it until the run finishes.</p>}
      <p className="summary">{summary.text}</p>
      <div className="actions">
        <button type="button" className="primary" onClick={onRun}
          disabled={!status || running || status.lock !== 'none' || pending || !!status.inputProblem}>Run</button>
        {running && (
          <button type="button" className="secondary" onClick={onStop}
            disabled={status.outcome === 'Stopping' || pending}>Stop after current report</button>
        )}
      </div>
      {status?.inputProblem && !running && (
        <p className="message">{`Run is blocked: ${status.inputProblem}.`}</p>
      )}
      <p className="message" role="alert">{message}</p>
      {status && !running && status.lock === 'stale' && (
        <div className="notice">
          <p>A previous run was interrupted and left a lock, which blocks new runs. Its process has already ended, so it is safe to clear.</p>
          <button type="button" className="secondary" onClick={onClearLock} disabled={pending}>Clear lock</button>
        </div>
      )}
    </section>
  )
}
