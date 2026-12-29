export type MediaKind = 'anime' | 'manga' | 'character'
export type WorkKind = Exclude<MediaKind, 'character'>
export type DiscoveryList = 'seasonal' | 'top-anime' | 'popular-anime' | 'top-manga' | 'popular-manga'

export const workFormats = {
  anime: [['tv', 'TV'], ['movie', 'Movie'], ['ova', 'OVA'], ['ona', 'ONA'], ['special', 'Special']],
  manga: [['manga', 'Manga'], ['novel', 'Novel'], ['lightnovel', 'Light novel'], ['oneshot', 'One-shot'], ['manhwa', 'Manhwa'], ['manhua', 'Manhua']],
  character: [],
} as const

interface MetadataBase {
  malId: number
  title: string
  imageUrl: string | null
  sourceUrl: string
  format?: string | null
}

export interface Genre {
  malId: number
  name: string
}

// Catalogue statuses describe releases, independently of personal collection progress.
export const releaseStatuses = {
  anime: [['airing', 'Airing'], ['complete', 'Completed'], ['upcoming', 'Upcoming']],
  manga: [['publishing', 'Publishing'], ['complete', 'Completed'], ['hiatus', 'On hiatus'], ['discontinued', 'Discontinued']],
} as const

export const browseSorts = {
  popular: 'Most popular', score: 'Highest score', latest: 'Latest start date',
} as const
export const minimumScores = [6, 7, 7.5, 8, 8.5, 9]

export interface BrowseFilters {
  genres: number[]
  format: string
  status: string
  year?: number
  minScore?: number
  sort: keyof typeof browseSorts
}

export function validFilters(kind: WorkKind, filters: BrowseFilters) {
  const { genres, format, status, year, minScore, sort } = filters
  return genres.every(id => Number.isSafeInteger(id) && id > 0)
    && (!format || workFormats[kind].some(([key]) => key === format))
    && (!status || releaseStatuses[kind].some(([key]) => key === status))
    && (year === undefined || (Number.isInteger(year) && year >= 1000 && year <= 9999))
    && (minScore === undefined || minimumScores.includes(minScore))
    && Object.hasOwn(browseSorts, sort)
}

export type MetadataSummary = MetadataBase & (
  | { kind: 'anime'; totalEpisodes: number | null; genres: Genre[]; episodeMinutes?: number }
  | { kind: 'manga'; totalChapters: number | null; totalVolumes: number | null; genres: Genre[] }
  | { kind: 'character'; appearances?: RelatedWork[] }
)

export interface RelatedWork {
  kind: WorkKind
  malId: number
  title: string
  context: string | null
}

export interface VoiceActor {
  malId: number
  name: string
  language: string | null
  sourceUrl: string
}

export interface CastMember {
  malId: number
  name: string
  imageUrl: string | null
  role: string | null
  voiceActors: VoiceActor[]
}

export type MetadataDetails = MetadataSummary & {
  description: string | null
  status: string | null
  communityScore: number | null
  relatedWorks: RelatedWork[]
  voiceActors: VoiceActor[]
}

export interface MetadataPage {
  items: MetadataSummary[]
  page: number
  hasNextPage: boolean
  providerTotal?: number
}

export interface MetadataProvider {
  getGenres(kind: WorkKind, signal?: AbortSignal): Promise<Genre[]>
  /** For genre filters, load getGenres(kind) on this provider first. */
  browse(kind: WorkKind, filters: BrowseFilters, page?: number, signal?: AbortSignal): Promise<MetadataPage>
  search(kind: MediaKind, query: string, page?: number, signal?: AbortSignal, format?: string): Promise<MetadataPage>
  getDetails(kind: MediaKind, malId: number, signal?: AbortSignal): Promise<MetadataDetails>
  discover(list: DiscoveryList, page?: number, signal?: AbortSignal, format?: string): Promise<MetadataPage>
  getCast(kind: WorkKind, malId: number, signal?: AbortSignal): Promise<CastMember[]>
}

type MetadataErrorCode = 'rate-limit' | 'http' | 'network' | 'timeout' | 'invalid-response'

export class MetadataError extends Error {
  constructor(
    message: string,
    readonly code: MetadataErrorCode,
    readonly status?: number,
    readonly retryAfterMs?: number,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'MetadataError'
  }
}
