import { expect, test } from '@playwright/test'
import type { Page, Route } from '@playwright/test'

const base = '/discover?list=browse-'
const headers = { 'access-control-allow-origin': '*' }
const action = { mal_id: 1, name: 'Action' }
const fantasy = { mal_id: 10, name: 'Fantasy' }
const work = { mal_id: 123, title: 'Zephyr', score: 9, genres: [action, fantasy] }
const next = { ...work, mal_id: 125, title: 'Northwind' }
const reply = (route: Route, json: unknown) => route.fulfill({ json, headers })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function mockDiscovery(page: Page) {
  const calls: URL[] = []
  await page.route('https://api.tenrai.org/**', route => {
    const url = new URL(route.request().url())
    calls.push(url)
    const params = url.searchParams
    if (url.pathname.includes('/genres/')) {
      const mal_id = url.pathname.endsWith('anime') ? 41 : 45
      return reply(route, { data: [action, fantasy, { mal_id, name: 'Suspense' }] })
    }
    if (url.pathname.endsWith('/full')) return reply(route, { data: next })
    const current = Number(params.get('page'))
    const items = [work, { ...work, mal_id: 124, title: 'Aurora', score: 8 }]
    return reply(route, {
      data: current === 2 ? [next] : params.has('genres') ? items : [work],
      pagination: { current_page: current, has_next_page: current === 1, items: { total: 21 } },
    })
  })
  return calls
}

async function expand(page: Page) {
  const toggle = page.locator('.filter-toggle')
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.press('Enter')
}

test('applies one AND request, retains server order and restores filters through detail, history and reset', async ({ page }) => {
  const calls = await mockDiscovery(page)
  await page.goto('/settings')
  await page.getByLabel('Catalogue order').selectOption('name')
  await button(page, 'Save preferences').click()
  await expect(page.getByText('Preferences saved.')).toBeVisible()
  await page.goto(base + 'anime')
  const titles = page.locator('.poster-card h3')
  await expect(titles).toHaveText(['Zephyr'])
  expect(calls.map(url => url.pathname)).toEqual(['/v1/genres/anime', '/v1/anime'])
  expect(calls[1]?.searchParams.get('order_by')).toBe('members')
  await expand(page)
  await button(page, 'Fantasy').press('Space')
  await button(page, 'Action').press('Enter')
  await expect(button(page, 'Action')).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Format').selectOption('tv')
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('complete')
  await page.getByLabel('Start year').fill('2020')
  await page.getByLabel('Minimum score').selectOption('7.5')
  await page.getByLabel('Sort by').selectOption('score')
  expect(calls).toHaveLength(2)
  await button(page, 'Apply filters').press('Enter')
  await expect(titles).toHaveText(['Zephyr', 'Aurora'])
  await expect(page.getByRole('heading', { name: 'Browse anime' })).toBeFocused()
  expect(calls).toHaveLength(3)
  expect(Object.fromEntries(calls[2]!.searchParams)).toEqual({
    genres: '1,10', status: 'complete', type: 'tv', min_score: '7.5', year: '2020',
    order_by: 'score', sort: 'desc', page: '1', limit: '20', sfw: 'true', strict_params: 'true',
  })
  const applied = page.url()
  await button(page, 'Next').click()
  await expect(titles).toHaveText(['Northwind'])
  expect(page.url()).toBe(applied + '&page=2')
  expect(calls).toHaveLength(4)
  await page.getByRole('link', { name: 'Northwind' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Northwind' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to Discover' }).click()
  await expect(page).toHaveURL(applied + '&page=2')
  await expect(titles).toHaveText(['Northwind'])
  await button(page, 'Remove Action').click()
  await expect(page).not.toHaveURL(/page=2/)
  await expect(titles).toHaveText(['Zephyr', 'Aurora'])
  await page.goBack()
  await expect(titles).toHaveText(['Northwind'])
  await page.goForward()
  await expect(titles).toHaveText(['Zephyr', 'Aurora'])
  await expand(page)
  await button(page, 'Reset filters').click()
  await expect(page).toHaveURL(/discover\?list=browse-anime$/)
  await expect(titles).toHaveText(['Zephyr'])
  expect(calls).toHaveLength(6)
})

test('validates shared links against separate genre catalogues, recovers invalid links and reflows', async ({ page }) => {
  const calls = await mockDiscovery(page)
  await page.goto(base + 'manga&status=airing')
  await expect(page.getByRole('alert')).toContainText('unavailable')
  expect(calls).toHaveLength(0)
  await page.goto(base + 'manga&genres=41')
  await expect(page.getByRole('alert')).toContainText('unavailable')
  expect(calls.map(x => x.pathname)).toEqual(['/v1/genres/manga'])
  await page.getByRole('link', { name: 'Reset filters' }).click()
  await expect(page.locator('a.poster-card')).toHaveCount(1)
  await page.goto(base + 'manga&sort=latest&genres=45,45&page=1')
  await expect(page).toHaveURL(/list=browse-manga&genres=45&sort=latest$/)
  await expect(page.locator('a.poster-card')).toHaveCount(2)
  expect(calls.at(-1)?.searchParams.get('order_by')).toBe('start_date')
  await page.reload()
  await expect(button(page, 'Remove Suspense')).toBeVisible()
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    await expand(page)
    await expect(button(page, 'Suspense')).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.getByRole('link', { name: 'Browse anime' }).click()
  await expect(page.locator('a.poster-card')).toHaveCount(1)
  await expand(page)
  await button(page, 'Suspense').press('Space')
  await button(page, 'Apply filters').press('Enter')
  await expect(page.locator('a.poster-card')).toHaveCount(2)
  expect(calls.at(-1)?.searchParams.get('genres')).toBe('41')
})

test('keeps mobile drafts across page history and syncs applied filters without remounting', async ({ page }) => {
  const calls = await mockDiscovery(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + 'anime')
  const toggle = page.locator('.filter-toggle')
  const actionChip = button(page, 'Action')
  const titles = page.locator('.poster-card h3')
  await expect(titles).toHaveText(['Zephyr'])
  await expand(page)
  await actionChip.press('Space')
  await page.getByLabel('Start year').fill('2020')
  await toggle.click()
  await expand(page)
  await expect(actionChip).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Next').click()
  await expect(titles).toHaveText(['Northwind'])
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Start year')).toHaveValue('2020')
  expect(calls.at(-1)?.searchParams.has('genres')).toBe(false)
  await page.goBack()
  await expect(titles).toHaveText(['Zephyr'])
  await expect(actionChip).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Apply filters').click()
  await expect(titles).toHaveText(['Zephyr', 'Aurora'])
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expand(page)
  await button(page, 'Fantasy').press('Space')
  await page.goBack()
  await expect(titles).toHaveText(['Zephyr'])
  await expect(actionChip).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByLabel('Start year')).toHaveValue('')
  await page.goForward()
  await expect(actionChip).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Fantasy')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByLabel('Start year')).toHaveValue('2020')
  await button(page, 'Reset filters').click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(titles).toHaveText(['Zephyr'])
  expect(calls).toHaveLength(4)
})

test('retries malformed genre metadata, shows empty pages and announces throttling', async ({ page }) => {
  let count = 0
  await page.route('https://api.tenrai.org/**', route => {
    count++
    if (count === 1) return reply(route, { data: [{ name: 'Action' }] })
    if (count === 2) return reply(route, { data: [action] })
    if (count === 3) return reply(route, { data: [], pagination: { current_page: 1, has_next_page: true } })
    return route.fulfill({ status: 429, headers: { ...headers, 'retry-after': '90', 'access-control-expose-headers': 'Retry-After' } })
  })
  await page.goto(base + 'anime&genres=1')
  await expect(page.getByRole('alert')).toContainText('could not read')
  expect(count).toBe(1)
  await button(page, 'Try again').click()
  await expect(page.getByText('No matches on this page')).toBeVisible()
  await button(page, 'Next').click()
  await expect(page.getByRole('alert')).toContainText('limiting requests')
  expect(count).toBe(4)
})

test('cancels a stale browse request when the applied filters change', async ({ page }) => {
  let release = () => {}
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('https://api.tenrai.org/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.includes('/genres/')) return reply(route, { data: [action] })
    if (!url.searchParams.has('genres')) await pending
    await reply(route, { data: [work], pagination: { current_page: 1, has_next_page: false } }).catch(() => {})
  })
  try {
    const started = page.waitForRequest(/\/v1\/anime\?/)
    await page.goto(base + 'anime')
    const first = await started
    const aborted = page.waitForEvent('requestfailed', { predicate: request => request === first })
    await expand(page)
    await button(page, 'Action').press('Enter')
    await button(page, 'Apply filters').press('Enter')
    await aborted
    await expect(page.locator('a.poster-card')).toHaveCount(1)
  } finally { release() }
})
