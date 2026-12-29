import Dexie from 'dexie'
import type { Table } from 'dexie'
import type { MediaKind, MetadataSummary } from '../api/metadata'

interface LocalEntry {
  malId: number
  notes: string
  createdAt: string
  updatedAt: string
}

type SharedStatus = 'completed' | 'on_hold' | 'dropped'

export interface AnimeEntry extends LocalEntry {
  status: SharedStatus | 'watching' | 'plan_to_watch'
  episodesWatched: number
  score: number | null
}

export interface MangaEntry extends LocalEntry {
  status: SharedStatus | 'reading' | 'plan_to_read'
  chaptersRead: number
  volumesRead: number
  score: number | null
}

export interface CharacterEntry extends LocalEntry {
  tags?: string[]
  favorite: boolean
  tier: 'S' | 'A' | 'B' | 'C' | 'D' | null
  category: 'waifu' | 'husbando' | 'other' | null
}

interface Setting {
  key: string
  value: string | number | boolean | null
}

export const schemaV1 = {
  animeEntries: 'malId',
  mangaEntries: 'malId',
  characterEntries: 'malId',
  metadataSnapshots: '[kind+malId]',
  settings: 'key',
} as const

export class SekaiDatabase extends Dexie {
  declare animeEntries: Table<AnimeEntry, number>
  declare mangaEntries: Table<MangaEntry, number>
  declare characterEntries: Table<CharacterEntry, number>
  declare metadataSnapshots: Table<MetadataSummary, [MediaKind, number]>
  declare settings: Table<Setting, string>

  constructor(name = 'sekai-otaku') {
    super(name)
    this.version(1).stores(schemaV1)
    this.version(2).stores({ characterEntries: 'malId, *tags' }).upgrade(async (transaction) => {
      await transaction.table<CharacterEntry>('characterEntries').toCollection().modify((entry) => {
        entry.tags ??= entry.category ? [entry.category] : []
      })
    })
  }
}

export const db = new SekaiDatabase()
