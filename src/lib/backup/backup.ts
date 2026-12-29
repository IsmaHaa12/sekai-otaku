import { z } from 'zod'
import { db } from '../db/database'
import { keys } from '../db/preferences'

export const maxBytes = 10 * 1024 * 1024
const id = z.int().positive()
const count = z.int().nonnegative()
const date = z.iso.datetime()
const score = z.int().min(1).max(10).nullable()
const name = z.string().min(1).max(1024)
const common = { malId: id, createdAt: date, updatedAt: date, notes: z.string().max(100_000) }
const anime = z.strictObject({ ...common, score, episodesWatched: count,
  status: z.enum(['watching', 'completed', 'on_hold', 'dropped', 'plan_to_watch']) })
const manga = z.strictObject({ ...common, score, chaptersRead: count, volumesRead: count,
  status: z.enum(['reading', 'completed', 'on_hold', 'dropped', 'plan_to_read']) })
const character = z.strictObject({ ...common, favorite: z.boolean(), tier: z.enum(['S','A','B','C','D']).nullable(),
  category: z.enum(['waifu','husbando','other']).nullable(), tags: z.array(z.string().trim().min(1).max(120)).max(100).optional() })
const image = z.url({ protocol: /^https$/, hostname: /^cdn\.myanimelist\.net$/ })
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return !url.username && !url.password && !url.port
  })
const base = { malId: id, title: name, sourceUrl: z.string().max(2048), imageUrl: image.nullable(),
  format: z.string().max(100).nullish() }
const genres = z.array(z.strictObject({ malId: id, name })).max(100)
const snapshot = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('anime'), genres, totalEpisodes: count.nullable(),
    episodeMinutes: z.int().positive().max(1440).optional() }),
  z.strictObject({ ...base, kind: z.literal('manga'), genres, totalChapters: count.nullable(), totalVolumes: count.nullable() }),
  z.strictObject({ ...base, kind: z.literal('character'), appearances: z.array(z.strictObject({
    kind: z.enum(['anime','manga']), malId: id, title: name, context: z.string().max(256).nullable(),
  })).max(5000).optional() }),
]).refine((row) => row.sourceUrl === `https://myanimelist.net/${row.kind}/${row.malId}`, 'Unexpected source link')
const setting = z.union([
  z.strictObject({ key: z.literal('displayName'), value: z.string().max(60) }),
  z.strictObject({ key: z.enum(['anime','manga','character','picker']), value: z.boolean() }),
  z.strictObject({ key: z.literal('density'), value: z.enum(['compact','comfortable']) }),
  z.strictObject({ key: z.literal('catalogue'), value: z.enum(['provider','name']) }),
  z.strictObject({ key: z.literal('collection'), value: z.enum(['default','name','added','oldest','updated']) }),
])
const list = z.array(z.unknown()).max(50_000)
const envelope = z.strictObject({
  schemaVersion: z.literal(1), exportedAt: date, anime: list, manga: list, characters: list, snapshots: list, preferences: list,
})

function validate(raw: unknown) {
  // Avoid constructing millions of validation issues from a small file of nested arrays.
  if (raw && typeof raw === 'object') {
    for (const key of ['anime', 'manga', 'characters', 'snapshots', 'preferences']) {
      const rows: unknown = Reflect.get(raw, key)
      if (!Array.isArray(rows)) continue
      if (rows.length > 50_000) throw new Error('Too many records in ' + key + '.')
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue
        for (const field of ['tags', 'genres', 'appearances']) {
          const values: unknown = Reflect.get(row, field)
          if (Array.isArray(values) && values.length > (field === 'appearances' ? 5000 : 100)) {
            throw new Error('Too many ' + field + ' in ' + key + '.')
          }
        }
      }
    }
  }
  const parsed = envelope.safeParse(raw)
  if (!parsed.success) {
    if (raw && typeof raw === 'object' && 'schemaVersion' in raw && raw.schemaVersion !== 1) {
      throw new Error('Unsupported backup version. This app reads version 1.')
    }
    throw new Error('Invalid backup structure or export date.')
  }
  const errors: string[] = []
  function records<T>(label: string, values: unknown[], schema: z.ZodType<T>, identity: (row: T) => string) {
    const rows: T[] = []
    const seen = new Set<string>()
    values.forEach((value, index) => {
      const record = schema.safeParse(value)
      const position = `${label} #${index + 1}`
      if (!record.success) {
        const issue = record.error.issues[0]
        errors.push(`${position} has an invalid ${issue?.path.join('.') || 'record'}.`)
        return
      }
      const key = identity(record.data)
      if (seen.has(key)) errors.push(`${position} duplicates ${key}.`)
      else rows.push(record.data)
      seen.add(key)
    })
    return rows
  }
  const data = parsed.data
  const byId = (row: { malId: number }) => String(row.malId)
  const entries = {
    anime: records('Anime', data.anime, anime, byId),
    manga: records('Manga', data.manga, manga, byId),
    characters: records('Character', data.characters, character, byId),
    preferences: records('Preference', data.preferences, setting, (row) => row.key),
    snapshots: records('Snapshot', data.snapshots, snapshot, (row) => row.kind + '/' + row.malId),
  }
  const ids = {
    anime: new Set(entries.anime.map(byId)), manga: new Set(entries.manga.map(byId)),
    character: new Set(entries.characters.map(byId)),
  }
  entries.snapshots = entries.snapshots.filter((row) => {
    if (ids[row.kind].has(byId(row))) return true
    errors.push(`Unmatched ${row.kind} snapshot #${row.malId}.`)
    return false
  })
  return { entries, errors, exportedAt: data.exportedAt }
}

async function readLocal() {
  const [anime, manga, characters, snapshots, preferences] = await Promise.all([
    db.animeEntries.toArray(), db.mangaEntries.toArray(), db.characterEntries.toArray(),
    db.metadataSnapshots.toArray(), db.settings.bulkGet(keys),
  ])
  return { anime, manga, characters, snapshots, preferences: preferences.filter((row) => row !== undefined) }
}

export async function exportBackup() {
  const data = await db.transaction('r', db.tables, readLocal)
  const payload = { schemaVersion: 1, exportedAt: new Date().toISOString(), ...data }
  const text = JSON.stringify(payload)
  if (new Blob([text]).size > maxBytes) throw new Error('Backup exceeds the 10 MiB limit.')
  const { errors } = validate(payload)
  if (errors.length) throw new Error('Export blocked. ' + errors[0])
  return text
}

export async function previewBackup(file: Blob) {
  if (file.size > maxBytes) throw new Error('File exceeds the 10 MiB limit.')
  const raw = await file.text()
  let payload: unknown
  try { payload = JSON.parse(raw) } catch { throw new Error('Cannot read JSON. Choose a valid backup file.') }
  const { entries, errors, exportedAt } = validate(payload)
  const local = await db.transaction('r', db.tables, readLocal)
  const existing = {
    anime: new Set(local.anime.map((row) => row.malId)),
    manga: new Set(local.manga.map((row) => row.malId)),
    character: new Set(local.characters.map((row) => row.malId)),
    preferences: new Set(local.preferences.map((row) => row.key)),
  }
  const additions = {
    anime: entries.anime.filter((row) => !existing.anime.has(row.malId)),
    manga: entries.manga.filter((row) => !existing.manga.has(row.malId)),
    characters: entries.characters.filter((row) => !existing.character.has(row.malId)),
    preferences: entries.preferences.filter((row) => !existing.preferences.has(row.key)),
    snapshots: entries.snapshots.filter((row) => !existing[row.kind].has(row.malId)),
  }
  const counts = (['anime','manga','characters','preferences','snapshots'] as const).map((key) => ({
    key, count: entries[key].length, conflicts: entries[key].length - additions[key].length,
  }))

  async function commit(mode: 'merge' | 'replace', confirmed = false) {
    if (errors.length) throw new Error('Invalid records block this import.')
    if (mode === 'replace' && !confirmed) throw new Error('Confirm replacement first.')
    await db.transaction('rw', db.tables, async () => {
      const latest = await readLocal()
      if (JSON.stringify(local) !== JSON.stringify(latest)) throw new Error('Local data changed. Preview the file again.')
      if (mode === 'replace') {
        await db.animeEntries.clear()
        await db.mangaEntries.clear()
        await db.characterEntries.clear()
        await db.metadataSnapshots.clear()
        await db.settings.bulkDelete(keys)
      }
      const rows = mode === 'replace' ? entries : additions
      await db.animeEntries.bulkAdd(rows.anime)
      await db.mangaEntries.bulkAdd(rows.manga)
      await db.characterEntries.bulkAdd(rows.characters)
      await db.metadataSnapshots.bulkPut(rows.snapshots)
      await db.settings.bulkAdd(rows.preferences)
    })
  }
  return { counts, errors: Object.freeze(errors), exportedAt, commit }
}
