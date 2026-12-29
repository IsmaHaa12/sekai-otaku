import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Heart, Minus, Plus, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../components/ui'
import type { MetadataSummary } from '../../lib/api/metadata'
import { db } from '../../lib/db/database'
import { changeEntry, CollectionError, counters, progress, saveMetadata, standardTags, statuses, tagsOf, tiers } from '../../lib/db/collection'
import type { Edits, Saved } from '../../lib/db/collection'


export function libraryPath(kind: Saved['kind']) {
  return '/library/' + (kind === 'character' ? 'characters' : kind)
}

function message(error: unknown) {
  return error instanceof CollectionError ? error.message : 'Could not save changes. Check browser storage and try again.'
}

export function SaveControl({ item, detail = false }: { item: MetadataSummary; detail?: boolean }) {
  const { kind, malId } = item
  const [error, setError] = useState('')
  const saved = useLiveQuery(async () => {
    try {
      if (kind === 'character') return !!(await db.characterEntries.get(malId))?.favorite
      return !!(await (kind === 'anime' ? db.animeEntries : db.mangaEntries).get(malId))
    } catch { return false }
  }, [kind, malId])
  useEffect(() => {
    if (detail && saved) void saveMetadata(item, true).catch(() => setError('Could not refresh saved metadata.'))
  }, [item, detail, saved])
  const label = kind === 'character' ? 'Favorite' : 'Add to list'
  const Icon = kind === 'character' ? Heart : Plus
  return (
    <div className="save-control" aria-live="polite">
      {saved ? (
        <Link className="control tone-mint" to={libraryPath(kind)} aria-label={`View saved ${item.title}`}>
          <Check size={17} aria-hidden="true" /> Saved
        </Link>
      ) : (
        <Button disabled={saved === undefined} aria-label={`${label} · ${item.title}`} onClick={async () => {
          setError('')
          try { await saveMetadata(item) } catch (reason) { setError(message(reason)) }
        }}><Icon size={16} aria-hidden="true" /> {label}</Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function Steps({ row, compact = false }: { row: Saved; compact?: boolean }) {
  const [error, setError] = useState('')
  const fields = progress(row.entry, row.snapshot)
  return (
    <>
      {fields.slice(0, compact ? 1 : fields.length).map(({ field, value, total }) => {
        const label = counters[field]
        async function step(delta: 1 | -1) {
          setError('')
          try { await changeEntry(row.kind, row.entry.malId, { field, delta }) }
          catch (reason) { setError(message(reason)) }
        }
        return (
          <div key={field} className="progress-control">
            <span>{label}</span>
            <div className="stepper">
              <button type="button" disabled={!value} aria-label={`Decrease ${label} for ${row.title}`} onClick={() => void step(-1)}>
                <Minus size={15} aria-hidden="true" />
              </button>
              <strong aria-live="polite" aria-atomic="true">{value} / {total ?? '?'}</strong>
              <button type="button" disabled={total !== null && value >= total} aria-label={`Increase ${label} for ${row.title}`} onClick={() => void step(1)}>
                <Plus size={15} aria-hidden="true" />
              </button>
            </div>
            {total !== null && value > total && <p role="status">Total revised. Review progress.</p>}
          </div>
        )
      })}
      {error && <p role="alert">{error}</p>}
    </>
  )
}

export function Editor({ row, close }: { row: Saved; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const { kind, entry } = row
  const tags = 'favorite' in entry ? tagsOf(entry) : []
  const custom = tags.filter((tag) => !standardTags.includes(tag)).join(', ')
  const fields = progress(entry, row.snapshot)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function submit(form: HTMLFormElement) {
    try {
      if (removing) {
        await changeEntry(kind, entry.malId, { remove: entry })
      } else {
        const data = new FormData(form)
        const edits: Edits = {}
        const notes = String(data.get('notes'))
        if (notes !== entry.notes) edits.notes = notes
        if ('favorite' in entry) {
          const tier = String(data.get('tier')) || null
          if (tier !== entry.tier) edits.tier = tier
          const selected = data.getAll('tag').map(String)
          const extra = String(data.get('custom'))
          if (extra !== custom || standardTags.some((tag) => selected.includes(tag) !== tags.includes(tag))) {
            edits.tags = [...selected, ...extra.split(',')]
          }
        } else {
          const status = String(data.get('status'))
          const score = data.get('score') ? Number(data.get('score')) : null
          if (status !== entry.status) edits.status = status
          if (score !== entry.score) edits.score = score
          for (const { field, value } of fields) {
            const amount = Number(data.get(field))
            if (amount !== value) edits[field] = amount
          }
        }
        if (Object.keys(edits).length) await changeEntry(kind, entry.malId, { original: entry, edits })
      }
      close()
    } catch (reason) { setError(message(reason)) }
  }

  return (
    <dialog className="entry-editor panel" aria-labelledby="editor-title" ref={dialog} onCancel={close}>
      <form onSubmit={(event) => { event.preventDefault(); void submit(event.currentTarget) }}>
        <div className="library-heading">
          <h2 id="editor-title">{row.title}</h2>
          <Button aria-label="Close editor" className="control-neutral" onClick={close}><X size={17} /></Button>
        </div>
        <fieldset hidden={removing} disabled={removing}>
          {'favorite' in entry ? (
            <>
              <label>Tier<select name="tier" defaultValue={entry.tier ?? ''}>
                <option value="">Unranked</option>
                {tiers.map((tier) => <option key={tier}>{tier}</option>)}
              </select></label>
              <div className="tag-options">{standardTags.map((tag) => (
                <label key={tag}><input type="checkbox" name="tag" value={tag} defaultChecked={tags.includes(tag)} /> {tag}</label>
              ))}</div>
              <label>Custom tags (comma-separated)<input name="custom" defaultValue={custom} /></label>
            </>
          ) : (
            <>
              <label>Status<select name="status" defaultValue={entry.status}>
                {Object.entries('episodesWatched' in entry ? statuses.anime : statuses.manga).map(([key, label]) =>
                  <option key={key} value={key}>{label}</option>)}
              </select></label>
              {fields.map(({ field, value, total }) => (
                <label key={field}>{counters[field]} · {total === null ? 'Total unknown' : `Total ${total}`}
                  <input name={field} type="number" required min={0} step={1}
                    max={total === null ? Number.MAX_SAFE_INTEGER : Math.max(value, total)} defaultValue={value} />
                </label>
              ))}
              <label>Personal rating<select name="score" defaultValue={entry.score ?? ''}>
                <option value="">Unrated</option>
                {Array.from({ length: 10 }, (_, index) => <option key={index}>{index + 1}</option>)}
              </select></label>
            </>
          )}
          <label>Personal notes<textarea rows={3} name="notes" defaultValue={entry.notes} /></label>
        </fieldset>
        {removing && <p>Remove this entry and its personal data from this browser? This cannot be undone.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="editor-actions">
          <Button className="control-neutral" onClick={() => { setRemoving(!removing); setError('') }}>
            {removing ? 'Cancel' : 'Remove'}
          </Button>
          <Button type="submit" className={removing ? 'tone-pink' : ''}>{removing ? 'Confirm removal' : 'Save changes'}</Button>
        </div>
      </form>
    </dialog>
  )
}
