import { useQuery } from '@tanstack/react-query'
import { BrowseDiscovery } from './BrowseDiscovery'
import { Search } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Button } from '../../components/ui'
import type { DiscoveryList, MediaKind } from '../../lib/api/metadata'
import { Attribution, FormatSelect, getMetadataProvider, media, Notice, PageResults, readFormat, readPage, updateParams } from './shared'

export function CataloguePage({ kind }: { kind: MediaKind }) {
  const [params, setParams] = useSearchParams()
  const term = (params.get('q') ?? '').trim().slice(0, 300)
  const [input, setInput] = useState({ term, value: term })
  if (input.term !== term) setInput({ term, value: term })
  const draft = input.term === term ? input.value : term
  const normalizedDraft = draft.trim()
  const updatingSearch = normalizedDraft !== term
  const page = readPage(params)
  const format = readFormat(params, kind)
  const canSearch = Array.from(term).length >= 2
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const { label, tone, icon: Icon } = media[kind]

  const updateSearch = useCallback((nextTerm: string, nextFormat: string, replace: boolean) => {
    setParams(updateParams(params, { q: nextTerm, format: nextFormat, page: '' }), { replace })
  }, [params, setParams])

  useEffect(() => {
    if (!updatingSearch) return
    const timer = setTimeout(() => updateSearch(normalizedDraft, format, true), 400)
    return () => clearTimeout(timer)
  }, [updatingSearch, normalizedDraft, format, updateSearch])

  const result = useQuery({
    queryKey: ['catalogue', 'search', kind, updatingSearch ? null : term, format, page],
    enabled: canSearch && !updatingSearch,
    queryFn: async ({ signal }) => (await getMetadataProvider()).search(kind, term, page, signal, format),
  })

  function changePage(next: number) {
    setParams(updateParams(params, { page: next === 1 ? '' : String(next) }))
    resultsHeading.current?.focus()
  }

  return (
    <div className="catalogue-page">
      <header className="catalogue-heading">
        <span className={`icon-tile tone-${tone}`}><Icon size={26} aria-hidden="true" /></span>
        <div><h1 id="page-title" tabIndex={-1}>{label}</h1>
          <p>{kind === 'character' ? 'Find characters by name and explore their roles.' : `Find ${kind} by title and explore related works.`}</p>
        </div>
        <Link className="control control-neutral" to={'/library' + media[kind].path}>My {label}</Link>
      </header>
      <form className="catalogue-toolbar" role="search" onSubmit={(event) => {
        event.preventDefault()
        if (updatingSearch) updateSearch(normalizedDraft, format, false)
      }}>
        <label className="catalogue-search">
          <span>Search {label.toLowerCase()}</span>
          <span className="search-input">
            <Search size={20} aria-hidden="true" />
            <input type="search" value={draft} maxLength={300} placeholder={kind === 'character' ? 'Character name' : 'Title'}
              onChange={(event) => setInput({ term, value: event.target.value })} />
          </span>
        </label>
        <FormatSelect kind={kind} value={format} onChange={(value) => updateSearch(normalizedDraft, value, false)} />
        <Button className="search-submit" type="submit">Search</Button>
      </form>
      <section className="catalogue-results" aria-labelledby="results-title">
        <h2 id="results-title" tabIndex={-1} ref={resultsHeading}>Search results</h2>
        {Array.from(normalizedDraft).length < 2 ? (
          <Notice title={`Search the ${label.toLowerCase()} catalogue`}>
            <p>Enter at least two characters to find a match.</p>
          </Notice>
        ) : (
          <PageResults data={result.data} loading={updatingSearch || result.isPending} error={result.error}
            retry={() => void result.refetch()} page={page} onPageChange={changePage}
            emptyTitle="No matches on this page"
            emptyText={format ? 'Try a different spelling or remove the format filter.' : 'Try a different spelling or search term.'} />
        )}
      </section>
      <Attribution />
    </div>
  )
}

const discovery = [
  { value: 'seasonal', label: 'This season', kind: 'anime' },
  { value: 'top-anime', label: 'Top anime', kind: 'anime' },
  { value: 'popular-anime', label: 'Popular anime', kind: 'anime' },
  { value: 'top-manga', label: 'Top manga', kind: 'manga' },
  { value: 'popular-manga', label: 'Popular manga', kind: 'manga' },
] as const satisfies ReadonlyArray<{ value: DiscoveryList; label: string; kind: MediaKind }>

export function DiscoveryPage() {
  const [params, setParams] = useSearchParams()
  const list = params.get('list')
  const browse = list === 'browse-anime' ? 'anime' : list === 'browse-manga' ? 'manga' : null
  const unknown = list !== null && !browse && !discovery.some(item => item.value === list)
  const current = discovery.find(({ value }) => value === params.get('list')) ?? discovery[0]
  const page = readPage(params)
  const format = current.value === 'seasonal' ? '' : readFormat(params, current.kind)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const result = useQuery({
    enabled: !browse && !unknown,
    queryKey: ['catalogue', 'discovery', current.value, format, page],
    queryFn: async ({ signal }) => (await getMetadataProvider()).discover(current.value, page, signal, format),
  })

  return (
    <div className="catalogue-page">
      <header className="discovery-heading">
        <h1 id="page-title" tabIndex={-1}>Discover</h1>
        <p>Browse by genre or explore this season and MyAnimeList’s top-rated and most popular titles.</p>
      </header>
      <div className="discovery-controls">
        <nav className="discovery-lists" aria-label="Discovery lists">
          {(['anime', 'manga'] as const).map(kind => (
            <Link key={kind} to={'/discover?list=browse-' + kind} aria-current={browse === kind ? 'page' : undefined}>
              Browse {kind}
            </Link>
          ))}
          {discovery.map(({ value, label }) => (
            <Link key={value} to={value === 'seasonal' ? '/discover' : `/discover?list=${value}`}
              aria-current={!browse && !unknown && value === current.value ? 'page' : undefined}>{label}</Link>
          ))}
        </nav>
        {!browse && !unknown && current.value !== 'seasonal' && (
          <FormatSelect kind={current.kind} value={format}
            onChange={(value) => setParams(updateParams(params, { format: value, page: '' }))} />
        )}
      </div>
      {unknown ? <p role="alert">Unknown discovery list. Choose a list above.</p>
        : browse ? <BrowseDiscovery key={browse} kind={browse} /> : (
          <section className="catalogue-results" aria-labelledby="results-title">
            <h2 id="results-title" tabIndex={-1} ref={resultsHeading}>{current.label}</h2>
            <PageResults data={result.data} loading={result.isPending} error={result.error} retry={() => void result.refetch()}
              page={page} onPageChange={(next) => {
                setParams(updateParams(params, { page: next === 1 ? '' : String(next) }))
                resultsHeading.current?.focus()
              }}
              emptyTitle="No titles on this page" emptyText="Try a different list or format, or check another page." />
          </section>
        )}
      <Attribution />
    </div>
  )
}
