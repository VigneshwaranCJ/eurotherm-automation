// Shared by Reports and History: run outcomes, notes, date ranges and the PDF/CSV columns.
import type { DateFilterValue, HistoryEntry } from '../types.ts'
import type { PdfColumn } from './export.ts'
import { addDays, dateValue, istTime, pad, showDate, sortableStamp } from './time.ts'
import { RECORD } from './channels.ts'

export type OutcomeKey = 'completed' | 'check' | 'stopped' | 'failed'
export const HIST_OUT: Record<'all' | OutcomeKey, string> = { all: 'All outcomes', completed: 'Completed', check: 'Completed with statistics warning', stopped: 'Stopped', failed: 'Failed' }
export const histKey = (h: Pick<HistoryEntry, 'outcome' | 'note'>): OutcomeKey => (h.outcome === 'Failed' ? 'failed' : h.outcome === 'Stopped' ? 'stopped' : h.note === 'mismatch' ? 'check' : 'completed')
export const statsText = (h: HistoryEntry): string => (h.outcome !== 'Completed' || !h.stats ? '—' : h.stats.differ ? `${h.stats.differ} of ${h.stats.channels} differ` : `All ${h.stats.channels} match`)
const NOTES: Record<string, string> = {
  skipped: 'No messages; message logs skipped', mismatch: 'Statistics warning', stopped: 'Stopped by operator',
  RECORDING_INTERRUPTED: 'Recording interrupted', MISSING_DATA: 'No data in Reviewer', Timeout: 'Reviewer timed out',
  INPUT_NOT_IN_REVIEWER: 'Input file not in Reviewer', failed: 'Failed',
}
export const notesText = (h: HistoryEntry): string => NOTES[h.note] || (h.outcome === 'Failed' ? h.note : '')
export const windowText = (h: Pick<HistoryEntry, 'start' | 'end'>): string => `${h.start.slice(8, 10)}/${h.start.slice(5, 7)} ${h.start.slice(11)} → ${h.end.slice(8, 10)}/${h.end.slice(5, 7)} ${h.end.slice(11)}`

export const lastDay = () => addDays(dateValue(new Date()), -1)
export const genStamp = () => `${showDate(dateValue(new Date()))} ${istTime(new Date())}`
export function presetRange(k: string): [string, string] {
  const last = lastDay(), [y, m] = last.split('-').map(Number)
  if (k === '7') return [addDays(last, -6), last]
  if (k === '14') return [addDays(last, -13), last]
  if (k === 'month') return [`${y}-${pad(m)}-01`, last]
  if (k === 'lastmonth') { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return [`${py}-${pad(pm)}-01`, addDays(`${y}-${pad(m)}-01`, -1)] }
  return ['', '']
}
export const inRange = (d: string, f: DateFilterValue): boolean => (!f.from || d >= f.from) && (!f.to || d <= f.to)
export const rangeError = (f: DateFilterValue): string => (f.from && f.to && f.from > f.to ? 'The From date is after the To date. Change one of them.' : '')
export const rangeLabel = (f: DateFilterValue): string => (!f.from && !f.to ? 'All dates' : `${f.from ? showDate(f.from) : 'Earliest'} – ${f.to ? showDate(f.to) : showDate(lastDay())}`)

export const HIST_COLS: PdfColumn[] = [{ h: 'Report day', w: 0.1 }, { h: 'Window (IST)', w: 0.19 }, { h: 'Outcome', w: 0.13 }, { h: 'PDFs', w: 0.07, align: 'r' }, { h: 'Duration', w: 0.08, align: 'r' }, { h: 'Statistics', w: 0.12 }, { h: 'Started', w: 0.13 }, { h: 'Notes', w: 0.18 }]
export const histCells = (h: HistoryEntry): string[] => [showDate(h.date), windowText(h), h.outcome === 'Completed' && h.note === 'mismatch' ? 'Completed (check)' : h.outcome, `${h.pdfs[0]} / ${h.pdfs[1]}`, `${h.mins} min`, statsText(h), h.started, notesText(h)]
export const pdfFooter = (user: string | null): string => `Report Runner - ${RECORD} - Generated ${genStamp()} by ${user || 'operator'} - Times in IST (UTC+05:30)`

/** The run that started last (the list itself is ordered by report day). */
export const latestRun = (history: HistoryEntry[]): HistoryEntry | undefined =>
  history.reduce<HistoryEntry | undefined>((a, h) => (!a || sortableStamp(h.id) > sortableStamp(a.id) ? h : a), undefined)
