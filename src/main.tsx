import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app/App'
import { UpdateNotice } from './app/UpdateNotice'
import './styles/global.css'
import './styles/catalogue.css'
import './styles/library.css'
import './styles/personal.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: {
    retry: false, refetchOnWindowFocus: false, staleTime: 5 * 60_000, networkMode: 'always',
  } },
})

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {import.meta.env.PROD && 'serviceWorker' in navigator && <UpdateNotice />}
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
