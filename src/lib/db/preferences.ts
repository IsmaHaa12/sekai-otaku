import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './database'

export const defaults = {
  displayName: '', anime: true, manga: true, character: true, picker: true,
  catalogue: 'provider', collection: 'default', density: 'comfortable',
}
export type Preferences = typeof defaults
export const keys = Object.keys(defaults) as (keyof Preferences)[]

export function usePreferences() {
  return useLiveQuery(async () => {
    const records = await db.settings.bulkGet(keys).catch(() => [])
    const values = records.flatMap((row) => row ? [[row.key, row.value]] : [])
    return { ...defaults, ...Object.fromEntries(values) } as Preferences
  }, [], defaults)
}

export function savePreferences(values?: Preferences) {
  return db.transaction('rw', db.settings, async () => {
    if (!values) await db.settings.bulkDelete(keys)
    else await db.settings.bulkPut(keys.map((key) => ({ key, value: values[key] })))
  })
}
