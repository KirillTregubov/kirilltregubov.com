import type { MountSnow } from '../engine'
import { observeSize } from '../observeSize'
import type { WorkerMessage, WorkerReply } from './worker.thread'

const nextFrame = () =>
  new Promise((resolve) => {
    requestAnimationFrame(resolve)
  })

/**
 * Snow drawn from a worker with its own loop, so a busy page can't make it
 * stutter.
 *
 * The browser shows a worker's frames without waiting for the page, so for a
 * moment after a resize it stretches a frame of one size over a canvas of
 * another. To rule that out a canvas never changes size here. It covers the
 * whole screen and the host crops it, so most resizes don't involve the snow at
 * all. When that isn't enough, or the pixel ratio changes, a new canvas takes
 * over once it has been drawn.
 */
const mountWorker =
  (createWorker: () => Worker): MountSnow =>
  async (host, initial) => {
    if (!HTMLCanvasElement.prototype.transferControlToOffscreen) {
      throw new Error('OffscreenCanvas is not available')
    }
    const worker = createWorker()
    const post = (message: WorkerMessage, transfer: Transferable[] = []) =>
      worker.postMessage(message, transfer)
    const { width, height } = window.screen
    post({
      type: 'start',
      settings: initial,
      screen: { width, height },
    })

    /** Oldest first. Older ones only stay until the last has been drawn. */
    let canvases: HTMLCanvasElement[] = []
    let covered = { width: 0, height: 0, dpr: 0 }
    let view = { ...covered }
    let settings = initial
    let id = 0
    let stats = { frameMs: 0, fps: 0 }

    /** Make sure the canvas covers the view at the right pixel ratio. */
    const cover = () => {
      const dpr = Math.min(view.dpr, settings.maxDpr)
      if (
        dpr === covered.dpr &&
        view.width <= covered.width &&
        view.height <= covered.height
      ) {
        return
      }
      const canvas = document.createElement('canvas')
      const { screen } = window
      canvas.width = Math.ceil(Math.max(view.width, screen.width) * dpr)
      canvas.height = Math.ceil(Math.max(view.height, screen.height) * dpr)
      const width = canvas.width / dpr
      const height = canvas.height / dpr
      covered = { width, height, dpr }
      canvas.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px`
      canvas.dataset.id = String(++id)
      host.append(canvas)
      canvases.push(canvas)
      const offscreen = canvas.transferControlToOffscreen()
      post({ type: 'canvas', id, canvas: offscreen, width, height, dpr }, [
        offscreen,
      ])
    }

    const removeBefore = (current: number) => {
      canvases = canvases.filter((canvas) => {
        const keep = Number(canvas.dataset.id) >= current
        if (!keep) canvas.remove()
        return keep
      })
      post({ type: 'retire', before: current })
    }

    const ready = new Promise<void>((resolve, reject) => {
      worker.onmessage = async ({ data }: MessageEvent<WorkerReply>) => {
        if (data.type === 'stats') {
          stats = data
        } else if (data.type === 'error') {
          reject(new Error(data.message))
        } else {
          resolve()
          // The first frame can reach the screen a little after this message.
          await nextFrame()
          await nextFrame()
          removeBefore(data.id)
        }
      }
      worker.onerror = (event) => reject(new Error(event.message))
    })
    const unobserve = observeSize(host, (width, height, dpr) => {
      view = { width, height, dpr }
      cover()
    })
    // Not every browser pauses a worker's animation frames in a hidden tab.
    const onVisibility = () => post({ type: 'pause', paused: document.hidden })
    document.addEventListener('visibilitychange', onVisibility)

    const destroy = () => {
      unobserve()
      document.removeEventListener('visibilitychange', onVisibility)
      worker.terminate()
      for (const canvas of canvases) canvas.remove()
    }
    try {
      await ready
    } catch (error) {
      destroy()
      throw error
    }

    return {
      update(next) {
        settings = next
        post({ type: 'settings', settings })
        cover()
      },
      workerStats: () => stats,
      destroy,
    }
  }

// One worker per renderer, so the fallback is only downloaded when it's needed.
// Bundlers only find a worker when it's written out like this.
export const mountWebglWorker = mountWorker(
  () =>
    new Worker(new URL('./worker.webgl.ts', import.meta.url), {
      type: 'module',
    }),
)

export const mountCanvas2dWorker = mountWorker(
  () =>
    new Worker(new URL('./worker.canvas2d.ts', import.meta.url), {
      type: 'module',
    }),
)
