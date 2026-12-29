import { mountCanvas } from '../engine'
import { FLAKE_FLOATS, type SnowModel } from '../model'
import wasmUrl from './blood/snow.wasm?url'
import { createWebglRenderer } from './webgl'

/**
 * Motion worked out by a WebAssembly module written in Blood, then uploaded
 * and drawn with WebGL. See `blood/README.md` for how to build it.
 */
interface SnowModule {
  memory: WebAssembly.Memory
  blood_alloc(bytes: number, align: number): number
  blood_free(pointer: number, bytes: number, align: number): void
  // Each slice is passed as a pointer and a length.
  snow_step(
    flakes: number,
    flakesLength: number,
    out: number,
    outLength: number,
    fall: number,
    drift: number,
    sway: number,
    spin: number,
    width: number,
    height: number,
    margin: number,
    amount: number,
  ): number
}

export default mountCanvas(async (canvas) => {
  const response = await fetch(wasmUrl)
  const { instance } = await WebAssembly.instantiate(
    await response.arrayBuffer(),
  )
  const snow = instance.exports as unknown as SnowModule
  let capacity = 0
  let length = 0
  let input = 0
  let output = 0

  return createWebglRenderer(canvas, (model: SnowModel) => {
    if (model.length > capacity) {
      if (capacity) {
        snow.blood_free(input, capacity * FLAKE_FLOATS * 4, 16)
        snow.blood_free(output, capacity * 16, 16)
      }
      capacity = Math.ceil(model.length * 1.5)
      input = snow.blood_alloc(capacity * FLAKE_FLOATS * 4, 16) >>> 0
      output = snow.blood_alloc(capacity * 16, 16) >>> 0
      length = 0
    }
    if (model.length !== length) {
      length = model.length
      const flakes = model.flakes.subarray(0, length * FLAKE_FLOATS)
      new Float32Array(snow.memory.buffer).set(flakes, input / 4)
    }
    const count = model.drawCount
    snow.snow_step(
      input,
      count * FLAKE_FLOATS,
      output,
      count * 4,
      model.fall,
      model.drift,
      model.sway,
      model.spin,
      model.world.width,
      model.world.height,
      model.margin,
      model.settings.sway,
    )
    return new Float32Array(snow.memory.buffer, output, count * 4)
  })
})
