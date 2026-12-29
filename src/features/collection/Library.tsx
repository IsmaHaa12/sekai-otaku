import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, Database } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { ActionLink, Button } from '../../components/ui'
import type { MediaKind } from '../../lib/api/metadata'
import { readCollection, statuses, tagsOf, tiers } from '../../lib/db/collection'
import type { Saved } from '../../lib/db/collection'
import { detailPath, media, Notice, Poster } from '../catalogue/shared'
import { Editor, libraryPath, Steps } from './Controls'
import { usePreferences } from '../../lib/db/preferences'
import { pick } from '../statistics'

function useCollection(kind: MediaKind) {
  return useLiveQuery(() => readCollection(kind).catch(() => null), [kind])
}

function statusLabel(row: Saved) {
  const { entry } = row
  if ('favorite' in entry) return entry.tier ? `Tier ${entry.tier}` : 'Unranked'
  if ('episodesWatched' in entry) return statuses.anime[entry.status]
  return statuses.manga[entry.status]
}

function LibraryCard({ row, preview, edit }: { row: Saved; preview: boolean; edit: () => void }) {
  const { kind, entry, title, snapshot } = row
  const character = 'favorite' in entry
  return (
    <li className={`library-card ${preview ? 'preview-card' : ''}`}>
      <Link to={detailPath(kind, entry.malId)} aria-label={title} className="library-cover">
        <Poster url={snapshot?.imageUrl ?? null} />
        <h3>{title}</h3>
      </Link>
      <div className="library-body">
        {character ? (
          <>
            <span className="tier" data-tier={entry.tier}>{statusLabel(row)}</span>
            {!preview && tagsOf(entry).length > 0 && <p className="tag-line">{tagsOf(entry).join(' · ')}</p>}
          </>
        ) : (
          <>
            {!preview && <p className="entry-status">{statusLabel(row)} · {entry.score ? `${entry.score}/10` : 'Unrated'}</p>}
            <Steps row={row} compact={preview} />
          </>
        )}
        {!preview && entry.notes && <p className="note-preview">{entry.notes.slice(0, 300)}{entry.notes.length > 300 && "..."}</p>}
        {!preview && <Button className="control-neutral" aria-label={`Edit ${title}`} onClick={edit}>Edit</Button>}
      </div>
    </li>
  )
}

function Shelf({ rows, preview = false }: { rows: Saved[]; preview?: boolean }) {
  const grid = useRef<HTMLUListElement>(null)
  const [limit, setLimit] = useState(40)
  const [editing, setEditing] = useState<Saved>()
  return (
    <>
      <ul ref={grid} className={`library-grid ${preview ? 'preview-grid' : ''}`}>
        {rows.slice(0, limit).map((row) => <LibraryCard key={row.entry.malId} row={row} preview={preview} edit={() => setEditing(row)} />)}
      </ul>
      {rows.length > limit && (
        <Button className="control-neutral" onClick={() => {
          setLimit(limit + 40)
          requestAnimationFrame(() => grid.current?.children[limit]?.querySelector('a')?.focus())
        }}>Show more ({limit} of {rows.length})</Button>
      )}
      {editing && <Editor row={editing} close={() => setEditing(undefined)} />}
    </>
  )
}

function rank({ entry }: Saved) {
  return 'favorite' in entry && entry.tier ? tiers.indexOf(entry.tier) : tiers.length
}

function score({ entry }: Saved) {
  return 'score' in entry ? entry.score ?? 0 : 0
}

export function Library({ kind }: { kind: MediaKind }) {
  const rows = useCollection(kind)
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState('')
  const [tag, setTag] = useState('')
  const [added, setAdded] = useState('')
  const { collection, density } = usePreferences()
  const [chosen, setSort] = useState('')
  const sort = chosen || (collection === 'default' ? kind === 'character' ? 'tier' : 'updated' : collection)
  const { label, path } = media[kind]
  const character = kind === 'character'
  const choices = character ? [...tiers, 'Unranked'] : Object.values(statuses[kind])
  const tags = new Map<string, string>()
  const matches = (rows ?? []).filter((row) => {
    const names = 'favorite' in row.entry ? tagsOf(row.entry) : []
    for (const name of names) tags.set(name.toLowerCase(), name)
    if (added && new Date(row.entry.createdAt).toDateString() !== new Date(added + 'T00:00:00').toDateString()) return false
    return row.title.toLowerCase().includes(term.trim().toLowerCase())
      && (!filter || statusLabel(row) === filter)
      && (!tag || names.some((name) => name.toLowerCase() === tag))
  })
  matches.sort((a, b) => {
    if (sort === 'name') return a.title.localeCompare(b.title)
    if (sort === 'added') return b.entry.createdAt.localeCompare(a.entry.createdAt)
    if (sort === 'oldest') return a.entry.createdAt.localeCompare(b.entry.createdAt)
    if (sort === 'rating') return score(b) - score(a)
    if (sort === 'tier') return rank(a) - rank(b) || a.title.localeCompare(b.title)
    if (sort === 'tag') {
      const firstTag = ({ entry }: Saved) => 'favorite' in entry ? tagsOf(entry)[0] ?? '' : ''
      return firstTag(a).localeCompare(firstTag(b)) || a.title.localeCompare(b.title)
    }
    return 0
  })

  return (
    <div className="library" data-density={density}>
      <header className="library-heading">
        <h1 id="page-title" tabIndex={-1}>My {label}</h1>
        <ActionLink to={path}>Find {label.toLowerCase()} <ArrowRight size={16} /></ActionLink>
      </header>
      {rows === undefined ? <p role="status">Loading collection…</p> : rows === null ? <p role="alert">Local storage is unavailable.</p>
        : !rows.length ? <Notice title={`No saved ${label.toLowerCase()} yet`}><p>Search the catalogue to start your collection.</p></Notice> : (
          <>
            <div className="library-filters">
              <label>Search saved {label.toLowerCase()}<input type="search" placeholder={character ? 'Name' : 'Title'} value={term}
                onChange={(event) => setTerm(event.target.value)} /></label>
              <label>{character ? 'Tier' : 'Status'}<select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="">All</option>
                {choices.map((choice) => {
                  const text = character && choice !== 'Unranked' ? `Tier ${choice}` : choice
                  return <option key={text}>{text}</option>
                })}
              </select></label>
              {character && <label>Tag<select value={tag} onChange={(event) => setTag(event.target.value)}>
                <option value="">All tags</option>
                {tag && !tags.has(tag) && <option value={tag}>{tag}</option>}
                {[...tags].map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select></label>}
              {character && <label>Date added<input type="date" value={added} onChange={(event) => setAdded(event.target.value)} /></label>}
              <label>Sort by<select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="updated">Last updated</option>
                <option value="added">Newest added</option>
                <option value="oldest">Oldest added</option>
                <option value="name">{character ? 'Name' : 'Title'} A–Z</option>
                {character ? <><option value="tier">Tier S–D</option><option value="tag">First tag</option></>
                  : <option value="rating">Highest rating</option>}
              </select></label>
            </div>
            <p className="match-count" role="status">{matches.length} of {rows.length} saved</p>
            {matches.length ? <Shelf key={JSON.stringify([term, filter, tag, added, sort])} rows={matches} /> : <Notice title="No matches"><p>Try another search or filter.</p></Notice>}
          </>
        )}
    </div>
  )
}

const sections = [
  { kind: 'anime', title: 'Continue Watching', empty: 'Set an anime to Watching to track your next episode.' },
  { kind: 'manga', title: 'Continue Reading', empty: 'Set a manga to Reading to pick up at your next chapter.' },
  { kind: 'character', title: 'Favorite Characters', empty: 'Favorite a character to see their portrait here.' },
] as const

export function Dashboard() {
  const preferences = usePreferences()
  const [choice, setChoice] = useState<{ kind: MediaKind; id?: number }>()
  const collections = { anime: useCollection('anime'), manga: useCollection('manga'), character: useCollection('character') }
  const selected = choice && collections[choice.kind]?.find(({ entry }) => entry.malId === choice.id)
  const available = Object.values(collections)
  return (
    <div className="dashboard">
      <header className="personal-hero panel">
        <h1 id="page-title" tabIndex={-1}>{preferences.displayName ? `Welcome, ${preferences.displayName}` : 'Your anime universe, your rules.'}</h1>
        <div className="library-counts">
          {sections.map(({ kind }) => {
            const { icon: Icon, label, tone } = media[kind]
            return <Link className={`tone-${tone}`} key={kind} to={libraryPath(kind)}>
              <Icon size={19} aria-hidden="true" /> My {label} <strong>{collections[kind]?.length ?? '—'}</strong>
            </Link>
          })}
        </div>
      </header>
      {sections.map(({ kind, title, empty }) => {
        const rows = collections[kind]
        if (!rows || !preferences[kind]) return null
        const active = rows.filter(({ entry }) => 'favorite' in entry ? entry.favorite
          : entry.status === 'watching' || entry.status === 'reading')
        return (
          <section key={kind} className="dashboard-section">
            <div className="library-heading">
              <h2>{title}</h2>
              <Link className="shelf-link" to={libraryPath(kind)}>My {media[kind].label} <ArrowRight size={17} /></Link>
            </div>
            {active.length ? <Shelf rows={active.slice(0, 4)} preview /> : (
              <div className="empty-shelf"><p>{empty}</p>
                <ActionLink className="control-neutral" to={media[kind].path}>Find {media[kind].label.toLowerCase()}</ActionLink>
              </div>
            )}
          </section>
        )
      })}
      {preferences.picker && <section className="picker">
        <h2>Random picker</h2>
        <div className="backup-actions">
          {sections.map(({ kind }) => <Button key={kind} className="control-neutral" disabled={!collections[kind]}
            onClick={() => setChoice({ kind, id: pick(collections[kind] ?? [])?.entry.malId })}>
            {kind === 'anime' ? 'Plan to Watch' : kind === 'manga' ? 'Plan to Read' : 'Favorite character'}
          </Button>)}
        </div>
        <p aria-live="polite">{choice && (selected ? <Link to={detailPath(choice.kind, selected.entry.malId)}>{selected.title}</Link>
          : 'No eligible entries in this list. Try another list.')}</p>
      </section>}
      <p className="storage-status" role="status"><Database size={18} aria-hidden="true" />
        {available.includes(null) ? 'Local storage is unavailable in this browser.'
          : available.includes(undefined) ? 'Checking local storage…' : 'Local storage is ready in this browser.'}
      </p>
    </div>
  )
}
