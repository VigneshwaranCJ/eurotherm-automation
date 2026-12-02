import { useEffect, useState } from 'react'
import { getInput, setInput } from '../services/runner'

const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** The folder the automation reads its .uhh input from, saved in the workflow file on the server. */
export default function InputCard({ disabled, onSaved }) {
  const [saved, setSaved] = useState(null) // What the server has now.
  const [folder, setFolder] = useState('')
  const [file, setFile] = useState('')
  const [preview, setPreview] = useState(null) // The folder being edited, checked by the server.
  const [message, setMessage] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getInput().then((info) => {
      setSaved(info); setFolder(info.folder); setFile(info.file || '')
      if (info.error) setMessage(`The saved input has a problem: ${info.error}`)
    },
      (error) => setMessage(error.message))
  }, [])

  const shown = preview || saved
  const changed = saved && (folder.trim() !== saved.folder || file !== (saved.file || ''))
  // Identical copies need no choice; offer the list when the folder holds different files.
  const several = shown && shown.total > 1 && (!!file || /Choose (the file|a file)/.test(shown.error || ''))

  async function check() {
    setBusy(true)
    setMessage('')
    setNote('')
    try {
      // GET lists without saving; the server checks the path the same way as when saving.
      const info = await getInput({ folder: folder.trim(), file })
      setPreview(info)
      if (info.error) setMessage(info.error)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setMessage('')
    setNote('')
    try {
      // Check first, so a folder with several files shows its list to choose from.
      const checked = await getInput({ folder: folder.trim(), file })
      if (checked.error) { setPreview(checked); setMessage(checked.error); return }
      const info = await setInput({ folder: folder.trim(), file })
      setSaved(info)
      setPreview(null)
      setFolder(info.folder)
      setNote('Saved. The next run uses this input.')
      onSaved?.()
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card" aria-labelledby="inputTitle">
      <h2 id="inputTitle">Input UHH file</h2>
      <label htmlFor="inputFolder" className="field">Input folder
        <input id="inputFolder" type="text" spellCheck="false" value={folder} disabled={disabled || busy}
          onChange={(e) => { setFolder(e.target.value); setFile(''); setPreview(null); setMessage('') }} />
      </label>
      <p className="hint">{`Must be inside ${saved?.workspace || 'D:\\Ceiyone'}. Subfolders are searched too. The file must already be in Reviewer: this page does not import files.`}</p>
      {shown && shown.total > 0 && (
        <p className="hint plain">{`${shown.total} .uhh file${shown.total === 1 ? '' : 's'} found, ${shown.inReviewer ?? 0} in Reviewer.`}</p>
      )}
      {several && (
        <label htmlFor="inputFile" className="field">File to use
          <select id="inputFile" value={file} disabled={disabled || busy}
            onChange={(e) => { setFile(e.target.value); setPreview(null); setMessage('') }}>
            <option value="">Choose a file…</option>
            {/* Only files Reviewer already has can be used: list them first and grey out the rest. */}
            {[...shown.files].sort((a, b) => Number(b.inReviewer) - Number(a.inReviewer)).map((f) => (
              <option key={f.path} value={f.name} disabled={!f.inReviewer}>
                {`${f.path} · ${size(f.size)} · ${f.modified} · ${f.inReviewer ? 'in Reviewer' : 'not in Reviewer (cannot be used)'}`}
              </option>
            ))}
          </select>
        </label>
      )}
      {shown && !shown.error && shown.selected && (
        <p className="summary">{`${changed ? 'Will use' : 'Uses'}: ${shown.selected}`}</p>
      )}
      {shown && shown.total > shown.files.length && (
        <p className="hint plain">{`Showing the newest ${shown.files.length} of ${shown.total} files.`}</p>
      )}
      <div className="actions">
        <button type="button" className="secondary" onClick={check} disabled={disabled || busy || !folder.trim()}>Check folder</button>
        <button type="button" className="primary" onClick={save} disabled={disabled || busy || !changed}>Save</button>
      </div>
      {disabled && <p className="hint plain">The input cannot change while a run is in progress.</p>}
      {note && <p className="note" role="status">{note}</p>}
      <p className="message" role="alert">{message}</p>
    </section>
  )
}
