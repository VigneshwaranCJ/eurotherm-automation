// Shared pieces of the Reports and History tabs.
import type { DateFilterValue, HistoryEntry } from '../types'
import { Icon } from '../lib/icons'
import { histKey, lastDay, presetRange, rangeLabel, type OutcomeKey } from '../lib/runs'

export function HistBadge({ h }: { h: HistoryEntry }) {
  const k = histKey(h)
  if (k === 'failed') return <span className="badge b-bad"><Icon name="x" />Failed</span>
  if (k === 'stopped') return <span className="badge b-warn"><Icon name="pause" />Stopped</span>
  if (k === 'check') return <span className="badge b-warn"><Icon name="alert" />Completed</span>
  return <span className="badge b-ok"><Icon name="check" />Completed</span>
}

export function DateFilter<F extends DateFilterValue>({ prefix, f, onChange }: { prefix: string; f: F; onChange: (f: F) => void }) {
  const presets = [['7', 'Last 7 days'], ['14', 'Last 14 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['all', 'All']]
  return (
    <>
      <label className="field" htmlFor={`${prefix}From`}>From<input type="date" id={`${prefix}From`} value={f.from} max={lastDay()} onChange={(e) => onChange({ ...f, from: e.target.value })} /></label>
      <label className="field" htmlFor={`${prefix}To`}>To<input type="date" id={`${prefix}To`} value={f.to} max={lastDay()} onChange={(e) => onChange({ ...f, to: e.target.value })} /></label>
      <div className="seg" role="group" aria-label="Quick date range">
        {presets.map(([k, l]) => { const [a, b] = presetRange(k); return <button key={k} type="button" aria-pressed={f.from === a && f.to === b} onClick={() => onChange({ ...f, from: a, to: b })}>{l}</button> })}
      </div>
    </>
  )
}

export function FilterSummary({ rows, f, total, extra = '' }: { rows: HistoryEntry[]; f: DateFilterValue; total: number; extra?: string }) {
  const c = (k: OutcomeKey) => rows.filter((h) => histKey(h) === k).length
  return (
    <div className="filter-sum"><span><strong>{rows.length}</strong> of {total} runs · {rangeLabel(f)}{extra}</span>
      <span className="badge b-ok">{c('completed')} completed</span>
      {c('check') > 0 && <span className="badge b-warn">{c('check')} statistics warning</span>}
      {c('stopped') > 0 && <span className="badge b-warn">{c('stopped')} stopped</span>}
      {c('failed') > 0 && <span className="badge b-bad">{c('failed')} failed</span>}
    </div>
  )
}
