import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, expect, it } from 'vitest'
import { db, schemaV1 } from './database'
import { changeEntry, readCollection, saveMetadata, tagsOf } from './collection'
import type { MetadataSummary } from '../api/metadata'

const base = { malId: 7, title: 'Fixture', imageUrl: null, sourceUrl: 'https://myanimelist.net/anime/7' }
const anime: MetadataSummary = { ...base, kind: 'anime', genres: [], totalEpisodes: 10 }
const manga: MetadataSummary = { ...base, kind: 'manga', genres: [], totalChapters: null, totalVolumes: null }
const character: MetadataSummary = { ...base, kind: 'character' }

afterEach(async () => {
  await db.delete()
  await db.open()
  db.close({ disableAutoOpen: false })
})

it('adds each MAL identity once and removes only its own snapshot', async () => {
  await Promise.all([anime, manga, character, character, anime].map((item) => saveMetadata(item)))
  expect(await db.metadataSnapshots.count()).toBe(3)
  expect(await db.characterEntries.count()).toBe(1)
  expect(await db.animeEntries.count()).toBe(1)
  const [row] = await readCollection('anime')
  await changeEntry('anime', 7, { remove: row!.entry })
  expect(await db.animeEntries.count()).toBe(0)
  expect(await db.metadataSnapshots.count()).toBe(2)
  expect(await db.mangaEntries.count()).toBe(1)
})

it('serializes concurrent increments and enforces progress boundaries', async () => {
  await saveMetadata(anime)
  const step = (delta: 1 | -1) => changeEntry('anime', 7, { field: 'episodesWatched', delta })
  await expect(step(-1)).rejects.toThrow()
  await Promise.all(Array.from({ length: 10 }, () => step(1)))
  await expect(step(1)).rejects.toThrow()
  expect((await db.animeEntries.get(7))?.episodesWatched).toBe(10)
  await saveMetadata({ ...anime, totalEpisodes: 5, title: 'Corrected' }, true)
  await expect(step(1)).rejects.toThrow()
  await step(-1)
  expect((await db.animeEntries.get(7))?.episodesWatched).toBe(9)
})

it('preserves independent progress, rating, status and notes on refresh and reopen', async () => {
  await saveMetadata(manga)
  const original = (await db.mangaEntries.get(7))!
  const edits = { volumesRead: 20, chaptersRead: 123, score: 10, status: 'on_hold', notes: 'Private' }
  await changeEntry('manga', 7, { original, edits })
  await saveMetadata({ ...manga, title: 'Revised', totalVolumes: 20 }, true)
  await saveMetadata(manga)
  db.close()
  await db.open()
  expect(await db.mangaEntries.get(7)).toMatchObject(edits)
  await expect(changeEntry('manga', 7, { field: 'volumesRead', delta: 1 })).rejects.toThrow()
  await changeEntry('manga', 7, { field: 'chaptersRead', delta: 1 })
  expect(await db.mangaEntries.get(7)).toMatchObject({ chaptersRead: 124, volumesRead: 20 })
  await expect(changeEntry('manga', 7, { original, edits: { notes: 'Stale' } })).rejects.toThrow()
})

it('rejects invalid edits and rolls back both tables on transaction failure', async () => {
  await saveMetadata(anime)
  const original = (await db.animeEntries.get(7))!
  for (const edits of [{ score: 0 }, { score: 11 }, { status: 'reading' }, { episodesWatched: 0.5 }]) {
    await expect(changeEntry('anime', 7, { original, edits })).rejects.toThrow()
  }
  await expect(db.transaction('rw', db.animeEntries, db.metadataSnapshots, async () => {
    await changeEntry('anime', 7, { remove: original })
    throw new Error('Rollback fixture')
  })).rejects.toThrow('Rollback fixture')
  expect(await db.animeEntries.get(7)).toEqual(original)
  expect(await db.metadataSnapshots.count()).toBe(1)
})

it('migrates a v1 character and persists multiple tags and tier across reload', async () => {
  await db.delete()
  const old = new Dexie(db.name)
  old.version(1).stores(schemaV1)
  await old.table('characterEntries').add({ malId: 7, tier: 'A', category: 'waifu', notes: 'Original',
    favorite: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' })
  old.close()
  await db.open()
  const original = (await db.characterEntries.get(7))!
  expect(tagsOf(original)).toEqual(['Waifu'])
  await changeEntry('character', 7, { original, edits: { tier: 'S', tags: ['Waifu', 'Fantasy', 'fantasy'] } })
  await saveMetadata(character)
  db.close()
  await db.open()
  expect(await db.characterEntries.get(7)).toMatchObject({ tier: 'S', favorite: true, tags: ['Waifu', 'fantasy'], notes: 'Original' })
})
