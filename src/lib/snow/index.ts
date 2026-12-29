import type { MountSnow, Snow } from './engine'
import { defaultSettings } from './settings'

export interface SnowOptions {
  /**
   * Draw in a worker where the browser can, so a busy page can't make the snow
   * stutter. Otherwise it's always drawn by the page. Defaults to true.
   */
  worker?: boolean
}

interface Engine {
  renderer: 'webgl' | 'canvas2d'
  load: () => Promise<MountSnow>
}

const canCreateWebgl = () =>
  !!document.createElement('canvas').getContext('webgl2')

/**
 * Engines in order of preference. Each is only downloaded if the ones before it
 * can't work here or failed. WebGL2 comes first even without a worker, as it
 * takes the page almost no time per frame.
 */
function* engines(worker: boolean): Generator<Engine> {
  const inWorker =
    worker && 'transferControlToOffscreen' in HTMLCanvasElement.prototype
  const webgl = 'WebGL2RenderingContext' in window

  if (inWorker && webgl) {
    yield {
      renderer: 'webgl',
      load: async () => (await import('./engines/worker')).mountWebglWorker,
    }
  }
  // Creating a context is slow, so only check once the worker has failed. Safari
  // 16 has no WebGL in workers, and Firefox before 114 has no module workers.
  if (webgl && (!inWorker || canCreateWebgl())) {
    yield {
      renderer: 'webgl',
      load: async () => (await import('./engines/webgl')).default,
    }
  }
  if (inWorker) {
    yield {
      renderer: 'canvas2d',
      load: async () => (await import('./engines/worker')).mountCanvas2dWorker,
    }
  }
  yield {
    renderer: 'canvas2d',
    load: async () => (await import('./engines/canvas2d')).default,
  }
}

/** The site's snow, drawn by the first engine that works here. */
export async function mountSnow(
  host: HTMLElement,
  { worker = true }: SnowOptions = {},
): Promise<Snow> {
  let failure: unknown
  for (const { renderer, load } of engines(worker)) {
    try {
      const mount = await load()
      const snow = await mount(host, defaultSettings)
      host.dataset.renderer = renderer
      return snow
    } catch (error) {
      failure = error
    }
  }
  throw failure
}
