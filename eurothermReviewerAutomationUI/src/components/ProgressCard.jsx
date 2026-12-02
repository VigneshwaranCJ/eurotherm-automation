import { useEffect, useRef } from 'react'
import { BADGE, nowLine, progress } from '../lib/status'

export default function ProgressCard({ status, pending, onOpenFolder }) {
  const list = useRef(null)
  const activity = status.activity || []

  // Keep the newest activity line in view.
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [activity.length, activity[activity.length - 1]]) // eslint-disable-line react-hooks/exhaustive-deps

  const { pct, counts } = progress(status)
  return (
    <section className="card" aria-labelledby="progressTitle">
      <div className="row">
        <h2 id="progressTitle">Progress</h2>
        <span className={`badge ${BADGE[status.outcome] || ''}`}>{status.outcome}</span>
      </div>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Reports finished">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="counts">{counts}</p>
      <p className="now">{nowLine(status)}</p>
      <ul className="activity" ref={list}>
        {activity.map((line, i) => <li key={`${i}-${line}`} className={line.includes('FAILED') ? 'bad' : undefined}>{line}</li>)}
      </ul>
      {status.folder && (
        <>
          <div className="actions">
            <button type="button" className="secondary" onClick={onOpenFolder} disabled={pending}>Open output folder</button>
          </div>
          <p className="path">{status.folder}</p>
        </>
      )}
    </section>
  )
}
