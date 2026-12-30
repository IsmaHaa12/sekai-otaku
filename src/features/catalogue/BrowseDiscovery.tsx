import { skipToken, useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { Button } from '../../components/ui'
import { browseSorts, minimumScores, releaseStatuses, workFormats } from '../../lib/api/metadata'
import type { BrowseFilters, Genre, WorkKind } from '../../lib/api/metadata'
import { browseParams, defaults, readBrowse } from './discoveryFilters'
import { CatalogueError, FormatSelect, getMetadataProvider, Notice, PageResults } from './shared'

type FilterProps = {
  kind: WorkKind
  genres: Genre[]
  applied: BrowseFilters
  apply: (next: BrowseFilters) => void
}

function FilterPanel({ kind, genres, applied, apply }: FilterProps) {
  // Page navigation keeps pending edits. A different filter URL replaces them.
  const filterKey = browseParams(kind, applied).toString()
  const [draftBase, setDraftBase] = useState(filterKey)
  const [draft, setDraft] = useState(applied)
  const [open, setOpen] = useState(false)
  if (draftBase !== filterKey) {
    setDraftBase(filterKey)
    setDraft(applied)
  }
  const active = genres.filter(g => applied.genres.includes(g.malId)).map(g => ({
    label: g.name, remove: { ...applied, genres: applied.genres.filter(id => id !== g.malId) },
  }))
  const format = workFormats[kind].find(([value]) => applied.format === value)
  const status = releaseStatuses[kind].find(([value]) => applied.status === value)
  if (format) active.push({ label: format[1], remove: { ...applied, format: '' } })
  if (status) active.push({ label: status[1], remove: { ...applied, status: '' } })
  if (applied.year) active.push({ label: String(applied.year), remove: { ...applied, year: undefined } })
  if (applied.minScore) active.push({ label: applied.minScore + '+', remove: { ...applied, minScore: undefined } })

  function submit(next: BrowseFilters) {
    setDraft(next)
    setOpen(false)
    apply(next)
  }

  return (
    <div className="browse-controls">
      <button type="button" className="control filter-toggle" aria-controls="browse-filters" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={18} aria-hidden="true" /> Filters ({active.length})
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <form className="browse-panel panel" aria-label="Discovery filters" id="browse-filters" data-open={open}
        data-pending-edit={browseParams(kind, draft).toString() !== filterKey}
        onSubmit={event => { event.preventDefault(); submit(draft) }}>
        <fieldset aria-describedby="genre-help">
          <legend>Genres</legend>
          <p id="genre-help">Results must match all selected genres.</p>
          <div className="genre-choices">
            {genres.map(({ malId, name }) => {
              const selected = draft.genres.includes(malId)
              return <button key={malId} type="button" aria-pressed={selected}
                onClick={() => setDraft({ ...draft, genres: selected
                  ? draft.genres.filter(id => id !== malId) : [...draft.genres, malId] })}>
                <Check size={15} aria-hidden="true" />{name}
              </button>
            })}
          </div>
        </fieldset>
        <div className="browse-fields">
          <FormatSelect kind={kind} value={draft.format} onChange={value => setDraft({ ...draft, format: value })} />
          <label className="format-control">Status
            <select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value })}>
              <option value="">All statuses</option>
              {releaseStatuses[kind].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label className="format-control">Start year
            <input type="number" inputMode="numeric" min={1000} max={9999} placeholder="Any year" value={draft.year ?? ''}
              onChange={event => setDraft({ ...draft, year: event.target.value ? Number(event.target.value) : undefined })} />
          </label>
          <label className="format-control">Minimum score
            <select value={draft.minScore ?? ''} onChange={event =>
              setDraft({ ...draft, minScore: event.target.value ? Number(event.target.value) : undefined })}>
              <option value="">Any score</option>
              {minimumScores.map(value => <option key={value} value={value}>{value}+</option>)}
            </select>
          </label>
        </div>
        <div className="filter-actions">
          <label className="format-control">Sort by
            <select value={draft.sort} onChange={event => setDraft({ ...draft, sort: event.target.value as BrowseFilters['sort'] })}>
              {Object.entries(browseSorts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <Button className="control-neutral" onClick={() => submit(defaults)}>Reset filters</Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </form>
      {active.length > 0 && <div className="applied-filters" role="group" aria-label="Applied filters">
        {active.map(({ label, remove }, index) => (
          <button key={index} type="button" aria-label={'Remove ' + label} onClick={() => submit(remove)}>
            {label} <X size={15} aria-hidden="true" />
          </button>
        ))}
      </div>}
    </div>
  )
}

export function BrowseDiscovery({ kind }: { kind: WorkKind }) {
  const [params, setParams] = useSearchParams()
  const heading = useRef<HTMLHeadingElement>(null)
  const state = readBrowse(kind, params)
  const catalogue = useQuery({
    queryKey: ['catalogue', 'genres', kind], enabled: !!state,
    staleTime: 86_400_000, gcTime: 86_400_000,
    queryFn: async ({ signal }) => (await getMetadataProvider()).getGenres(kind, signal),
  })
  const invalidGenre = state?.filters.genres.some(id => catalogue.data && !catalogue.data.some(g => g.malId === id))
  const result = useQuery({
    queryKey: ['catalogue', 'browse', kind, state],
    enabled: !!state && !!catalogue.data && !invalidGenre,
    queryFn: state ? async ({ signal }) => (await getMetadataProvider()).browse(kind, state.filters, state.page, signal) : skipToken,
  })
  if (!state || invalidGenre) return (
    <Notice title="Invalid discovery link">
      <p role="alert">One or more filters are unavailable for {kind}.</p>
      <Link className="control" to={{ search: browseParams(kind, defaults).toString() }}>Reset filters</Link>
    </Notice>
  )
  const { filters, page } = state
  const canonical = browseParams(kind, filters, page).toString()
  if (!catalogue.data) return catalogue.error
    ? <CatalogueError error={catalogue.error} retry={() => void catalogue.refetch()} />
    : <p role="status">Loading {kind} genres…</p>

  function navigate(next: BrowseFilters, nextPage = 1) {
    const search = browseParams(kind, next, nextPage)
    if (search.toString() !== canonical) setParams(search)
    requestAnimationFrame(() => heading.current?.focus())
  }

  return (
    <>
      {params.toString() !== canonical && <Navigate replace to={{ search: canonical }} />}
      <FilterPanel kind={kind} genres={catalogue.data} applied={filters} apply={navigate} />
      <section className="catalogue-results" aria-labelledby="results-title">
        <h2 id="results-title" ref={heading} tabIndex={-1}>Browse {kind}</h2>
        <p className="browse-count" aria-live="polite">{browseSorts[filters.sort]}{result.data?.providerTotal != null &&
          ' · ' + result.data.providerTotal.toLocaleString() + ' matches on Tenrai'}</p>
        <PageResults preserveOrder data={result.data} loading={result.isPending} error={result.error}
          retry={() => void result.refetch()} page={page} onPageChange={next => navigate(filters, next)}
          emptyTitle="No matches on this page" emptyText="Try fewer genres or reset your filters." />
      </section>
    </>
  )
}
