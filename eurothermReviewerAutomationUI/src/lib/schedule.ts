// The daily schedule preview: which days it runs, the next run, and the email list.
import type { EmailSettings, Schedule } from '../types.ts'
import { addDays, dateValue, istMins, istTime, DAY_CUT } from './time.ts'

export interface NextRun { date: string; wd: string; time: string; report: string; mins: number }

export const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/
export const emailList = (to: string): string[] => (to || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean)
export const emailOk = (em: Pick<EmailSettings, 'on' | 'to'>): boolean => !em.on || (emailList(em.to).length > 0 && emailList(em.to).every((x) => EMAIL_RE.test(x)))
export const schedOk = (sc: Schedule): boolean => !sc.enabled || (!!sc.time && sc.days.some(Boolean) && emailOk(sc.email))

export function daysText(days: boolean[]): string {
  if (days.every(Boolean)) return 'every day'
  if (days.slice(0, 5).every(Boolean) && !days[5] && !days[6]) return 'weekdays (Mon–Fri)'
  const on = WD.filter((_, i) => days[i])
  return on.length ? on.join(', ') : 'no days'
}

/** { date, wd, time, report, mins } of the next automatic run after now (IST), or null. */
export function nextRun(sc: Pick<Schedule, 'time' | 'days'>, now: Date = new Date()): NextRun | null {
  if (!sc.time || !sc.days.some(Boolean)) return null
  const today = dateValue(now), nowT = istTime(now)
  for (let i = 0; i < 8; i++) {
    const d = addDays(today, i), wd = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7
    if (!sc.days[wd] || (i === 0 && sc.time <= nowT)) continue
    const report = sc.time >= DAY_CUT ? d : addDays(d, -1)
    const mins = i * 1440 + (Number(sc.time.slice(0, 2)) * 60 + Number(sc.time.slice(3))) - istMins(now)
    return { date: d, wd: WD[wd], time: sc.time, report, mins }
  }
  return null
}
