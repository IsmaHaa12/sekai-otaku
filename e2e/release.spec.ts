import { expect, test } from '@playwright/test'

test('deep links keep privacy headers and CSP allows only the intended external origins', async ({ page }) => {
  const response = await page.goto('/library/anime')
  expect(response?.status()).toBe(200)
  const headers = response?.headers()
  expect(headers?.['x-robots-tag']).toBe('noindex, nofollow')
  expect(headers?.['referrer-policy']).toBe('no-referrer')
  expect(headers?.['x-content-type-options']).toBe('nosniff')
  expect(headers?.['x-frame-options']).toBe('DENY')
  const directives = headers?.['content-security-policy']?.split(';').map(value => value.trim())
  expect(directives).toEqual(expect.arrayContaining([
    "default-src 'self'", "script-src 'self'", "style-src 'self'",
    "img-src 'self' https://cdn.myanimelist.net", "connect-src 'self' https://api.tenrai.org",
    "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
  ]))
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  const script = await page.locator('script[type="module"][src]').getAttribute('src')
  expect(script).toMatch(/^\/assets\//)
  const asset = await page.request.get(script!)
  expect(asset.status()).toBe(200)
  expect(asset.headers()['content-type']).toContain('javascript')

  await page.route('https://cdn.myanimelist.net/images/test.svg', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  }))
  expect(await page.evaluate(async () => {
    const image = new Image()
    image.src = 'https://cdn.myanimelist.net/images/test.svg'
    await image.decode()
    return image.naturalWidth
  })).toBe(1)
})

test('large shelves remain keyboard accessible and only catalogue queries leave the app', async ({ page }) => {
  const requests: string[] = []
  await page.route(/^https:/, async route => {
    const request = route.request()
    requests.push(JSON.stringify([request.method(), request.url(), request.postData(), request.headers().referer]))
    await route.fulfill({ json: { data: [], pagination: { has_next_page: false } },
      headers: { 'access-control-allow-origin': '*' } })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 768, height: 1024 })
  const date = '2026-12-29T00:00:00Z'
  const anime = Array.from({ length: 41 }, (_, i) => ({
    malId: i + 1, status: 'watching', score: 9, episodesWatched: 7, notes: 'Private text', createdAt: date, updatedAt: date,
  }))
  const backup = { schemaVersion: 1, exportedAt: date, anime, snapshots: [], manga: [],
    characters: [{ malId: 7, notes: '', tags: ['Private tag'], tier: 'S', category: null, favorite: true, createdAt: date, updatedAt: date }],
    preferences: [{ key: 'displayName', value: 'Private name' }] }
  await page.goto('/settings')
  await page.getByLabel('Import JSON').setInputFiles({ name: 'fixture.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)) })
  await page.getByText('Merge backup').click()
  await expect(page.getByText(/Merge complete/)).toBeVisible()
  await page.goto('/library/anime')
  await expect(page.locator('.library-card')).toHaveCount(40)
  await page.getByRole('button', { name: /Show more/ }).press('Enter')
  await expect(page.locator('.library-cover').nth(40)).toBeFocused()
  await expect(page.locator('.library-cover').nth(40)).toHaveCSS('outline-style', 'solid')
  await page.goto('/statistics')
  await expect(page.getByText('Private tag')).toBeVisible()
  expect(requests).toEqual([])
  await page.goto('/anime?q=sky')
  await expect(page.getByText('No matches on this page')).toBeVisible()
  expect(requests).toEqual([JSON.stringify(['GET', 'https://api.tenrai.org/v1/anime?q=sky&page=1&limit=20&sfw=true', null, null])])
})
