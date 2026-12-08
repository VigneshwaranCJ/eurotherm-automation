// Shapes of the Report Runner server's answers (ReportRunner/server.py) and of what this browser keeps.

export type Outcome = 'Running' | 'Stopping' | 'Completed' | 'Stopped' | 'Failed'
export type LockState = 'none' | 'active' | 'stale'

/** Reviewer's data range for the record, as seen by the latest run that checked it (IST stamps). */
export interface DataRange {
  record: string
  start: string
  end: string
  checked?: string | null
}

/** GET /api/status. The run fields are present once this server has started a run. */
export interface Status {
  running: boolean
  lock: LockState
  inputFolder: string | null
  inputFile: string | null
  inputProblem: string | null
  totalReports: number
  reportsPerDay: number
  channels: number
  offset: string
  dayCut: string
  dataRange: DataRange | null
  ownRunActive?: boolean
  outcome?: Outcome
  // The fields below come only once the server has a run (current or last); before that they are absent.
  /** 'YYYY-MM-DDTHH:MM' (IST) */
  start?: string
  end?: string
  /** 'DD/MM/YYYY HH:MM:SS' */
  startedAt?: string
  showBrowser?: boolean
  elapsedSeconds?: number
  reportsDone?: number
  messagesSkipped?: boolean
  folder?: string | null
  currentProfile?: string | null
  currentChannel?: string | null
  error?: string | null
  activity?: string[]
  logFile?: string | null
}

/** A status once the server has a run (current or last): the server sends all the run fields together. */
export type RunStatus = Status & Required<Pick<Status, 'outcome' | 'start' | 'end' | 'startedAt' | 'elapsedSeconds' | 'reportsDone' | 'messagesSkipped'>>
  & { folder: string | null; error: string | null }

export interface InputFile {
  name: string
  /** Relative to the input folder. */
  path: string
  size: number
  modified: string
  inReviewer: boolean
}

/** GET/POST /api/input */
export interface InputInfo {
  folder: string
  file: string
  files: InputFile[]
  total: number
  inReviewer?: number
  selected: string | null
  error: string | null
  workspace?: string
}

export type TypeKey = 'graph' | 'pen' | 'message'

export interface EmailSettings {
  on: boolean
  to: string
  when: 'always' | 'problems'
  attach: boolean
}

export interface Schedule {
  enabled: boolean
  time: string
  /** Monday first. */
  days: boolean[]
  retry: '0' | '15' | '30' | '60'
  catchUp: boolean
  notify: boolean
  email: EmailSettings
}

/** The preview settings kept in this browser. */
export interface PreviewSettings {
  reviewerUrl: string
  recordId: string
  outputFolder: string
  channels: string[]
  combineRooms: boolean
  types: Record<TypeKey, boolean>
  split: boolean
  singleMessage: boolean
  cursorStats: boolean
  rangeStats: boolean
  screenshots: boolean
  showBrowser: boolean
  schedule: Schedule
}

/** The Setup form: the preview settings plus the input folder and file saved on the server. */
export interface Settings extends PreviewSettings {
  inputFolder: string
  inputFile: string
}

/** A finished run this browser has seen. */
export interface HistoryEntry {
  /** The run's startedAt, unique per run. */
  id: string
  date: string
  start: string
  end: string
  outcome: Outcome
  note: string
  started: string
  mins: number
  /** [done, total] */
  pdfs: [number, number]
  folder: string | null
  error: string | null
  stats: { differ: number; channels: number } | null
}

export type ReqLevel = 'ok' | 'warn' | 'fail' | 'na'
export interface Requirement {
  id: string
  label: string
  level: ReqLevel
  detail: string
}

export interface ReportDay {
  start: string
  end: string
}

export interface DateFilterValue {
  from: string
  to: string
}
