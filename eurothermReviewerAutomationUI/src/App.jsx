import './App.css'
import { useState } from 'react'
import ReportDayCard from './components/ReportDayCard'
import ProgressCard from './components/ProgressCard'
import InputCard from './components/InputCard'
import { useRunner } from './hooks/useRunner'
import { OTHER_ACTIVE, friendly, otherRunActive } from './lib/status'
import { summarize, yesterday } from './lib/time'

export default function App() {
  const [date, setDate] = useState(() => yesterday())
  const [showBrowser, setShowBrowser] = useState(true)
  // A run started earlier (or before the server restarted): show its date and follow it.
  const runner = useRunner((s) => {
    setDate(s.end.slice(0, 10))
    setShowBrowser(!!s.showBrowser)
  })
  const s = runner.status

  const message = runner.actionError
    || (otherRunActive(s) ? OTHER_ACTIVE : '')
    || (s?.outcome === 'Failed' && s.error ? friendly(s.error, s.dataRange) : '')
    || runner.connectionError

  function run() {
    if (!summarize(date).valid) { runner.setActionError('Choose a report date.'); return }
    runner.run({ date, showBrowser })
  }

  return (
    <main>
      <header>
        <h1>Report Runner</h1>
        <p className="sub">
          {s?.dataRange?.record || 'SLS733(EUT-01)'}
          {s?.channels ? ` · ${s.channels} channels` : ''}{s?.reportsPerDay ? ` · ${s.reportsPerDay} PDFs per day` : ''} · times in IST ({s?.offset || '+05:30'})
        </p>
      </header>

      <ReportDayCard
        date={date} onDate={(next) => { runner.setActionError(''); setDate(next) }}
        showBrowser={showBrowser} onShowBrowser={setShowBrowser}
        status={s} pending={runner.pending} message={message}
        onRun={run} onStop={runner.stop} onClearLock={runner.clearLock}
      />

      <InputCard disabled={!!s?.running || s?.lock === 'active'} onSaved={runner.refresh} />

      {s?.outcome && <ProgressCard status={s} pending={runner.pending} onOpenFolder={runner.openFolder} />}

      <p className="foot">
        Imports into Reviewer are blocked. Re-running the same date reuses finished reports and continues an
        unfinished run; a new date creates a new run folder. Closing this page or the server window does not stop a run.
      </p>
    </main>
  )
}
