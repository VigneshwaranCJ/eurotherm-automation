// Setup tab. The input folder and file are saved on the Report Runner server; the other sections are
// previews kept in this browser (marked "Preview") until the server supports them.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Schedule, Settings, TypeKey } from '../types'
import { Icon } from '../lib/icons'
import { useApp } from '../state/app'
import { CompanyLogo } from '../components/Shell'
import { CHANNELS, GROUPS, RECORD, WORKSPACE, units, type Channel, type Group } from '../lib/channels'
import { showDate, showStamp, reportDay } from '../lib/time'
import { daysText, EMAIL_RE, emailList, emailOk, nextRun, schedOk, WD } from '../lib/schedule'
import * as local from '../services/local'

const Tag = () => <span className="tag">Preview</span>
const validUrl = (u: string) => /^https?:\/\/[^\s/]+/i.test((u || '').trim())
const inside = (p: string) => (p || '').trim().toLowerCase().startsWith(WORKSPACE.toLowerCase())
const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp']

function LockedNote() {
  const { conn, st, locked } = useApp()
  if (!locked) return null
  return <div className="locked-note"><Icon name="lock" /><span>{!conn ? 'Settings are unavailable while the server is not reachable.' : st?.running ? 'Settings cannot change while a run is in progress.' : 'Settings cannot change while another run is active.'}</span></div>
}

/** The on/off settings a Check can be bound to. */
type CheckPath = 'combineRooms' | 'split' | 'singleMessage' | 'cursorStats' | 'rangeStats' | 'screenshots' | `types.${TypeKey}`
  | `schedule.${'enabled' | 'catchUp' | 'notify'}` | `schedule.email.${'on' | 'attach'}`
type Obj = Record<string, unknown>
const getPath = (o: Settings, keys: string[]): unknown => keys.reduce<unknown>((a, k) => (a as Obj | undefined)?.[k], o)
function setPath(o: Settings, keys: string[], value: boolean) {
  const parent = getPath(o, keys.slice(0, -1)) as Obj
  parent[keys[keys.length - 1]] = value
}

interface CheckProps { path: CheckPath; title: string; desc?: ReactNode; disabled?: boolean; id?: string; rowClass?: string }

/** A checkbox bound to a settings path such as "types.graph". */
function Check({ path, title, desc, disabled, id, rowClass }: CheckProps) {
  const { settings, update, locked } = useApp()
  const keys = path.split('.'), value = getPath(settings, keys)
  return (
    <label className={`check${rowClass ? ' ' + rowClass : ''}`} id={id}>
      <input type="checkbox" checked={!!value} disabled={locked || disabled} onChange={(e) => update((s) => setPath(s, keys, e.target.checked))} />
      <span><span className="t">{title}</span>{desc && <span className="d">{desc}</span>}</span>
    </label>
  )
}

function FileList() {
  const { input, settings, update, locked, inputBusy, checkFolder } = useApp()
  if (inputBusy && !input) return <p className="hint"><Icon name="spinner" className="spin" /> Checking the folder…</p>
  if (!input) return <p className="hint"><Icon name="info" /> Not checked yet. Press Check folder.</p>
  if (!input.total) return null
  const choose = (name: string) => { update((s) => { s.inputFile = name }); checkFolder(settings.inputFolder, name) }
  const files = [...input.files].sort((a, b) => Number(b.inReviewer) - Number(a.inReviewer))
  return (
    <>
      <p className="hint">{input.total} .uhh file{input.total === 1 ? '' : 's'} found, {input.inReviewer} in Reviewer. Choose the file to use; only a file already in Reviewer can be used.{input.files.length < input.total ? ` The newest ${input.files.length} are listed.` : ''}</p>
      <div className="table-wrap scroll-y"><table><caption className="sr-only">Input files</caption>
        <thead><tr><th><span className="sr-only">Use</span></th><th>File</th><th>Subfolder</th><th className="r">Size</th><th>Modified</th><th>Reviewer</th></tr></thead>
        <tbody>
          <tr className={!settings.inputFile ? 'sel' : ''}>
            <td><input type="radio" name="uhh" id="uhh-auto" checked={!settings.inputFile} disabled={locked} onChange={() => choose('')} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /></td>
            <td colSpan={5}><label htmlFor="uhh-auto">Automatic: the only .uhh file in the folder</label></td>
          </tr>
          {files.map((x, k) => {
            const sel = settings.inputFile === x.name, sub = x.path.includes('\\') ? x.path.slice(0, x.path.lastIndexOf('\\')) : '—'
            return (
              <tr key={x.path} className={`${x.inReviewer ? '' : 'disabled'} ${sel ? 'sel' : ''}`}>
                <td><input type="radio" name="uhh" id={`uhh-${k}`} checked={sel} disabled={locked || (!x.inReviewer && !sel)} aria-label={`Use ${x.name}`} onChange={() => choose(x.name)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /></td>
                <td className="mono"><label htmlFor={`uhh-${k}`}>{x.name}</label></td><td className="mono nowrap">{sub}</td>
                <td className="r nowrap num">{size(x.size)}</td><td className="nowrap num">{x.modified}</td>
                <td>{x.inReviewer ? <span className="badge b-ok"><Icon name="check" />In Reviewer</span> : <span className="badge b-bad"><Icon name="x" />Not in Reviewer</span>}</td>
              </tr>
            )
          })}
        </tbody></table></div>
      {input.selected && !input.error && <div className="file-sel"><p className="summary" style={{ marginTop: 0 }}><Icon name="check" className="c-ok" /><span>Uses:</span></p><span className="path" style={{ margin: 0 }}>{input.selected}</span></div>}
    </>
  )
}

function IoSection() {
  const { settings, update, locked, input, setInputInfo, inputBusy, checkFolder, inputDirty, toast } = useApp()
  const [urlNote, setUrlNote] = useState('')
  const urlOk = validUrl(settings.reviewerUrl), outOk = inside(settings.outputFolder)
  const okIn = input && !input.error
  return (
    <section className="card setup" id="sec-io" aria-labelledby="ioTitle">
      <div className="card-head"><h2 id="ioTitle"><span className="step">1</span> Reviewer &amp; files</h2>
        <span className={`pill badge ${okIn ? 'b-ok' : 'b-bad'}`}>{okIn ? <><Icon name="check" />Input ready</> : <><Icon name="alert" />Needs attention</>}</span></div>
      <LockedNote />
      <label className="field" htmlFor="inputFolder">Input folder (.uhh files)
        <span className="inrow">
          <input type="text" id="inputFolder" className="mono" spellCheck="false" autoComplete="off" value={settings.inputFolder} disabled={locked}
            onChange={(e) => { update((s) => { s.inputFolder = e.target.value; s.inputFile = '' }); setInputInfo(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); checkFolder(settings.inputFolder, '') } }} />
          <button type="button" className="btn secondary" disabled={locked || !settings.inputFolder.trim() || inputBusy} onClick={() => checkFolder()}>{inputBusy ? 'Checking…' : 'Check folder'}</button>
        </span>
      </label>
      <p className="hint">Must be inside {input?.workspace || WORKSPACE}. Subfolders are searched too. Files must already be in Reviewer: this page does not import files.{inputDirty ? ' Saved on the Report Runner server when you press Save setup.' : ''}</p>
      <FileList />
      <p className="message" role="alert">{input?.error || ''}</p>

      <label className="field" htmlFor="reviewerUrl" style={{ marginTop: 16 }}><span>Eurotherm Reviewer URL <Tag /></span>
        <span className="url-row">
          <input type="url" id="reviewerUrl" className="mono" spellCheck="false" autoComplete="off" placeholder="https://localhost" value={settings.reviewerUrl} disabled={locked}
            aria-invalid={!urlOk} onChange={(e) => { setUrlNote(''); update((s) => { s.reviewerUrl = e.target.value }) }} />
          <button type="button" className="btn secondary" disabled={locked || !urlOk} onClick={() => { setUrlNote('The Report Runner server opens Reviewer itself; it checks the address when a run starts.'); toast('Checked when the run starts') }}>Test connection</button>
        </span>
      </label>
      <p className="hint">The address Reviewer opens on in Chrome. The server uses its own setting today.</p>
      <p className="message" role="alert">{urlOk ? '' : 'Enter a full address starting with https:// or http://, e.g. https://localhost'}</p>
      <p className="note" role="status">{urlOk ? urlNote : ''}</p>
      <label className="field" htmlFor="recordId"><span>Record (Custom record in Reviewer) <Tag /></span>
        <select id="recordId" value={settings.recordId} disabled={locked} onChange={(e) => update((s) => { s.recordId = e.target.value })}>
          <option value={RECORD}>{RECORD} · SLS-GL-EUT-01 · 35 channels</option>
        </select>
      </label>
      <label className="field" htmlFor="outputFolder" style={{ marginTop: 16 }}><span>Output folder (PDFs and statistics) <Tag /></span>
        <input type="text" id="outputFolder" className="mono" spellCheck="false" autoComplete="off" value={settings.outputFolder} disabled={locked} aria-invalid={!outOk}
          onChange={(e) => update((s) => { s.outputFolder = e.target.value })} />
      </label>
      <p className="hint">Reports go to <span className="mono">{settings.outputFolder}\{RECORD}\&lt;run id&gt;\</span> in channel, pen, message and statistics folders. The server uses its own folder today; the result card shows where.</p>
      <p className="message" role="alert">{outOk ? '' : `The output folder must be inside ${WORKSPACE}.`}</p>
    </section>
  )
}

function ChannelsSection() {
  const { settings, update, locked, previewPerDay, previewTypes, st } = useApp()
  const [q, setQ] = useState('')
  const sel = new Set(settings.channels), ql = q.trim().toLowerCase()
  const match = (c: Channel) => !ql || c.name.toLowerCase().includes(ql)
  const setMany = (names: string[], on: boolean) => update((s) => { const set = new Set(s.channels); names.forEach((n) => (on ? set.add(n) : set.delete(n))); s.channels = CHANNELS.map((c) => c.name).filter((n) => set.has(n)) })
  const quick = (k: string) => update((s) => { s.channels = k === 'none' ? [] : CHANNELS.filter((c) => k === 'all' || c.group === k).map((c) => c.name) })
  const quickOn = (k: string) => (k === 'all' ? sel.size === CHANNELS.length : k === 'none' ? sel.size === 0 : CHANNELS.filter((c) => c.group === k).every((c) => sel.has(c.name)) && sel.size === CHANNELS.filter((c) => c.group === k).length)
  const box = (c: Channel) => (
    <label className="ch-item" key={c.name}><input type="checkbox" checked={sel.has(c.name)} disabled={locked} onChange={(e) => setMany([c.name], e.target.checked)} /><span>{c.name} <span className="u">{c.units}</span></span></label>
  )
  const u = units(settings).length, n = sel.size
  return (
    <section className="card setup" id="sec-ch" aria-labelledby="chTitle">
      <div className="card-head"><h2 id="chTitle"><span className="step">2</span> Channels <Tag /></h2><span className="pill">{n} of {CHANNELS.length} selected</span></div>
      <LockedNote />
      {st && <p className="hint" style={{ marginTop: 0 }}><Icon name="info" /> The server takes its channels from the workflow file ({st.channels} channels, {st.reportsPerDay} PDFs per day). This list is a preview kept in this browser.</p>}
      <div className="ch-tools">
        <label className="sr-only" htmlFor="chSearch">Search channels</label>
        <input type="search" id="chSearch" placeholder="Search channels, e.g. ULTF or AR" value={q} disabled={locked} onChange={(e) => setQ(e.target.value)} />
        <div className="seg" role="group" aria-label="Quick select">
          {[['all', 'All'], ['none', 'None'], ['ULTF', 'Freezers'], ['ROOM', 'Rooms'], ['OTHER', 'Others']].map(([k, l]) => (
            <button key={k} type="button" disabled={locked} aria-pressed={quickOn(k)} onClick={() => quick(k)}>{l}</button>
          ))}
        </div>
      </div>
      <Check path="combineRooms" disabled={!settings.split} title="Combine each room's HUM + TEMP into one report" desc="Both channels on the same chart and statistics table, e.g. 07_AR.pdf. Needs both channels of the room selected." />
      <div>
        {(['ULTF', 'ROOM', 'OTHER'] as Group[]).map((g) => {
          const all = CHANNELS.filter((c) => c.group === g), shown = all.filter(match)
          if (!shown.length) return null
          const k = all.filter((c) => sel.has(c.name)).length
          const body = g === 'ROOM'
            ? <div className="rooms">{[...new Set(shown.map((c) => c.room))].map((r) => {
              const pair = all.filter((c) => c.room === r), on = pair.filter((c) => sel.has(c.name)).length
              const chip = settings.split && settings.combineRooms && on === 2 ? <span className="badge b-info">1 report: {r}</span>
                : on ? <span className="badge b-neutral">{settings.split ? `${on} report${on > 1 ? 's' : ''}` : 'in report'}</span> : null
              return <div className="room" key={r}><div className="room-head"><span>Room {r}</span>{chip}</div><div className="room-body">{pair.filter(match).map(box)}</div></div>
            })}</div>
            : <div className="ch-items">{shown.map(box)}</div>
          return (
            <div className="ch-group" key={g}>
              <div className="ch-group-head"><label><input type="checkbox" checked={k === all.length} ref={(el) => { if (el) el.indeterminate = k > 0 && k < all.length }} disabled={locked}
                aria-label={`Select all ${GROUPS[g]}`} onChange={(e) => setMany(all.map((c) => c.name), e.target.checked)} />{GROUPS[g]}</label><span className="pill num">{k} / {all.length}</span></div>
              {body}
            </div>
          )
        })}
        {!CHANNELS.some(match) && <p className="ch-empty">No channel matches &quot;{q}&quot;.</p>}
      </div>
      <p className={`ch-sum${n ? '' : ' bad'}`}>{!n ? 'Select at least one channel.'
        : settings.split ? `${n} channel${n === 1 ? '' : 's'} → ${u} report${u === 1 ? '' : 's'} per type × ${previewTypes.length} type${previewTypes.length === 1 ? '' : 's'} = ${previewPerDay} PDFs per day`
          : `${n} channels on one PDF per type → ${previewPerDay} PDFs per day`}</p>
    </section>
  )
}

function SettingsSection() {
  const { settings: s, dirty } = useApp()
  const smOk = s.split && s.types.message, rsOk = s.split && s.cursorStats
  return (
    <section className="card setup" id="sec-set" aria-labelledby="setTitle">
      <div className="card-head"><h2 id="setTitle"><span className="step">3</span> Report settings <Tag /></h2>
        <span className={`pill badge ${dirty ? 'b-warn' : 'b-neutral'}`}>{dirty ? <><Icon name="alert" />Unsaved changes</> : 'Saved'}</span></div>
      <LockedNote />
      <fieldset><legend>Report types</legend>
        <Check path="types.graph" title="Channel log" desc="Chart, with the cursor statistics on the next page" />
        <Check path="types.pen" title="Pen log" desc="Chart, values and messages" />
        <Check path="types.message" title="Message log" desc="Messages only. Skipped automatically on days without messages." />
      </fieldset>
      <fieldset><legend>Output</legend>
        <Check path="split" title="One PDF per channel" desc="Off: one PDF per report type with all selected channels on it." />
        <Check path="singleMessage" disabled={!smOk} rowClass={smOk ? '' : 'dis'} title="Download the Message log once and copy it for each channel"
          desc={smOk ? 'Message content is the same for every channel. Saves about 4 min per day. Turn on only after QA accepts copies.' : 'Needs "One PDF per channel" and the Message log.'} />
      </fieldset>
      <fieldset><legend>Statistics</legend>
        <Check path="cursorStats" title="Cursor statistics in the PDFs" desc="Range Start, Range End, Min, Max and Avg for each channel." />
        <Check path="rangeStats" disabled={!rsOk} rowClass={rsOk ? '' : 'dis'} title="Range statistics summary (Excel, CSV, PDF)"
          desc={rsOk ? "Calculated from Reviewer's raw samples and compared with Reviewer's own values." : 'Needs "One PDF per channel" and cursor statistics.'} />
      </fieldset>
      <fieldset><legend>Diagnostics</legend>
        <Check path="screenshots" title="Save chart and Preview screenshots for every report" desc="Slower. Screenshots of failures are always saved." />
      </fieldset>
      <dl className="facts">
        <dt>Report day</dt><dd>23:58 previous day → 23:58 chosen day</dd>
        <dt>Time zone</dt><dd>IST (+05:30), the instrument&apos;s time</dd>
        <dt>Imports into Reviewer</dt><dd>Blocked</dd>
        <dt>Retries</dt><dd>1 automatic retry if Reviewer is slow or the tab crashes</dd>
      </dl>
    </section>
  )
}

function ScheduleSection() {
  const { settings, update, locked, estMins, toast } = useApp()
  const [emailNote, setEmailNote] = useState('')
  const sc = settings.schedule, off = locked || !sc.enabled, em = sc.email
  const list = emailList(em.to), bad = list.filter((x) => !EMAIL_RE.test(x)), n = nextRun(sc)
  const early = sc.time && (sc.time >= '23:58' || sc.time < '00:30')
  const set = (fn: (sc: Schedule) => void) => update((s) => fn(s.schedule))
  return (
    <section className="card setup" id="sec-sched" aria-labelledby="schedTitle">
      <div className="card-head"><h2 id="schedTitle"><span className="step">4</span> Daily schedule <Tag /></h2>
        <span className={`pill badge ${!sc.enabled ? 'b-neutral' : schedOk(sc) ? 'b-ok' : 'b-bad'}`}>{!sc.enabled ? 'Off' : schedOk(sc) ? <><Icon name="check" />On · {sc.time}</> : <><Icon name="alert" />Needs attention</>}</span></div>
      <LockedNote />
      <Check path="schedule.enabled" title="Run automatically every day" desc="Set it up once. Report Runner then makes the previous report day's PDFs by itself at the time below, with this setup." />
      <div id="schedFields" className={sc.enabled ? '' : 'dis'}>
        <div className="grid2" style={{ marginTop: 'var(--sp-5)' }}>
          <label className="field" htmlFor="schedTime"><span>Start time <span className="opt">(IST)</span></span>
            <input type="time" id="schedTime" step="60" value={sc.time} disabled={off} aria-invalid={sc.enabled && !sc.time} onChange={(e) => set((x) => { x.time = e.target.value })} /></label>
          <label className="field" htmlFor="schedRetry">If a run fails
            <select id="schedRetry" value={sc.retry} disabled={off} onChange={(e) => set((x) => { x.retry = e.target.value as Schedule['retry'] })}>
              <option value="0">Don&apos;t retry</option><option value="15">Retry once after 15 min</option>
              <option value="30">Retry once after 30 min</option><option value="60">Retry once after 1 hour</option>
            </select></label>
        </div>
        <p className="hint">{!sc.time ? 'Enter a start time.' : early ? 'Tip: start at least 30 minutes after 23:58 so the last minutes of the day have reached Reviewer, for example 00:30.'
          : `Each run makes the report day that ended at 23:58 the evening before. A full day takes about ${estMins} min.`}</p>
        <fieldset style={{ marginTop: 'var(--sp-6)' }}><legend>Run on</legend>
          <div className="days">
            {WD.map((d, i) => <label className="day-tg" key={d}><input type="checkbox" checked={sc.days[i]} disabled={off} onChange={(e) => set((x) => { x.days[i] = e.target.checked })} /><span>{d}</span></label>)}
            <div className="seg" role="group" aria-label="Quick choice">
              <button type="button" disabled={off} aria-pressed={sc.days.every(Boolean)} onClick={() => set((x) => { x.days = WD.map(() => true) })}>Every day</button>
              <button type="button" disabled={off} aria-pressed={daysText(sc.days).startsWith('weekdays')} onClick={() => set((x) => { x.days = WD.map((_, i) => i < 5) })}>Weekdays</button>
            </div>
          </div>
          <p className="message" role="alert">{sc.enabled && !sc.days.some(Boolean) ? 'Choose at least one day.' : ''}</p>
        </fieldset>
        <fieldset><legend>Options</legend>
          <Check path="schedule.catchUp" disabled={!sc.enabled} title="Catch up missed days" desc="If the computer was off or a run failed, the next automatic run also makes the missing days of the last week." />
          <Check path="schedule.notify" disabled={!sc.enabled} title="Notify me after each automatic run" desc="A desktop notification with the outcome." />
        </fieldset>
        <fieldset><legend>Email notification</legend>
          <Check path="schedule.email.on" disabled={!sc.enabled} title="Email the result after each automatic run" desc="Outcome, number of PDFs, statistics check and the output folder path." />
          {em.on && <div className="email-fields">
            <label className="field" htmlFor="emailTo"><span>Send to <span className="opt">· separate addresses with commas</span></span>
              <input type="text" id="emailTo" inputMode="email" autoComplete="off" spellCheck="false" placeholder="qa.lead@example.com, it.support@example.com" value={em.to} disabled={off}
                aria-invalid={!list.length || bad.length > 0} onChange={(e) => set((x) => { x.email.to = e.target.value })} /></label>
            <p className="message" role="alert">{!list.length ? 'Enter at least one email address.' : bad.length ? `Check ${bad.length > 1 ? 'these addresses' : 'this address'}: ${bad.join(', ')}` : ''}</p>
            <div className="email-chips">{list.map((x) => <span key={x} className={`email-chip ${EMAIL_RE.test(x) ? '' : 'bad'}`}><Icon name={EMAIL_RE.test(x) ? 'check' : 'x'} />{x}</span>)}</div>
            <label className="field" htmlFor="emailWhen">Send an email
              <select id="emailWhen" value={em.when} disabled={off} onChange={(e) => set((x) => { x.email.when = e.target.value as Schedule['email']['when'] })}>
                <option value="always">After every automatic run</option>
                <option value="problems">Only when something needs attention (failed, stopped or statistics differ)</option>
              </select></label>
            <Check path="schedule.email.attach" disabled={!sc.enabled} title="Attach the statistics summary (PDF)" desc="The report PDFs are not attached; they stay in the output folder." />
            <div className="actions"><button type="button" className="btn secondary sm" disabled={off || !emailOk(em)} onClick={() => { setEmailNote('The Report Runner server cannot send email yet; nothing was sent.'); toast('Email needs a server update') }}>Send test email</button>
              <span className="hint" style={{ margin: 0 }}>Would be sent by the Report Runner server through your site&apos;s mail server.</span></div>
            <p className="note" role="status">{emailNote}</p>
          </div>}
        </fieldset>
        <div className={`sched-next${sc.enabled ? '' : ' off'}`}>
          {!sc.enabled ? <><Icon name="calendar" /><p>Automatic runs are off. Reports are made only when someone presses Run.</p></>
            : n ? <><Icon name="calendar" /><p><strong>Next automatic run: {n.wd} {showDate(n.date)} at {n.time} IST</strong><br />Makes the reports for {showDate(n.report)} ({showStamp(reportDay(n.report)!.start)} → {showStamp(reportDay(n.report)!.end)} IST) · runs {daysText(sc.days)}.</p></>
              : <><Icon name="alert" /><p>Choose a time and at least one day to see the next run.</p></>}
        </div>
      </div>
      <p className="hint" style={{ marginTop: 'var(--sp-5)' }}>Preview: the Report Runner server has no scheduler yet, so these settings are kept in this browser and nothing runs by itself.</p>
    </section>
  )
}

function BrandSection() {
  const { logo, setLogo, toast } = useApp()
  const [msg, setMsg] = useState(''), [note, setNote] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  function handle(file: File | undefined) {
    setMsg(''); setNote('')
    if (!file) return
    if (!LOGO_TYPES.includes(file.type)) { setMsg(`${file.name} is not a PNG, JPG, SVG or WebP image.`); return }
    if (file.size > 1048576) { setMsg(`${file.name} is ${size(file.size)}; the limit is 1 MB.`); return }
    const r = new FileReader()
    r.onload = () => {
      const url = String(r.result)
      if (!local.saveLogo(url)) { setMsg('The logo could not be saved in this browser. Try a smaller image.'); return }
      setLogo(url); setNote(`Logo updated from ${file.name}. Kept in this browser only.`); toast('Company logo updated')
    }
    r.onerror = () => setMsg('The file could not be read.')
    r.readAsDataURL(file)
  }
  return (
    <section className="card setup" id="sec-brand" aria-labelledby="brandTitle">
      <div className="card-head"><h2 id="brandTitle"><span className="step">5</span> Branding</h2><span className={`pill badge ${logo ? 'b-info' : 'b-neutral'}`}>{logo ? 'Custom logo' : 'Default logo'}</span></div>
      <div className="brand-up">
        <div className="logo-preview" aria-label="Current company logo"><BrandPreview /></div>
        <div className={`drop${drag ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files[0]) }}>
          <input ref={fileRef} type="file" accept={LOGO_TYPES.join(',')} className="sr-only" tabIndex={-1} aria-label="Company logo image" onChange={(e) => { handle(e.target.files?.[0]); e.target.value = '' }} />
          <div className="drop-ic"><Icon name="upload" /></div>
          <p><button type="button" className="btn secondary sm" onClick={() => fileRef.current?.click()}>Upload logo</button> <span className="muted">or drag an image here</span></p>
          <p className="hint">PNG, JPG, SVG or WebP, up to 1 MB. A wide logo of about 230 &times; 60 px looks best.</p>
        </div>
      </div>
      <p className="hint">Shown on the sign-in page and in the header of this browser. Applies straight away; it does not need Save setup.</p>
      <div className="actions"><button type="button" className="btn link" disabled={!logo} onClick={() => { local.clearLogo(); setLogo(null); setNote('Back to the default logo.'); toast('Default logo restored') }}>Use the default logo</button></div>
      <p className="message" role="alert">{msg}</p>
      <p className="note" role="status">{note}</p>
    </section>
  )
}
function BrandPreview() { return <CompanyLogo /> }

function SetupNav() {
  const { settings, input, previewPerDay, previewTypes, goto } = useApp()
  const item = (id: string, label: string, ok: boolean) => (
    <a key={id} href={`#sec-${id}`} onClick={(e) => { e.preventDefault(); goto(id) }}>{label}
      <span className={`s ${ok ? 'c-ok' : 'c-bad'}`}><Icon name={ok ? 'check' : 'x'} /><span className="sr-only">{ok ? 'ready' : 'needs attention'}</span></span></a>
  )
  return (
    <nav className="setup-nav" aria-label="Setup sections">
      {item('io', '1 · Reviewer & files', !!input && !input.error)}
      {item('ch', `2 · Channels (${settings.channels.length})`, settings.channels.length > 0)}
      {item('set', '3 · Report settings', previewTypes.length > 0)}
      {item('sched', '4 · Daily schedule', schedOk(settings.schedule))}
      {item('brand', '5 · Branding', true)}
      <p className="nav-foot">The input file is saved on the server. Sections marked Preview are kept in this browser ({previewPerDay} PDFs per day with them).</p>
    </nav>
  )
}

function SaveBar() {
  const { dirty, locked, saveSetup, discard, toast } = useApp()
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const show = dirty && !locked
  useEffect(() => { document.body.classList.toggle('has-savebar', show); return () => document.body.classList.remove('has-savebar') }, [show])
  if (!show) return null
  return (
    <div className="savebar">
      <div className="savebar-in">
        <span className="savebar-text"><Icon name="alert" />{err || <>Unsaved changes <span>· the input file is saved on the server, the rest in this browser</span></>}</span>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => { if (confirm('Discard your unsaved setup changes?')) { setErr(''); discard(); toast('Changes discarded') } }}>Discard</button>
        <button type="button" className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true); const e = await saveSetup(); setBusy(false); setErr(e)
          toast(e ? 'Setup not saved' : 'Setup saved')
        }}>{busy ? 'Saving…' : 'Save setup'}</button>
      </div>
    </div>
  )
}

export default function SetupPage() {
  return (
    <section id="panel-setup" className="panel active" role="tabpanel" aria-labelledby="tab-setup" tabIndex={0}>
      <div className="page-head"><div><h1>Setup</h1><p>Input file, Reviewer, channels and report options. Changes apply to the next run.</p></div></div>
      <div className="setup-layout">
        <SetupNav />
        <div className="setup-main"><IoSection /><ChannelsSection /><SettingsSection /><ScheduleSection /><BrandSection /></div>
      </div>
      <SaveBar />
    </section>
  )
}
