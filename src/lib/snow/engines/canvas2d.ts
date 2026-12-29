import { type CreateRenderer, mountCanvas } from '../engine'
import { FLAKE_FLOATS, type SnowModel } from '../model'
import { columnFor, createSprites, type Sprites } from '../sprites'

const TURN = Math.PI * 2

/** Everything on the CPU, drawn with `drawImage`. */
export const createCanvas2dRenderer: CreateRenderer = (canvas) => {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
  if (!ctx) throw new Error('Canvas 2D is not available')
  let sprites: Sprites | undefined
  let spriteKey = ''
  let dpr = 1

  return {
    capped: true,
    resize(width, height, ratio) {
      dpr = ratio
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    },
    draw(model: SnowModel) {
      const { flakes, world, margin, width, height, settings } = model
      const key = `${settings.size}/${dpr}`
      if (key !== spriteKey) {
        sprites = createSprites(settings.size, dpr)
        spriteKey = key
      }
      const { cell, canvas: atlas } = sprites!
      const { fall, drift, sway, spin, tiles } = model
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      for (let i = 0; i < model.drawCount; i++) {
        const o = i * FLAKE_FLOATS
        const fallen = flakes[o + 1] + flakes[o + 2] * fall
        const baseY = (fallen % world.height) - margin
        const baseX =
          ((flakes[o] + flakes[o + 3] * drift) % world.width) - margin
        const phase = TURN * (flakes[o + 5] * sway + flakes[o + 6])
        const offset =
          flakes[o + 4] *
          settings.sway *
          (Math.sin(phase) + 0.35 * Math.sin(phase * 2 + 1.7))
        const size = flakes[o + 9] * settings.size
        const reach = size / 2 + 1

        for (const [tileX, tileY] of tiles) {
          // Still above the sky. See `writeFlake`.
          if (fallen < tileY) continue
          const x = baseX + offset + tileX
          const y = baseY + tileY
          if (x < -reach || x > width + reach) continue
          if (y < -reach || y > height + reach) continue

          const angle = TURN * (flakes[o + 7] * spin + flakes[o + 8])
          const column = columnFor(sprites!, size * dpr)
          const scale = (size * dpr) / sprites!.sizes[column] / 2
          const cos = Math.cos(angle) * scale
          const sin = Math.sin(angle) * scale
          ctx.globalAlpha = Math.min(flakes[o + 10] * settings.opacity, 1)
          ctx.setTransform(cos, sin, -sin, cos, x * dpr, y * dpr)
          ctx.drawImage(
            atlas,
            column * cell,
            flakes[o + 11] * cell,
            cell,
            cell,
            -cell / 2,
            -cell / 2,
            cell,
            cell,
          )
        }
      }
    },
    destroy() {},
  }
}

export default mountCanvas(createCanvas2dRenderer)
