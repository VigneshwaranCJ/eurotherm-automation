// The readiness checklist on the Run tab, from what the Report Runner server reports.
import type { ReportDay, Requirement, Status } from '../types.ts'
import { dayEnded, showDate, showStamp, DAY_CUT } from './time.ts'

interface Args { st: Status | null; conn: boolean; date: string; day: ReportDay | null; now?: Date }

export function requirements({ st, conn, date, day, now = new Date() }: Args): Requirement[] {
  const list: Requirement[] = [{ id: 'server', label: 'Report Runner server', level: conn ? 'ok' : 'fail', detail: conn ? 'Connected on 127.0.0.1:8780' : 'Not reachable on 127.0.0.1:8780' }]
  if (!conn || !st) {
    return list.concat(['Input UHH file', 'Channels', 'Report day', 'Automation lock'].map((label, i) => ({ id: 'x' + i, label, level: 'na' as const, detail: 'Unknown while the server is not reachable' })))
  }
  list.push({ id: 'input', label: 'Input UHH file', level: st.inputProblem ? 'fail' : 'ok', detail: st.inputProblem || `${st.inputFile || 'The only .uhh file'} in ${st.inputFolder || 'the default input folder'}` })
  list.push({ id: 'channels', label: 'Channels', level: st.channels ? 'ok' : 'fail', detail: st.channels ? `${st.channels} channels → ${st.reportsPerDay} PDFs per day (from the workflow file)` : 'The workflow file has no channels' })
  let dayReq: Pick<Requirement, 'level' | 'detail'>
  const dr = st.dataRange
  if (!day) dayReq = { level: 'fail', detail: 'Choose a report date' }
  else if (!dayEnded(date, now)) dayReq = { level: 'fail', detail: `Ends at ${DAY_CUT} IST on ${showDate(date)}; it has not finished yet` }
  else if (dr && (day.start < dr.start || day.end > dr.end)) dayReq = { level: 'warn', detail: 'Not fully inside Reviewer\'s data range; the run will stop with "no data"' }
  else dayReq = { level: 'ok', detail: `${showStamp(day.start)} → ${showStamp(day.end)} IST${dr ? " · inside Reviewer's data" : ''}` }
  list.push({ id: 'day', label: 'Report day', ...dayReq })
  let lockReq: Pick<Requirement, 'level' | 'detail'>
  if (st.running && st.ownRunActive) lockReq = { level: 'ok', detail: "Held by this page's run" }
  else if (st.lock === 'active') lockReq = { level: 'fail', detail: 'Another automation run is active' }
  else if (st.lock === 'stale') lockReq = { level: 'fail', detail: 'An interrupted run left a lock. Clear it under Report day.' }
  else lockReq = { level: 'ok', detail: 'No other run is using Reviewer' }
  list.push({ id: 'lock', label: 'Automation lock', ...lockReq })
  return list
}
