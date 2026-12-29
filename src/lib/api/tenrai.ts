import { z } from 'zod'
import { MetadataError, validFilters, workFormats } from './metadata'
import type {
  CastMember, DiscoveryList, MetadataDetails, MetadataPage, MetadataProvider, MetadataSummary, RelatedWork, VoiceActor, WorkKind,
} from './metadata'

const baseUrl = 'https://api.tenrai.org/v1/'
const minimumStartInterval = 550
const maximumRetries = 2
const maximumAutomaticWait = 10_000
const requestTimeout = 8_000

const malIdSchema = z.int().positive()
const pageSchema = z.int().min(1).max(20_000)
const countSchema = z.int().nonnegative().nullish()
const nameSchema = z.string().trim().min(1)
const optionalText = z.string().trim().nullish()
const imageVariant = z.object({ image_url: z.string().nullable().optional() })
const baseSchema = z.object({
  mal_id: malIdSchema,
  images: z.object({ webp: imageVariant.optional(), jpg: imageVariant.optional() }).nullish(),
})
const nameAndId = z.object({ mal_id: malIdSchema, name: nameSchema })
const voiceSchema = z.object({ person: nameAndId, language: optionalText })
const appearance = z.object({ mal_id: malIdSchema, title: nameSchema })
const relationSchema = z.object({
  relation: optionalText,
  entry: z.array(nameAndId.extend({ type: z.string() })),
})
const mediaSchema = baseSchema.extend({
  title: nameSchema,
  title_english: optionalText,
  genres: z.array(nameAndId).nullish(),
  explicit_genres: z.array(nameAndId).nullish(),
  synopsis: optionalText,
  type: optionalText,
  status: optionalText,
  score: z.number().min(0).max(10).nullish(),
  relations: z.array(relationSchema).nullish(),
})
const animeSchema = mediaSchema.extend({ episodes: countSchema, rating: optionalText, duration: optionalText })
  .transform((entry) => ({ ...entry, kind: 'anime' as const }))
const mangaSchema = mediaSchema.extend({ chapters: countSchema, volumes: countSchema })
  .transform((entry) => ({ ...entry, kind: 'manga' as const }))
const characterSchema = baseSchema.extend({
  name: nameSchema,
  about: optionalText,
  anime: z.array(z.object({ anime: appearance, role: optionalText })).nullish(),
  manga: z.array(z.object({ manga: appearance, role: optionalText })).nullish(),
  voices: z.array(voiceSchema).nullish(),
}).transform((entry) => ({ ...entry, kind: 'character' as const }))
const castSchema = z.object({
  character: baseSchema.extend({ name: nameSchema }),
  role: optionalText,
  voice_actors: z.array(voiceSchema).nullish(),
})
const schemas = { anime: animeSchema, manga: mangaSchema, character: characterSchema } as const
type TenraiEntry = z.infer<(typeof schemas)[keyof typeof schemas]>
const endpoints = { anime: 'anime', manga: 'manga', character: 'characters' } as const
const paginationSchema = z.object({
  current_page: pageSchema.optional(), has_next_page: z.boolean(),
  items: z.object({ total: countSchema }).optional(),
})
const genreCatalogue = z.object({ data: z.array(nameAndId).min(1).max(100) })
const orderBy = { popular: 'members', score: 'score', latest: 'start_date' } as const
const discoveryRoutes = {
  seasonal: { path: 'seasons/now', kind: 'anime' },
  'top-anime': { path: 'top/anime', kind: 'anime' },
  'popular-anime': { path: 'top/anime', kind: 'anime' },
  'top-manga': { path: 'top/manga', kind: 'manga' },
  'popular-manga': { path: 'top/manga', kind: 'manga' },
} as const satisfies Record<DiscoveryList, { path: string; kind: WorkKind }>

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

function imageFrom({ images }: z.infer<typeof baseSchema>) {
  return safeImage(images?.webp?.image_url) ?? safeImage(images?.jpg?.image_url)
}

function normalize(entry: TenraiEntry): MetadataSummary {
  const shared = {
    malId: entry.mal_id,
    imageUrl: imageFrom(entry),
  }

  if (entry.kind === 'character') {
    return {
      ...shared, kind: 'character', title: entry.name,
      sourceUrl: `https://myanimelist.net/character/${entry.mal_id}`,
    }
  }

  const genres = (entry.genres ?? []).map((genre) => ({ malId: genre.mal_id, name: genre.name }))
  const format = entry.type ? { format: entry.type } : {}
  if (entry.kind === 'anime') {
    const match = /^(?:(\d+) hr )?(\d+) min per ep$/i.exec(entry.duration ?? '')
    const minutes = match ? Number(match[1] ?? 0) * 60 + Number(match[2]) : 0
    return {
      ...(minutes > 0 && minutes <= 1440 ? { episodeMinutes: minutes } : {}),
      ...shared, ...format, kind: 'anime', title: entry.title_english || entry.title, totalEpisodes: entry.episodes ?? null, genres,
      sourceUrl: `https://myanimelist.net/anime/${entry.mal_id}`,
    }
  }
  return {
    ...shared, ...format, kind: 'manga', title: entry.title_english || entry.title, totalChapters: entry.chapters ?? null,
    totalVolumes: entry.volumes ?? null, genres,
    sourceUrl: `https://myanimelist.net/manga/${entry.mal_id}`,
  }
}

function distinct<T>(entries: T[], key: (entry: T) => string) {
  const seen = new Set<string>()
  return entries.filter((entry) => {
    const id = key(entry)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

function voiceActors(entries?: z.infer<typeof voiceSchema>[] | null): VoiceActor[] {
  return distinct((entries ?? []).map(({ person, language }) => ({
    malId: person.mal_id,
    name: person.name,
    language: language || null,
    sourceUrl: `https://myanimelist.net/people/${person.mal_id}`,
  })), ({ malId, language }) => `${malId}:${language}`)
}

function relatedWorks(entry: TenraiEntry): RelatedWork[] {
  const works: RelatedWork[] = []
  if (entry.kind === 'character') {
    for (const { anime, role } of entry.anime ?? []) {
      works.push({ kind: 'anime', malId: anime.mal_id, title: anime.title, context: role || null })
    }
    for (const { manga, role } of entry.manga ?? []) {
      works.push({ kind: 'manga', malId: manga.mal_id, title: manga.title, context: role || null })
    }
  } else {
    for (const group of entry.relations ?? []) {
      for (const work of group.entry) {
        if (work.type === 'anime' || work.type === 'manga') {
          works.push({ kind: work.type, malId: work.mal_id, title: work.name, context: group.relation || null })
        }
      }
    }
  }
  return distinct(works, ({ kind, malId, context }) => `${kind}:${malId}:${context}`)
}

function adultGenre({ mal_id, name }: z.infer<typeof nameAndId>) {
  return mal_id === 12 || mal_id === 49 || /^(hentai|erotica)$/i.test(name)
}

function isSuitableForCatalogue(entry: TenraiEntry) {
  if (entry.kind === 'character') return true
  if (entry.kind === 'anime' && /^(R\+|Rx)(\s|$)/i.test(entry.rating ?? '')) return false
  return !entry.genres?.some(adultGenre) && !entry.explicit_genres?.some(adultGenre)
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
  // Only the latest validated catalogue for this medium can authorize a genre.
  const genreIds: Record<WorkKind, Set<number>> = { anime: new Set(), manga: new Set() }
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
        const response = await fetchRequest(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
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
        if (url.searchParams.has('strict_params') && response.headers.get('X-Ignored-Parameters')) {
          void response.body?.cancel().catch(() => {})
          throw new MetadataError('The provider ignored a discovery parameter.', 'invalid-response')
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

  async function getPage(url: URL, kind: keyof typeof schemas, page: number, signal?: AbortSignal, format?: string) {
    pageSchema.parse(page)
    url.searchParams.set('page', String(page))
    url.searchParams.set('limit', '20')
    url.searchParams.set('sfw', 'true')
    if (format && workFormats[kind].some(([value]) => value === format)) url.searchParams.set('type', format)
    const schema = z.object({ data: z.array(schemas[kind]), pagination: paginationSchema })
    const result = parse(schema, await request(url, signal))
    const browsing = url.searchParams.has('order_by')
    const total = browsing ? result.pagination.items?.total : undefined
    if ((browsing || result.pagination.current_page !== undefined) && result.pagination.current_page !== page) {
      throw new MetadataError('The metadata response returned a different page.', 'invalid-response')
    }
    return {
      ...(total != null ? { providerTotal: total } : {}),
      items: distinct(result.data.filter(isSuitableForCatalogue).map(normalize), ({ kind, malId }) => `${kind}:${malId}`),
      page,
      hasNextPage: page < 20_000 && result.pagination.has_next_page,
    }
  }

  return {
    async getGenres(kind, signal) {
      const url = new URL(`genres/${kind}?filter=genres&strict_params=true`, baseUrl)
      const { data } = parse(genreCatalogue, await request(url, signal))
      if (new Set(data.map(item => item.mal_id)).size !== data.length) {
        throw new MetadataError('Duplicate genre IDs.', 'invalid-response')
      }
      // Ecchi is outside the standard chip catalogue, but remains allowed by standard SFW.
      const standard = data.filter(g => !adultGenre(g) && g.mal_id !== 9 && !/^ecchi$/i.test(g.name))
      if (!standard.length) throw new MetadataError('No standard genres returned.', 'invalid-response')
      genreIds[kind] = new Set(standard.map(g => g.mal_id))
      return standard.map(({ mal_id, name }) => ({ malId: mal_id, name }))
    },

    async browse(kind, filters, page = 1, signal) {
      signal?.throwIfAborted()
      if (!validFilters(kind, filters)) throw new RangeError('Invalid discovery filters.')
      if (filters.genres.some(id => !genreIds[kind].has(id))) {
        throw new RangeError('Select genres from the loaded ' + kind + ' catalogue.')
      }
      const url = new URL(endpoints[kind], baseUrl)
      const params = url.searchParams
      params.set('strict_params', 'true')
      if (filters.genres.length) params.set('genres', [...new Set(filters.genres)].sort((a, b) => a - b).join(','))
      if (filters.status) params.set('status', filters.status)
      if (filters.year) params.set('year', String(filters.year))
      if (filters.minScore) params.set('min_score', String(filters.minScore))
      params.set('order_by', orderBy[filters.sort])
      params.set('sort', 'desc')
      return getPage(url, kind, page, signal, filters.format)
    },

    async search(kind, query, page = 1, signal, format): Promise<MetadataPage> {
      signal?.throwIfAborted()
      pageSchema.parse(page)
      const term = query.trim()
      if (Array.from(term).length < 2) return { items: [], page, hasNextPage: false }
      if (term.length > 300) throw new RangeError('Search terms may contain up to 300 characters.')

      const url = new URL(endpoints[kind], baseUrl)
      url.searchParams.set('q', term)
      return getPage(url, kind, page, signal, format)
    },

    discover(list, page = 1, signal, format) {
      const { path, kind } = discoveryRoutes[list]
      const url = new URL(path, baseUrl)
      if (list.startsWith('popular')) url.searchParams.set('filter', 'bypopularity')
      return getPage(url, kind, page, signal, list === 'seasonal' ? undefined : format)
    },

    async getDetails(kind, malId, signal): Promise<MetadataDetails> {
      signal?.throwIfAborted()
      malIdSchema.parse(malId)
      const url = new URL(`${endpoints[kind]}/${malId}/full`, baseUrl)
      url.searchParams.set('sfw', 'true')
      const { data } = parse(z.object({ data: schemas[kind] }), await request(url, signal))
      if (data.mal_id !== malId) throw new MetadataError('The metadata response returned a different MAL ID.', 'invalid-response')
      const works = relatedWorks(data)
      return {
        ...normalize(data),
        ...(data.kind === 'character' && (data.anime || data.manga) ? { appearances: works } : {}),
        description: (data.kind === 'character' ? data.about : data.synopsis) || null,
        status: data.kind === 'character' ? null : data.status || null,
        communityScore: data.kind === 'character' ? null : data.score || null,
        relatedWorks: works,
        voiceActors: data.kind === 'character' ? voiceActors(data.voices) : [],
      }
    },

    async getCast(kind, malId, signal): Promise<CastMember[]> {
      signal?.throwIfAborted()
      malIdSchema.parse(malId)
      const url = new URL(`${endpoints[kind]}/${malId}/characters`, baseUrl)
      const { data } = parse(z.object({ data: z.array(castSchema) }), await request(url, signal))
      return distinct(data.map(({ character, role, voice_actors }) => ({
        malId: character.mal_id, name: character.name, imageUrl: imageFrom(character), role: role || null,
        voiceActors: voiceActors(voice_actors),
      })), ({ malId }) => String(malId))
    },
  }
}

export const metadataProvider = createTenraiProvider()
