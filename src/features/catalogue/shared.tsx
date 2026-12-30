import { SaveControl } from '../collection/Controls'
import { usePreferences } from '../../lib/db/preferences'
import { ArrowLeft, ArrowRight, BookOpen, Clapperboard, Users } from 'lucide-react'
import { useContext, useState } from 'react'
import { OfflineContext } from '../../app/Connection'
import { Link, useLocation } from 'react-router'
import { ActionLink, Button, Panel } from '../../components/ui'
import { MetadataError, workFormats } from '../../lib/api/metadata'
import type { MediaKind, MetadataPage, MetadataSummary } from '../../lib/api/metadata'

export const media = {
  anime: { label: 'Anime', path: '/anime', tone: 'lavender', icon: Clapperboard },
  manga: { label: 'Manga', path: '/manga', tone: 'mint', icon: BookOpen },
  character: { label: 'Characters', path: '/characters', tone: 'pink', icon: Users },
} as const

export function detailPath(kind: MediaKind, malId: number) {
  return `${media[kind].path}/${malId}`
}

export async function getMetadataProvider() {
  if (!navigator.onLine) throw new MetadataError('Offline', 'network')
  const { metadataProvider } = await import('../../lib/api/tenrai')
  return metadataProvider
}

export function readPage(params: URLSearchParams) {
  const value = params.get('page') ?? '1'
  const page = Number(value)
  return /^\d+$/.test(value) && page >= 1 && page <= 20_000 ? page : 1
}

export function readFormat(params: URLSearchParams, kind: MediaKind) {
  const format = params.get('format')
  return workFormats[kind].some(([value]) => value === format) ? format ?? '' : ''
}

export function updateParams(current: URLSearchParams, values: Record<string, string>) {
  const next = new URLSearchParams(current)
  for (const [key, value] of Object.entries(values)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}

export function FormatSelect({ kind, value, onChange }: {
  kind: MediaKind
  value: string
  onChange: (format: string) => void
}) {
  if (!workFormats[kind].length) return null
  return (
    <label className="format-control">
      <span>Format</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All formats</option>
        {workFormats[kind].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  )
}

export function Attribution() {
  return (
    <footer className="catalogue-attribution">
      Catalogue data from <a href="https://myanimelist.net/">MyAnimeList</a> via <a href="https://tenrai.org/">Tenrai</a>.
    </footer>
  )
}

export function Poster({ url, eager = false }: { url: string | null; eager?: boolean }) {
  const offline = useContext(OfflineContext)
  const [image, setImage] = useState<{ url: string; loaded: boolean }>()
  const status = image?.url === url ? image?.loaded : undefined
  const available = url && status !== false && (!offline || status === true)
  return (
    <div className="poster">
      {available ? (
        <img src={url} alt="" decoding="async" loading={eager ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer" data-loaded={status === true}
          onLoad={() => setImage({ url, loaded: true })} onError={() => setImage({ url, loaded: false })} />
      ) : (
        <span className="poster-placeholder" aria-hidden="true">
          {offline && url ? 'Art offline' : 'No image'}
        </span>
      )}
    </div>
  )
}

function formatCount(count: number | null, unit: string) {
  return count === null ? null : `${count.toLocaleString()} ${unit}${count === 1 ? '' : 's'}`
}

export function PosterGrid({ items, preserveOrder }: { items: MetadataSummary[]; preserveOrder?: boolean }) {
  const { pathname, search } = useLocation()
  const { catalogue } = usePreferences()
  const ordered = !preserveOrder && catalogue === 'name' ? [...items].sort((a, b) => a.title.localeCompare(b.title)) : items
  return (
    <ul className="poster-grid" aria-label="Catalogue entries">
      {ordered.map((item) => {
        const count = item.kind === 'anime' ? formatCount(item.totalEpisodes, 'episode')
          : item.kind === 'manga' ? formatCount(item.totalChapters, 'chapter') : null
        const caption = [item.format, count].filter(Boolean).join(' · ')
        return (
          <li key={`${item.kind}:${item.malId}`}>
            <Link className="poster-card" to={detailPath(item.kind, item.malId)}
              state={{ catalogue: { pathname, search } }} aria-label={item.title}>
              <Poster url={item.imageUrl} />
              <div className="poster-caption">
                <h3>{item.title}</h3>
                {caption && <p>{caption}</p>}
              </div>
            </Link>
            <SaveControl item={item} />
          </li>
        )
      })}
    </ul>
  )
}

export function GridSkeleton() {
  return (
    <div className="poster-grid" aria-hidden="true">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="poster-card skeleton-card" key={index}>
          <div className="poster" />
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-line-short" />
        </div>
      ))}
    </div>
  )
}

export function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <Panel className="catalogue-notice">
      <p className="notice-title">{title}</p>
      {children}
    </Panel>
  )
}

export function CatalogueError({ error, retry }: { error: Error; retry: () => void }) {
  const offline = useContext(OfflineContext)
  if (offline) return (
    <Notice title="Catalogue offline">
      <p role="status">Reconnect to load catalogue results and details.</p>
      <ActionLink className="control-neutral" to="/">Back to dashboard</ActionLink>
    </Notice>
  )
  let title = 'Catalogue temporarily unavailable'
  let message = 'The catalogue could not be reached. Check your connection and try again.'
  if (error instanceof MetadataError) {
    if (error.code === 'rate-limit') {
      title = 'The catalogue is busy'
      message = 'Tenrai is limiting requests. Wait a moment and try again.'
    } else if (error.code === 'invalid-response') {
      message = 'Tenrai sent data the app could not read. Try again in a moment.'
    } else if (error.status === 400) {
      title = 'Request unavailable'
      message = 'Tenrai could not accept this request. Check the page and filters, then try again.'
    } else if (error.status === 404) {
      title = 'Entry not found'
      message = 'This MyAnimeList entry is unavailable through Tenrai.'
    }
  }
  return (
    <Notice title={title}>
      <p role="alert">{message}</p>
      <Button onClick={retry}>Try again</Button>
    </Notice>
  )
}

export function PageResults({ data, loading, error, retry, page, onPageChange, emptyTitle, emptyText, preserveOrder }: {
  preserveOrder?: boolean
  data?: MetadataPage
  loading: boolean
  error: Error | null
  retry: () => void
  page: number
  onPageChange: (page: number) => void
  emptyTitle: string
  emptyText: string
}) {
  if (loading) return <><p className="sr-only" role="status">Loading catalogue…</p><GridSkeleton /></>
  return (
    <>
      {error && <CatalogueError error={error} retry={retry} />}
      {data && (
        <>
          {data.items.length > 0 ? (
            <>
              <p role="status" className="sr-only">{data.items.length} {data.items.length === 1 ? 'entry' : 'entries'} on page {page}.</p>
              <PosterGrid items={data.items} preserveOrder={preserveOrder} />
            </>
          ) : (
            <Notice title={emptyTitle}><p role="status">{emptyText}</p></Notice>
          )}
        </>
      )}
      {(page > 1 || data?.hasNextPage) && (
        <nav aria-label="Catalogue pages" className="catalogue-pagination">
          <Button className="control-neutral" disabled={page === 1} onClick={() => onPageChange(page - 1)}>
            <ArrowLeft size={17} aria-hidden="true" /> Previous
          </Button>
          <span>Page {page}</span>
          <Button className="control-neutral" disabled={!data?.hasNextPage} onClick={() => onPageChange(page + 1)}>
            Next <ArrowRight size={17} aria-hidden="true" />
          </Button>
        </nav>
      )}
    </>
  )
}
