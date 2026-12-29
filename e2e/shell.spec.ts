import { expect, test } from '@playwright/test'

test('renders the production shell, navigates with a keyboard and reloads a deep link', async ({ page, isMobile }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const catalogRequests: string[] = []
  await page.route('https://api.tenrai.org/**', async (route) => {
    catalogRequests.push(route.request().url())
    await route.abort()
  })

  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(response?.headers()['referrer-policy']).toBe('no-referrer')
  await expect(page).toHaveTitle('Dashboard · SEKAI//OTAKU')
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
    'content', /connect-src 'self' https:\/\/api\.tenrai\.org/,
  )
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Your anime universe,\s*your rules\./)
  await expect(page.getByRole('status')).toHaveText('Local storage is ready in this browser.')

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()

  const navigation = page.getByRole('navigation', { name: 'Main navigation' })
  if (isMobile) {
    const menu = page.getByRole('button', { name: 'Menu' })
    await expect(navigation).toBeHidden()
    await menu.focus()
    await page.keyboard.press('Enter')
    await expect(navigation).toBeVisible()
    await navigation.getByRole('link', { name: 'Dashboard' }).focus()
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    await expect(navigation).toBeHidden()
    await page.keyboard.press('Enter')
  }

  await navigation.getByRole('link', { name: 'Manga' }).focus()
  await page.keyboard.press('Enter')
  const h1 = page.getByRole('heading', { level: 1, name: 'Manga' })
  await expect(h1).toBeFocused()
  await expect(page).toHaveURL(/\/manga$/)
  await page.reload()
  await expect(h1).toBeVisible()
  await expect(page).toHaveTitle('Manga · SEKAI//OTAKU')
  expect(errors).toEqual([])
  expect(catalogRequests).toEqual([])
})

test('retains IndexedDB records across a full reload without horizontal overflow', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Local storage is ready in this browser.')
  const record = {
    malId: 42, status: 'watching', episodesWatched: 3, score: 9, notes: 'Smoke fixture',
    createdAt: '2026-12-29T00:00:00.000Z', updatedAt: '2026-12-29T00:00:00.000Z',
  }

  await page.evaluate(async (fixture) => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('sekai-otaku')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const database = open.result
        const write = database.transaction('animeEntries', 'readwrite')
        write.objectStore('animeEntries').add(fixture)
        write.oncomplete = () => { database.close(); resolve() }
        write.onabort = () => { database.close(); reject(write.error) }
      }
    })
  }, record)

  await page.reload()
  await expect(page.getByRole('status')).toHaveText('Local storage is ready in this browser.')
  const saved = await page.evaluate(async () => new Promise<unknown>((resolve, reject) => {
    const open = indexedDB.open('sekai-otaku')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result
      const read = database.transaction('animeEntries').objectStore('animeEntries').get(42)
      read.onsuccess = () => { database.close(); resolve(read.result) }
      read.onerror = () => { database.close(); reject(read.error) }
    }
  }))
  expect(saved).toEqual(record)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )
})
