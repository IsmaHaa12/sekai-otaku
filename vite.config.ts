import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Only the global policy belongs on cached responses.
const [globalPolicy, workerPolicy] = readFileSync('public/_headers', 'utf8').trim().split(/\r?\n\r?\n/)
const headers = Object.fromEntries(globalPolicy!.split(/\r?\n/).slice(1).map(line => {
  const separator = line.indexOf(':')
  return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()]
}))

const publicAssets = [
  'manifest.webmanifest', 'icons/sekai.svg', 'icons/apple-touch-icon.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
]

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offline-shell',
      apply: 'build',
      writeBundle({ dir }, bundle) {
        if (!dir) throw new Error('Missing production output directory')
        // Include all emitted JS and CSS, even chunks that have never been opened.
        const chunks = Object.keys(bundle).filter(path => /^assets\/[\w.-]+\.(js|css)$/.test(path)).sort()
        const html = readFileSync(join(dir, 'index.html'), 'utf8')
        if (!chunks.some(path => path.endsWith('.js') && html.includes('/' + path))) {
          throw new Error('Missing application entry in the offline inventory')
        }
        const assets = [...chunks, ...publicAssets].map(path => {
          const data = readFileSync(join(dir, path))
          if (!data.length) throw new Error('Empty shell asset: ' + path)
          return { url: '/' + path, bytes: data.length, hash: createHash('sha256').update(data).digest('hex') }
        })
        // Embed the original HTML and security headers before any hosting platform injection.
        const inventory = JSON.stringify({ assets, html, headers })
        const worker = readFileSync('sw.js', 'utf8')
        const version = createHash('sha256').update(inventory).update(worker).digest('hex')
        writeFileSync(join(dir, 'sw.js'), `const version = "${version}"\nconst shell = ${inventory}\n${worker}`)
        const bytes = assets.reduce((sum, asset) => sum + asset.bytes, Buffer.byteLength(html))
        console.log(`Offline shell: ${assets.length + 1} files, ${bytes} bytes`)
      },
    },
    {
      name: 'preview-worker-headers',
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url === '/sw.js') response.setHeader('Cache-Control', workerPolicy!.split(':')[1]!.trim())
          next()
        })
      },
    },
    {
      name: 'production-content-security-policy',
      apply: 'build',
      transformIndexHtml() {
        return [{
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://cdn.myanimelist.net; connect-src 'self' https://api.tenrai.org; object-src 'none'; base-uri 'none'; form-action 'none'",
          },
          injectTo: 'head-prepend',
        }]
      },
    },
  ],
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1', headers },
  test: { include: ['src/**/*.test.{ts,tsx}'] },
})
