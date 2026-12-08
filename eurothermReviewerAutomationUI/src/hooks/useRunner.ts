import { useCallback, useEffect, useRef, useState } from 'react'
import type { Status } from '../types.ts'
import * as runner from '../services/runner.ts'
import { CONNECTION_ERROR, shouldPoll } from '../lib/status.ts'

const POLL_MS = 3000
/** While nothing runs: notices a run started elsewhere, a server that stopped, and input changes. */
const IDLE_POLL_MS = 30000

/**
 * Status of the Report Runner server and its actions.
 * onResume(status) is called once, on the first answer, when a run is already in progress,
 * so the page can show that run's dates. onStatus(status) is called with every answer, from the poll and
 * from the actions.
 */
export function useRunner(onResume?: (s: Status) => void, onStatus?: (s: Status) => void) {
  const [status, setStatus] = useState<Status | null>(null)
  const [connectionError, setConnectionError] = useState('')
  const [actionError, setActionError] = useState('')
  const [pending, setPending] = useState(false)
  const resume = useRef(onResume)
  const statusSeen = useRef(onStatus)
  const seen = useRef(false)
  // Answers can arrive out of order (a slow poll after a Stop): only the newest request's answer is applied.
  const sent = useRef(0), applied = useRef(0), polling = useRef(false)

  useEffect(() => { resume.current = onResume; statusSeen.current = onStatus })

  /** Applies a status if no newer request has been answered already. */
  const apply = useCallback((s: Status, n: number) => {
    if (n < applied.current) return
    applied.current = n
    setStatus(s)
    statusSeen.current?.(s)
  }, [])

  const refresh = useCallback(() => {
    if (polling.current) return // the previous poll is still waiting for its answer
    polling.current = true
    const n = ++sent.current
    runner.getStatus().then((s) => {
      apply(s, n)
      setConnectionError('')
      if (!seen.current) {
        seen.current = true
        if (s.running) resume.current?.(s)
      }
    }, (error: unknown) => {
      // Unreachable, or reachable but failing: either way the status cannot be trusted. The message says which.
      if (n >= applied.current) setConnectionError(error instanceof runner.ServerError ? error.message : CONNECTION_ERROR)
    }).finally(() => { polling.current = false })
  }, [apply])

  // First load; the answer arrives in the promise callback above.
  useEffect(() => { refresh() }, [refresh])

  // Follow an active run and keep retrying while the server cannot be reached; otherwise check now and then.
  const following = shouldPoll(status) || !!connectionError
  useEffect(() => {
    const timer = setInterval(refresh, following ? POLL_MS : IDLE_POLL_MS)
    return () => clearInterval(timer)
  }, [following, refresh])

  // Coming back to the tab: show the current state at once.
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [refresh])

  async function act(call: () => Promise<Status>): Promise<boolean> {
    setActionError('')
    setPending(true)
    const n = ++sent.current
    try {
      apply(await call(), n)
      return true
    } catch (error) {
      setActionError((error as Error).message)
      return false
    } finally {
      setPending(false)
    }
  }

  return {
    status, connectionError, actionError, setActionError, pending, refresh,
    run: (body: { date: string; showBrowser: boolean }) => act(() => runner.startRun(body)),
    stop: () => act(runner.stopRun),
    clearLock: () => act(runner.clearLock),
    openFolder: () => act(runner.openFolder),
  }
}
