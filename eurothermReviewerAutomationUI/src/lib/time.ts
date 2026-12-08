// Date and time helpers. Report days and times are IST (UTC+05:30, no daylight saving), whatever
// time zone this PC uses; the Report Runner server adds +05:30 when it starts a run.
import type { DataRange, ReportDay } from '../types.ts'

export const pad = (n: number): string => String(n).padStart(2, '0')

const IST_MS = 330 * 60000
const istShift = (d: Date): Date => new Date(d.getTime() + IST_MS) // read the result with getUTC* only
/** 'YYYY-MM-DD' of an instant, in IST. */
export const dateValue = (d: Date): string => { const x = istShift(d); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}` }
/** 'HH:MM' of an instant, in IST. */
export const istTime = (d: Date): string => { const x = istShift(d); return `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}` }
/** Minutes since IST midnight. */
export const istMins = (d: Date): number => { const x = istShift(d); return x.getUTCHours() * 60 + x.getUTCMinutes() }

/** Calendar arithmetic on 'YYYY-MM-DD' (no time zone involved). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const x = new Date(Date.UTC(y, m - 1, d + n))
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`
}

/** 'DD/MM/YYYY HH:MM' from 'YYYY-MM-DDTHH:MM'; 'DD/MM/YYYY' from a date alone. */
export function showStamp(stamp: string): string {
  const [d, t] = stamp.split('T')
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}${t ? ' ' + t : ''}`
}
export const showDate = (date: string): string => showStamp(date)

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes % 60
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min'
}

export function elapsed(seconds: number): string {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60
  return h ? `${h}h ${pad(m)}m` : `${m}m ${pad(s)}s`
}

/** A report day runs from this time on the previous day to this time on the chosen day (fixed on the server too). */
export const DAY_CUT = '23:58'

/** Today in IST. */
export const today = (now: Date = new Date()): string => dateValue(now)
/** The default report date: yesterday, in IST. */
export const yesterday = (now: Date = new Date()): string => addDays(dateValue(now), -1)

/** { start, end } of the 24-hour report day as 'YYYY-MM-DDTHH:MM' stamps, or null when no date is set. */
export function reportDay(date: string, cut: string = DAY_CUT, endCut: string = cut): ReportDay | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null
  return { start: `${addDays(date, -1)}T${cut}`, end: `${date}T${endCut}` }
}

/** Whether the report day has ended (it ends at DAY_CUT IST on the date). */
export const dayEnded = (date: string, now: Date = new Date(), cut: string = DAY_CUT): boolean => new Date(`${date}T${cut}:00+05:30`) <= now

/** { valid, text } describing the chosen day. */
export function summarize(date: string, cut: string = DAY_CUT): { valid: boolean; text: string } {
  const day = reportDay(date, cut)
  return day ? { valid: true, text: `${showStamp(day.start)} to ${showStamp(day.end)} IST (24 h)` } : { valid: false, text: 'Choose a date.' }
}

/** The record's data range in Reviewer, and whether the chosen day is fully inside it. */
export function availability(available: DataRange | null | undefined, date: string, cut: string = DAY_CUT): { text: string; outside: boolean } | null {
  if (!available) return null
  const day = reportDay(date, cut)
  const outside = !!day && (day.start < available.start || day.end > available.end)
  const text = `Reviewer has data for ${available.record} from ${showStamp(available.start)} to ${showStamp(available.end)} IST`
    + (available.checked ? ` (checked ${available.checked}).` : '.')
    + (outside ? ' This day is not fully inside it, so the run will be refused unless new data has arrived since.' : '')
  return { text, outside }
}

/** Short weekday name of a 'YYYY-MM-DD' date. */
export const weekday = (date: string): string => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })

/** 'DD/MM/YYYY HH:MM:SS' as 'YYYY-MM-DD HH:MM:SS', which sorts by time. */
export const sortableStamp = (s: string) => s.replace(/^(\d\d)\/(\d\d)\/(\d{4})/, '$3-$2-$1')
