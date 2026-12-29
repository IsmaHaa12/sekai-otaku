// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterAll, afterEach, expect, it } from 'vitest'
import { App } from './App'
import { db } from '../lib/db/database'

afterEach(cleanup)
afterAll(() => db.delete())

function renderApp(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
    </QueryClientProvider>,
  )
}

it('renders the local storage status and moves focus after navigation', async () => {
  renderApp()
  expect(await screen.findByText('Local storage is ready in this browser.')).toBeTruthy()

  const menu = screen.getByRole('button', { name: 'Menu' })
  fireEvent.click(menu)
  expect(menu.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(screen.getByRole('link', { name: 'Manga' }))
  const heading = await screen.findByRole('heading', { name: 'Manga', level: 1 })
  expect(document.activeElement).toBe(heading)
  expect(menu.getAttribute('aria-expanded')).toBe('false')
})

it('provides a dashboard link for an unrecognized route', () => {
  renderApp('/unknown')
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy()
  expect(screen.getByRole('main').querySelector('a')?.getAttribute('href')).toBe('/')
})
