import { expect, it } from 'vitest'
import { browseParams, defaults, readBrowse } from './discoveryFilters'

it('canonicalizes shared links and removes default values', () => {
  const params = new URLSearchParams('page=01&genres=10,1,10&list=browse-anime&sort=popular&minScore=7.0')
  const result = readBrowse('anime', params)!
  expect(result.filters.genres).toEqual([1, 10])
  expect(browseParams('anime', result.filters, result.page).toString()).toBe('list=browse-anime&genres=1%2C10&minScore=7')
  expect(browseParams('manga', defaults).toString()).toBe('list=browse-manga')
})

it('round trips every filter with pagination', () => {
  const filters = { genres: [1, 45], status: 'hiatus', format: 'manhwa', minScore: 7.5, year: 2020, sort: 'latest' as const }
  expect(readBrowse('manga', browseParams('manga', filters, 3))).toEqual({ filters, page: 3 })
})

it.each(['page=0', 'page=20001', 'page=1.5', 'format=manhwa', 'year=2e03', 'minScore=11', 'sort=constructor',
  'genres=1,,2', 'genres=-1', 'genres=0', 'genres=9007199254740992', 'genres=1&genres=10',
  'status=publishing', 'sfw=false', 'genres_mode=or'])('rejects invalid anime query %s', query => {
  expect(readBrowse('anime', new URLSearchParams('list=browse-anime&' + query))).toBeNull()
})
