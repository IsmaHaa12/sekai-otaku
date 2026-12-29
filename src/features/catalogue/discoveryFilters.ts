import { browseSorts, validFilters } from '../../lib/api/metadata'
import type { BrowseFilters, WorkKind } from '../../lib/api/metadata'

export const defaults: BrowseFilters = { genres: [], format: '', status: '', sort: 'popular' }
const keys = new Set(['list', 'genres', 'format', 'status', 'year', 'minScore', 'sort', 'page'])

export function browseParams(kind: WorkKind, filters: BrowseFilters, page = 1) {
  const params = new URLSearchParams({ list: 'browse-' + kind })
  const genres = [...new Set(filters.genres)].sort((a, b) => a - b)
  if (genres.length) params.set('genres', genres.join(','))
  if (filters.format) params.set('format', filters.format)
  if (filters.status) params.set('status', filters.status)
  if (filters.year) params.set('year', String(filters.year))
  if (filters.minScore) params.set('minScore', String(filters.minScore))
  if (filters.sort !== defaults.sort) params.set('sort', filters.sort)
  if (page > 1) params.set('page', String(page))
  return params
}

export function readBrowse(kind: WorkKind, params: URLSearchParams) {
  for (const key of params.keys()) {
    if (!keys.has(key) || params.getAll(key).length !== 1) return null
  }
  const ids = params.get('genres')
  const year = params.get('year')
  const score = params.get('minScore')
  const sort = params.get('sort') ?? defaults.sort
  const page = params.get('page') ?? '1'
  if (params.get('list') !== 'browse-' + kind
    || (ids !== null && (ids.length > 1700 || !/^\d+(,\d+)*$/.test(ids)))
    || (year !== null && !/^\d{4}$/.test(year))
    || (score !== null && !/^\d(?:\.\d)?$/.test(score))
    || !Object.hasOwn(browseSorts, sort)
    || !/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 20_000) return null

  const filters: BrowseFilters = {
    genres: ids ? [...new Set(ids.split(',').map(Number))].sort((a, b) => a - b) : [],
    format: params.get('format') ?? '',
    status: params.get('status') ?? '',
    year: year === null ? undefined : Number(year),
    minScore: score === null ? undefined : Number(score),
    sort: sort as BrowseFilters['sort'],
  }
  return validFilters(kind, filters) ? { filters, page: Number(page) } : null
}
