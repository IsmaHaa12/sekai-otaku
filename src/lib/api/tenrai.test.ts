import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTenraiProvider } from './tenrai'

const anime = {
  mal_id: 42,
  title: 'Test anime',
  episodes: null,
  genres: [{ mal_id: 8, name: 'Drama' }],
  images: {
    webp: { image_url: 'https://untrusted.example/poster.webp' },
    jpg: { image_url: 'https://cdn.myanimelist.net/images/anime/test.jpg' },
  },
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

function emptyPage() {
  return json({ data: [], pagination: { has_next_page: false } })
}

describe('Tenrai metadata provider', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('only records explicit per-episode times within the supported range', async () => {
    const data = ['24 min per ep', '1 hr 20 min per ep', '90 min', 'Unknown', '0 min per ep', '2000 min per ep']
      .map((duration, index) => ({ ...anime, mal_id: index + 1, duration }))
    const provider = createTenraiProvider(async () => json({ data, pagination: { has_next_page: false } }))
    const result = await provider.search('anime', 'time', 1)
    expect(result.items.map((item) => item.kind === 'anime' && item.episodeMinutes))
      .toEqual([24, 80, undefined, undefined, undefined, undefined])
  })

  it('normalizes paginated anime and keeps an unknown total nullable', async () => {
    const fetchRequest = vi.fn<typeof fetch>().mockResolvedValue(json({
      data: [anime],
      pagination: { current_page: 2, has_next_page: true },
    }))
    const result = await createTenraiProvider(fetchRequest).search('anime', '  title & name ', 2)
    const [request, init] = fetchRequest.mock.calls[0] ?? []
    expect(String(request)).toBe('https://api.tenrai.org/v1/anime?q=title+%26+name&page=2&limit=20&sfw=true')
    expect(init?.credentials).toBe('omit')
    expect(init?.referrerPolicy).toBe('no-referrer')
    expect(init?.redirect).toBe('error')
    expect(result).toEqual({
      items: [{
        kind: 'anime', malId: 42, title: 'Test anime', totalEpisodes: null, genres: [{ malId: 8, name: 'Drama' }],
        sourceUrl: 'https://myanimelist.net/anime/42',
        imageUrl: 'https://cdn.myanimelist.net/images/anime/test.jpg',
      }],
      page: 2,
      hasNextPage: true,
    })
  })

  it('preserves the same MAL ID across distinct manga and character namespaces', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: { mal_id: 42, title: 'Test manga', chapters: 12, volumes: null, genres: [] } }))
      .mockResolvedValueOnce(json({ data: { mal_id: 42, name: 'Test character', about: 'Bio', images: null } }))
    const provider = createTenraiProvider(fetchRequest)
    await expect(provider.getDetails('manga', 42)).resolves.toMatchObject({
      kind: 'manga', malId: 42, description: null, totalChapters: 12, totalVolumes: null,
      sourceUrl: 'https://myanimelist.net/manga/42',
    })
    const character = provider.getDetails('character', 42)
    await vi.advanceTimersByTimeAsync(550)
    await expect(character).resolves.toMatchObject({
      kind: 'character', malId: 42, description: 'Bio', sourceUrl: 'https://myanimelist.net/character/42',
    })
    expect(String(fetchRequest.mock.calls[1]?.[0])).toBe('https://api.tenrai.org/v1/characters/42/full?sfw=true')
  })

  it('rejects malformed counts, mismatched IDs and malformed JSON without retrying', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: { ...anime, episodes: '12' } }))
      .mockResolvedValueOnce(json({ data: { ...anime, mal_id: 43 } }))
      .mockResolvedValueOnce(new Response('{', { headers: { 'Content-Type': 'application/json' } }))
    const provider = createTenraiProvider(fetchRequest)
    for (let index = 0; index < 3; index += 1) {
      const assertion = expect(provider.getDetails('anime', 42)).rejects.toMatchObject({ code: 'invalid-response' })
      await vi.advanceTimersByTimeAsync(550)
      await assertion
    }
    expect(fetchRequest).toHaveBeenCalledTimes(3)
  })

  it('returns an empty page without sending a short search', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
    await expect(createTenraiProvider(fetchRequest).search('character', ' a ')).resolves.toEqual({
      items: [], page: 1, hasNextPage: false,
    })
    expect(fetchRequest).not.toHaveBeenCalled()
  })

  it('honors Retry-After across queued calls and spaces their start times', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockImplementation(async () => emptyPage())
    const provider = createTenraiProvider(fetchRequest)
    const first = provider.search('anime', 'test')
    const second = provider.search('manga', 'test')
    await vi.advanceTimersByTimeAsync(1_999)
    expect(fetchRequest).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetchRequest).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(550)
    await Promise.all([first, second])
    expect(fetchRequest).toHaveBeenCalledTimes(3)
  })

  it('surfaces a long cooldown without retrying or issuing a queued request', async () => {
    const retryDate = new Date(Date.now() + 60_000).toUTCString()
    const fetchRequest = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 429, headers: { 'Retry-After': retryDate } }),
    )
    const provider = createTenraiProvider(fetchRequest)
    const checks = ['test', 'other'].map((query) =>
      expect(provider.search('anime', query)).rejects.toMatchObject({ code: 'rate-limit' }),
    )
    await Promise.all(checks)
    expect(fetchRequest).toHaveBeenCalledTimes(1)
  })

  it('stops after two transient retries and does not retry a 404', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockImplementation(async () => new Response(null, { status: 503 }))
    const provider = createTenraiProvider(fetchRequest)
    const assertion = expect(provider.search('anime', 'test')).rejects.toMatchObject({ status: 503 })
    await vi.advanceTimersByTimeAsync(1_800)
    await assertion
    expect(fetchRequest).toHaveBeenCalledTimes(3)

    fetchRequest.mockResolvedValueOnce(new Response(null, { status: 404 }))
    const notFound = expect(provider.getDetails('anime', 42)).rejects.toMatchObject({ status: 404 })
    await vi.advanceTimersByTimeAsync(550)
    await notFound
    expect(fetchRequest).toHaveBeenCalledTimes(4)
  })

  it('cancels an in-flight request and skips a cancelled queued request', async () => {
    const fetchRequest = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const signal = init?.signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    })
    const provider = createTenraiProvider(fetchRequest)
    const active = new AbortController()
    const queued = new AbortController()
    const activeCheck = expect(provider.search('anime', 'first', 1, active.signal)).rejects.toMatchObject({ name: 'AbortError' })
    const queuedCheck = expect(provider.search('anime', 'second', 1, queued.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    queued.abort()
    await queuedCheck
    active.abort()
    await activeCheck
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchRequest).toHaveBeenCalledTimes(1)
  })

  it('uses the discovery endpoint and backend filters without requesting eager details', async () => {
    const fetchRequest = vi.fn<typeof fetch>().mockImplementation(async () => emptyPage())
    const provider = createTenraiProvider(fetchRequest)
    await expect(provider.discover('seasonal', 1, undefined, 'tv')).resolves.toMatchObject({ items: [] })
    const popular = provider.discover('popular-manga', 2, undefined, 'manhwa')
    await vi.advanceTimersByTimeAsync(550)
    await popular
    expect(fetchRequest.mock.calls.map(([url]) => String(url))).toEqual([
      'https://api.tenrai.org/v1/seasons/now?page=1&limit=20&sfw=true',
      'https://api.tenrai.org/v1/top/manga?filter=bypopularity&page=2&limit=20&sfw=true&type=manhwa',
    ])
  })

  it('preserves pagination after dropping explicit and duplicate items', async () => {
    const fetchRequest = vi.fn<typeof fetch>().mockResolvedValue(json({
      data: [anime, anime, { ...anime, mal_id: 43, rating: 'Rx - Hentai' }, {
        ...anime, mal_id: 44, explicit_genres: [{ mal_id: 49, name: 'Erotica' }],
      }],
      pagination: { current_page: 3, has_next_page: true },
    }))
    const page = await createTenraiProvider(fetchRequest).discover('top-anime', 3)
    expect(page).toMatchObject({ page: 3, hasNextPage: true, items: [{ malId: 42 }] })
  })

  it('normalizes character appearances and voice actors by their MAL identities', async () => {
    const actor = { person: { mal_id: 2, name: 'Example Actor', url: 'https://untrusted.example/' }, language: 'Japanese' }
    const fetchRequest = vi.fn<typeof fetch>().mockResolvedValue(json({ data: {
      mal_id: 42, name: 'Example Character',
      anime: [{ anime: { mal_id: 7, title: 'Example Work' }, role: 'Main' }],
      manga: [{ manga: { mal_id: 7, title: 'Example Work' }, role: 'Supporting' }],
      voices: [actor, actor],
    } }))
    await expect(createTenraiProvider(fetchRequest).getDetails('character', 42)).resolves.toMatchObject({
      description: null,
      relatedWorks: [{ kind: 'anime', malId: 7, context: 'Main' }, { kind: 'manga', malId: 7, context: 'Supporting' }],
      voiceActors: [{ malId: 2, language: 'Japanese', sourceUrl: 'https://myanimelist.net/people/2' }],
    })
  })

  it('normalizes cast separately and treats unavailable fields as unknown', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: [{ character: { mal_id: 9, name: 'Example Character' } }] }))
      .mockResolvedValueOnce(json({ data: { mal_id: 42, title: 'Example Work', score: 0 } }))
    const provider = createTenraiProvider(fetchRequest)
    await expect(provider.getCast('manga', 42)).resolves.toEqual([
      { malId: 9, name: 'Example Character', imageUrl: null, role: null, voiceActors: [] },
    ])
    const detail = provider.getDetails('anime', 42)
    await vi.advanceTimersByTimeAsync(550)
    await expect(detail).resolves.toMatchObject({ totalEpisodes: null, communityScore: null, relatedWorks: [] })
  })

  it('rejects a list with mismatched pagination or an invalid relationship identity', async () => {
    const fetchRequest = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: [], pagination: { current_page: 3, has_next_page: true } }))
      .mockResolvedValueOnce(json({ data: {
        ...anime, relations: [{ relation: 'Sequel', entry: [{ mal_id: -2, type: 'anime', name: 'Example' }] }],
      } }))
    const provider = createTenraiProvider(fetchRequest)
    await expect(provider.discover('top-anime', 2)).rejects.toMatchObject({ code: 'invalid-response' })
    const detail = expect(provider.getDetails('anime', 42)).rejects.toMatchObject({ code: 'invalid-response' })
    await vi.advanceTimersByTimeAsync(550)
    await detail
  })

  it('bounds retries after timeouts', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(), ms)
      return controller.signal
    })
    const fetchRequest = vi.fn<typeof fetch>().mockImplementation(async (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
      }),
    )
    const assertion = expect(createTenraiProvider(fetchRequest).search('anime', 'test')).rejects.toMatchObject({ code: 'timeout' })
    await vi.advanceTimersByTimeAsync(25_800)
    await assertion
    expect(fetchRequest).toHaveBeenCalledTimes(3)
  })
})
