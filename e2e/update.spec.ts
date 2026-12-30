import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { readFile, readdir } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { build } from 'vite'

test.use({ serviceWorkers: 'allow' })

const types: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
}

async function files(dir: string) {
  const result = new Map<string, Buffer>()
  for (const path of await readdir(dir, { recursive: true })) {
    if (extname(path) in types) result.set('/' + path.replaceAll('\\', '/'), await readFile(join(dir, path)))
  }
  return result
}

test('two builds coordinate deferral, active edits, offline restart and rollback', async ({ page, context }, info) => {
  test.setTimeout(60000)
  const outDir = info.outputPath('build-b')
  await build({
    logLevel: 'error', build: { outDir },
    plugins: [{
      name: 'mark-second-build',
      transform(code, id) {
        if (id.endsWith('/src/main.tsx')) return code + '\ndocument.documentElement.dataset.build = "B"'
      },
    }],
  })
  const a = await files('dist')
  const b = await files(outDir)
  expect(b.get('/index.html')).not.toEqual(a.get('/index.html'))
  let current = a
  let broken = false
  let holdRepair = false
  let releaseRepair: (() => void) | undefined
  const server = createServer((req, res) => {
    const path = req.url === '/' ? '/index.html' : req.url!
    const body = current.get(path)
    if (broken && path === '/icons/icon-192.png') return res.writeHead(503).end()
    if (!body) return res.writeHead(404).end()
    if (holdRepair && path === '/icons/icon-192.png') {
      releaseRepair = () => res.writeHead(200, { 'Content-Type': 'image/png' }).end(body)
      return
    }
    res.writeHead(200, { 'Content-Type': types[extname(path)]!, 'Cache-Control': 'no-cache' }).end(body)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing loopback port')
    const origin = 'http://127.0.0.1:' + address.port
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const keys = () => page.evaluate(async () => (await caches.keys()).sort())
    const buildB = page.locator('html[data-build="B"]')
    await page.goto(origin)
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    await page.evaluate(() => caches.open('other-app').then(() => true))
    const original = await keys()
    await context.setOffline(true)
    await page.goto(origin + '/settings')
    const at = '2026-12-30T00:00:00.000Z'
    await page.getByLabel('Import JSON').setInputFiles({
      name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
        schemaVersion: 1, exportedAt: at, anime: [{
          malId: 7, createdAt: at, updatedAt: at, notes: '', status: 'watching', score: null, episodesWatched: 3,
        }], manga: [], characters: [], preferences: [], snapshots: [{
          malId: 7, title: 'Sky', kind: 'anime', sourceUrl: 'https://myanimelist.net/anime/7',
          imageUrl: null, genres: [], totalEpisodes: 12,
        }],
      })),
    })
    await button('Merge backup').click()
    await expect(page.getByText(/Merge complete/)).toBeVisible()
    await page.goto(origin + '/library/anime')
    await button('Edit Sky').click()
    await page.getByLabel('Personal notes').fill('Keep me')
    current = b
    await context.setOffline(false)
    // Firefox automation sometimes changes navigator.onLine without dispatching online.
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByText('Update available')).toHaveCount(1)
    await expect(page.getByLabel('Personal notes')).toHaveValue('Keep me')
    await button('Save changes').click()
    await expect(page.getByText('Keep me')).toBeVisible()
    // An evicted document must never cause a controlled navigation to pick up B's HTML.
    await page.evaluate(async name => (await caches.open(name)).delete('/index.html'),
      original.find(key => key.startsWith('sekai-otaku-shell-'))!)
    const other = await context.newPage()
    expect((await other.goto(origin))?.fromServiceWorker()).toBe(true)
    await expect(other.locator('html[data-build="B"]')).toHaveCount(0)
    await other.getByRole('button', { name: 'Later' }).click()
    await expect(other.getByText('Update available')).toHaveCount(0)
    await other.reload()
    await expect(other.getByRole('link', { name: 'Sky' })).toBeVisible()
    await expect(other.getByText('Update available')).toHaveCount(0)
    await page.bringToFront()
    await button('Update now').click()
    await expect(page.getByText(/Close other SEKAI/)).toBeVisible()
    await other.close()
    await page.goto(origin + '/settings')
    await page.getByLabel('Display name').fill('Local')
    await button('Update now').click()
    await expect(page.getByText(/finish your edits/)).toBeVisible()
    await button('Save preferences').click()
    await expect(page.getByText('Preferences saved.')).toBeVisible()
    // Simulate eviction between successful installation and the user's decision.
    const waiting = (await keys()).find(key => !original.includes(key))!
    await page.evaluate(async name => (await caches.open(name)).delete('/icons/icon-192.png'), waiting)
    broken = true
    await button('Update now').click()
    await expect(page.getByText(/download is incomplete/)).toBeVisible()
    await expect(buildB).toHaveCount(0)
    broken = false
    const requestActivation = (expires: number) => page.evaluate(async deadline => {
      const worker = (await navigator.serviceWorker.ready).waiting!
      const channel = new MessageChannel()
      return new Promise<string>(resolve => {
        channel.port1.onmessage = event => resolve(event.data)
        worker.postMessage({ type: 'activate-update', expires: deadline }, [channel.port2])
      })
    }, expires)
    holdRepair = true
    await button('Update now').click()
    await expect.poll(() => !!releaseRepair).toBe(true)
    expect(await requestActivation(Date.now() + 10000)).toBe('busy')
    const late = await context.newPage()
    await late.goto(origin)
    await expect(late.getByRole('link', { name: 'Sky' })).toBeVisible()
    await page.bringToFront()
    holdRepair = false
    releaseRepair!()
    await expect(page.getByText(/Close other SEKAI/)).toBeVisible()
    await late.close()
    expect(await requestActivation(Date.now() - 1)).toBe('busy')
    await expect(buildB).toHaveCount(0)
    // Hold an overlapping write transaction open until the app has tried to update.
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('sekai-otaku')
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const transaction = database.transaction('animeEntries', 'readwrite')
      const store = transaction.objectStore('animeEntries')
      transaction.oncomplete = () => database.close()
      const hold = () => {
        const read = store.get(7)
        read.onsuccess = () => {
          if (document.body.dataset.commit) store.put({ ...read.result, episodesWatched: 4 })
          else hold()
        }
      }
      hold()
    })
    await button('Update now').click()
    await expect(page.getByText('Finishing local changes…')).toBeVisible()
    await expect(buildB).toHaveCount(0)
    await page.evaluate(() => { document.body.dataset.commit = 'yes' })
    await expect(buildB).toHaveCount(1)
    await expect(page.getByLabel('Display name')).toHaveValue('Local')
    await expect.poll(keys).toHaveLength(2)
    expect(await keys()).toContain('other-app')
    expect(await keys()).not.toEqual(original)
    await context.setOffline(true)
    await page.reload()
    await expect(buildB).toHaveCount(1)
    const download = page.waitForEvent('download')
    await button('Export JSON').click()
    const data = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    expect(data.schemaVersion).toBe(1)
    expect(data.anime[0]).toMatchObject({ notes: 'Keep me', episodesWatched: 4 })
    current = a
    await context.setOffline(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await button('Update now').click()
    await expect(buildB).toHaveCount(0)
    await expect.poll(keys).toEqual(original)
    await page.goto(origin + '/library/anime')
    await expect(page.getByText('Keep me')).toBeVisible()
    await expect(button('Update now')).toHaveCount(0)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
