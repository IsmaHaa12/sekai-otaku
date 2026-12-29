import console from 'node:console'
// Run against a fresh build. The generated backup stays inside the isolated browser.
import { preview } from 'vite'
import { chromium } from 'playwright'
import { performance } from 'node:perf_hooks'
import { Buffer } from 'node:buffer'
import { cpus, release } from 'node:os'

const server = await preview({ preview: { port: 4197, strictPort: true } })
const browser = await chromium.launch()
try {
  console.log(release(), cpus()[0].model, browser.version())
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:4197', viewport: { width: 1440, height: 900 } })
  await page.route(/^https:/, route => route.abort())
  const time = async (label, action) => {
    const start = performance.now()
    await action()
    console.log(label, Math.round(performance.now() - start), 'ms')
  }
  await time('Dashboard ready', async () => {
    await page.goto('/')
    await page.getByText(/Local storage is ready/).waitFor()
  })
  await page.waitForFunction(() => globalThis.performance.getEntriesByName('first-contentful-paint').length > 0)
  console.log('Paint', await page.evaluate(() => globalThis.performance.getEntriesByType('paint').map(p => [p.name, p.startTime])))
  const date = '2026-12-29T00:00:00Z'
  const anime = Array.from({length: 1000}, (_, index) => ({
    malId: index + 1, status: 'watching', score: 8, episodesWatched: 1, notes: 'N'.repeat(9900), createdAt: date, updatedAt: date,
  }))
  const snapshots = anime.map(({malId}) => ({malId, title: 'Sky ' + malId, kind: 'anime', imageUrl: null,
    sourceUrl: 'https://myanimelist.net/anime/' + malId, genres: [], totalEpisodes: 24}))
  const buffer = Buffer.from(JSON.stringify({ schemaVersion: 1, exportedAt: date, anime, snapshots, manga: [], characters: [], preferences: [] }))
  console.log('Backup bytes', buffer.length)
  await page.goto('/settings')
  await time('Preview', async () => {
    await page.getByLabel('Import JSON').setInputFiles({name: 'sample.json', mimeType: 'application/json', buffer})
    await page.getByText('Merge backup').waitFor()
  })
  await time('Merge', async () => {
    await page.getByText('Merge backup').click()
    await page.getByText(/Merge complete/).waitFor()
  })
  await time('Export', async () => {
    const download = page.waitForEvent('download')
    await page.getByText('Export JSON').click()
    await (await download).path()
  })
  await time('Shelf', async () => {
    await page.goto('/library/anime')
    await page.locator('.library-card').first().waitFor()
  })
  console.log('Mounted cards', await page.locator('.library-card').count())
  await time('Increment', async () => {
    await page.locator('.stepper button:last-child').first().click()
    await page.getByText('2 / 24').first().waitFor()
  })
  await time('Filter', async () => {
    await page.getByRole('searchbox').fill('Sky 999')
    await page.getByText('1 of 1000 saved').waitFor()
  })
  await time('Statistics', async () => {
    await page.goto('/statistics')
    await page.getByText('1001 episodes watched').waitFor()
  })
} finally {
  await browser.close()
  await server.close()
}
