import type { Snow } from './engine'
import { defaultSettingsFor } from './settings'

export interface SnowOptions {
  /**
   * Draw in a worker where the browser can, so a busy page can't make the snow
   * stutter. Otherwise it's always drawn by the page. Defaults to true.
   */
  worker?: boolean
}

/** The site's snow. Fails without WebGL2, which leaves the page as it was. */
export async function mountSnow(
  host: HTMLElement,
  { worker = true }: SnowOptions = {},
): Promise<Snow> {
  if (!('WebGL2RenderingContext' in window)) {
    throw new Error('WebGL2 is not available')
  }
  const settings = defaultSettingsFor(window.screen)
  if (worker && 'transferControlToOffscreen' in HTMLCanvasElement.prototype) {
    try {
      const { default: mount } = await import('./engines/worker')
      return await mount(host, settings)
    } catch {
      // Safari 16 has no WebGL in workers, and Firefox before 114 has no
      // module workers. Both can still draw it on the page.
    }
  }
  const { default: mount } = await import('./engines/webgl')
  return mount(host, settings)
}
