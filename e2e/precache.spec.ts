import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

test('a broken update leaves the active shell usable and a corrected build can install', async ({ page, context, baseURL }) => {
  // A second loopback origin lets us change a worker and its responses without
  // touching dist or depending on browser-specific service worker interception.
  const worker = await readFile('dist/sw.js', 'utf8')
  const candidate = 'a'.repeat(64)
  let fault = ''
  const server = createServer(async (request, response) => {
    const path = request.url ?? '/'
    response.setHeader('Cache-Control', 'no-store')
    if (path === '/') {
      response.setHeader('Content-Type', 'text/html')
      return response.end('<title>Installation test</title>')
    }
    if (path.startsWith('/sw.js')) {
      response.setHeader('Content-Type', 'text/javascript')
      if (fault === 'quota') {
        const inject = `const put = Cache.prototype.put
          Cache.prototype.put = function (key, value) {
            if (key === '/index.html') throw new DOMException('Full', 'QuotaExceededError')
            return put.call(this, key, value)
          }\n`
        return response.end(inject + worker.replace(/^const version = ".*"/, `const version = "${candidate}"`))
      }
      return response.end(path === '/sw.js' ? worker : worker.replace(/^const version = ".*"/, `const version = "${candidate}"`))
    }
    if (!path.startsWith('/')) return response.writeHead(400).end()
    try {
      const source = await fetch(baseURL + path, { redirect: 'error' })
      const body = Buffer.from(await source.arrayBuffer())
      response.setHeader('Content-Type', source.headers.get('content-type')!)
      if (path.startsWith('/assets/backup-')) {
        if (fault === 'interrupted') return response.destroy()
        if (fault === 'fallback') return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<html></html>')
        if (fault === 'missing') return response.writeHead(404).end()
        if (fault === 'truncated') return response.end(body.subarray(1))
        if (fault === 'corrupt') body[0] = body[0]! ^ 1
      }
      response.writeHead(source.status).end(body)
    } catch {
      response.writeHead(500).end()
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing test origin')
    const origin = 'http://127.0.0.1:' + address.port
    await page.goto(origin)
    await page.evaluate(async () => {
      await caches.open('unrelated')
      await navigator.serviceWorker.register('/sw.js')
    })
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js')
    const original = await page.evaluate(() => caches.keys())
    expect(original).toHaveLength(2)

    const update = (label: string) => page.evaluate(async name => {
      const registration = await navigator.serviceWorker.register('/sw.js?' + name)
      const next = registration.installing
      if (!next) throw new Error('Missing candidate worker')
      if (next.scriptURL !== location.origin + '/sw.js?' + name) throw new Error('Unexpected candidate worker')
      return new Promise<string>(resolve => {
        const check = () => {
          if (next.state === 'redundant' || next.state === 'installed') resolve(next.state)
        }
        next.addEventListener('statechange', check)
        check()
      })
    }, label)
    for (fault of ['missing', 'fallback', 'truncated', 'corrupt', 'interrupted', 'quota']) {
      expect(await update(fault)).toBe('redundant')
      expect(await page.evaluate(() => caches.keys())).toEqual(original)
    }
    await context.setOffline(true)
    // Keep the registration harness alive. Close the real app before reconnecting
    // so its /sw.js update check cannot compete with the synthetic /sw.js?fixed.
    const app = await context.newPage()
    const shell = await app.goto(origin + '/settings')
    expect(shell?.fromServiceWorker()).toBe(true)
    await expect(app.getByLabel('Display name')).toBeVisible()
    expect(await app.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js')
    await app.close()
    await context.setOffline(false)
    fault = ''
    expect(await update('fixed')).toBe('installed')
    expect(await page.evaluate(() => caches.keys())).toContain('sekai-otaku-shell-' + candidate)
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
