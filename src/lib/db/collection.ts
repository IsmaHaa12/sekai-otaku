import type { Table } from 'dexie'
import type { MediaKind, MetadataSummary } from '../api/metadata'
import { db } from './database'
import type { AnimeEntry, MangaEntry, CharacterEntry } from './database'

export const statuses = {
  anime: { watching: 'Watching', completed: 'Completed', on_hold: 'On Hold', dropped: 'Dropped', plan_to_watch: 'Plan to Watch' },
  manga: { reading: 'Reading', completed: 'Completed', on_hold: 'On Hold', dropped: 'Dropped', plan_to_read: 'Plan to Read' },
}
export const tiers = ['S', 'A', 'B', 'C', 'D']
export const standardTags = ['Waifu', 'Husbando', 'Favorite']
type Personal = AnimeEntry | MangaEntry | CharacterEntry
export type Saved = {
  kind: MediaKind
  entry: Personal
  snapshot?: MetadataSummary
  title: string
}
export type Counter = 'episodesWatched' | 'chaptersRead' | 'volumesRead'
export const counters = {
  episodesWatched: 'Episodes', chaptersRead: 'Chapters', volumesRead: 'Volumes',
}

export function progress(entry: Personal, snapshot?: MetadataSummary) {
  if ('episodesWatched' in entry) {
    return [{ field: 'episodesWatched' as const, value: entry.episodesWatched,
      total: snapshot?.kind === 'anime' ? snapshot.totalEpisodes : null }]
  }
  if ('chaptersRead' in entry) {
    const manga = snapshot?.kind === 'manga' ? snapshot : undefined
    return [
      { field: 'chaptersRead' as const, value: entry.chaptersRead, total: manga?.totalChapters ?? null },
      { field: 'volumesRead' as const, value: entry.volumesRead, total: manga?.totalVolumes ?? null },
    ]
  }
  return []
}

export function tagsOf(entry: CharacterEntry) {
  const tags = entry.tags ?? (entry.category ? [entry.category] : [])
  return tags.map((tag) => standardTags.find((name) => name.toLowerCase() === tag.toLowerCase()) ?? tag)
}

function table(kind: MediaKind): Table<Personal, number> {
  return db.table({ anime: 'animeEntries', manga: 'mangaEntries', character: 'characterEntries' }[kind])
}

export async function readCollection(kind: MediaKind): Promise<Saved[]> {
  const entries = table(kind)
  return db.transaction('r', entries, db.metadataSnapshots, async () => {
    const rows = await entries.toArray()
    const snapshots = await db.metadataSnapshots.where('kind').equals(kind).toArray()
    const byId = new Map(snapshots.map((item) => [item.malId, item]))
    return rows.map((entry) => ({
      kind, entry, snapshot: byId.get(entry.malId), title: byId.get(entry.malId)?.title ?? `MAL #${entry.malId}`,
    })).sort((a, b) => b.entry.updatedAt.localeCompare(a.entry.updatedAt))
  })
}

export async function saveMetadata(item: MetadataSummary, refreshOnly = false) {
  const { kind, malId, title, imageUrl, sourceUrl, format } = item
  const entries = table(kind)
  await db.transaction('rw', entries, db.metadataSnapshots, async () => {
    const existing = await entries.get(malId)
    if (!existing && refreshOnly) return
    const old = await db.metadataSnapshots.get([kind, malId])
    const common = { malId, title, imageUrl: imageUrl ?? old?.imageUrl ?? null, sourceUrl, format: format ?? old?.format }
    if (kind === 'anime') {
      const previous = old?.kind === kind ? old : undefined
      await db.metadataSnapshots.put({ ...common, kind, genres: item.genres.length ? item.genres : previous?.genres ?? [],
        episodeMinutes: item.episodeMinutes ?? previous?.episodeMinutes,
        totalEpisodes: item.totalEpisodes ?? previous?.totalEpisodes ?? null })
    } else if (kind === 'manga') {
      const previous = old?.kind === kind ? old : undefined
      await db.metadataSnapshots.put({ ...common, kind, genres: item.genres.length ? item.genres : previous?.genres ?? [],
        totalVolumes: item.totalVolumes ?? previous?.totalVolumes ?? null,
        totalChapters: item.totalChapters ?? previous?.totalChapters ?? null })
    } else {
      await db.metadataSnapshots.put({ ...common, kind,
        appearances: item.appearances ?? (old?.kind === kind ? old.appearances : undefined) })
    }
    if (existing) {
      if (!refreshOnly && 'favorite' in existing && !existing.favorite) {
        await entries.put({ ...existing, favorite: true, updatedAt: new Date().toISOString() })
      }
      return
    }
    const now = new Date().toISOString()
    const base = { malId, notes: '', createdAt: now, updatedAt: now }
    if (kind === 'character') await db.characterEntries.add({ ...base, favorite: true, category: null, tier: null, tags: [] })
    if (kind === 'anime') await db.animeEntries.add({ ...base, status: 'watching', score: null, episodesWatched: 0 })
    if (kind === 'manga') await db.mangaEntries.add({ ...base, status: 'reading', score: null, chaptersRead: 0, volumesRead: 0 })
  })
}

export class CollectionError extends Error {}

export type Edits = {
  status?: string
  notes?: string
  score?: number | null
  tags?: string[]
  tier?: string | null
} & Partial<Record<Counter, number>>

type Change = { edits: Edits; original: Personal } | { field: Counter; delta: 1 | -1 } | { remove: Personal }

export async function changeEntry(kind: MediaKind, malId: number, change: Change) {
  const entries = table(kind)
  return db.transaction('rw', entries, db.metadataSnapshots, async () => {
    const current = await entries.get(malId)
    const conflict = new CollectionError('This entry changed. Close the editor and reopen it to see the latest values.')
    if (!current) throw conflict
    if ('remove' in change) {
      if (JSON.stringify(current) !== JSON.stringify(change.remove)) throw conflict
      await entries.delete(malId)
      await db.metadataSnapshots.delete([kind, malId])
      return
    }
    const snapshot = await db.metadataSnapshots.get([kind, malId])
    const fields = progress(current, snapshot)
    let edits: Edits
    if ('field' in change) {
      const counter = fields.find(({ field }) => field === change.field)
      if (!counter) throw new CollectionError('Invalid progress field.')
      edits = { [change.field]: counter.value + change.delta }
    } else {
      edits = change.edits
      for (const key of Object.keys(edits)) {
        if (JSON.stringify(Reflect.get(current, key)) !== JSON.stringify(Reflect.get(change.original, key))) throw conflict
      }
    }
    const next = { ...current, updatedAt: new Date().toISOString() }
    if (edits.notes !== undefined) {
      if (edits.notes.length > 100_000) throw new CollectionError('Notes must fit within 100,000 characters.')
      next.notes = edits.notes
    }
    if ('favorite' in next) {
      if (edits.tier !== undefined) {
        if (edits.tier !== null && !tiers.includes(edits.tier)) throw new CollectionError('Invalid tier.')
        next.tier = edits.tier as CharacterEntry['tier']
      }
      if (edits.tags) {
        const tags = new Map<string, string>()
        for (const raw of edits.tags) {
          const tag = raw.trim()
          if (tag) tags.set(tag.toLowerCase(), tag)
        }
        next.tags = [...tags.values()]
        if (next.tags.length > 100 || next.tags.some((tag) => tag.length > 120)) {
          throw new CollectionError('Use up to 100 tags of 120 characters each.')
        }
        next.category = tags.has('waifu') ? 'waifu' : tags.has('husbando') ? 'husbando' : null
      }
    } else {
      if (edits.score !== undefined) {
        const score = edits.score
        if (score !== null && (!Number.isInteger(score) || score < 1 || score > 10)) throw new CollectionError('Choose a rating from 1 to 10.')
        next.score = score
      }
      if (edits.status !== undefined) {
        const choices = 'episodesWatched' in next ? statuses.anime : statuses.manga
        if (!Object.hasOwn(choices, edits.status)) throw new CollectionError('Invalid status.')
        next.status = edits.status as typeof next.status
      }
      for (const { field, total, value } of fields) {
        const requested = edits[field]
        if (requested === undefined) continue
        if (!Number.isSafeInteger(requested) || requested < 0 || (total !== null && requested > total && requested >= value)) {
          throw new CollectionError(`Check the progress for ${counters[field].toLowerCase()}.`)
        }
        Object.assign(next, { [field]: requested })
      }
    }
    await entries.put(next)
  })
}
