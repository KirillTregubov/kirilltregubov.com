import { buttonClass } from '@styles/classes'
import { useEffect, useRef, useState } from 'react'

import type { MountSnow, Snow } from '../../lib/snow/engine'
import { densityFor } from '../../lib/snow/model'
import { defaultSettings, type SnowSettings } from '../../lib/snow/settings'
import { useBusyThread } from './useBusyThread'

type Engine = {
  id: string
  label: string
  note: string
  capped?: boolean
  load: () => Promise<{ default: MountSnow }>
}

const engines: Engine[] = [
  {
    id: 'worker',
    label: 'WebGL2 worker',
    note: 'What the site uses. Motion in a shader, on its own thread.',
    load: async () => ({
      default: (await import('../../lib/snow/engines/worker')).mountWebglWorker,
    }),
  },
  {
    id: 'canvas-worker',
    label: 'Canvas 2D worker',
    note: 'Used where there’s no WebGL2.',
    capped: true,
    load: async () => ({
      default: (await import('../../lib/snow/engines/worker'))
        .mountCanvas2dWorker,
    }),
  },
  {
    id: 'canvas',
    label: 'Canvas 2D',
    note: 'The last resort. All on the main thread.',
    capped: true,
    load: () => import('../../lib/snow/engines/canvas2d'),
  },
  {
    id: 'webgl',
    label: 'WebGL2',
    note: 'Used without a worker. Motion in a shader, on the main thread.',
    load: () => import('../../lib/snow/engines/webgl'),
  },
  {
    id: 'wasm',
    label: 'Blood WASM',
    note: 'Motion in WebAssembly, drawn with WebGL2.',
    load: () => import('../../lib/snow/engines/wasm'),
  },
  {
    id: 'webgpu',
    label: 'WebGPU',
    note: 'The WebGL2 shader ported to WebGPU. Needs https or localhost.',
    load: () => import('../../lib/snow/engines/webgpu'),
  },
  {
    id: 'css',
    label: 'CSS',
    note: 'One element per flake and no script per frame. 1,500 flakes at most.',
    load: () => import('../../lib/snow/engines/css'),
  },
]

const controls: {
  key: keyof SnowSettings
  label: string
  min: number
  max: number
  step: number
}[] = [
  { key: 'density', label: 'Density', min: 20, max: 1000, step: 20 },
  { key: 'maxFlakes', label: 'Canvas 2D max', min: 100, max: 5000, step: 100 },
  { key: 'size', label: 'Size', min: 0.5, max: 3, step: 0.1 },
  { key: 'speed', label: 'Speed', min: 0, max: 5, step: 0.1 },
  { key: 'wind', label: 'Wind', min: -5, max: 5, step: 0.1 },
  { key: 'sway', label: 'Sway', min: 0, max: 3, step: 0.1 },
  { key: 'spin', label: 'Spin', min: 0, max: 5, step: 0.1 },
  { key: 'opacity', label: 'Opacity', min: 0.1, max: 1, step: 0.1 },
  { key: 'maxDpr', label: 'Max pixel ratio', min: 1, max: 3, step: 0.5 },
]

/** Sizes the resize test steps through, as [width, height] in CSS px. */
const testSizes = [
  [1, 1],
  [390, 844],
  [1, 0.3],
  [0.25, 1],
  [1, 1],
  [200, 200],
] as const

const search = () => new URLSearchParams(window.location.search)

function readSettings() {
  const params = search()
  const settings = { ...defaultSettings }
  for (const key of Object.keys(settings) as (keyof SnowSettings)[]) {
    const value = params.get(key)
    if (value !== null && Number.isFinite(Number(value))) {
      settings[key] = Number(value)
    }
  }
  return settings
}

/** Time spent in animation frame callbacks, other than this page's own. */
function useFrameStats(snow: React.RefObject<Snow | null>) {
  const output = useRef<HTMLDListElement>(null)

  useEffect(() => {
    const original = window.requestAnimationFrame
    let script = 0
    window.requestAnimationFrame = (callback) =>
      original((now) => {
        const start = performance.now()
        callback(now)
        script += performance.now() - start
      })

    let gaps: number[] = []
    let last = 0
    let frame = 0
    const tick = (now: number) => {
      frame = original(tick)
      if (last) gaps.push(now - last)
      last = now
      const total = gaps.reduce((sum, gap) => sum + gap, 0)
      if (total < 1000) return
      const sorted = gaps.toSorted((a, b) => a - b)
      const values: Record<string, string> = {
        fps: ((gaps.length * 1000) / total).toFixed(0),
        frame: `${(total / gaps.length).toFixed(1)} ms`,
        slow: `${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)} ms`,
        script: `${(script / gaps.length).toFixed(3)} ms`,
        worker: snow.current?.workerStats
          ? `${snow.current.workerStats().frameMs.toFixed(3)} ms`
          : '–',
      }
      for (const element of output.current?.querySelectorAll<HTMLElement>(
        '[data-stat]',
      ) ?? []) {
        element.textContent = values[element.dataset.stat!]
      }
      gaps = []
      script = 0
    }
    frame = original(tick)
    return () => {
      cancelAnimationFrame(frame)
      window.requestAnimationFrame = original
    }
  }, [snow])

  return output
}

export default function SnowSandbox() {
  const [engineId, setEngineId] = useState(
    () => search().get('engine') ?? 'worker',
  )
  const [settings, setSettings] = useState(readSettings)
  const [open, setOpen] = useState(() => window.innerWidth >= 768)
  const [error, setError] = useState('')
  const [run, setRun] = useState(0)
  const [busy, setBusy] = useState(false)
  const [resizing, setResizing] = useState(false)
  const [step, setStep] = useState(0)
  const [size, setSize] = useState([0, 0])
  const host = useRef<HTMLDivElement>(null)
  const snow = useRef<Snow | null>(null)
  const latest = useRef(settings)
  const stats = useFrameStats(snow)
  const engine = engines.find(({ id }) => id === engineId) ?? engines[0]
  useBusyThread(busy)

  // Mount the chosen engine. A new run starts from an empty sky.
  useEffect(() => {
    setError('')
    let cancelled = false
    engine
      .load()
      .then(({ default: mount }) => {
        if (!cancelled) return mount(host.current!, latest.current)
      })
      .then((mounted) => {
        if (cancelled) mounted?.destroy()
        else if (mounted) snow.current = mounted
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason))
        }
      })
    return () => {
      cancelled = true
      snow.current?.destroy()
      snow.current = null
    }
  }, [engine, run])

  // Apply settings, and keep them in the URL so a setup can be shared.
  useEffect(() => {
    latest.current = settings
    snow.current?.update(settings)
    const params = search()
    params.set('engine', engine.id)
    for (const key of Object.keys(settings) as (keyof SnowSettings)[]) {
      if (settings[key] === defaultSettings[key]) params.delete(key)
      else params.set(key, String(settings[key]))
    }
    history.replaceState(history.state, '', `?${params}`)
  }, [settings, engine])

  useEffect(() => {
    if (!resizing) return
    setStep(1)
    const id = setInterval(() => setStep((value) => value + 1), 2500)
    return () => {
      clearInterval(id)
      setStep(0)
    }
  }, [resizing])

  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) =>
      setSize([contentRect.width, contentRect.height]),
    )
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [])

  const set = (key: keyof SnowSettings, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }))
  const toCss = (value: number, unit: string) =>
    value <= 1 ? `${value * 100}${unit}` : `${value}px`
  const [width, height] = testSizes[step % testSizes.length]
  const onScreen =
    densityFor(settings, window.screen, engine.capped) * size[0] * size[1]

  return (
    <>
      <div
        ref={host}
        aria-hidden="true"
        data-snow-host
        className="pointer-events-none fixed top-0 left-0 z-1001 overflow-hidden contain-strict data-resizing:outline data-resizing:outline-orange-400"
        data-resizing={resizing || undefined}
        style={{ width: toCss(width, '%'), height: toCss(height, 'lvh') }}
      ></div>

      <section
        aria-label="Snow controls"
        className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-1002 max-h-[70dvh] overflow-y-auto rounded-xl border border-neutral-700 bg-neutral-900 p-3 text-sm md:right-4 md:bottom-4 md:left-auto md:w-88"
      >
        <div className="flex items-start justify-between gap-3">
          <dl
            ref={stats}
            className="grid grow grid-cols-3 gap-x-3 gap-y-1 tabular-nums"
          >
            {[
              ['fps', 'FPS'],
              ['frame', 'Frame'],
              ['slow', '95th pct.'],
              ['script', 'Script'],
              ['worker', 'Worker'],
            ].map(([key, label]) => (
              <div key={key}>
                <dt className="text-xs text-neutral-500">{label}</dt>
                <dd data-stat={key} className="text-neutral-100">
                  …
                </dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-neutral-500">Flakes</dt>
              <dd className="text-neutral-100">
                {Math.round(onScreen).toLocaleString('en')}
              </dd>
            </div>
          </dl>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={buttonClass({ size: 'sm' })}
          >
            {open ? 'Hide' : 'Controls'}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {engines.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === engine.id}
              onClick={() => setEngineId(id)}
              className={buttonClass({ size: 'sm' })}
            >
              {label}
            </button>
          ))}
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-red-400">
            {engine.label} can’t run here: {error}.
          </p>
        ) : (
          <p className="mt-2 text-neutral-400">{engine.note}</p>
        )}

        {open && (
          <div className="mt-3 space-y-3 border-t border-neutral-800 pt-3">
            {controls.map(({ key, label, ...range }) => (
              <label key={key} className="flex items-center gap-3">
                <span className="w-28 shrink-0 text-neutral-400">{label}</span>
                <input
                  type="range"
                  {...range}
                  value={settings[key]}
                  onChange={(event) => set(key, Number(event.target.value))}
                  className="min-w-0 grow accent-orange-400"
                />
                <span className="w-10 text-right tabular-nums">
                  {settings[key]}
                </span>
              </label>
            ))}

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRun(run + 1)}
                className={buttonClass({ size: 'sm' })}
              >
                Start again
              </button>
              <button
                type="button"
                aria-pressed={resizing}
                onClick={() => setResizing(!resizing)}
                className={buttonClass({ size: 'sm' })}
              >
                Resize test
              </button>
              <button
                type="button"
                aria-pressed={busy}
                onClick={() => setBusy(!busy)}
                className={buttonClass({ size: 'sm' })}
              >
                Block main thread
              </button>
              <button
                type="button"
                onClick={() => setSettings(defaultSettings)}
                className={buttonClass({ size: 'sm' })}
              >
                Reset
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              {Math.round(size[0])} × {Math.round(size[1])} at{' '}
              {window.devicePixelRatio}x. Script is main-thread time per frame,
              without GPU time. Density is flakes per million square pixels.
            </p>
          </div>
        )}
      </section>
    </>
  )
}
