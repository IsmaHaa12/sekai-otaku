import { useLiveQuery } from 'dexie-react-hooks'
import { Panel } from '../components/ui'
import { db } from '../lib/db/database'
import { readCollection } from '../lib/db/collection'
import type { Saved } from '../lib/db/collection'
import type { MediaKind } from '../lib/api/metadata'
import { media } from './catalogue/shared'
import { summarize } from './statistics'

function Bars({ title, counts, titles }: { title: string; counts: Map<string, number>; titles?: Map<string, string> }) {
  const sorted = [...counts].sort((a, b) => b[1] - a[1])
  const maximum = sorted[0]?.[1] || 1
  return <div className="bars">
    <h3>{title}</h3>
    {!sorted.length && <p>No matching data yet.</p>}
    {sorted.map(([key, count]) => <div className="bar-row" key={key}>
      <span>{titles?.get(key) ?? key}</span><strong>{count}</strong>
      <progress aria-hidden="true" value={count} max={maximum} />
    </div>)}
  </div>
}

function Summary({ kind, rows }: { kind: MediaKind; rows: Saved[] }) {
  const stats = summarize(rows, kind)
  const { icon: Icon, label, tone } = media[kind]
  return (
    <Panel className={`insight stats-${kind}`}>
      <h2><span className={`icon-tile tone-${tone}`}><Icon size={23} /></span>{label} · {rows.length} saved</h2>
      {!rows.length ? <p>Save {label.toLowerCase()} to see statistics here.</p> : (
        <>
          <div className="stat-line">
            {kind === 'anime' && <>
              <strong>{stats.episodes} episodes watched</strong>
              <span>Estimated watch time · {stats.timed ? `${Math.floor(stats.minutes / 60)}h ${stats.minutes % 60}m` : 'Unavailable'} ({stats.timed}/{stats.episodes} episodes timed)</span>
            </>}
            {kind === 'manga' && <strong>{stats.chapters} chapters · {stats.volumes} volumes read</strong>}
            {kind !== 'character' && <span>Average rating · {stats.average} ({stats.rated} rated)</span>}
          </div>
          <div className="stat-charts">
            <Bars title={kind === 'character' ? 'Personal tiers' : 'Status'} counts={stats.distribution} />
            <Bars title={kind === 'character' ? 'Tags' : kind === 'anime' ? 'Episodes by genre' : 'Titles by genre'} counts={stats.topics} />
            {kind === 'character' && <Bars title="Characters by work" counts={stats.works} titles={stats.titles} />}
          </div>
          <p>{kind === 'character' ? 'Appearances' : 'Genres'} available for {stats.covered} of {rows.length} saved entries.
            {kind !== 'character' && ' Each genre receives full credit for a title.'}</p>
        </>
      )}
    </Panel>
  )
}

export function StatisticsPage() {
  const data = useLiveQuery(() => db.transaction('r', db.tables, async () => ({
    anime: await readCollection('anime'), manga: await readCollection('manga'), character: await readCollection('character'),
  })).catch(() => null))
  return (
    <div className="personal-page">
      <h1 id="page-title" tabIndex={-1}>Statistics</h1>
      <p>Based on your current saved entries and progress. Each chart scales to its largest count.</p>
      {data === undefined ? <p role="status">Loading statistics…</p> : data === null ? <p role="alert">Local storage unavailable.</p>
        : (['anime','manga','character'] as const).map((kind) => <Summary key={kind} kind={kind} rows={data[kind]} />)}
    </div>
  )
}
