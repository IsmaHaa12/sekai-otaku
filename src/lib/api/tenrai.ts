import { z } from 'zod'
import { MetadataError } from './metadata'
import type { MetadataDetails, MetadataPage, MetadataProvider, MetadataSummary } from './metadata'

const baseUrl = 'https://api.tenrai.org/v1/'
const minimumStartInterval = 550
const maximumRetries = 2
const maximumAutomaticWait = 10_000
const requestTimeout = 8_000

const malIdSchema = z.int().positive()
const pageSchema = z.int().min(1).max(20_000)
const countSchema = z.int().nonnegative().nullable()
const nameSchema = z.string().trim().min(1)
const imageVariant = z.object({ image_url: z.string().nullable().optional() })
const baseSchema = z.object({
  mal_id: malIdSchema,
  images: z.object({ webp: imageVariant.optional(), jpg: imageVariant.optional() }).nullish(),
})
const mediaSchema = baseSchema.extend({
  title: nameSchema,
  genres: z.array(z.object({ mal_id: malIdSchema, name: nameSchema })),
  synopsis: z.string().nullable().optional(),
})
const animeSchema = mediaSchema.extend({ episodes: countSchema })
const mangaSchema = mediaSchema.extend({ chapters: countSchema, volumes: countSchema })
const characterSchema = baseSchema.extend({ name: nameSchema, about: z.string().nullable().optional() })
const schemas = { anime: animeSchema, manga: mangaSchema, character: characterSchema } as const
type TenraiEntry = z.infer<(typeof schemas)[keyof typeof schemas]>
const endpoints = { anime: 'anime', manga: 'manga', character: 'characters' } as const
const paginationSchema = z.object({ current_page: pageSchema.optional(), has_next_page: z.boolean() })

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new MetadataError('The metadata response has an unexpected structure.', 'invalid-response', undefined, undefined, {
      cause: result.error,
    })
  }
  return result.data
}

function safeImage(value?: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.origin === 'https://cdn.myanimelist.net' && !url.username && !url.password) return url.href
  } catch {
    return null
  }
  return null
}

function normalize(entry: TenraiEntry): MetadataSummary {
  const shared = {
    malId: entry.mal_id,
    imageUrl: safeImage(entry.images?.webp?.image_url) ?? safeImage(entry.images?.jpg?.image_url),
  }

  if ('name' in entry) {
    return {
      ...shared, kind: 'character', title: entry.name,
      sourceUrl: `https://myanimelist.net/character/${entry.mal_id}`,
    }
  }

  const genres = entry.genres.map((genre) => ({ malId: genre.mal_id, name: genre.name }))
  if ('episodes' in entry) {
    return {
      ...shared, kind: 'anime', title: entry.title, totalEpisodes: entry.episodes, genres,
      sourceUrl: `https://myanimelist.net/anime/${entry.mal_id}`,
    }
  }
  return {
    ...shared, kind: 'manga', title: entry.title, totalChapters: entry.chapters, totalVolumes: entry.volumes, genres,
    sourceUrl: `https://myanimelist.net/manga/${entry.mal_id}`,
  }
}

function parseRetryAfter(value: string | null, now: number) {
  if (!value) return undefined
  const text = value.trim()
  const milliseconds = /^\d+$/.test(text) ? Number(text) * 1_000 : Date.parse(text) - now
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : undefined
}

function withCancellation<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort() {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    signal?.addEventListener('abort', abort, { once: true })
  })
}

export function createTenraiProvider(fetchRequest: typeof fetch = globalThis.fetch): MetadataProvider {
  let queue = Promise.resolve()
  let nextStart = 0
  let cooldownUntil = 0

  function schedule(url: URL, callerSignal?: AbortSignal) {
    const operation = queue.then(async () => {
      callerSignal?.throwIfAborted()
      const now = Date.now()
      if (cooldownUntil - now > maximumAutomaticWait) {
        throw new MetadataError('The metadata service is rate limiting requests.', 'rate-limit', 429, cooldownUntil - now)
      }
      await delay(Math.max(nextStart, cooldownUntil) - now, callerSignal)
      callerSignal?.throwIfAborted()
      nextStart = Date.now() + minimumStartInterval

      const timeout = AbortSignal.timeout(requestTimeout)
      const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout
      try {
        const response = await fetchRequest(url, { signal, credentials: 'omit', redirect: 'error' })
        if (!response.ok) {
          const rateLimited = response.status === 429
          const retryAfter = parseRetryAfter(response.headers.get('Retry-After'), Date.now())
          if (rateLimited) cooldownUntil = Date.now() + (retryAfter ?? 1_000)
          void response.body?.cancel().catch(() => {})
          throw new MetadataError(
            rateLimited ? 'The metadata service is rate limiting requests.' : `Metadata request failed (HTTP ${response.status}).`,
            rateLimited ? 'rate-limit' : 'http',
            response.status,
            rateLimited ? retryAfter ?? 1_000 : retryAfter,
          )
        }
        if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
          void response.body?.cancel().catch(() => {})
          throw new MetadataError('The metadata service did not return JSON.', 'invalid-response')
        }
        const body: unknown = await response.json()
        return body
      } catch (error) {
        callerSignal?.throwIfAborted()
        if (timeout.aborted) throw new MetadataError('The metadata request timed out.', 'timeout')
        if (error instanceof MetadataError) throw error
        if (error instanceof SyntaxError) throw new MetadataError('The metadata JSON was malformed.', 'invalid-response')
        throw new MetadataError('The metadata service could not be reached.', 'network', undefined, undefined, { cause: error })
      }
    })
    queue = operation.then(() => {}, () => {})
    return withCancellation(operation, callerSignal)
  }

  async function request(url: URL, signal?: AbortSignal): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      signal?.throwIfAborted()
      try {
        return await schedule(url, signal)
      } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof MetadataError) || attempt >= maximumRetries) throw error
        const retriable = error.code === 'rate-limit' || error.code === 'network' || error.code === 'timeout'
          || (error.status !== undefined && error.status >= 500)
        const wait = error.retryAfterMs ?? 600 * 2 ** attempt
        if (!retriable || wait > maximumAutomaticWait) throw error
        await delay(wait, signal)
      }
    }
  }

  return {
    async search(kind, query, page = 1, signal): Promise<MetadataPage> {
      signal?.throwIfAborted()
      pageSchema.parse(page)
      const term = query.trim()
      if (Array.from(term).length < 2) return { items: [], page, hasNextPage: false }
      if (term.length > 300) throw new RangeError('Search terms may contain up to 300 characters.')

      const url = new URL(endpoints[kind], baseUrl)
      url.searchParams.set('q', term)
      url.searchParams.set('page', String(page))
      url.searchParams.set('limit', '20')
      if (kind !== 'character') url.searchParams.set('sfw', 'true')
      const schema = z.object({ data: z.array(schemas[kind]), pagination: paginationSchema })
      const result = parse(schema, await request(url, signal))
      if (result.pagination.current_page !== undefined && result.pagination.current_page !== page) {
        throw new MetadataError('The metadata response returned a different page.', 'invalid-response')
      }
      return { items: result.data.map(normalize), page, hasNextPage: result.pagination.has_next_page }
    },

    async getDetails(kind, malId, signal): Promise<MetadataDetails> {
      signal?.throwIfAborted()
      malIdSchema.parse(malId)
      const url = new URL(`${endpoints[kind]}/${malId}/full`, baseUrl)
      const { data } = parse(z.object({ data: schemas[kind] }), await request(url, signal))
      if (data.mal_id !== malId) throw new MetadataError('The metadata response returned a different MAL ID.', 'invalid-response')
      const description = 'name' in data ? data.about : data.synopsis
      return { ...normalize(data), description: description ?? null }
    },
  }
}

export const metadataProvider = createTenraiProvider()
