import { expect, it, vi } from 'vitest'
import { createTenraiProvider } from './tenrai'
import type { BrowseFilters } from './metadata'

const filters: BrowseFilters = { genres: [10, 1], status: 'complete', format: 'tv', minScore: 7.5, year: 2020, sort: 'score' }
const page = { data: [], pagination: { current_page: 2, has_next_page: true, items: { total: 70 } } }
const unfiltered = { ...filters, genres: [] }

it.each([['anime', 41], ['manga', 45]] as const)('fetches only standard %s genres', async (kind, id) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ mal_id: id, name: 'Suspense' }] }))
  expect(await createTenraiProvider(fetcher).getGenres(kind)).toEqual([{ malId: id, name: 'Suspense' }])
  expect(String(fetcher.mock.calls[0]?.[0])).toBe('https://api.tenrai.org/v1/genres/' + kind + '?filter=genres&strict_params=true')
})

it('sends all filters and pagination in one strict SFW request without q', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(page))
  fetcher.mockResolvedValueOnce(Response.json({ data: [{ mal_id: 1, name: 'Action' }, { mal_id: 10, name: 'Fantasy' }] }))
  const api = createTenraiProvider(fetcher)
  await api.getGenres('anime')
  fetcher.mockClear()
  const result = await api.browse('anime', filters, 2)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(String(fetcher.mock.calls[0]?.[0])).toBe('https://api.tenrai.org/v1/anime?strict_params=true&genres=1%2C10&status=complete&year=2020&min_score=7.5&order_by=score&sort=desc&page=2&limit=20&sfw=true&type=tv')
  expect(result).toEqual({ items: [], page: 2, hasNextPage: true, providerTotal: 70 })
})

it('rejects malformed genre lists, mismatched pages and ignored parameters', async () => {
  const item = { mal_id: 1, name: 'Action' }
  for (const data of [[], [item, item], [{ mal_id: -1, name: 'Invalid' }]]) {
    await expect(createTenraiProvider(async () => Response.json({ data })).getGenres('anime')).rejects.toMatchObject({ code: 'invalid-response' })
  }
  for (const response of [Response.json(page), Response.json({ data: [], pagination: { has_next_page: true } }),
    Response.json(page, { headers: { 'X-Ignored-Parameters': 'genres' } })]) {
    await expect(createTenraiProvider(async () => response).browse('anime', unfiltered)).rejects.toMatchObject({ code: 'invalid-response' })
  }
})

it('does not send a cross-media format or cancelled request', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const api = createTenraiProvider(fetcher)
  await expect(api.browse('manga', filters)).rejects.toThrow(RangeError)
  await expect(api.browse('anime', filters, 1, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetcher).not.toHaveBeenCalled()
})

it.each(['anime', 'manga'] as const)('checks both %s classification fields without enabling strict SFW', async kind => {
  const item = { title: 'Example', mal_id: 7 }
  const data = [
    { ...item, genres: [{ mal_id: 9, name: 'Ecchi' }] },
    { ...item, mal_id: 8, genres: [{ mal_id: 12, name: 'Unknown' }] },
    { ...item, mal_id: 9, explicit_genres: [{ mal_id: 49, name: 'Unknown' }] },
    { ...item, mal_id: 10, genres: [{ mal_id: 90, name: 'erotica' }] },
    { ...item, mal_id: 11, explicit_genres: [{ mal_id: 91, name: 'HENTAI' }] },
    { ...item, mal_id: 14, rating: 'R+ - Restricted' },
    { ...item, mal_id: 15, title: 'Another example' },
  ]
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ ...page, data }))
  const result = await createTenraiProvider(fetcher).browse(kind, { ...filters, genres: [], format: '', sort: 'latest' }, 2)
  expect(result.items.map(x => x.malId)).toEqual(kind === 'anime' ? [7, 15] : [7, 14, 15])
  expect(result.hasNextPage).toBe(true)
  const params = new URL(String(fetcher.mock.calls[0]?.[0])).searchParams
  expect(params.get('order_by')).toBe('start_date')
  expect(params.get('sfw')).toBe('true')
  expect(params.has('sfw-strict')).toBe(false)
})

it('keeps explicit classifications out of standard chips even if the provider mixes them in', async () => {
  const data = [{ mal_id: 1, name: 'Action' }, { mal_id: 9, name: 'Ecchi' }, { mal_id: 12, name: 'Hentai' }]
  const provider = createTenraiProvider(async () => Response.json({ data }))
  await expect(provider.getGenres('manga')).resolves.toEqual([{ malId: 1, name: 'Action' }])
})

it('shares the genre endpoint cooldown with browsing and does not retry long waits', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 429, headers: { 'Retry-After': '90' } }))
  const provider = createTenraiProvider(fetcher)
  await expect(provider.getGenres('manga')).rejects.toMatchObject({ code: 'rate-limit' })
  await expect(provider.browse('anime', unfiltered)).rejects.toMatchObject({ code: 'rate-limit' })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('blocks unloaded, unknown, excluded and cross-media genres before any results request', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const api = createTenraiProvider(fetcher)
  await expect(api.browse('anime', filters)).rejects.toThrow(RangeError)
  expect(fetcher).not.toHaveBeenCalled()
  for (const [kind, mal_id] of [['anime', 41], ['manga', 45]] as const) {
    fetcher.mockResolvedValueOnce(Response.json({ data: [{ mal_id, name: 'Suspense' }, { mal_id: 9, name: 'Ecchi' }] }))
    await api.getGenres(kind)
  }
  for (const [kind, id] of [['anime', 45], ['manga', 41], ['anime', 999], ['manga', 9]] as const) {
    await expect(api.browse(kind, { ...filters, format: '', genres: [id] })).rejects.toThrow(RangeError)
  }
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('replaces the ID set on refresh and keeps it independent of callers', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const api = createTenraiProvider(fetcher)
  for (const mal_id of [1, 10]) {
    fetcher.mockResolvedValueOnce(Response.json({ data: [{ mal_id, name: 'Example' }] }))
    const genres = await api.getGenres('anime')
    genres.push({ malId: 999, name: 'Unknown' })
  }
  for (const id of [1, 999]) {
    await expect(api.browse('anime', { ...filters, genres: [10, id] })).rejects.toThrow(RangeError)
  }
  expect(fetcher).toHaveBeenCalledTimes(2)
})
