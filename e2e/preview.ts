import { existsSync } from 'node:fs'
import type { FullConfig } from '@playwright/test'
import { preview } from 'vite'

export default async function startPreview(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL
  if (!baseURL) throw new Error('The browser suite requires a local preview URL.')
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build before the browser suite.')

  const { hostname, port } = new URL(baseURL)
  const { httpServer } = await preview({
    preview: { host: hostname, port: Number(port), strictPort: true },
  })

  return () => new Promise<void>((resolve, reject) => {
    httpServer.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}
