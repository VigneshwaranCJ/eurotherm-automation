// Channels, report types and the reports they make. The server reads the real channel list from its
// workflow file; this list is the page's preview of it (35 channels of SLS733(EUT-01)).
import type { PreviewSettings, TypeKey } from '../types.ts'

export type Group = 'ULTF' | 'ROOM' | 'OTHER'
export interface Channel { name: string; group: Group; room?: string; units: string }
/** One report of a type: a channel, a room's HUM + TEMP, or all channels. */
export interface Unit { n: number; label: string; file: string; channels: string[] }
/** What the report count depends on. */
type Selection = Pick<PreviewSettings, 'channels' | 'split' | 'combineRooms' | 'types'>

export const RECORD = 'SLS733(EUT-01)'
export const INSTRUMENT = 'SLS-GL-EUT-01'
export const WORKSPACE = 'D:\\Ceiyone'

export const CHANNELS: Channel[] = (() => {
  const l: Channel[] = []
  for (let i = 1; i <= 6; i++) l.push({ name: `ULTF-0${i}`, group: 'ULTF', units: '°C' })
  for (const r of ['AR', 'BR', 'CR', 'DR', 'ER', 'FR', 'GR', 'HR', 'IR']) {
    l.push({ name: `${r} HUM`, group: 'ROOM', room: r, units: '%RH' })
    l.push({ name: `${r} TEMP`, group: 'ROOM', room: r, units: '°C' })
  }
  for (let i = 1; i <= 5; i++) l.push({ name: `DF-0${i}`, group: 'OTHER', units: '°C' })
  for (let i = 1; i <= 6; i++) l.push({ name: `CS-0${i}`, group: 'OTHER', units: '°C' })
  return l
})()
export const GROUPS: Record<Group, string> = { ULTF: 'Freezers (ULTF)', ROOM: 'Rooms (HUM + TEMP)', OTHER: 'Other channels (DF, CS)' }
export const NAME: Record<TypeKey, string> = { graph: 'Channel log', pen: 'Pen log', message: 'Message log' }
export const TYPE_KEYS: TypeKey[] = ['graph', 'pen', 'message']

const pad = (n: number) => String(n).padStart(2, '0')

/** A valid Windows file name: no \ / : * ? " < > |, control characters, or trailing dots and spaces. */
export const safeName = (s: string): string => String(s)
  .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-') // eslint-disable-line no-control-regex
  .replace(/\s+/g, '_').replace(/[-_]*-[-_]*/g, '-').replace(/[. _-]+$/, '') || 'channel'

/** The reports one type makes: one per channel, a room's HUM + TEMP combined, or one for everything. */
export function units(sel: Selection): Unit[] {
  const chosen = CHANNELS.filter((c) => sel.channels.includes(c.name))
  if (!chosen.length) return []
  if (!sel.split) return [{ n: 1, label: 'All selected channels', file: `01_${safeName(RECORD)}`, channels: chosen.map((c) => c.name) }]
  const out: { label: string; channels: string[] }[] = [], done = new Set<string>()
  for (const c of chosen) {
    if (c.group === 'ROOM' && sel.combineRooms) {
      if (done.has(c.room!)) continue
      const both = chosen.filter((x) => x.room === c.room)
      if (both.length === 2) { done.add(c.room!); out.push({ label: c.room!, channels: both.map((x) => x.name) }); continue }
    }
    out.push({ label: c.name, channels: [c.name] })
  }
  return out.map((u, i) => ({ ...u, n: i + 1, file: `${pad(i + 1)}_${safeName(u.label)}` }))
}
export const selectedTypes = (sel: Pick<Selection, 'types'>): TypeKey[] => TYPE_KEYS.filter((k) => sel.types[k])
export const perDay = (sel: Selection): number => units(sel).length * selectedTypes(sel).length
