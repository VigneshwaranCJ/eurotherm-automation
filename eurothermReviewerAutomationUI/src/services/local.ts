// What this browser keeps for features the Report Runner server does not offer yet: the preview settings,
// the daily schedule, the company logo, the signed-in name and the runs this page has seen.
// Every read and write tolerates a browser that blocks storage.
import type { HistoryEntry, PreviewSettings, Status } from '../types.ts'
import { hasRun } from '../lib/status.ts'
import { CHANNELS, RECORD } from '../lib/channels.ts'
import { sortableStamp } from '../lib/time.ts'

const get = (store: Storage, key: string): string | null => { try { return store.getItem(key) } catch { return null } }
const set = (store: Storage, key: string, value: string | null) => { try { if (value == null) store.removeItem(key); else store.setItem(key, value) } catch { /* storage blocked */ } }
function getJson<T>(key: string, fallback: T): T { try { return JSON.parse(get(localStorage, key) ?? 'null') ?? fallback } catch { return fallback } }

export const DEFAULT_SETTINGS: PreviewSettings = {
  reviewerUrl: 'https://localhost',
  recordId: RECORD,
  outputFolder: 'D:\\Ceiyone\\Output_report_files',
  channels: CHANNELS.map((c) => c.name),
  combineRooms: true,
  types: { graph: true, pen: true, message: true },
  split: true, singleMessage: false, cursorStats: true, rangeStats: true,
  screenshots: false, showBrowser: true,
  schedule: {
    enabled: false, time: '00:30', days: [true, true, true, true, true, true, true], retry: '30', catchUp: true, notify: true,
    email: { on: false, to: '', when: 'always', attach: true },
  },
}

/** Saved preview settings merged over the defaults, so a newer page still gets every field. */
export function loadSettings(): PreviewSettings {
  const raw = getJson<unknown>('rr-settings', {})
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<PreviewSettings>
  const merged: PreviewSettings = {
    ...DEFAULT_SETTINGS, ...s,
    types: { ...DEFAULT_SETTINGS.types, ...s.types },
    schedule: { ...DEFAULT_SETTINGS.schedule, ...s.schedule, email: { ...DEFAULT_SETTINGS.schedule.email, ...s.schedule?.email } },
  }
  // Lists from an older or damaged save fall back to the defaults.
  if (!Array.isArray(merged.channels) || !merged.channels.every((c) => typeof c === 'string')) merged.channels = DEFAULT_SETTINGS.channels
  if (!Array.isArray(merged.schedule.days) || merged.schedule.days.length !== 7) merged.schedule.days = DEFAULT_SETTINGS.schedule.days
  return merged
}
export const saveSettings = (s: PreviewSettings) => set(localStorage, 'rr-settings', JSON.stringify(s))

export const loadFlag = (key: string): boolean => get(localStorage, key) === '1'
export const saveFlag = (key: string, on: boolean) => set(localStorage, key, on ? '1' : '0')

export const LOGO_KEY = 'rr-logo'
export const loadLogo = () => get(localStorage, LOGO_KEY)
/** false when the browser refused (usually too large). */
export function saveLogo(dataUrl: string): boolean { try { localStorage.setItem(LOGO_KEY, dataUrl); return true } catch { return false } }
export const clearLogo = () => set(localStorage, LOGO_KEY, null)

const USER_KEY = 'rr-user'
export const loadUser = () => get(sessionStorage, USER_KEY) || get(localStorage, USER_KEY)
export const saveUser = (name: string, keep: boolean) => set(keep ? localStorage : sessionStorage, USER_KEY, name)
export const clearUser = () => { set(sessionStorage, USER_KEY, null); set(localStorage, USER_KEY, null) }

/* Runs this page has seen finish, newest first (the server keeps only the current run today). */
const HISTORY_KEY = 'rr-history'
const MAX_HISTORY = 400
/** Entries missing what the page reads are dropped, so old or damaged saved data cannot break the page. */
const validEntry = (h: unknown): h is HistoryEntry => {
  const e = h as HistoryEntry | null
  return !!e && typeof e.id === 'string' && typeof e.date === 'string' && typeof e.outcome === 'string' && Array.isArray(e.pdfs)
}
export function loadHistory(): HistoryEntry[] {
  const list = getJson<unknown>(HISTORY_KEY, [])
  return Array.isArray(list) ? list.filter(validEntry) : []
}

/** A history entry for a finished run from /api/status, or null while it is running. */
export function historyEntry(s: Status | null | undefined): HistoryEntry | null {
  if (!hasRun(s) || s.running) return null
  const stats = (s.activity || []).map((l) => l.match(/statistics saved, but (\d+) of (\d+) channels differ/i)).find(Boolean)
  const statsOk = (s.activity || []).map((l) => l.match(/all (\d+) channels match Reviewer/)).find(Boolean)
  const code = (s.error || '').match(/^([A-Z_]+):/)
  const note = s.outcome === 'Stopped' ? 'stopped' : s.outcome === 'Failed' ? (code ? code[1] : /Timeout/.test(s.error || '') ? 'Timeout' : 'failed')
    : stats ? 'mismatch' : s.messagesSkipped ? 'skipped' : 'all'
  return {
    id: s.startedAt, date: s.end.slice(0, 10), start: s.start, end: s.end, outcome: s.outcome, note,
    started: s.startedAt.slice(0, 16), mins: Math.max(1, Math.round((s.elapsedSeconds || 0) / 60)),
    pdfs: [s.reportsDone || 0, s.totalReports || 0], folder: s.folder || null, error: s.error || null,
    stats: stats ? { differ: Number(stats[1]), channels: Number(stats[2]) } : statsOk ? { differ: 0, channels: Number(statsOk[1]) } : null,
  }
}
/** Adds or updates the entry for this run; returns the new list. */
export function recordRun(s: Status): HistoryEntry[] {
  const e = historyEntry(s)
  const list = loadHistory()
  if (!e) return list
  const next = [e, ...list.filter((x) => x.id !== e.id)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : sortableStamp(b.id).localeCompare(sortableStamp(a.id)))).slice(0, MAX_HISTORY)
  set(localStorage, HISTORY_KEY, JSON.stringify(next))
  return next
}
