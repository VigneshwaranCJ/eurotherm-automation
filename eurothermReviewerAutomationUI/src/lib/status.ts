// Turns the Report Runner server's /api/status answer into what the page shows.
import type { DataRange, RunStatus, Status } from '../types.ts'
import { duration, elapsed, showStamp } from './time.ts'

export const CONNECTION_ERROR =
  'Cannot reach the Report Runner server (127.0.0.1:8780). Start it with Start.cmd in this folder, or D:\\Ceiyone\\ReportRunner\\Start.cmd.'

/** The page cannot use the server: unreachable, or its status request failed with this server error. */
export const connectionText = (error: string) => error === CONNECTION_ERROR ? error : `The Report Runner server answered with an error: ${error}`

export const OTHER_ACTIVE =
  'Another automation run is active (started outside this page). Run is disabled until it finishes.'

export const BADGE: Record<string, string> = { Running: 'running', Stopping: 'stopped', Completed: 'done', Stopped: 'stopped', Failed: 'failed' }

/** A run started elsewhere holds the automation lock while this page has no run of its own. */
export const otherRunActive = (s: Status | null): boolean => !!s && !s.running && s.lock === 'active'

/** Keep following the server while a run (ours or another) is active. */
export const shouldPoll = (s: Status | null): boolean => !!s && (s.running || s.lock === 'active')

/** True once the server has a run, so its run fields are there. */
export const hasRun = (s: Status | null | undefined): s is RunStatus => !!s?.outcome

export function progress(s: RunStatus): { total: number; pct: number; counts: string } {
  // Message PDFs are skipped when the range has no messages: 2 of the 3 profiles remain.
  const total = s.messagesSkipped ? (s.totalReports / 3) * 2 : s.totalReports
  const pct = total ? Math.min(100, Math.round((s.reportsDone / total) * 100)) : 0
  let counts = `${s.reportsDone} of ${total} reports (${pct}%) · ${elapsed(s.elapsedSeconds)}`
  if (s.running && s.reportsDone > 0 && s.reportsDone < total) {
    const left = Math.round((s.elapsedSeconds / s.reportsDone) * (total - s.reportsDone) / 60)
    counts += ` · about ${duration(left)} left`
  }
  return { total, pct, counts }
}

export function nowLine(s: RunStatus): string {
  let now = `Range ${s.start.replace('T', ' ')} to ${s.end.replace('T', ' ')} IST, started ${s.startedAt}`
  if (s.running && s.currentProfile) now = `Now: ${s.currentProfile}${s.currentChannel ? ' – ' + s.currentChannel : ''}`
  if (s.messagesSkipped) now += ' · no messages in this range, message PDFs skipped'
  return now
}

/** A plain-language explanation of a failed run. */
export function friendly(error: string, available?: DataRange | null): string {
  if (error.includes('INPUT_NOT_IN_REVIEWER')) {
    return "The input file is not in Reviewer and imports are blocked, so the run stopped before doing anything. In Input UHH file, choose a file marked 'in Reviewer'."
  }
  if (error.includes('INTERVAL_OUTSIDE_INPUT')) {
    return "The input file still needs importing and does not cover that range. Pick dates inside the file's recording."
  }
  if (/MISSING_DATA|no measurement samples|no recording range/i.test(error)) {
    // The automation says exactly what was requested, what Reviewer has, and which side misses.
    const detail = (error.match(/(Requested .*?)\)?$/s) || [])[1]
    const range = detail || (available ? `Reviewer has data from ${showStamp(available.start)} to ${showStamp(available.end)} IST.` : '')
    return `No reports were made: Reviewer has no data for this record in that range. ${range} Pick dates inside the data range, or wait until newer recordings reach Reviewer.`
  }
  if (/(Page|Target) crashed/.test(error)) {
    return 'The browser tab crashed and could not be recovered. Close other programs to free memory, then press Run again with the same dates to continue where it stopped.'
  }
  if (error.includes('RECORDING_INTERRUPTED')) {
    return 'The recording was interrupted during this day, for example by a power cut or restart, so Reviewer cannot give one set of statistics for it. The run stopped. Choose another day.'
  }
  if (error.includes('Timeout')) {
    return 'Reviewer did not respond in time. Check that Reviewer is working, then press Run again with the same dates to continue where it stopped.'
  }
  if (error.includes('ended unexpectedly')) {
    return 'The run was closed before it finished. Press Run again with the same dates to continue where it stopped.'
  }
  return error
}
