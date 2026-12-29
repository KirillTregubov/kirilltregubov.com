import type { MountSnow } from '../engine'
import { FLAKE_FLOATS, SnowModel } from '../model'
import { observeSize } from '../observeSize'
import type { SnowSettings } from '../settings'
import { columnFor, createSprites } from '../sprites'

/** Beyond this, browsers spend more on layers than any canvas would cost. */
const MAX_FLAKES = 1500

/**
 * One element per flake, moved by the browser's compositor through the Web
 * Animations API. No script runs per frame. The motion is simpler: gusts can't
 * be shared, and a change of settings rebuilds the flakes.
 */
const mount: MountSnow = async (host, initial) => {
  const root = document.createElement('div')
  root.style.cssText =
    'position:absolute;inset:0;overflow:hidden;contain:strict'
  host.append(root)
  let settings = initial
  let model: SnowModel
  let ratio = 1
  const started = performance.now()

  const build = () => {
    root.replaceChildren()
    model = new SnowModel(settings, window.screen)
    model.resize(root.clientWidth, root.clientHeight)
    const dpr = Math.min(ratio, settings.maxDpr)
    const sprites = createSprites(settings.size, dpr)
    const sheet = document.createElement('canvas')
    sheet.width = sprites.canvas.width
    sheet.height = sprites.canvas.height
    sheet.getContext('2d')!.drawImage(sprites.canvas, 0, 0)
    root.style.setProperty('--sheet', `url(${sheet.toDataURL()})`)
    addFlakes(sprites, dpr)
  }

  const addFlakes = (
    sprites: ReturnType<typeof createSprites>,
    dpr: number,
  ) => {
    const { flakes, world, margin } = model
    const total = Math.min(model.drawCount, MAX_FLAKES)
    const elapsed = performance.now() - started
    const fragment = document.createDocumentFragment()
    for (let i = 0; i < total; i++) {
      const o = i * FLAKE_FLOATS
      const size = flakes[o + 9] * settings.size
      const column = columnFor(sprites, size * dpr)
      const cell = sprites.cell / 2 / dpr
      const seconds = world.height / flakes[o + 2] / settings.speed
      const drift = flakes[o + 3] * settings.wind * seconds
      const flake = document.createElement('i')
      const image = document.createElement('i')
      flake.style.cssText = `position:absolute;left:0;top:0;opacity:${Math.min(flakes[o + 10] * settings.opacity, 1)}`
      image.style.cssText = `display:block;width:${cell}px;height:${cell}px;margin:${-cell / 2}px;background:var(--sheet) ${-column * cell}px ${-flakes[o + 11] * cell}px/${cell * sprites.sizes.length}px auto`
      flake.append(image)
      fragment.append(flake)

      // Start far enough upwind that drift still covers the whole width.
      const x =
        (flakes[o] / world.width) * (world.width + drift) - drift - margin
      const fall = flake.animate(
        {
          translate: [
            `${x}px ${-margin}px`,
            `${x + drift}px ${world.height - margin}px`,
          ],
        },
        {
          duration: seconds * 1000,
          iterations: Infinity,
          // Wait above the top until it's this flake's turn.
          fill: 'backwards',
        },
      )
      fall.currentTime =
        (flakes[o + 1] / world.height) * seconds * 1000 + elapsed
      const swing = flakes[o + 4] * settings.sway
      const sway = flake.animate(
        { transform: [`translateX(${-swing}px)`, `translateX(${swing}px)`] },
        {
          duration: 500 / flakes[o + 5] / Math.sqrt(settings.speed),
          direction: 'alternate',
          easing: 'ease-in-out',
          iterations: Infinity,
        },
      )
      sway.currentTime = flakes[o + 6] * 20000
      const turns = flakes[o + 7] * settings.spin
      if (turns) {
        image.animate(
          { rotate: ['0deg', `${Math.sign(turns) * 360}deg`] },
          { duration: 1000 / Math.abs(turns), iterations: Infinity },
        ).currentTime = flakes[o + 8] * 10000
      }
    }
    root.append(fragment)
  }

  const unobserve = observeSize(host, (width, height, dpr) => {
    if (!model || dpr !== ratio) {
      ratio = dpr
      build()
      return
    }
    model.resize(width, height)
  })

  return {
    update(next: SnowSettings) {
      settings = next
      build()
    },
    destroy() {
      unobserve()
      root.remove()
    },
  }
}

export default mount
