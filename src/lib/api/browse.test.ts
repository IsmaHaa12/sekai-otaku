import { expect, it, vi } from 'vitest'
import { createTenraiProvider } from './tenrai'
import type { BrowseFilters } from './metadata'

const filters: BrowseFilters = { genres: [10, 1], status: 'complete', format: 'tv', minScore: 7.5, year: 2020, sort: 'score' }
const page = { data: [], pagination: { current_page: 2, has_next_page: true, items: { total: 70 } } }

it.each([['anime', 41], ['manga', 45]] as const)('fetches only standard %s genres', async (kind, id) => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ mal_id: id, name: 'Suspense' }] }))
  expect(await createTenraiProvider(fetcher).getGenres(kind)).toEqual([{ malId: id, name: 'Suspense' }])
  expect(String(fetcher.mock.calls[0]?.[0])).toBe('https://api.tenrai.org/v1/genres/' + kind + '?filter=genres&strict_params=true')
})

it('sends all filters and pagination in one strict SFW request without q', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json(page))
  const result = await createTenraiProvider(fetcher).browse('anime', filters, 2)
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
    await expect(createTenraiProvider(async () => response).browse('anime', filters)).rejects.toMatchObject({ code: 'invalid-response' })
  }
})

it('does not send a cross-media format or cancelled request', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const api = createTenraiProvider(fetcher)
  await expect(api.browse('manga', filters)).rejects.toThrow(RangeError)
  await expect(api.browse('anime', filters, 1, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetcher).not.toHaveBeenCalled()
})
