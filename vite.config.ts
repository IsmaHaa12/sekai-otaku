import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Mirror the static host's single global header block in local production preview.
const headers = Object.fromEntries(readFileSync('public/_headers', 'utf8').trim().split(/\r?\n/).slice(1).map(line => {
  const separator = line.indexOf(':')
  return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()]
}))

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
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
