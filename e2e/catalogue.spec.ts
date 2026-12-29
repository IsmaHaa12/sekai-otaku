import { expect, test } from '@playwright/test'
import type { Route } from '@playwright/test'

const anime = {
  mal_id: 42, title: 'Example Sky', type: 'TV', episodes: 16, status: 'Finished Airing',
  score: 8.4, genres: [{ mal_id: 8, name: 'Drama' }],
  images: { jpg: { image_url: 'https://cdn.myanimelist.net/images/smoke-fixture.jpg' } },
}
const manga = { mal_id: 42, title: 'Paper Sky', type: 'Manga', volumes: 3 }
const character = { mal_id: 17, name: 'Example Pilot' }
const headers = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'Retry-After',
}

function reply(route: Route, json: unknown) {
  return route.fulfill({ json, headers })
}

function listing(data: unknown[], page = 1, next = false) {
  return { data, pagination: { current_page: page, has_next_page: next } }
}

test('cancels stale search, paginates, restores the list and loads cast on demand', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 })
  const seen: string[] = []
  let releaseSlowResponse: () => void = () => {}
  const slowResponse = new Promise<void>((resolve) => { releaseSlowResponse = resolve })
  await page.route('https://cdn.myanimelist.net/**', (route) => route.fulfill({ status: 404, body: '' }))
  await page.route('https://api.tenrai.org/v1/**', async (route) => {
    const { pathname, search } = new URL(route.request().url())
    const args = new URLSearchParams(search)
    seen.push(pathname + search)
    if (args.get('q') === 'obsolete') {
      await slowResponse
      await reply(route, listing([{ ...anime, title: 'Stale result' }])).catch(() => {})
    } else if (pathname === '/v1/anime' && args.get('q') === 'sky') {
      if (args.get('page') === '2') await reply(route, listing([{ ...anime, mal_id: 43, title: 'Second Sky' }], 2))
      else await reply(route, listing([anime], 1, true))
    } else if (pathname === '/v1/anime/43/full') {
      await reply(route, { data: { ...anime, mal_id: 43, title: 'Second Sky', synopsis: 'An example synopsis.' } })
    } else if (pathname === '/v1/anime/43/characters') {
      await reply(route, { data: [{ character, role: 'Main' }] })
    } else {
      await route.fulfill({ status: 404, json: {}, headers })
    }
  })

  try {
    await page.goto('/anime')
    const search = page.getByRole('searchbox', { name: 'Search anime' })
    await search.fill('x')
    await expect(page.getByText('Enter at least two characters')).toBeVisible()
    expect(seen).toEqual([])

    await search.fill('obsolete')
    await expect.poll(() => seen.some((url) => url.includes('q=obsolete'))).toBe(true)
    const cancelled = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().includes('q=obsolete'),
    })
    await search.fill('sky')
    await cancelled
    await expect(page.getByRole('link', { name: 'Example Sky' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    releaseSlowResponse()
    await expect(page.getByText('No image')).toBeVisible()
    await expect(page.getByText('Stale result')).toHaveCount(0)
    expect(seen.some((url) => url.includes('/full'))).toBe(false)

    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('link', { name: 'Second Sky' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Search results' })).toBeFocused()
    await page.getByRole('link', { name: 'Second Sky' }).click()
    await expect(page.getByRole('heading', { name: 'Second Sky', level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'View on MyAnimeList' })).toHaveAttribute('href', 'https://myanimelist.net/anime/43')
    expect(seen.some((url) => url.includes('/43/characters'))).toBe(false)

    await page.getByRole('button', { name: 'Show cast' }).click()
    await expect(page.getByRole('link', { name: /Example Pilot/ })).toBeVisible()
    await page.getByRole('link', { name: 'Back to Anime' }).click()
    await expect(page).toHaveURL(/q=sky.*page=2/)
    await expect(page.getByRole('link', { name: 'Second Sky' })).toBeVisible()
    expect(seen.filter((url) => url.includes('q=sky') && url.includes('page=2'))).toHaveLength(1)
  } finally {
    releaseSlowResponse()
  }
})

test('switches discovery lists and formats and opens a manga detail', async ({ page }) => {
  const paths: URL[] = []
  await page.route('https://cdn.myanimelist.net/**', (route) => route.abort())
  await page.route('https://api.tenrai.org/v1/**', (route) => {
    const url = new URL(route.request().url())
    paths.push(url)
    if (url.pathname.endsWith('/42/full')) {
      return reply(route, { data: { ...manga, synopsis: 'An example manga.', relations: [{
        relation: 'Adaptation', entry: [{ name: 'Example Sky', type: 'anime', mal_id: 42 }],
      }] } })
    }
    if (url.pathname === '/v1/top/manga') return reply(route, listing([manga], 1, true))
    return reply(route, listing([anime]))
  })

  await page.goto('/discover')
  await expect(page.getByRole('heading', { name: 'This season' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Example Sky' })).toBeVisible()
  await expect(page.getByLabel('Format')).toHaveCount(0)

  await page.getByRole('link', { name: 'Top anime' }).click()
  await expect.poll(() => paths.some((url) => url.pathname === '/v1/top/anime' && !url.searchParams.has('filter'))).toBe(true)
  await page.getByRole('link', { name: 'Popular anime' }).click()
  await expect.poll(() => paths.some((url) => url.pathname === '/v1/top/anime' && url.searchParams.get('filter') === 'bypopularity')).toBe(true)
  await page.getByRole('link', { name: 'Top manga' }).click()
  await expect.poll(() => paths.some((url) => url.pathname === '/v1/top/manga' && !url.searchParams.has('filter'))).toBe(true)
  await page.getByRole('link', { name: 'Popular manga' }).click()
  await expect(page.getByRole('heading', { name: 'Popular manga' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Paper Sky' })).toBeVisible()
  await page.getByLabel('Format').selectOption('manga')
  await expect.poll(() => paths.some((url) =>
    url.pathname === '/v1/top/manga' && url.searchParams.get('filter') === 'bypopularity'
    && url.searchParams.get('type') === 'manga' && url.searchParams.get('page') === '1',
  )).toBe(true)

  await page.getByRole('link', { name: 'Paper Sky' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Paper Sky' })).toBeVisible()
  await expect(page.getByText('Unknown', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Example Sky' })).toHaveAttribute('href', '/anime/42')
})

test('shows character appearances and voice actors from a shareable search', async ({ page }) => {
  await page.route('https://api.tenrai.org/v1/**', (route) => {
    if (new URL(route.request().url()).pathname === '/v1/characters') return reply(route, listing([character]))
    return reply(route, { data: {
      ...character,
      about: 'An example character biography.\n\n' + 'A longer biography entry. '.repeat(24),
      anime: [{ anime: { mal_id: 42, title: 'Example Sky' }, role: 'Main' }],
      manga: [{ manga: { mal_id: 42, title: 'Paper Sky' }, role: 'Supporting' }],
      voices: [{ person: { mal_id: 39, name: 'Example Actor' }, language: 'Japanese' }],
    } })
  })
  await page.goto('/characters?q=pilot')
  await expect(page.getByRole('searchbox', { name: 'Search characters' })).toHaveValue('pilot')
  await page.getByRole('link', { name: 'Example Pilot' }).click()
  await expect(page.getByRole('heading', { name: 'Example Pilot', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Example Sky' })).toHaveAttribute('href', '/anime/42')
  await expect(page.getByRole('link', { name: 'Paper Sky' })).toHaveAttribute('href', '/manga/42')
  await expect(page.getByRole('link', { name: 'Example Actor' })).toHaveAttribute('href', 'https://myanimelist.net/people/39')
  await expect(page.getByText('Japanese')).toBeVisible()
  await expect(page.getByText(/^A longer biography entry/)).toBeHidden()
  await page.getByText('Read full biography').click()
  await expect(page.getByText(/^A longer biography entry/)).toBeVisible()
})

test('handles empty data, invalid responses, bounded outage retries, and a rate limit', async ({ page }) => {
  const attempts: Record<string, number> = {}
  await page.route('https://api.tenrai.org/v1/**', async (route) => {
    const term = new URL(route.request().url()).searchParams.get('q') ?? ''
    attempts[term] = (attempts[term] ?? 0) + 1
    if (term === 'invalid' && attempts[term] === 1) {
      await reply(route, listing([{ ...manga, mal_id: '42' }]))
    } else if (term === 'offline') {
      await route.fulfill({ status: 503, json: {}, headers })
    } else if (term === 'rate limit') {
      await route.fulfill({ status: 429, json: {}, headers: { ...headers, 'retry-after': '60' } })
    } else {
      await reply(route, listing([]))
    }
  })

  await page.goto('/manga?q=invalid')
  await expect(page.getByRole('alert')).toContainText('could not read')
  expect(attempts.invalid).toBe(1)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('No matches on this page')).toBeVisible()
  expect(attempts.invalid).toBe(2)

  const search = page.getByRole('searchbox', { name: 'Search manga' })
  await search.fill('offline')
  await expect(page.getByRole('alert')).toContainText('could not be reached')
  expect(attempts.offline).toBe(3)

  await search.fill('rate limit')
  await expect(page.getByRole('alert')).toContainText('limiting requests')
  expect(attempts['rate limit']).toBe(1)
})
