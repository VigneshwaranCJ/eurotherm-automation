import { useCallback, useEffect, useRef, useState } from 'react'
import * as runner from '../services/runner'
import { CONNECTION_ERROR, shouldPoll } from '../lib/status'

const POLL_MS = 3000

/**
 * Status of the Report Runner server and its actions.
 * onResume(status) is called once, on the first answer, when a run is already in progress,
 * so the page can show that run's dates.
 */
export function useRunner(onResume) {
  const [status, setStatus] = useState(null)
  const [connectionError, setConnectionError] = useState('')
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState(false)
  const resume = useRef(onResume)
  const seen = useRef(false)

  useEffect(() => { resume.current = onResume })

  const refresh = useCallback(() => runner.getStatus().then((s) => {
    setStatus(s)
    setConnectionError('')
    if (!seen.current) {
      seen.current = true
      if (s.running) resume.current?.(s)
    }
  }, () => setConnectionError(CONNECTION_ERROR)), [])

  // First load; the answer arrives in the promise callback above.
  useEffect(() => { refresh() }, [refresh])

  // Follow an active run; keep retrying while the server cannot be reached.
  const following = shouldPoll(status) || !!connectionError
  useEffect(() => {
    if (!following) return undefined
    const timer = setInterval(refresh, POLL_MS)
    return () => clearInterval(timer)
  }, [following, refresh])

  async function act(call) {
    setActionError('')
    setPending(true)
    try {
      setStatus(await call())
      return true
    } catch (error) {
      setActionError(error.message)
      return false
    } finally {
      setPending(false)
    }
  }

  return {
    status, connectionError, actionError, setActionError, pending, refresh,
    run: (body) => act(() => runner.startRun(body)),
    stop: () => act(runner.stopRun),
    clearLock: () => act(runner.clearLock),
    openFolder: () => act(runner.openFolder),
  }
}
