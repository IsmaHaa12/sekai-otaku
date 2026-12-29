import { statuses, tagsOf, tiers } from '../lib/db/collection'
import type { Saved } from '../lib/db/collection'
import type { MediaKind } from '../lib/api/metadata'

function increment(map: Map<string, number>, key: string, amount = 1) {
  map.set(key, (map.get(key) ?? 0) + amount)
}

export function summarize(rows: Saved[], kind: MediaKind) {
  const labels = kind === 'character' ? [...tiers, 'Unranked'] : Object.values(statuses[kind])
  const distribution = new Map(labels.map((label) => [label, 0]))
  const topics = new Map<string, number>()
  const works = new Map<string, number>()
  const titles = new Map<string, string>()
  let episodes = 0
  let chapters = 0
  let volumes = 0
  let minutes = 0
  let timed = 0
  let rated = 0
  let sum = 0
  let covered = 0
  for (const { entry, snapshot } of rows) {
    if ('favorite' in entry) {
      increment(distribution, entry.tier ?? 'Unranked')
      for (const tag of new Set(tagsOf(entry))) increment(topics, tag)
      if (snapshot?.kind === 'character' && snapshot.appearances?.length) {
        covered++
        const seen = new Set<string>()
        for (const work of snapshot.appearances) {
          const key = work.kind + '/' + work.malId
          if (seen.has(key)) continue
          seen.add(key)
          increment(works, key)
          titles.set(key, work.title + ' · ' + work.kind)
        }
      }
      continue
    }
    if (entry.score !== null) {
      rated++
      sum += entry.score
    }
    if ('episodesWatched' in entry) {
      increment(distribution, statuses.anime[entry.status])
      episodes += entry.episodesWatched
      if (snapshot?.kind === 'anime' && snapshot.episodeMinutes) {
        minutes += entry.episodesWatched * snapshot.episodeMinutes
        timed += entry.episodesWatched
      }
    } else {
      increment(distribution, statuses.manga[entry.status])
      chapters += entry.chaptersRead
      volumes += entry.volumesRead
    }
    if (snapshot && snapshot.kind !== 'character' && snapshot.genres.length) {
      covered++
      const weight = 'episodesWatched' in entry ? entry.episodesWatched : 1
      if (weight) for (const genre of new Set(snapshot.genres.map(({ name }) => name))) increment(topics, genre, weight)
    }
  }
  return { distribution, topics, works, titles, episodes, chapters, volumes, minutes, timed, covered,
    rated, average: rated ? (sum / rated).toFixed(2) : 'Unrated' }
}

export function pick(rows: Saved[], random = Math.random) {
  const pool = rows.filter(({ entry }) => 'favorite' in entry ? entry.favorite
    : entry.status === 'plan_to_watch' || entry.status === 'plan_to_read')
  return pool[Math.floor(random() * pool.length)]
}
