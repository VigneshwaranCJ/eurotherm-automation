import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, dateValue, dayEnded, istTime, sortableStamp } from '../src/lib/time.ts'
import { perDay, safeName, units } from '../src/lib/channels.ts'
import { requirements } from '../src/lib/requirements.ts'
import { daysText, emailOk, nextRun, schedOk } from '../src/lib/schedule.ts'
import { histCells, histKey, inRange, latestRun, rangeError, windowText } from '../src/lib/runs.ts'
import { DEFAULT_SETTINGS, historyEntry } from '../src/services/local.ts'
import type { EmailSettings, HistoryEntry, Status } from '../src/types.ts'

const IST = (stamp: string) => new Date(`${stamp}:00+05:30`)

test('dates and times are taken in IST whatever the computer is set to', () => {
  assert.equal(dateValue(new Date('2026-11-24T20:00:00Z')), '2026-11-25') // 01:30 IST next day
  assert.equal(istTime(new Date('2026-11-24T20:00:00Z')), '01:30')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(dayEnded('2026-11-24', IST('2026-11-24T23:57')), false)
  assert.equal(dayEnded('2026-11-24', IST('2026-11-24T23:58')), true)
})

test('channels: rooms are combined only when both are chosen; file names are safe', () => {
  const all = { ...DEFAULT_SETTINGS }
  assert.equal(units(all).length, 26) // 6 ULTF + 9 rooms + 11 others
  assert.equal(perDay(all), 78)
  const one = { ...all, channels: ['AR HUM', 'BR HUM', 'BR TEMP'] }
  assert.deepEqual(units(one).map((u) => u.label), ['AR HUM', 'BR'])
  assert.equal(units({ ...all, split: false }).length, 1)
  assert.equal(safeName('AR HUM: "x"?'), 'AR_HUM-x')
})

const STATUS = { running: false, lock: 'none', inputFolder: 'D:\\Ceiyone\\in', inputFile: 'a.uhh', inputProblem: null, channels: 35, reportsPerDay: 78 } as Status

test('readiness checks: server, input, channels, day and lock', () => {
  const now = IST('2026-11-25T10:00')
  const ok = requirements({ st: STATUS, conn: true, date: '2026-11-24', day: { start: '2026-11-23T23:58', end: '2026-11-24T23:58' }, now })
  assert.deepEqual(ok.map((r) => r.level), ['ok', 'ok', 'ok', 'ok', 'ok'])
  const off = requirements({ st: null, conn: false, date: '2026-11-24', day: null, now })
  assert.deepEqual(off.map((r) => r.level), ['fail', 'na', 'na', 'na', 'na'])
  const bad = requirements({ st: { ...STATUS, inputProblem: 'No .uhh files', lock: 'stale' }, conn: true, date: '2026-11-25', day: { start: '2026-11-24T23:58', end: '2026-11-25T23:58' }, now })
  assert.deepEqual(bad.filter((r) => r.level === 'fail').map((r) => r.id), ['input', 'day', 'lock'])
  const outside = requirements({ st: { ...STATUS, dataRange: { record: 'R1', start: '2026-11-01T00:00', end: '2026-11-24T12:00' } }, conn: true, date: '2026-11-24', day: { start: '2026-11-23T23:58', end: '2026-11-24T23:58' }, now })
  assert.equal(outside.find((r) => r.id === 'day')!.level, 'warn')
})

const mail = (to: string): EmailSettings => ({ ...DEFAULT_SETTINGS.schedule.email, on: true, to })

test('schedule: next run, days and email checks', () => {
  const sc = { ...DEFAULT_SETTINGS.schedule, enabled: true }
  const n = nextRun(sc, IST('2026-11-25T10:00'))! // a Wednesday
  assert.deepEqual([n.date, n.wd, n.report, n.mins], ['2026-11-26', 'Thu', '2026-11-25', 870])
  assert.equal(nextRun(sc, IST('2026-11-25T00:10'))!.date, '2026-11-25')
  assert.equal(nextRun({ ...sc, days: [false, false, false, false, false, true, false] }, IST('2026-11-25T10:00'))!.wd, 'Sat')
  assert.equal(nextRun({ ...sc, days: Array(7).fill(false) }), null)
  assert.equal(daysText([true, true, true, true, true, false, false]), 'weekdays (Mon–Fri)')
  assert.equal(emailOk(mail('qa@site.com, it@site.com')), true)
  assert.equal(emailOk(mail('qa@site')), false)
  assert.equal(schedOk({ ...sc, email: mail('') }), false)
})

const DONE = {
  running: false, outcome: 'Completed', startedAt: '25/11/2026 09:00:12', start: '2026-11-23T23:58', end: '2026-11-24T23:58',
  elapsedSeconds: 790, reportsDone: 78, totalReports: 78, messagesSkipped: false, folder: 'D:\\out\\run1', error: null,
  activity: ['Finished 78 reports', 'Range statistics saved, but 2 of 35 channels differ from Reviewer'],
} as Status

test('history entries come from the finished status', () => {
  assert.equal(historyEntry({ ...DONE, running: true }), null)
  const e = historyEntry(DONE)!
  assert.deepEqual([e.date, e.note, e.mins, e.pdfs, e.stats], ['2026-11-24', 'mismatch', 13, [78, 78], { differ: 2, channels: 35 }])
  const ok = historyEntry({ ...DONE, activity: ['Statistics: all 35 channels match Reviewer'] })!
  assert.deepEqual([ok.note, ok.stats], ['all', { differ: 0, channels: 35 }])
  const failed = historyEntry({ ...DONE, outcome: 'Failed', error: 'MISSING_DATA: no samples', activity: [] })!
  assert.equal(failed.note, 'MISSING_DATA')
  assert.equal(histKey(failed), 'failed')
  assert.equal(histKey(e), 'check')
  assert.equal(windowText(e), '23/11 23:58 → 24/11 23:58')
  assert.deepEqual(histCells(e).slice(0, 5), ['24/11/2026', '23/11 23:58 → 24/11 23:58', 'Completed (check)', '78 / 78', '13 min'])
})

test('date range filters', () => {
  assert.equal(inRange('2026-11-10', { from: '2026-11-01', to: '2026-11-30' }), true)
  assert.equal(inRange('2026-10-31', { from: '2026-11-01', to: '' }), false)
  assert.notEqual(rangeError({ from: '2026-11-10', to: '2026-11-01' }), '')
  assert.equal(rangeError({ from: '', to: '2026-11-01' }), '')
})

test('the last run is the one that started last, not the newest report day', () => {
  assert.equal(sortableStamp('05/01/2027 09:00:00'), '2027-01-05 09:00:00')
  const run = (id: string, date: string) => ({ id, date }) as HistoryEntry
  // History is ordered by report day; the re-run of an older day started after the others.
  const history = [run('06/12/2026 08:00:00', '2026-12-05'), run('30/11/2026 10:00:00', '2026-11-29'), run('07/12/2026 09:00:00', '2026-12-01')]
  assert.equal(latestRun(history)?.id, '07/12/2026 09:00:00')
  assert.equal(latestRun([]), undefined)
})

test('readiness: a server without a saved input folder', () => {
  const now = IST('2026-11-25T10:00')
  const reqs = requirements({ st: { ...STATUS, inputFolder: null, inputFile: null }, conn: true, date: '2026-11-24', day: { start: '2026-11-23T23:58', end: '2026-11-24T23:58' }, now })
  assert.match(reqs.find((r) => r.id === 'input')!.detail, /in the default input folder$/)
})
