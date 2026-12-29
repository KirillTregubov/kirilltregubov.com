import { useEffect } from 'react'

/** Block the main thread for about half the time, like a page doing heavy work. */
export function useBusyThread(busy: boolean) {
  useEffect(() => {
    if (!busy) return
    const id = setInterval(() => {
      const end = performance.now() + 120
      while (performance.now() < end);
    }, 250)
    return () => clearInterval(id)
  }, [busy])
}
