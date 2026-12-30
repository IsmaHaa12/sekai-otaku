/* global self, version, shell, caches, fetch, Response, URL, crypto, AbortSignal */
// Vite embeds the inventory and version. Only a validated installation writes assets.
const cacheName = 'sekai-otaku-shell-' + version
const assetPaths = new Set(shell.assets.map(asset => asset.url))
const types = {
  js: ['application/javascript', 'text/javascript'],
  css: ['text/css'],
  webmanifest: ['application/manifest+json', 'application/json'],
  png: ['image/png'],
  svg: ['image/svg+xml'],
}

async function validate(response, { url, bytes, hash }) {
  if (!response) throw new Error('Missing shell asset: ' + url)
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (response.status !== 200 || !types[url.split('.').pop()]?.includes(type)) {
    throw new Error('Invalid shell response: ' + url)
  }
  const body = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  if (body.byteLength !== bytes || hex !== hash) throw new Error('Invalid shell contents: ' + url)
  return new Response(body, { headers: { ...shell.headers, 'Content-Type': type } })
}

async function download(asset) {
  const response = await fetch(asset.url, {
    mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  return validate(response, asset)
}

function documentResponse() {
  return new Response(shell.html, {
    headers: { ...shell.headers, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

async function installShell() {
  const responses = await Promise.all(shell.assets.map(download))
  const exists = await caches.has(cacheName)
  const cache = await caches.open(cacheName)
  try {
    // The document is the completion marker. A failed repair must leave it
    // missing even if earlier writes restored every missing asset key.
    if (exists) await cache.delete('/index.html')
    for (const [index, asset] of shell.assets.entries()) {
      await cache.put(asset.url, responses[index])
    }
    await cache.put('/index.html', documentResponse())
  } catch (error) {
    if (!exists) await caches.delete(cacheName)
    throw error
  }
}

self.addEventListener('install', event => event.waitUntil(installShell()))

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})

async function onlyWindow(source) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return windows.length === 1 && windows[0].id === source.id
}

const owned = name => /^sekai-otaku-shell-[a-f0-9]{64}$/.test(name)

async function complete() {
  if (!await caches.has(cacheName)) return false
  const cache = await caches.open(cacheName)
  const html = await cache.match('/index.html')
  if (!html || await html.text() !== shell.html) return false
  try {
    await Promise.all(shell.assets.map(async asset => validate(await cache.match(asset.url), asset)))
    return true
  } catch {
    return false
  }
}

let activating = false
let maintenance

async function maintainShell(source) {
  if (self.registration.waiting || self.registration.installing) return
  const names = await caches.keys()
  const obsolete = names.filter(name => owned(name) && name !== cacheName)
  const keys = names.includes(cacheName) ? await (await caches.open(cacheName)).keys() : []
  const stored = new Set(keys.map(key => key.url))
  if (['/index.html', ...assetPaths].some(path => !stored.has(new URL(path, self.location.origin).href))) {
    // A byte-identical worker won't reinstall after eviction. Repair on boot or reconnect.
    await installShell()
  }
  if (!obsolete.length || !await complete() || !await onlyWindow(source)) return
  if (self.registration.waiting || self.registration.installing) return
  await Promise.all(obsolete.map(name => caches.delete(name)))
}

async function handleMessage({ data, source, ports }) {
  if (data?.type === 'identify') return source.postMessage({ type: 'shell-version', version })
  if (data?.type === 'activate-update') {
    const reply = ports[0]
    if (!reply || !source || self.registration.waiting?.state !== 'installed') return
    if (activating) return reply.postMessage('busy')
    activating = true
    try {
      if (!await complete()) await installShell()
      if (!await onlyWindow(source)) return reply.postMessage('other-windows')
      // A repair may outlive the UI lock. Require a fresh click after it expires.
      if (!(Date.now() < data.expires) || self.registration.installing) return reply.postMessage('busy')
      await self.skipWaiting()
    } catch {
      reply.postMessage('incomplete')
    } finally {
      activating = false
    }
  }
  // Retire old shells only after a page running this entry has actually booted.
  // A second tab (including one opened during activation) may need old lazy chunks.
  if (data?.type === 'booted' && assetPaths.has(data.entry) && shell.html.includes('src="' + data.entry + '"')) {
    maintenance ??= maintainShell(source).catch(() => {
      // Quota, connectivity or cache access can recover on a later launch.
    }).finally(() => { maintenance = undefined })
    await maintenance
  }
}

self.addEventListener('message', event => event.waitUntil(handleMessage(event)))

const appRoute = /^\/(?:index\.html|settings|statistics|discover|(?:library\/)?(?:anime|manga|characters)(?:\/\d+)?)?\/?$/

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const navigation = request.mode === 'navigate' && appRoute.test(url.pathname)
  if (navigation) {
    // Never pair a deployed HTML document with a different active inventory.
    event.respondWith(documentResponse())
    return
  }
  if (url.search) return
  if (!assetPaths.has(url.pathname)) {
    if (/^\/assets\/[\w-]+-[\w-]+\.(js|css)$/.test(url.pathname)) {
      event.respondWith((async () => {
        for (const name of (await caches.keys().catch(() => [])).filter(owned)) {
          const match = await caches.match(request, { cacheName: name }).catch(() => undefined)
          if (match) return match
        }
        return fetch(request)
      })())
    }
    return
  }
  event.respondWith(caches.match(request, { cacheName }).catch(() => undefined)
    .then(response => response || download(shell.assets.find(asset => asset.url === url.pathname))))
})
