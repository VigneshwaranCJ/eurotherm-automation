import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  availability, duration, elapsed, reportDay, showStamp, summarize, yesterday,
} from '../src/lib/time.js'
import { friendly, nowLine, otherRunActive, progress, shouldPoll } from '../src/lib/status.js'
import { getInput, getStatus, setInput, startRun } from '../src/services/runner.js'

const originalFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = originalFetch })

test('the report day is fixed: 23:58 the day before to 23:58', () => {
  assert.equal(yesterday(new Date(2026, 10, 24, 15, 30)), '2026-11-23')
  assert.deepEqual(reportDay('2026-11-17'), { start: '2026-11-16T23:58', end: '2026-11-17T23:58' })
  assert.deepEqual(reportDay('2026-03-01'), { start: '2026-02-28T23:58', end: '2026-03-01T23:58' })
  assert.deepEqual(reportDay('2026-01-01'), { start: '2025-12-31T23:58', end: '2026-01-01T23:58' })
  assert.equal(reportDay(''), null)
})

test('summary shows the day in 24-hour time', () => {
  assert.deepEqual(summarize(''), { valid: false, text: 'Choose a date.' })
  assert.deepEqual(summarize('2026-11-17'), { valid: true, text: '16/11/2026 23:58 to 17/11/2026 23:58 IST (24 h)' })
})

test('time formatting', () => {
  assert.equal(showStamp('2026-11-14T08:05'), '14/11/2026 08:05')
  assert.equal(duration(90), '1 h 30 min')
  assert.equal(duration(0), '0 min')
  assert.equal(elapsed(65), '1m 05s')
  assert.equal(elapsed(3725), '1h 02m')
})

test('availability flags a day that is not fully inside the data', () => {
  const data = { record: 'SLS733(EUT-01)', start: '2026-11-02T10:00', end: '2026-11-20T10:00', checked: '23/11/2026 17:00' }
  const inside = availability(data, '2026-11-14')
  assert.equal(inside.outside, false)
  assert.match(inside.text, /from 02\/11\/2026 10:00 to 20\/11\/2026 10:00 IST \(checked 23\/11\/2026 17:00\)\.$/)
  assert.equal(availability(data, '2026-11-20').outside, true)
  assert.equal(availability(data, '2026-11-02').outside, true)
  assert.equal(availability(null, '2026-11-20'), null)
})

const running = {
  running: true, lock: 'active', outcome: 'Running', totalReports: 105, reportsDone: 21, elapsedSeconds: 300,
  start: '2026-11-14T00:00', end: '2026-11-15T00:00', startedAt: '24/11/2026 10:00:00',
  currentProfile: 'Pen log', currentChannel: 'ULTF-01', messagesSkipped: false,
}

test('progress counts and estimates time left', () => {
  const p = progress(running)
  assert.equal(p.pct, 20)
  assert.equal(p.counts, '21 of 105 reports (20%) · 5m 00s · about 20 min left')
  assert.equal(progress({ ...running, messagesSkipped: true }).total, 70)
  assert.equal(nowLine(running), 'Now: Pen log – ULTF-01')
  assert.match(nowLine({ ...running, running: false }), /^Range 2026-11-14 00:00 to 2026-11-15 00:00 IST, started/)
})

test('polling follows our run and runs started elsewhere', () => {
  assert.equal(shouldPoll(running), true)
  assert.equal(shouldPoll({ running: false, lock: 'active' }), true)
  assert.equal(otherRunActive({ running: false, lock: 'active' }), true)
  assert.equal(shouldPoll({ running: false, lock: 'none' }), false)
  assert.equal(shouldPoll(null), false)
})

test('failures are explained in plain language', () => {
  assert.match(friendly('PLAYWRIGHT: Timeout 90000ms exceeded', null), /did not respond in time/)
  assert.match(friendly('MISSING_DATA: x (Requested 14/11 to 15/11; Reviewer has 02/11 to 10/11)', null), /^No reports were made: .*Requested 14\/11/)
  assert.match(friendly('WORKFLOW_FAILED: Response.json: Page crashed', null), /tab crashed.*same dates/)
  assert.match(friendly('RECORDING_INTERRUPTED: split into 2 segments', null), /interrupted during this day/)
  assert.equal(friendly('SOMETHING_ELSE: odd', null), 'SOMETHING_ELSE: odd')
})

test('run request sends the date as JSON', async () => {
  globalThis.fetch = async (path, options) => {
    assert.equal(path, '/api/run')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(options.body), { date: '2026-11-14', showBrowser: false })
    return Response.json({ running: true })
  }
  assert.equal((await startRun({ date: '2026-11-14', showBrowser: false })).running, true)
})

test('server errors keep their explanation; non-JSON answers give the status', async () => {
  globalThis.fetch = async () => Response.json({ error: 'A run is already in progress' }, { status: 400 })
  await assert.rejects(startRun({}), /already in progress/)
  globalThis.fetch = async () => new Response('<html>proxy error</html>', { status: 502 })
  await assert.rejects(getStatus(), /Request failed \(502\)/)
})

test('input folder: checked by query without saving, saved by POST', async () => {
  const calls = []
  globalThis.fetch = async (path, options = {}) => { calls.push([path, options.method || 'GET', options.body]); return Response.json({ folder: 'x' }) }
  await getInput()
  await getInput({ folder: 'D:/Ceiyone/Input uhh', file: '' })
  await setInput({ folder: 'D:/Ceiyone/in', file: 'a.uhh' })
  assert.deepEqual(calls, [
    ['/api/input', 'GET', undefined],
    ['/api/input?folder=D%3A%2FCeiyone%2FInput+uhh&file=', 'GET', undefined],
    ['/api/input', 'POST', JSON.stringify({ folder: 'D:/Ceiyone/in', file: 'a.uhh' })],
  ])
})
