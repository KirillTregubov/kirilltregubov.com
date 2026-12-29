import { buttonClass } from '@styles/classes'
import { useEffect, useState } from 'react'

import type { Snow } from '../../lib/snow/engine'
import { densityFor } from '../../lib/snow/model'
import { defaultSettings } from '../../lib/snow/settings'
import { useBusyThread } from './useBusyThread'

/** `Snow.astro` leaves the running snow here in development. */
export type SnowHost = HTMLElement & { snow?: Snow }

/**
 * Development only: frame rates of the page and the site's snow. On phones it
 * sits above Astro's dev toolbar.
 */
export default function SnowMonitor() {
  const [stats, setStats] = useState({ page: 0, snow: 0, flakes: 0 })
  const [busy, setBusy] = useState(false)
  useBusyThread(busy)

  useEffect(() => {
    let frame = 0
    let frames = 0
    let since = performance.now()
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      frames++
      if (now - since < 1000) return
      const page = (frames * 1000) / (now - since)
      frames = 0
      since = now
      const host = document.querySelector<SnowHost>('[data-snow]')
      if (!host?.snow) {
        setStats({ page, snow: 0, flakes: 0 })
        return
      }
      const capped = host.dataset.renderer !== 'webgl'
      const density = densityFor(defaultSettings, window.screen, capped)
      setStats({
        page,
        // Without a worker, the snow is drawn in the page's own frames.
        snow: host.snow.workerStats?.().fps ?? page,
        flakes: density * host.clientWidth * host.clientHeight,
      })
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <section
      aria-label="Snow monitor"
      className="fixed right-2 bottom-16 z-1002 flex items-center gap-4 rounded-xl border border-neutral-700 bg-neutral-900 p-3 text-sm md:right-4 md:bottom-4"
    >
      <dl className="flex gap-4 whitespace-nowrap tabular-nums">
        {[
          ['Page', stats.page, ' fps'],
          ['Snow', stats.snow, ' fps'],
          ['Flakes', stats.flakes, ''],
        ].map(([label, value, unit]) => (
          <div key={label}>
            <dt className="text-xs text-neutral-500">{label}</dt>
            <dd className="text-neutral-100">
              {Math.round(Number(value))}
              {unit}
            </dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        aria-pressed={busy}
        onClick={() => setBusy(!busy)}
        className={buttonClass({ size: 'sm' })}
      >
        Block main thread
      </button>
    </section>
  )
}
