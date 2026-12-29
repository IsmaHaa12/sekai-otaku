import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { schemaV1, SekaiDatabase } from './database'
import type { AnimeEntry, CharacterEntry, MangaEntry } from './database'
import type { MetadataSummary } from '../api/metadata'

const timestamp = '2026-12-29T00:00:00.000Z'
const personal = { malId: 42, notes: 'Private notes', createdAt: timestamp, updatedAt: timestamp }
const anime: AnimeEntry = { ...personal, status: 'watching', episodesWatched: 9, score: 8 }
const manga: MangaEntry = { ...personal, status: 'reading', chaptersRead: 13, volumesRead: 2, score: null }
const character: CharacterEntry = { ...personal, favorite: true, tier: 'S', category: null }

const snapshot: MetadataSummary = {
  kind: 'anime', malId: 42, title: 'Test anime', totalEpisodes: null, genres: [],
  sourceUrl: 'https://myanimelist.net/anime/42', imageUrl: null,
}

let database: SekaiDatabase

beforeEach(() => { database = new SekaiDatabase(`sekai-test-${crypto.randomUUID()}`) })
afterEach(() => database.delete())

describe('versioned local storage', () => {
  it('persists private data across reopen and keeps matching MAL IDs separate', async () => {
    await database.animeEntries.add(anime)
    await database.mangaEntries.add(manga)
    await database.characterEntries.add(character)
    await database.settings.put({ key: 'display', value: 'system' })
    database.close()
    await database.open()

    expect(await database.animeEntries.get(42)).toEqual(anime)
    expect(await database.mangaEntries.get(42)).toEqual(manga)
    expect(await database.characterEntries.get(42)).toEqual(character)
    expect(await database.settings.get('display')).toMatchObject({ value: 'system' })
    expect(await database.metadataSnapshots.count()).toBe(0)
    await expect(database.animeEntries.add(anime)).rejects.toMatchObject({ name: 'ConstraintError' })
  })

  it('upserts metadata independently of progress, ratings, favorites, tiers and notes', async () => {
    await database.animeEntries.add(anime)
    await database.mangaEntries.add(manga)
    await database.characterEntries.add(character)
    const characterSnapshot: MetadataSummary = {
      kind: 'character', malId: 42, title: 'Test character',
      sourceUrl: 'https://myanimelist.net/character/42', imageUrl: null,
    }
    await database.metadataSnapshots.put(characterSnapshot)
    await database.metadataSnapshots.put(snapshot)
    await database.metadataSnapshots.put({ ...snapshot, title: 'Updated title', totalEpisodes: 5 })

    expect(await database.metadataSnapshots.count()).toBe(2)
    expect(await database.metadataSnapshots.get(['anime', 42])).toMatchObject({ title: 'Updated title', totalEpisodes: 5 })
    expect(await database.metadataSnapshots.get(['character', 42])).toEqual(characterSnapshot)
    expect(await database.animeEntries.get(42)).toEqual(anime)
    expect(await database.mangaEntries.get(42)).toEqual(manga)
    expect(await database.characterEntries.get(42)).toEqual(character)
  })

  it('preserves existing rows in an additive future schema upgrade', async () => {
    await database.animeEntries.add(anime)
    await database.mangaEntries.add(manga)
    await database.characterEntries.add(character)
    await database.metadataSnapshots.put(snapshot)
    database.close()

    const next = new Dexie(database.name)
    next.version(1).stores(schemaV1)
    next.version(3).stores({ ...schemaV1, animeEntries: 'malId, status', characterEntries: 'malId, *tags' }).upgrade(async (transaction) => {
      await transaction.table('settings').put({ key: 'migration-fixture', value: true })
    })
    try {
      await next.open()
      expect(next.verno).toBe(3)
      expect(await next.table('animeEntries').where('status').equals('watching').first()).toEqual(anime)
      expect(await next.table('mangaEntries').get(42)).toEqual(manga)
      expect(await next.table('characterEntries').get(42)).toEqual(character)
      expect(await next.table('metadataSnapshots').get(['anime', 42])).toEqual(snapshot)
      expect(await next.table('settings').get('migration-fixture')).toMatchObject({ value: true })
    } finally {
      next.close()
    }
  })

  it('rolls back a failed future upgrade without resetting the database', async () => {
    await database.animeEntries.add(anime)
    database.close()

    const next = new Dexie(database.name)
    next.version(1).stores(schemaV1)
    next.version(3).stores(schemaV1).upgrade(async (transaction) => {
      await transaction.table('animeEntries').delete(42)
      throw new Error('Migration fixture failed')
    })
    try {
      await expect(next.open()).rejects.toThrow('Migration fixture failed')
    } finally {
      next.close()
    }
    await database.open()
    expect(database.verno).toBe(2)
    expect(await database.animeEntries.get(42)).toEqual(anime)
  })
})
