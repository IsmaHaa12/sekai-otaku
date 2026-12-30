import { WifiOff } from 'lucide-react'
import { createContext, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

export const OfflineContext = createContext(false)

function subscribe(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  // Recheck on resume even if the browser missed a connection event.
  window.addEventListener('focus', change)
  document.addEventListener('visibilitychange', change)
  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
    window.removeEventListener('focus', change)
    document.removeEventListener('visibilitychange', change)
  }
}

export function Connection({ children }: { children: ReactNode }) {
  const offline = useSyncExternalStore(subscribe, () => !navigator.onLine)
  return (
    <OfflineContext.Provider value={offline}>
      <div aria-live="polite" aria-atomic="true">
        {offline && <p className="offline-notice">
          <WifiOff size={20} aria-hidden="true" />
          <span><strong>Offline.</strong> You can still edit saved collections on this device.</span>
        </p>}
      </div>
      {children}
    </OfflineContext.Provider>
  )
}
