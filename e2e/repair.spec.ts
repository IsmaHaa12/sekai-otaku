import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

// Instrument only the loopback worker. Its own listener starts maintenance first.
// Wait for that exact pass before inspecting the cache, even when a write fails.
const probe = `
  const put = Cache.prototype.put
  let failAt
  Cache.prototype.put = function (key, value) {
    if (key === failAt) {
      failAt = undefined
      throw new DOMException('Simulated storage failure', key === '/index.html' ? 'QuotaExceededError' : 'AbortError')
    }
    return put.call(this, key, value)
  }
  self.addEventListener('message', event => {
    if (event.data.type !== 'booted' || !event.ports[0]) return
    failAt = event.data.failAt
    event.waitUntil((async () => {
      await maintenance
      event.ports[0].postMessage(await complete())
    })())
  })
`

function maintain(page: Page, failAt?: string) {
  return page.evaluate(key => {
    const channel = new MessageChannel()
    const entry = new URL(document.querySelector<HTMLScriptElement>('script[type="module"]')!.src).pathname
    return new Promise<boolean>(resolve => {
      channel.port1.onmessage = event => { channel.port1.close(); resolve(event.data) }
      navigator.serviceWorker.controller!.postMessage({ type: 'booted', entry, failAt: key }, [channel.port2])
    })
  }, failAt)
}

for (const failure of ['quota', 'abort']) {
  test(`existing shell survives a partial ${failure} repair and recovers with two windows`, async ({ page, context, baseURL }) => {
    const worker = await readFile('dist/sw.js', 'utf8')
    let interrupted = false
    let interruptions = 0
    const server = createServer(async (request, response) => {
      const path = request.url!
      response.setHeader('Cache-Control', 'no-store')
      if (path === '/sw.js') return response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(worker + '\n' + probe)
      if (interrupted && path === '/icons/icon-512.png') {
        interruptions++
        return response.destroy()
      }
      try {
        const source = await fetch(baseURL + path)
        response.writeHead(source.status, { 'Content-Type': source.headers.get('content-type')! })
        response.end(Buffer.from(await source.arrayBuffer()))
      } catch {
        response.destroy()
      }
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Missing loopback port')
      const settings = 'http://127.0.0.1:' + address.port + '/settings'
      await page.goto(settings)
      await page.getByLabel('Display name').fill('Keep this setting')
      await page.getByRole('button', { name: 'Save preferences' }).click()
      await expect(page.getByText('Preferences saved.')).toBeVisible()
      await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
      expect(await maintain(page)).toBe(true)

      const previous = 'sekai-otaku-shell-' + 'b'.repeat(64)
      const active = await page.evaluate(async ({ previous, failure }) => {
        const [name] = await caches.keys()
        const cache = await caches.open(name!)
        const old = await caches.open(previous)
        for (const key of await cache.keys()) await old.put(key, (await cache.match(key))!)
        await (await caches.open('unrelated')).put('/sentinel', new Response('unchanged'))
        await cache.delete('/manifest.webmanifest')
        if (failure === 'abort') {
          await cache.put('/icons/maskable-512.png', new Response('damaged', { headers: { 'Content-Type': 'image/png' } }))
        }
        return name!
      }, { previous, failure })
      const has = (name: string, path: string) => page.evaluate(async ({ name, path }) =>
        !!await caches.match(path, { cacheName: name }), { name, path })

      // The missing manifest is rewritten before the failure. All asset keys now exist.
      const finished = await maintain(page, failure === 'quota' ? '/index.html' : '/icons/icon-512.png')
      expect(await has(active, '/manifest.webmanifest')).toBe(true)
      expect(finished).toBe(false)
      expect(await has(active, '/index.html')).toBe(false)
      interrupted = true
      expect(await maintain(page)).toBe(false)
      expect(interruptions).toBeGreaterThan(0)
      expect(await has(previous, '/index.html')).toBe(true)

      const other = await context.newPage()
      await other.goto(settings)
      await expect(other.getByLabel('Display name')).toHaveValue('Keep this setting')
      expect(await maintain(other)).toBe(false)
      interrupted = false
      await page.bringToFront()
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await expect.poll(() => has(active, '/index.html')).toBe(true)
      expect(await maintain(page)).toBe(true)
      expect(await has(previous, '/index.html')).toBe(true)
      await other.close()
      expect(await maintain(page)).toBe(true)
      expect(await has(previous, '/index.html')).toBe(false)
      await context.setOffline(true)
      await page.reload()
      await expect(page.getByLabel('Display name')).toHaveValue('Keep this setting')
      expect(await page.evaluate(async () =>
        (await caches.match('/sentinel', { cacheName: 'unrelated' }))?.text())).toBe('unchanged')
    } finally {
      server.close()
      server.closeAllConnections()
    }
  })
}
