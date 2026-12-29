import { SnowModel } from './model'
import { observeSize } from './observeSize'
import type { SnowSettings } from './settings'

/** Draws a `SnowModel` to a canvas. */
export interface Renderer {
  /** Whether to limit the flakes to `maxFlakes`. */
  capped?: boolean
  /** `width` and `height` are the canvas size in device px. */
  resize(width: number, height: number, dpr: number): void
  draw(model: SnowModel): void
  destroy(): void
}

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

export type CreateRenderer = (canvas: AnyCanvas) => Renderer | Promise<Renderer>

export interface WorkerStats {
  frameMs: number
  fps: number
}

/** A running snowfall inside a host element. */
export interface Snow {
  update(settings: SnowSettings): void
  destroy(): void
  /** Time per frame spent off the main thread, for engines that have any. */
  workerStats?(): WorkerStats
}

export type MountSnow = (
  host: HTMLElement,
  settings: SnowSettings,
) => Promise<Snow>

export function createCanvas(host: HTMLElement) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  host.append(canvas)
  return canvas
}

/** Run a renderer on the main thread. */
export const mountCanvas =
  (createRenderer: CreateRenderer): MountSnow =>
  async (host, settings) => {
    const canvas = createCanvas(host)
    let renderer: Renderer
    try {
      renderer = await createRenderer(canvas)
    } catch (error) {
      canvas.remove()
      throw error
    }
    const model = new SnowModel(settings, window.screen, renderer.capped)
    let frame = 0
    let last = 0
    let ratio = 1
    let size = [0, 0]

    const fit = () => {
      const dpr = Math.min(ratio, model.settings.maxDpr)
      const width = Math.round(size[0] * dpr)
      const height = Math.round(size[1] * dpr)
      renderer.resize(width, height, dpr)
      // Resizing clears a canvas. Draw at once so it never shows empty.
      renderer.draw(model)
    }
    const unobserve = observeSize(host, (width, height, dpr) => {
      size = [width, height]
      ratio = dpr
      model.resize(width, height)
      fit()
    })
    // Browsers pause this in hidden tabs. `advance` ignores the gap.
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop)
      model.advance(last ? (now - last) / 1000 : 0)
      last = now
      renderer.draw(model)
    }
    frame = requestAnimationFrame(loop)

    return {
      update(next) {
        model.update(next)
        fit()
      },
      destroy() {
        cancelAnimationFrame(frame)
        unobserve()
        renderer.destroy()
        canvas.remove()
      },
    }
  }
