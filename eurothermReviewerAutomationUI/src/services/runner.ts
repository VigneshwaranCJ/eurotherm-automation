// Requests to the Report Runner server (D:\Ceiyone\ReportRunner\server.py).
// In development Vite forwards /api to it; see vite.config.js.

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }
  const response = await fetch(path, options)
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`)
  if (data === null) throw new Error('The Report Runner server did not return JSON.')
  return data
}

export const getStatus = () => api('/api/status')
export const startRun = ({ date, showBrowser }) => api('/api/run', { date, showBrowser })
export const stopRun = () => api('/api/stop', {})
export const clearLock = () => api('/api/clear-lock', {})
export const openFolder = () => api('/api/open-folder', {})
/** The input folder: the saved one, or ({ folder, file }) checked without saving. */
export const getInput = (query) => api('/api/input' + (query ? '?' + new URLSearchParams(query) : ''))
export const setInput = ({ folder, file }) => api('/api/input', { folder, file })
