import { useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Button, Panel } from '../components/ui'
import { usePreferences, savePreferences } from '../lib/db/preferences'
import type { previewBackup } from '../lib/backup/backup'

type Preview = Awaited<ReturnType<typeof previewBackup>>

function Backup() {
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [replace, setReplace] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setFeedback('')
    try { await action() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Storage operation failed.') }
    finally { setBusy(false) }
  }

  async function download() {
    const { exportBackup } = await import('../lib/backup/backup')
    const url = URL.createObjectURL(new Blob([await exportBackup()], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'sekai-otaku-' + new Date().toISOString().slice(0, 10) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
    setFeedback('Backup created. Check your downloads for the JSON file.')
  }

  async function inspect(file: File) {
    setPreview(undefined)
    setReplace(false)
    setConfirmed(false)
    const { previewBackup } = await import('../lib/backup/backup')
    setPreview(await previewBackup(file))
  }

  async function restore() {
    if (!preview) return
    await preview.commit(replace ? 'replace' : 'merge', confirmed)
    setPreview(undefined)
    setFeedback(replace ? 'Backup restored. Local collections and preferences replaced.' : 'Merge complete. Existing local values kept.')
  }

  return (
    <Panel className="insight backup">
      <h2>Backup & restore</h2>
      <p>Collections live in this browser profile at this site address. A different domain or port has separate storage.
        Browsers can evict data under storage pressure, and clearing site data erases it. Export regularly and keep the file safe. It includes personal notes.</p>
      <fieldset disabled={busy} data-pending-edit={busy || !!preview} className="backup-actions">
        <Button onClick={() => void run(download)}><Download size={18} /> Export JSON</Button>
        <label className="control control-neutral"><Upload size={18} /> Import JSON
          <input className="sr-only" type="file" accept=".json,application/json" onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void run(() => inspect(file))
          }} />
        </label>
        <span>Version 1 · up to 10 MiB</span>
      </fieldset>
      {preview && (
        <fieldset className="import-preview" disabled={busy}>
          <h3>Import preview</h3>
          <p>Exported {new Date(preview.exportedAt).toLocaleString()}</p>
          <table>
            <thead><tr><th>Records</th><th>Valid</th><th>Conflicts</th></tr></thead>
            <tbody>{preview.counts.map(({ key, count, conflicts }) => (
              <tr key={key}><th scope="row">{key}</th><td>{count}</td><td>{conflicts}</td></tr>
            ))}</tbody>
          </table>
          <p role="status">Invalid records · {preview.errors.length}</p>
          {preview.errors.length > 0 ? <div role="alert">
            Import blocked. Correct the file and try again.
            {preview.errors.slice(0, 5).map((item) => <p key={item}>{item}</p>)}
          </div> : (
            <>
              <label><input type="radio" name="mode" checked={!replace} onChange={() => {
                setReplace(false)
                setConfirmed(false)
              }} /> Merge and keep local values for matching IDs and preferences</label>
              <label><input type="radio" name="mode" checked={replace} onChange={() => setReplace(true)} /> Replace local data</label>
              {replace && <label className="confirm-replace"><input type="checkbox" checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)} /> I confirm that all current collections and preferences will be erased before restoring this file.</label>}
              <Button disabled={replace && !confirmed} onClick={() => void run(restore)}>{replace ? 'Replace and restore' : 'Merge backup'}</Button>
            </>
          )}
          <Button className="control-neutral" onClick={() => { setPreview(undefined); setError('') }}>Cancel</Button>
        </fieldset>
      )}
      <div aria-live="polite">{busy ? 'Working…' : feedback}</div>
      {error && <p role="alert">{error}</p>}
    </Panel>
  )
}

const sections = { anime: 'Continue Watching', manga: 'Continue Reading', character: 'Favorite Characters', picker: 'Random picker' }

function Preferences() {
  const values = usePreferences()
  const [feedback, setFeedback] = useState('')
  const [reset, setReset] = useState(0)
  async function save(form?: HTMLFormElement) {
    const data = form && new FormData(form)
    try {
      await savePreferences(data ? {
        displayName: String(data.get('displayName')).trim(),
        anime: data.has('anime'), manga: data.has('manga'), character: data.has('character'), picker: data.has('picker'),
        catalogue: String(data.get('catalogue')), collection: String(data.get('collection')), density: String(data.get('density')),
      } : undefined)
      setReset((value) => value + 1)
      setFeedback(data ? 'Preferences saved.' : 'Preferences reset. Collections kept.')
    } catch { setFeedback('Could not save preferences. Check browser storage.') }
  }
  return (
    <Panel className="insight">
      <h2>Preferences</h2>
      <form key={JSON.stringify(values) + reset}
        onChange={event => { event.currentTarget.dataset.pendingEdit = 'true' }}
        onSubmit={(event) => { event.preventDefault(); void save(event.currentTarget) }}>
        <div className="library-filters">
          <label>Display name<input name="displayName" maxLength={60} defaultValue={values.displayName} placeholder="Optional" /></label>
          <label>Catalogue order<select name="catalogue" defaultValue={values.catalogue}>
            <option value="provider">Original order</option><option value="name">A–Z on each page</option>
          </select></label>
          <label>Collection order<select name="collection" defaultValue={values.collection}>
            <option value="default">Default per shelf</option><option value="updated">Last updated</option>
            <option value="added">Newest added</option><option value="oldest">Oldest added</option><option value="name">A–Z</option>
          </select></label>
          <label>Collection display<select name="density" defaultValue={values.density}>
            <option value="comfortable">Comfortable</option><option value="compact">Compact</option>
          </select></label>
        </div>
        <fieldset className="dashboard-options"><legend>Show on dashboard</legend>
          {(Object.keys(sections) as (keyof typeof sections)[]).map((key) => (
            <label key={key}><input name={key} type="checkbox" defaultChecked={values[key]} /> {sections[key]}</label>
          ))}
        </fieldset>
        <div className="backup-actions">
          <Button type="submit">Save preferences</Button>
          <Button className="control-neutral" onClick={() => void save()}>Reset preferences</Button>
        </div>
      </form>
      <p role="status">{feedback}</p>
    </Panel>
  )
}

export function SettingsPage() {
  return <div className="personal-page">
    <h1 id="page-title" tabIndex={-1}>Settings</h1>
    <Backup />
    <Preferences />
  </div>
}
