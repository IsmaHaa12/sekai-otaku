import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('previews, merges, downloads and replaces using keyboard controls', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 })
  const date = '2026-01-01T00:00:00.000Z'
  const entry = { malId: 7, createdAt: date, updatedAt: date, notes: '<b>text</b>' }
  const data = {
    schemaVersion: 1, exportedAt: date,
    anime: [{ ...entry, status: 'plan_to_watch', episodesWatched: 3, score: null }],
    manga: [], characters: [{ ...entry, favorite: true, tags: ['<i>tag</i>'], category: null, tier: 'A' }],
    snapshots: [{ malId: 7, kind: 'anime', title: 'Sky', imageUrl: null,
      sourceUrl: 'https://myanimelist.net/anime/7', genres: [], totalEpisodes: 10 }],
    preferences: [{ key: 'displayName', value: 'Guest' }],
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const upload = (value: unknown) => page.getByLabel('Import JSON').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)),
  })
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto('/settings')
  await page.getByLabel('Display name').fill('Kai')
  await page.getByLabel('Collection display').selectOption('compact')
  await button('Save preferences').press('Enter')
  await expect(page.getByText('Preferences saved.')).toBeVisible()
  await button('Export JSON').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Import JSON')).toBeFocused()
  await upload({ ...data, anime: [...data.anime, ...data.anime] })
  await expect(page.getByRole('alert')).toContainText('duplicates')
  await expect(button('Merge backup')).toHaveCount(0)
  await upload(data)
  await expect(page.getByRole('row', { name: /preferences 1 1/i })).toBeVisible()
  await fits()
  await button('Merge backup').press('Enter')
  await expect(page.getByText(/Merge complete/)).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Welcome, Kai' })).toBeVisible()
  await button('Plan to Watch').press('Enter')
  await expect(page.getByRole('link', { name: 'Sky' })).toBeVisible()
  await button('Plan to Read').press('Enter')
  await expect(page.getByText(/No eligible/)).toBeVisible()
  await page.goto('/library/anime')
  await expect(page.locator('[data-density=compact]')).toBeVisible()
  await expect(page.getByText(entry.notes)).toBeVisible()
  await fits()
  await page.goto('/statistics')
  await expect(page.getByText('3 episodes watched')).toBeVisible()
  await expect(page.getByText('<i>tag</i>')).toBeVisible()
  await fits()
  await page.goto('/settings')
  const pending = page.waitForEvent('download')
  await button('Export JSON').press('Enter')
  const downloaded = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  expect(downloaded.anime).toEqual(data.anime)
  await button('Reset preferences').press('Enter')
  await expect(page.getByLabel('Display name')).toHaveValue('')
  await upload(downloaded)
  await page.getByRole('radio', { name: /Replace/ }).press('Space')
  await expect(button('Replace and restore')).toBeDisabled()
  await page.getByRole('checkbox', { name: /I confirm/ }).press('Space')
  await button('Replace and restore').press('Enter')
  await expect(page.getByText(/Backup restored/)).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Display name')).toHaveValue('Kai')
})
