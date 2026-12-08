// Requests to the Report Runner server (D:\Ceiyone\ReportRunner\server.py).
// In development Vite forwards /api to it; see vite.config.ts.
import type { InputInfo, Status } from '../types.ts'

/** The server answered, but with an error of its own (its message is the reason). */
export class ServerError extends Error {}

/** A request that gets no answer in this time fails, so a hung server does not stall the page. */
const TIMEOUT_MS = 15000

async function api<T>(path: string, body?: object): Promise<T> {
  const options: RequestInit = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }
  const response = await fetch(path, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw data?.error ? new ServerError(data.error) : new Error(`Request failed (${response.status})`)
  if (data === null) throw new Error('The Report Runner server did not return JSON.')
  return data as T
}

export const getStatus = () => api<Status>('/api/status')
export const startRun = ({ date, showBrowser }: { date: string; showBrowser: boolean }) => api<Status>('/api/run', { date, showBrowser })
export const stopRun = () => api<Status>('/api/stop', {})
export const clearLock = () => api<Status>('/api/clear-lock', {})
export const openFolder = () => api<Status>('/api/open-folder', {})
/** The input folder: the saved one, or ({ folder, file }) checked without saving. */
export const getInput = (query?: { folder: string; file: string }) => api<InputInfo>('/api/input' + (query ? '?' + new URLSearchParams(query) : ''))
export const setInput = ({ folder, file }: { folder: string; file: string }) => api<InputInfo>('/api/input', { folder, file })
