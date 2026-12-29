import type { CreateRenderer, Renderer } from '../engine'
import { SnowModel } from '../model'
import type { SnowSettings } from '../settings'

export type WorkerMessage =
  | {
      type: 'start'
      settings: SnowSettings
      screen: { width: number; height: number }
    }
  /** Draw to this canvas from now on. The size is in CSS px. */
  | {
      type: 'canvas'
      id: number
      canvas: OffscreenCanvas
      width: number
      height: number
      dpr: number
    }
  /** Free the canvases before this one. */
  | { type: 'retire'; before: number }
  | { type: 'settings'; settings: SnowSettings }
  | { type: 'pause'; paused: boolean }

export type WorkerReply =
  | { type: 'drawn'; id: number }
  | { type: 'error'; message: string }
  | { type: 'stats'; frameMs: number; fps: number }

const reply = (message: WorkerReply) => postMessage(message)

/** Run a worker that draws the snow with this renderer. */
export function runWorker(createRenderer: CreateRenderer) {
  let start: Extract<WorkerMessage, { type: 'start' }>
  let model: SnowModel | undefined
  /** One per canvas. All are drawn, so they match while one replaces another. */
  let renderers: { id: number; renderer: Renderer }[] = []
  let last = 0
  let frame = 0
  let paused = false
  let spent = 0
  let frames = 0
  /** When the current batch of frames began. */
  let since = 0

  const draw = () => {
    if (!model) return
    for (const { renderer } of renderers) renderer.draw(model)
  }

  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    const began = performance.now()
    model?.advance(last ? (now - last) / 1000 : 0)
    last = now
    draw()
    spent += performance.now() - began
    if (++frames === 30) {
      const fps = (frames * 1000) / (now - since)
      reply({ type: 'stats', frameMs: spent / frames, fps })
      spent = frames = 0
      since = now
    }
  }

  const run = () => {
    cancelAnimationFrame(frame)
    if (!paused && model) frame = requestAnimationFrame(loop)
  }

  async function useCanvas({
    id,
    canvas,
    width,
    height,
    dpr,
  }: Extract<WorkerMessage, { type: 'canvas' }>) {
    try {
      const renderer = await createRenderer(canvas)
      if (!model) {
        model = new SnowModel(start.settings, start.screen, renderer.capped)
        run()
      }
      model.resize(width, height)
      renderer.resize(canvas.width, canvas.height, dpr)
      renderers.push({ id, renderer })
      draw()
      reply({ type: 'drawn', id })
    } catch (error) {
      reply({ type: 'error', message: String(error) })
    }
  }

  addEventListener('message', ({ data }: MessageEvent<WorkerMessage>) => {
    if (data.type === 'start') {
      start = data
    } else if (data.type === 'canvas') {
      void useCanvas(data)
    } else if (data.type === 'retire') {
      renderers = renderers.filter(({ id, renderer }) => {
        if (id < data.before) renderer.destroy()
        return id >= data.before
      })
    } else if (data.type === 'settings') {
      start.settings = data.settings
      model?.update(data.settings)
      draw()
    } else {
      paused = data.paused
      run()
    }
  })
}
