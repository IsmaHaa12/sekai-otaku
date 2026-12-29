import { expect, test } from '@playwright/test'

test('saves and edits all collections, updates progress offline and confirms removal', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 800 })
  const requests: string[] = []
  let outage = false
  await page.route('https://api.tenrai.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    requests.push(path)
    if (outage) return route.abort()
    const item = path.includes('characters') ? { mal_id: 7, name: 'Pilot' }
      : path.includes('anime') ? { mal_id: 7, title: 'Sky', episodes: 2 }
      : { mal_id: 7, title: 'Cloud', chapters: null, volumes: 3 }
    const json = path.includes('full') ? { data: item } : { data: [item], pagination: { has_next_page: false } }
    return route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const editor = page.getByRole('dialog')
  const nav = page.getByRole('navigation', { name: 'Personal collections' })
  for (const [kind, title] of [['anime', 'Sky'], ['manga', 'Cloud'], ['characters', 'Pilot']] as const) {
    await page.goto('/' + kind + '?q=' + title)
    const save = button((kind === 'characters' ? 'Favorite' : 'Add to list') + ' · ' + title)
    await expect(save).toBeEnabled()
    await save.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('link', { name: 'View saved ' + title }).click()
    const edit = button('Edit ' + title)
    await edit.press('Enter')
    await expect(button('Close editor')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(edit).toBeFocused()
    await edit.press('Enter')
    await editor.getByLabel('Personal notes').fill('Notes for ' + title)
    if (kind === 'characters') {
      await editor.getByLabel('Tier').focus()
      await page.keyboard.press('s')
      await editor.getByLabel('Favorite').check()
      await editor.getByLabel(/Custom tags/).fill('Adventure')
    } else {
      await editor.getByLabel('Personal rating').selectOption('9')
      if (kind === 'manga') await editor.getByLabel(/Volumes/).fill('2')
    }
    await button('Save changes').click()
    await expect(page.getByText('Notes for ' + title)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.goto('/characters/7')
  await expect(page.getByRole('link', { name: 'View saved Pilot' })).toBeVisible()
  outage = true
  const count = requests.length
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Pilot' })).toBeVisible()
  await button('Increase Episodes for Sky').click()
  await button('Increase Chapters for Cloud').click()
  await expect(page.getByText('1 / ?')).toBeVisible()
  await page.reload()
  await expect(page.getByText('1 / 2')).toBeVisible()
  await nav.getByText('My Manga').click()
  await expect(page.getByText('2 / 3')).toBeVisible()
  await expect(page.getByText('Reading · 9/10')).toBeVisible()
  await nav.getByText('My Characters').click()
  await page.getByRole('combobox', { name: 'Tag', exact: true }).selectOption('adventure')
  await expect(page.locator('.tier')).toHaveText('Tier S')
  await nav.getByText('My Anime').click()
  await button('Increase Episodes for Sky').click()
  await expect(button('Increase Episodes for Sky')).toBeDisabled()
  await button('Edit Sky').click()
  await editor.getByLabel('Status').selectOption('completed')
  await button('Save changes').click()
  await expect(editor).toBeHidden()
  await page.reload()
  await expect(page.getByText('Completed · 9/10')).toBeVisible()
  await button('Edit Sky').click()
  await button('Remove').click()
  await button('Cancel').click()
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await button('Edit Sky').click()
  await button('Remove').click()
  await button('Confirm removal').click()
  await expect(page.getByText('No saved anime yet')).toBeVisible()
  expect(requests).toHaveLength(count)
})
