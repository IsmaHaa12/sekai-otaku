import { SaveControl } from '../collection/Controls'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ActionLink, Button, Panel } from '../../components/ui'
import type { MediaKind, MetadataDetails, RelatedWork, VoiceActor, WorkKind } from '../../lib/api/metadata'
import { Attribution, CatalogueError, detailPath, getMetadataProvider, media, Notice, Poster } from './shared'

function VoiceActors({ entries }: { entries: VoiceActor[] }) {
  return (
    <ul className="metadata-list">
      {entries.map(({ malId, name, language, sourceUrl }) => (
        <li key={`${malId}:${language}`}>
          <a href={sourceUrl}>{name}<ArrowUpRight size={16} aria-hidden="true" /></a>
          {language && <span>{language}</span>}
        </li>
      ))}
    </ul>
  )
}

function WorkList({ entries }: { entries: RelatedWork[] }) {
  return (
    <ul className="metadata-list">
      {entries.map(({ kind, malId, title, context }) => (
        <li key={`${kind}:${malId}:${context}`}>
          <Link to={detailPath(kind, malId)}>{title}<ArrowUpRight size={16} aria-hidden="true" /></Link>
          <span>{[media[kind].label, context].filter(Boolean).join(' · ')}</span>
        </li>
      ))}
    </ul>
  )
}

function Cast({ kind, malId }: { kind: WorkKind; malId: number }) {
  const [open, setOpen] = useState(false)
  const result = useQuery({
    queryKey: ['catalogue', 'cast', open ? kind : null, malId],
    enabled: open,
    queryFn: async ({ signal }) => (await getMetadataProvider()).getCast(kind, malId, signal),
  })
  return (
    <Panel className="detail-section" aria-labelledby="cast-title">
      <div className="detail-section-heading">
        <h2 id="cast-title">Characters</h2>
        <Button className="control-neutral" aria-expanded={open} aria-controls="cast-content" onClick={() => setOpen(!open)}>
          {open ? <><ChevronUp size={17} aria-hidden="true" /> Hide cast</> : <><ChevronDown size={17} aria-hidden="true" /> Show cast</>}
        </Button>
      </div>
      <div id="cast-content" hidden={!open}>
        {open && (
          <>
            {result.isPending && <p role="status" className="detail-muted">Loading characters…</p>}
            {result.error && <CatalogueError error={result.error} retry={() => void result.refetch()} />}
            {result.data?.length === 0 && <p role="status" className="detail-muted">No characters are listed.</p>}
            {!!result.data?.length && (
              <ul className="cast-list">
                {result.data.map(({ malId: characterId, name, imageUrl, role, voiceActors }) => {
                  const originalVoice = voiceActors.find(({ language }) => language === 'Japanese')
                  return (
                    <li key={characterId}>
                      <Link to={detailPath('character', characterId)}>
                        <Poster url={imageUrl} />
                        <span><strong>{name}</strong>{role && <span>{role}</span>}</span>
                      </Link>
                      {originalVoice && <p><a href={originalVoice.sourceUrl}>{originalVoice.name}</a> · Japanese voice</p>}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </Panel>
  )
}

function DetailFacts({ item }: { item: MetadataDetails }) {
  const facts: Array<[string, string]> = []
  if (item.format) facts.push(['Format', item.format])
  if (item.status) facts.push(['Status', item.status])
  if (item.communityScore !== null) facts.push(['MAL score', `${item.communityScore.toFixed(2)} / 10`])
  if (item.kind === 'anime') facts.push(['Episodes', item.totalEpisodes?.toLocaleString() ?? 'Unknown'])
  if (item.kind === 'manga') {
    facts.push(['Chapters', item.totalChapters?.toLocaleString() ?? 'Unknown'])
    facts.push(['Volumes', item.totalVolumes?.toLocaleString() ?? 'Unknown'])
  }
  if (!facts.length) return null
  return (
    <dl className="detail-facts">
      {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}

function Description({ item }: { item: MetadataDetails }) {
  const description = item.description
  const [intro, ...remaining] = description?.split(/\n\s*\n/) ?? []
  const expandable = !!description && description.length > 550 && remaining.length > 0
  return (
    <section className="detail-overview" aria-labelledby="overview-heading">
      <h2 id="overview-heading">{item.kind === 'character' ? 'About' : 'Synopsis'}</h2>
      <p className={description ? 'detail-description' : 'detail-muted'}>
        {expandable ? intro : description ?? 'No description is available.'}
      </p>
      {expandable && (
        <details>
          <summary>{item.kind === 'character' ? 'Read full biography' : 'Read full synopsis'}</summary>
          <p className="detail-description">{remaining.join('\n\n')}</p>
        </details>
      )}
    </section>
  )
}

function backDestination(state: unknown, kind: MediaKind) {
  if (typeof state === 'object' && state !== null && 'catalogue' in state) {
    const value = state.catalogue
    if (typeof value === 'object' && value !== null && 'pathname' in value && 'search' in value
      && typeof value.pathname === 'string'
      && (value.pathname === media[kind].path || (kind !== 'character' && value.pathname === '/discover'))
      && typeof value.search === 'string' && (!value.search || value.search.startsWith('?'))) {
      const label = value.pathname === '/discover' ? 'Discover' : media[kind].label
      return { to: { pathname: value.pathname, search: value.search }, label }
    }
  }
  return { to: media[kind].path, label: media[kind].label }
}

export function DetailPage({ kind }: { kind: MediaKind }) {
  const params = useParams()
  const { state } = useLocation()
  const rawId = params.malId ?? ''
  const malId = Number(rawId)
  const validId = /^[1-9]\d*$/.test(rawId) && Number.isSafeInteger(malId)
  const back = backDestination(state, kind)
  const label = kind === 'character' ? 'Character' : media[kind].label
  const result = useQuery({
    queryKey: ['catalogue', 'detail', kind, validId ? malId : null],
    enabled: validId,
    queryFn: async ({ signal }) => (await getMetadataProvider()).getDetails(kind, malId, signal),
  })
  const item = result.data
  const heading = item?.title ?? `${label} details`
  useEffect(() => { document.title = `${heading} · SEKAI//OTAKU` }, [heading])

  return (
    <div className="detail-page">
      <ActionLink className="control-neutral" to={back.to}>
        <ArrowLeft size={18} aria-hidden="true" /> Back to {back.label}
      </ActionLink>
      <Panel className={`detail-lead ${item || (validId && result.isPending) ? 'detail-lead-with-poster' : ''}`}>
        {item && <Poster key={item.malId} url={item.imageUrl} eager />}
        {!item && validId && result.isPending && <div className="poster detail-skeleton" aria-hidden="true" />}
        <div className="detail-copy">
          <p className={`detail-kind tone-${media[kind].tone}`}>{label}</p>
          <h1 id="page-title" tabIndex={-1}>{heading}</h1>
          {item && (
            <>
              <DetailFacts item={item} />
              {item.kind !== 'character' && item.genres.length > 0 && (
                <ul className="genre-list" aria-label="Genres">
                  {item.genres.map(({ malId: genreId, name }) => <li key={genreId}>{name}</li>)}
                </ul>
              )}
              <a className="control control-neutral" href={item.sourceUrl}>
                View on MyAnimeList <ArrowUpRight size={17} aria-hidden="true" />
              </a>
              <SaveControl key={item.kind + item.malId} item={item} detail />
              <Description key={`${item.kind}:${item.malId}`} item={item} />
            </>
          )}
          {validId && result.isPending && <p role="status" className="detail-muted">Loading entry…</p>}
        </div>
      </Panel>
      {!validId && <Notice title="Invalid MyAnimeList ID"><p>Choose an entry from the catalogue.</p></Notice>}
      {result.error && <CatalogueError error={result.error} retry={() => void result.refetch()} />}
      {item && (
        <>
          <div className={`detail-related ${item.kind === 'character' ? 'detail-related-split' : ''}`}>
            <Panel className="detail-section">
              <h2>{item.kind === 'character' ? 'Appearances' : 'Related works'}</h2>
              {item.relatedWorks.length ? <WorkList entries={item.relatedWorks} />
                : <p className="detail-muted">No {item.kind === 'character' ? 'appearances' : 'related works'} are listed.</p>}
            </Panel>
            {item.kind === 'character' && (
              <Panel className="detail-section">
                <h2>Voice actors</h2>
                {item.voiceActors.length ? <VoiceActors entries={item.voiceActors} />
                  : <p className="detail-muted">No voice actors are listed.</p>}
              </Panel>
            )}
          </div>
          {item.kind !== 'character' && <Cast key={`${item.kind}:${item.malId}`} kind={item.kind} malId={item.malId} />}
        </>
      )}
      <Attribution />
    </div>
  )
}
