import { readFile, readdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

test('deep links expose the standalone manifest and correctly sized install icons', async ({ page }) => {
  await page.goto('/library/anime')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  const response = await page.request.get('/manifest.webmanifest')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toMatch(/^application\/manifest\+json\b/)
  const manifest = await response.json()
  expect(manifest).toMatchObject({
    id: '/', scope: '/', start_url: '/', display: 'standalone',
    name: 'SEKAI//OTAKU', short_name: 'SEKAI', theme_color: '#fff8e7', background_color: '#fff8e7',
  })

  const icons = [
    { src: '/icons/icon-192.png', size: 192, purpose: 'any' },
    { src: '/icons/icon-512.png', size: 512, purpose: 'any' },
    { src: '/icons/maskable-512.png', size: 512, purpose: 'maskable' },
  ]
  for (const { src, size, purpose } of icons) {
    expect(manifest.icons).toContainEqual({ src, sizes: `${size}x${size}`, type: 'image/png', purpose })
  }
  const apple = { src: '/icons/apple-touch-icon.png', size: 180 }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', apple.src)
  for (const { src, size } of [...icons, apple]) {
    expect((await page.request.get(src)).headers()['content-type']).toMatch(/^image\/png\b/)
    const dimensions = await page.evaluate(async url => {
      const image = new Image()
      image.src = url
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, src)
    expect(dimensions).toEqual([size, size])
  }
})

async function expectShellOnly(page: Page) {
  const origin = new URL(page.url()).origin
  const [assets, icons] = await Promise.all([readdir('dist/assets'), readdir('dist/icons')])
  const paths = ['/index.html', '/manifest.webmanifest',
    ...assets.map(name => '/assets/' + name), ...icons.map(name => '/icons/' + name)]
  const stored = await page.evaluate(async () => {
    const keys = await caches.keys()
    const requests = await Promise.all(keys.map(async key => (await caches.open(key)).keys()))
    return { keys, urls: requests.flat().map(request => request.url) }
  })
  expect(stored.keys).toEqual([expect.stringMatching(/^sekai-otaku-shell-[a-f0-9]{64}$/)])
  expect(stored.urls.sort()).toEqual(paths.map(path => origin + path).sort())
}

test('an evicted shell is rebuilt online for a subsequent offline deep link', async ({ page, context }) => {
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  const cache = await page.evaluate(async () => {
    const [name] = await caches.keys()
    await caches.delete(name!)
    return name!
  })
  await page.goto('/library/anime')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My Anime')
  await expect.poll(() => page.evaluate(async name =>
    !!await caches.match('/index.html', { cacheName: name }), cache)).toBe(true)
  await expectShellOnly(page)
  await context.setOffline(true)
  await page.goto('/settings')
  await expect(page.getByLabel('Display name')).toBeVisible()
})

test('the root worker controls deep links and only stores the build inventory', async ({ page }) => {
  await page.goto('/')
  const worker = await page.request.get('/sw.js')
  expect(worker.status()).toBe(200)
  expect(worker.headers()['cache-control']).toContain('must-revalidate')
  expect(worker.headers()['content-type']).toMatch(/^(text|application)\/javascript\b/)
  const origin = new URL(page.url()).origin
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toBe(origin + '/sw.js')
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(origin + '/')

  await page.goto('/library/manga')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My Manga')
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js')
  await expectShellOnly(page)
})

test('cold offline launch, catalogue fallback, local edits, statistics and JSON round trip', async ({ context, page }) => {
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.close()
  await context.setOffline(true)
  const app = await context.newPage()
  const response = await app.goto('/settings')
  expect(response?.fromServiceWorker()).toBe(true)
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  await expect(app.getByText('Offline.', { exact: true })).toBeVisible()
  const date = '2026-12-30T00:00:00.000Z'
  const entry = { malId: 7, createdAt: date, updatedAt: date, notes: '' }
  const snapshot = { malId: 7, imageUrl: 'https://cdn.myanimelist.net/images/example.jpg' }
  const fixture = {
    schemaVersion: 1, exportedAt: date,
    anime: [{ ...entry, status: 'watching', episodesWatched: 1, score: null }],
    manga: [{ ...entry, status: 'reading', chaptersRead: 3, volumesRead: 1, score: null }],
    characters: [{ ...entry, favorite: true, tags: [], category: null, tier: 'S' }],
    snapshots: [
      { ...snapshot, title: 'Sky', kind: 'anime', sourceUrl: 'https://myanimelist.net/anime/7', genres: [], totalEpisodes: 10 },
      { ...snapshot, title: 'Cloud', kind: 'manga', sourceUrl: 'https://myanimelist.net/manga/7', genres: [], totalChapters: null, totalVolumes: null },
      { ...snapshot, title: 'Pilot', kind: 'character', sourceUrl: 'https://myanimelist.net/character/7' },
    ],
    preferences: [],
  }
  const upload = (buffer: Buffer) => app.getByLabel('Import JSON').setInputFiles({
    name: 'private.json', mimeType: 'application/json', buffer,
  })
  const button = (name: string) => app.getByRole('button', { name, exact: true })
  await upload(Buffer.from(JSON.stringify(fixture)))
  await button('Merge backup').click()
  await expect(app.getByText(/Merge complete/)).toBeVisible()
  await app.goto('/')
  await button('Increase Episodes for Sky').click()
  await button('Increase Chapters for Cloud').click()
  await expect(app.getByText('4 / ?')).toBeVisible()
  await button('Favorite character').click()
  await expect(app.locator('.picker').getByText('Pilot')).toBeVisible()
  await app.goto('/library/characters')
  await expect(app.locator('.tier')).toHaveText('Tier S')
  await app.goto('/library/anime')
  await expect(app.getByText('Art offline')).toBeVisible()
  await button('Edit Sky').click()
  await app.getByLabel('Personal rating').selectOption('9')
  await app.getByLabel('Personal notes').fill('Local note')
  await button('Save changes').click()
  await expect(app.getByText('Local note')).toBeVisible()
  await app.reload()
  await expect(app.getByText('Watching · 9/10')).toBeVisible()
  await expect(app.getByText('Local note')).toBeVisible()
  await app.goto('/statistics')
  await expect(app.getByText('2 episodes watched')).toBeVisible()
  await app.goto('/discover?list=browse-anime')
  await expect(app.getByText('Catalogue offline')).toBeVisible()
  await app.goto('/settings')
  await app.getByLabel('Display name').fill('Kai')
  await button('Save preferences').click()
  await expect(app.getByText('Preferences saved.')).toBeVisible()
  const download = app.waitForEvent('download')
  await button('Export JSON').click()
  const json = await readFile(await (await download).path())
  const data = JSON.parse(json.toString())
  expect(data.anime[0]).toMatchObject({ score: 9, episodesWatched: 2, notes: 'Local note' })
  expect(data.manga[0].chaptersRead).toBe(4)
  await button('Reset preferences').click()
  await expect(app.getByLabel('Display name')).toHaveValue('')
  await upload(json)
  await app.getByRole('radio', { name: /Replace/ }).check()
  await app.getByRole('checkbox', { name: /I confirm/ }).check()
  await button('Replace and restore').click()
  await expect(app.getByText(/Backup restored/)).toBeVisible()
  await app.reload()
  await expect(app.getByLabel('Display name')).toHaveValue('Kai')
  await expectShellOnly(app)
  await context.setOffline(false)
  // Firefox automation can restore navigator.onLine without emitting "online".
  await app.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(app.getByText('Offline.', { exact: true })).toHaveCount(0)
})
