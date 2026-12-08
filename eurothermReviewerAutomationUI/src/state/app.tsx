// The page's state in one place: the server's status and input folder, the preview settings kept in this
// browser, and what the person is looking at. Components read it with useApp().
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { HistoryEntry, InputInfo, PreviewSettings, Settings, Status } from '../types'
import { useRunner } from '../hooks/useRunner'
import { getInput, setInput } from '../services/runner'
import * as local from '../services/local'
import { CHANNELS, perDay, selectedTypes } from '../lib/channels'
import { dayEnded, reportDay, showDate, showStamp, yesterday } from '../lib/time'
import { requirements } from '../lib/requirements'
import { hasRun } from '../lib/status'

export type Tab = 'run' | 'setup' | 'reports' | 'history'
// eslint-disable-next-line react-refresh/only-export-components
export const TABS: Tab[] = ['run', 'setup', 'reports', 'history']
const tabFromHash = (): Tab => { const t = location.hash.replace(/^#\/?/, ''); return (TABS as string[]).includes(t) ? t as Tab : 'run' }

export interface UiState { reqOpen: boolean; sumOpen: boolean; logFilter: 'all' | 'problems' }

/** The browser-only settings, without the input folder and file the server keeps. */
const previewOf = ({ inputFolder: _f, inputFile: _i, ...preview }: Settings): PreviewSettings => preview

function useAppValue() {
  const [date, setDate] = useState(() => yesterday())
  const statusHandler = useRef<((s: Status) => void) | null>(null)
  const runner = useRunner((s) => { if (hasRun(s)) setDate(s.end.slice(0, 10)) }, (s) => statusHandler.current?.(s))
  const st = runner.status

  // --- Settings: the input folder lives on the server; everything else is a preview kept in this browser.
  const [settings, setSettings] = useState<Settings>(() => ({ ...local.loadSettings(), inputFolder: '', inputFile: '' }))
  const [saved, setSaved] = useState<Settings>(settings)
  const [input, setInputInfo] = useState<InputInfo | null>(null) // /api/input for the folder being edited
  const [inputBusy, setInputBusy] = useState(false)
  // Loaded once the server answers (it may be started after the page opens).
  const online = !!st && !runner.connectionError
  const inputLoaded = useRef(false)
  useEffect(() => {
    if (!online || inputLoaded.current) return
    inputLoaded.current = true
    getInput().then((info) => {
      setInputInfo(info)
      const io = { inputFolder: info.folder, inputFile: info.file || '' }
      setSettings((s) => ({ ...s, ...io })); setSaved((s) => ({ ...s, ...io }))
    }, () => { inputLoaded.current = false })
  }, [online])
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved)
  const inputDirty = settings.inputFolder.trim() !== saved.inputFolder || settings.inputFile !== saved.inputFile
  /** Changes the Setup form; fn edits a copy. Options that need another option are turned off with it. */
  const update = useCallback((fn: (s: Settings) => void) => setSettings((s) => {
    const n = structuredClone(s); fn(n)
    if (!n.split) { n.singleMessage = false; n.rangeStats = false }
    if (!n.cursorStats) n.rangeStats = false
    if (!n.types.message) n.singleMessage = false
    return n
  }), [])
  const checkFolder = useCallback(async (folder: string = settings.inputFolder, file: string = settings.inputFile): Promise<InputInfo | null> => {
    setInputBusy(true)
    try { const info = await getInput({ folder: folder.trim(), file }); setInputInfo(info); return info }
    catch (error) { setInputInfo({ folder, file, files: [], total: 0, selected: null, error: (error as Error).message }); return null }
    finally { setInputBusy(false) }
  }, [settings.inputFolder, settings.inputFile])

  /** Saves the input on the server (when it changed) and the preview settings here. Returns an error text or ''. */
  const saveSetup = useCallback(async (): Promise<string> => {
    if (inputDirty) {
      try {
        const checked = await getInput({ folder: settings.inputFolder.trim(), file: settings.inputFile })
        setInputInfo(checked)
        if (checked.error) return checked.error
        const info = await setInput({ folder: settings.inputFolder.trim(), file: settings.inputFile })
        setInputInfo(info)
        runner.refresh()
      } catch (error) { return (error as Error).message }
    }
    const next = { ...settings, inputFolder: settings.inputFolder.trim() }
    local.saveSettings(previewOf(next))
    setSettings(next); setSaved(next)
    return ''
  }, [inputDirty, settings, runner])
  /** A setting changed outside Setup (show browser, pausing the schedule): applies at once, without Save setup. */
  /** Pause or resume the daily run: changes only "enabled", in both the saved and the edited settings. */
  const setScheduleEnabled = useCallback((on: boolean) => {
    setSettings((s) => ({ ...s, schedule: { ...s.schedule, enabled: on } }))
    setSaved((s) => {
      const next = { ...s, schedule: { ...s.schedule, enabled: on } }
      local.saveSettings(previewOf(next))
      return next
    })
  }, [])
  const setRunOption = useCallback(<K extends keyof PreviewSettings>(key: K, value: PreviewSettings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }))
    setSaved((s) => {
      const next = { ...s, [key]: value }
      local.saveSettings(previewOf(next))
      return next
    })
  }, [])
  const discard = useCallback(() => { setSettings(saved); checkFolder(saved.inputFolder, saved.inputFile) }, [saved, checkFolder])

  // --- Navigation: one address per tab, so reload and Back keep the place.
  const [tab, setTab] = useState<Tab>(tabFromHash)
  useEffect(() => {
    const on = () => setTab(tabFromHash())
    addEventListener('hashchange', on); return () => removeEventListener('hashchange', on)
  }, [])
  const selectTab = useCallback((t: Tab) => { if (location.hash !== `#/${t}`) location.hash = `/${t}`; setTab(t) }, [])
  /** Opens a Setup section and puts the cursor in its first field. */
  const goto = useCallback((id: string) => {
    selectTab('setup')
    setTimeout(() => {
      const el = document.getElementById(`sec-${id}`)
      if (!el) return
      el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
      el.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled)')?.focus({ preventScroll: true })
    }, 60)
  }, [selectTab])

  // --- Toast
  const [toastMsg, setToastMsg] = useState('')
  const [toastShow, setToastShow] = useState(false)
  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toast = useCallback((m: string) => { setToastMsg(m); setToastShow(true); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToastShow(false), 2600) }, [])

  // --- Runs this page has seen (the server keeps only the current one).
  const [history, setHistory] = useState<HistoryEntry[]>(local.loadHistory)
  const [notify, setNotifyState] = useState(() => local.loadFlag('rr-notify'))
  const setNotify = (on: boolean) => { setNotifyState(on); local.saveFlag('rr-notify', on) }
  const wasRunning = useRef<boolean | null>(null)
  // Called with every status the server sends: records finished runs and tells the person when a run ends.
  const onStatus = useCallback((s: Status) => {
    if (s.outcome && !s.running) setHistory(local.recordRun(s))
    if (wasRunning.current && !s.running && hasRun(s)) {
      const body = s.outcome === 'Completed' ? `${s.reportsDone} PDFs saved for ${showDate(s.end.slice(0, 10))}`
        : s.outcome === 'Stopped' ? `Stopped after ${s.reportsDone} reports` : 'The run failed. Open Report Runner for details.'
      let shown = false
      try { if (notify && 'Notification' in window && Notification.permission === 'granted') { new Notification(`Report Runner: ${s.outcome}`, { body }); shown = true } } catch { shown = false }
      if (notify && !shown) toast(`${s.outcome}: ${body}`)
    }
    wasRunning.current = s.running
  }, [notify, toast])
  useEffect(() => { statusHandler.current = onStatus }, [onStatus])

  // --- Other page state
  const [user, setUser] = useState<string | null>(local.loadUser)
  const [logo, setLogo] = useState<string | null>(local.loadLogo)
  const [schedPaused, setSchedPaused] = useState(false)
  const [ui, setUi] = useState<UiState>({ reqOpen: false, sumOpen: false, logFilter: 'all' })
  const setUiKey = <K extends keyof UiState>(k: K, v: UiState[K] | ((old: UiState[K]) => UiState[K])) =>
    setUi((u) => ({ ...u, [k]: typeof v === 'function' ? (v as (old: UiState[K]) => UiState[K])(u[k]) : v }))
  const [view, setView] = useState<HistoryEntry | null>(null) // history entry shown on the Reports tab (null = current run)

  // --- The clock: the day checks change at 23:58 IST even when nothing else does.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])

  // --- Derived
  const conn = !runner.connectionError
  const derived = useMemo(() => {
    const per = st?.reportsPerDay || perDay(saved)
    const day = reportDay(date)
    const reqs = requirements({ st, conn, date, day, now })
    const fails = reqs.filter((r) => r.level === 'fail')
    const runs = history.filter((h) => h.outcome === 'Completed' && h.note !== 'resumed' && h.pdfs[0] > 0)
    const pdfs = runs.reduce((a, h) => a + h.pdfs[0], 0)
    const secPerPdf = pdfs ? runs.reduce((a, h) => a + h.mins * 60, 0) / pdfs : 10
    return {
      per, day, reqs, fails, estMins: Math.max(1, Math.round(per * secPerPdf / 60)),
      locked: !conn || !!st?.running || st?.lock === 'active',
      channelsTotal: st?.channels || CHANNELS.length,
      previewPerDay: perDay(settings), previewTypes: selectedTypes(settings),
      dayText: day ? `${showStamp(day.start)} → ${showStamp(day.end)} IST` : '',
      ended: day ? dayEnded(date, now) : false,
    }
  }, [st, conn, date, history, saved, settings, now])

  return {
    st, runner, conn, date, setDate, settings, saved, update, setSettings, dirty, inputDirty, input, setInputInfo, inputBusy,
    checkFolder, saveSetup, discard, setRunOption, tab, selectTab, goto, toastMsg, toastShow, toast, history, notify, setNotify,
    user, setUser, logo, setLogo, schedPaused, setSchedPaused, ui, setUiKey, view, setView, now, setScheduleEnabled, ...derived,
  }
}

export type AppState = ReturnType<typeof useAppValue>
const AppContext = createContext<AppState | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export function useApp(): AppState {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp() must be used inside <AppProvider>')
  return app
}

export function AppProvider({ children }: { children: ReactNode }) {
  return <AppContext.Provider value={useAppValue()}>{children}</AppContext.Provider>
}
