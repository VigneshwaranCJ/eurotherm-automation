// Date and time helpers for the time-range form.
// Values are wall-clock times in IST; the Report Runner server adds +05:30 when it starts a run.

export const pad = (n) => String(n).padStart(2, '0')
export const dateValue = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** 'DD/MM/YYYY HH:MM' from 'YYYY-MM-DDTHH:MM'. */
export function showStamp(stamp) {
  const [d, t] = stamp.split('T')
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y} ${t}`
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '0 min'
}

export function elapsed(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60
  return h ? `${h}h ${pad(m)}m` : `${m}m ${pad(s)}s`
}

/** A report day runs from this time on the previous day to this time on the chosen day (fixed on the server too). */
export const DAY_CUT = '23:58'

/** The default report date: yesterday. */
export const yesterday = (now = new Date()) => dateValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))

/** { start, end } of the fixed 24-hour report day as 'YYYY-MM-DDTHH:MM' stamps, or null when no date is set. */
export function reportDay(date, cut = DAY_CUT) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return null
  const [y, m, d] = date.split('-').map(Number)
  return { start: `${dateValue(new Date(y, m - 1, d - 1))}T${cut}`, end: `${date}T${cut}` }
}

/** { valid, text } describing the chosen day. */
export function summarize(date, cut = DAY_CUT) {
  const day = reportDay(date, cut)
  return day ? { valid: true, text: `${showStamp(day.start)} to ${showStamp(day.end)} IST (24 h)` } : { valid: false, text: 'Choose a date.' }
}

/** The record's data range in Reviewer, and whether the chosen day is fully inside it. */
export function availability(available, date, cut = DAY_CUT) {
  if (!available) return null
  const day = reportDay(date, cut)
  const outside = !!day && (day.start < available.start || day.end > available.end)
  const text = `Reviewer has data for ${available.record} from ${showStamp(available.start)} to ${showStamp(available.end)} IST`
    + (available.checked ? ` (checked ${available.checked}).` : '.')
    + (outside ? ' This day is not fully inside it, so the run will be refused unless new data has arrived since.' : '')
  return { text, outside }
}
