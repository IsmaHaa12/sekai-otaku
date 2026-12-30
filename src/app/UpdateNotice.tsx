import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '../components/ui'
import { db } from '../lib/db/database'

type Candidate = { worker: ServiceWorker; version: string }
const deferred = 'sekai-otaku:deferred-update'

function watchUpdates(registration: ServiceWorkerRegistration, signal: AbortSignal, notify: (candidate?: Candidate) => void) {
  const service = navigator.serviceWorker
  let lastCheck = navigator.onLine ? Date.now() : 0
  let lastReconnect = 0
  let dismissed = ''
  let observed: ServiceWorker | undefined
  try { dismissed = sessionStorage.getItem(deferred) ?? '' } catch { /* Storage may be restricted. */ }

  function inspect() {
    const waiting = registration.waiting
    if (waiting && registration.active) {
      if (waiting === observed) return
      observed = waiting
      waiting.addEventListener('statechange', () => {
        if (waiting.state === 'redundant' && observed === waiting) inspect()
      }, { signal })
      waiting.postMessage({ type: 'identify' })
    } else {
      observed = undefined
      notify()
    }
  }
  function installing() {
    const worker = registration.installing
    if (!worker) return
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') inspect()
    }, { signal })
  }
  function identified(event: MessageEvent) {
    const worker = registration.waiting
    if (!worker || event.source !== worker || event.data?.type !== 'shell-version') return
    const version = event.data.version
    if (version !== dismissed) notify({ worker, version })
  }
  function check(event: Event) {
    if (document.hidden || !navigator.onLine) return
    inspect()
    if (registration.installing) return
    const now = Date.now()
    if (event.type === 'online') {
      booted()
      if (now - lastReconnect < 60_000) return
      lastReconnect = now
    } else if (now - lastCheck < 3_600_000) return
    lastCheck = now
    void registration.update().catch(() => { /* The active shell still works offline. */ })
  }
  function booted() {
    service.controller?.postMessage({ type: 'booted', entry: new URL(import.meta.url).pathname })
  }
  service.addEventListener('message', identified, { signal })
  registration.addEventListener('updatefound', installing, { signal })
  window.addEventListener('online', check, { signal })
  window.addEventListener('focus', check, { signal })
  document.addEventListener('visibilitychange', check, { signal })
  service.addEventListener('controllerchange', () => {
    inspect()
    booted()
  }, { signal })
  booted()
  installing()
  inspect()
  return (version: string) => {
    dismissed = version
    try { sessionStorage.setItem(deferred, version) } catch { /* In-memory deferral still applies. */ }
    notify()
  }
}

function hasDraft() {
  return !!document.querySelector('dialog[open], [data-pending-edit="true"]')
}

async function activate(worker: ServiceWorker) {
  const service = navigator.serviceWorker
  const channel = new MessageChannel()
  const controller = new AbortController()
  const timeout = 10000
  const expires = Date.now() + timeout
  const timer = window.setTimeout(() => controller.abort(), timeout)
  const { signal } = controller
  try {
    return await new Promise<string>((resolve, reject) => {
      signal.addEventListener('abort', () => resolve('Update paused. Close and reopen the app when ready.'))
      service.addEventListener('controllerchange', () => {
        if (service.controller !== worker) return
        if (document.hidden || hasDraft()) resolve('Update installed. Reload when ready.')
        else location.reload()
      }, { signal })
      channel.port1.onmessage = event => {
        if (event.data === 'busy') resolve('Update paused. Try again when ready.')
        else if (event.data === 'other-windows') resolve('Close other SEKAI tabs and app windows, then try again.')
        else resolve('The download is incomplete. Reconnect and try again.')
      }
      // An all-store read queues behind earlier writes without changing any records.
      db.transaction('r', db.tables, () => db.settings.count()).then(() => {
        if (signal.aborted) return
        if (hasDraft() || document.hidden || worker.state !== 'installed') {
          resolve('Check your changes and try again.')
          return
        }
        worker.postMessage({ type: 'activate-update', expires }, [channel.port2])
      }).catch(reject)
    })
  } finally {
    clearTimeout(timer)
    channel.port1.close()
    controller.abort()
  }
}

export function UpdateNotice() {
  const [candidate, setCandidate] = useState<Candidate>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const defer = useRef<((version: string) => void) | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => {
      if (controller.signal.aborted) return
      defer.current = watchUpdates(registration, controller.signal, next => {
        setCandidate(previous => previous?.worker === next?.worker ? previous : next)
      })
    }).catch(error => console.warn('Service worker registration failed.', error))
    return () => controller.abort()
  }, [])

  async function apply(worker: ServiceWorker) {
    if (hasDraft()) {
      setMessage('Save or finish your edits and close any backup preview first.')
      return
    }
    const app = document.querySelector<HTMLElement>('.app-shell')!
    app.inert = true
    setBusy(true)
    setMessage('Finishing local changes…')
    try { setMessage(await activate(worker)) }
    catch { setMessage('Could not update safely. Try again after saving your work.') }
    finally { app.inert = false; setBusy(false) }
  }

  return (
    <div aria-live="polite">
      {candidate && <section className="update-notice" aria-label="Application update">
        <RefreshCw size={20} aria-hidden="true" />
        <div><strong>Update available</strong><p>{message || 'Update now will reload this window.'}</p></div>
        <Button disabled={busy} onClick={() => void apply(candidate.worker)}>Update now</Button>
        <Button disabled={busy} className="control-neutral" onClick={() => {
          defer.current?.(candidate.version)
          setMessage('')
        }}>Later</Button>
      </section>}
    </div>
  )
}
