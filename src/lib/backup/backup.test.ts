import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import { readCollection, saveMetadata } from '../db/collection'
import { defaults, savePreferences } from '../db/preferences'
import { pick, summarize } from '../../features/statistics'
import { exportBackup, maxBytes, previewBackup } from './backup'

afterEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
  await db.open()
})

const file = (value: unknown) => new Blob([JSON.stringify(value)])
const base = { malId: 7, title: 'Sky', imageUrl: null }
const genres = [{ malId: 1, name: 'Drama' }]
const anime = { ...base, kind: 'anime' as const, sourceUrl: 'https://myanimelist.net/anime/7',
  totalEpisodes: 12, genres, episodeMinutes: 24 }
async function seed() {
  await saveMetadata(anime)
  await saveMetadata({ ...base, kind: 'manga', sourceUrl: 'https://myanimelist.net/manga/7',
    totalChapters: null, totalVolumes: null, genres })
  const work = { kind: 'anime' as const, malId: 7, title: 'Sky', context: 'Main' }
  await saveMetadata({ ...base, kind: 'character', sourceUrl: 'https://myanimelist.net/character/7',
    appearances: [work, work] })
  await db.animeEntries.update(7, { episodesWatched: 4, score: 9, notes: '<i>Hi</i>' })
  await db.mangaEntries.update(7, { chaptersRead: 22, volumesRead: 2, score: 8 })
  await db.characterEntries.update(7, { tier: 'S', tags: ['Favorite', 'Pilot'] })
  await savePreferences({ ...defaults, density: 'compact', displayName: 'Kai', anime: false })
  return JSON.parse(await exportBackup())
}

it('round trips all three namespaces, snapshots and settings without a provider', async () => {
  const data = await seed()
  await db.delete()
  await db.open()
  const preview = await previewBackup(file(data))
  expect(preview.errors).toEqual([])
  await preview.commit('merge')
  expect(JSON.parse(await exportBackup())).toEqual({ ...data, exportedAt: expect.any(String) })
  await savePreferences()
  expect(await db.settings.count()).toBe(0)
  expect(JSON.parse(await exportBackup())).toEqual({ ...data, preferences: [], exportedAt: expect.any(String) })
})

it('rejects invalid, oversized and future files before writing', async () => {
  await expect(previewBackup(new Blob(['{']))).rejects.toThrow(/JSON/)
  await expect(previewBackup(file({ characters: [{ tags: Array(101).fill('a') }] }))).rejects.toThrow(/Too many tags/)
  await expect(previewBackup(file({ anime: Array(50_001).fill(0) }))).rejects.toThrow(/Too many records/)
  await expect(previewBackup(file({}))).rejects.toThrow(/structure/)
  await expect(previewBackup(file({ schemaVersion: 2 }))).rejects.toThrow(/version/)
  await expect(previewBackup(new Blob([new Uint8Array(maxBytes + 1)]))).rejects.toThrow(/MiB/)
})

it('blocks duplicate keys, unsafe URLs and invalid personal fields as a whole', async () => {
  const data = await seed()
  data.anime.push(data.anime[0])
  data.preferences.push(data.preferences[0])
  data.manga[0].chaptersRead = -1
  data.characters[0].tier = 'X'
  data.snapshots[0].imageUrl = 'https://example.com/tracker'
  const preview = await previewBackup(file(data))
  expect(preview.errors.filter(e => e.includes('duplicates'))).toHaveLength(2)
  expect(preview.errors.join(' ')).toMatch(/chaptersRead.*tier.*imageUrl/)
  await expect(preview.commit('replace', true)).rejects.toThrow(/Invalid/)
  expect((await db.mangaEntries.get(7))?.chaptersRead).toBe(22)
})

it('merges only additions, detects stale previews and requires explicit replacement', async () => {
  const data = await seed()
  data.anime[0].score = 2
  data.anime.push({ ...data.anime[0], malId: 8 })
  data.preferences = [{ key: 'displayName', value: 'Guest' }]
  const first = await previewBackup(file(data))
  expect(first.counts[0]).toEqual({ key: 'anime', count: 2, conflicts: 1 })
  await db.animeEntries.update(7, { notes: 'local' })
  await expect(first.commit('replace', true)).rejects.toThrow(/changed/)
  await expect(first.commit('merge')).rejects.toThrow(/changed/)
  const next = await previewBackup(file(data))
  await expect(next.commit('replace')).rejects.toThrow(/Confirm/)
  await next.commit('merge')
  expect(await db.animeEntries.count()).toBe(2)
  expect(await db.animeEntries.get(7)).toMatchObject({ notes: 'local', score: 9 })
  expect((await db.settings.get('displayName'))?.value).toBe('Kai')
  data.anime.pop()
  await (await previewBackup(file(data))).commit('replace', true)
  expect(await db.animeEntries.count()).toBe(1)
  expect((await db.animeEntries.get(7))?.score).toBe(2)
  expect(await db.settings.toArray()).toEqual(data.preferences)
})

it('rolls back clears and all previous writes if the final table fails', async () => {
  const original = await seed()
  const preview = await previewBackup(file({ ...original, anime: [], snapshots: [] }))
  vi.spyOn(db.settings, 'bulkAdd').mockRejectedValueOnce(new Error('write failed'))
  await expect(preview.commit('replace', true)).rejects.toThrow(/write failed/)
  expect(JSON.parse(await exportBackup())).toEqual({ ...original, exportedAt: expect.any(String) })
})

it('counts current progress, missing metadata, rated scores and distinct appearances', async () => {
  const data = await seed()
  await db.animeEntries.add({ ...data.anime[0], malId: 9, score: null, episodesWatched: 3 })
  const stats = summarize(await readCollection('anime'), 'anime')
  expect(stats).toMatchObject({ episodes: 7, covered: 1, timed: 4, minutes: 96, average: '9.00' })
  expect(stats.distribution.get('Watching')).toBe(2)
  expect(stats.topics.get('Drama')).toBe(4)
  const books = summarize(await readCollection('manga'), 'manga')
  expect(books).toMatchObject({ chapters: 22, volumes: 2, average: '8.00' })
  expect(books.topics.get('Drama')).toBe(1)
  const people = summarize(await readCollection('character'), 'character')
  expect(people.distribution.get('S')).toBe(1)
  expect(people.topics.get('Pilot')).toBe(1)
  expect(people.works.get('anime/7')).toBe(1)
  expect(summarize([], 'anime').average).toBe('Unrated')
})

it('picks only planned titles or favorites', async () => {
  await seed()
  expect(pick(await readCollection('anime'))).toBeUndefined()
  await db.animeEntries.update(7, { status: 'plan_to_watch' })
  await db.mangaEntries.update(7, { status: 'plan_to_read' })
  for (const kind of ['anime','manga','character'] as const) {
    expect(pick(await readCollection(kind), () => 0)?.entry.malId).toBe(7)
  }
  await db.characterEntries.update(7, { favorite: false })
  expect(pick(await readCollection('character'))).toBeUndefined()
})
