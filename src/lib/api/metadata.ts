export type MediaKind = 'anime' | 'manga' | 'character'

interface MetadataBase {
  malId: number
  title: string
  imageUrl: string | null
  sourceUrl: string
}

interface Genre {
  malId: number
  name: string
}

export type MetadataSummary = MetadataBase & (
  | { kind: 'anime'; totalEpisodes: number | null; genres: Genre[] }
  | { kind: 'manga'; totalChapters: number | null; totalVolumes: number | null; genres: Genre[] }
  | { kind: 'character' }
)

export type MetadataDetails = MetadataSummary & { description: string | null }

export interface MetadataPage {
  items: MetadataSummary[]
  page: number
  hasNextPage: boolean
}

export interface MetadataProvider {
  search(kind: MediaKind, query: string, page?: number, signal?: AbortSignal): Promise<MetadataPage>
  getDetails(kind: MediaKind, malId: number, signal?: AbortSignal): Promise<MetadataDetails>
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
