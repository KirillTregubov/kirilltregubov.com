import type { SnowSettings } from './settings'

/**
 * The snow itself, independent of how it's drawn.
 *
 * Flakes live in a fixed world anchored to the top-left of the overlay, and
 * the viewport is only a window onto it. Each flake's position is a pure
 * function of the clock, so a resize never moves, bunches up or respawns a
 * flake: it only reveals or hides part of a field that is already uniform.
 * Flakes wrap at the world's edges, which are always outside the view.
 *
 * The snow starts above the top edge and falls into an empty sky.
 */

/** Floats per flake; see `writeFlake` for the layout. */
export const FLAKE_FLOATS = 12
export const SHAPES = 4
/** Largest flake diameter in CSS px at size 1. */
export const MAX_SIZE = 12
/** Smallest. On a 2x screen, just large enough for every branch to show. */
export const MIN_SIZE = 8
const MAX_SWAY = 26

/**
 * All motion repeats exactly after this many seconds, so the clock can wrap
 * before 32-bit floats in a shader lose sub-pixel precision.
 */
export const PERIOD = 2048
/** A longer gap than this (hidden tab, stall) pauses the snow. */
const MAX_STEP = 0.1

const mod = (a: number, b: number) => ((a % b) + b) % b
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface World {
  width: number
  height: number
}

/**
 * Sized from the screen, not the viewport, so it stays put while the window is
 * resized. A viewport that is larger anyway is filled with repeats.
 */
export function createWorld(
  screenWidth: number,
  screenHeight: number,
  margin: number,
): World {
  return {
    width: Math.max(1024, screenWidth, screenHeight) + margin * 2,
    height: Math.max(1024, screenHeight) + margin * 2,
  }
}

/** How far outside the view a flake may be and still sway back in. */
export const marginFor = ({ size, sway }: SnowSettings) =>
  Math.ceil(MAX_SWAY * sway + MAX_SIZE * size)

/**
 * Flakes per CSS px². The same on every screen, so smaller ones get fewer
 * flakes. If `capped`, the maximum thins them out on very large screens. That
 * depends on the screen, not the viewport, so it stays the same in a resize.
 */
export function densityFor(
  { density, maxFlakes }: SnowSettings,
  screen: World,
  capped = false,
) {
  if (!capped) return density / 1e6
  const area = Math.max(screen.width * screen.height, 1)
  return Math.min(density / 1e6, maxFlakes / area)
}

export class SnowModel {
  readonly margin: number
  readonly world: World
  settings: SnowSettings
  width = 0
  height = 0
  /** Flake attributes, `FLAKE_FLOATS` each. Only ever appended to. */
  flakes = new Float32Array(0)
  // Clocks, in seconds at multiplier 1, wrapped to PERIOD. `fall` starts at 0
  // and then repeats its second PERIOD, as the first includes the start.
  fall = 0
  drift = 0
  sway = 0
  spin = 0

  #random = mulberry32((Math.random() * 2 ** 32) | 0)
  #time = Math.random() * 1000
  #length = 0
  #screen: World
  #capped: boolean

  constructor(settings: SnowSettings, screen: World, capped = false) {
    this.#capped = capped
    this.#screen = { width: screen.width, height: screen.height }
    this.settings = { ...settings }
    // Leave room for the largest settings, so changing them keeps the world.
    this.margin = marginFor({ ...settings, size: 3, sway: 3 })
    this.world = createWorld(screen.width, screen.height, this.margin)
    this.#grow()
  }

  /** Flakes in `flakes`. */
  get length() {
    return this.#length
  }

  /** Flakes to draw across the whole world. Most are outside the view. */
  get drawCount() {
    const { world, settings } = this
    const density = densityFor(settings, this.#screen, this.#capped)
    return Math.round(density * world.width * world.height)
  }

  resize(width: number, height: number) {
    this.width = width
    this.height = height
  }

  update(settings: SnowSettings) {
    this.settings = { ...settings }
    this.#grow()
  }

  /** Move the clocks on by `seconds` of real time. */
  advance(seconds: number) {
    const dt = Math.min(Math.max(seconds, 0), MAX_STEP)
    const { speed, wind, spin } = this.settings
    this.#time += dt
    // Slow gusts shared by every flake, so the air seems to move as one.
    const t = this.#time
    const gust = 0.55 * Math.sin(t * 0.19) + 0.35 * Math.sin(t * 0.47 + 1.3)
    this.fall += dt * speed
    if (this.fall >= PERIOD * 2) this.fall -= PERIOD
    this.drift = mod(this.drift + dt * wind * (1 + gust), PERIOD)
    this.sway = mod(this.sway + dt * Math.sqrt(speed), PERIOD)
    this.spin = mod(this.spin + dt * spin, PERIOD)
  }

  /** Offsets of the world repeats that overlap the view, usually only (0, 0). */
  get tiles(): [number, number][] {
    const { world, margin, width, height } = this
    const tiles: [number, number][] = []
    for (let y = 0; y - margin < height; y += world.height) {
      for (let x = 0; x - margin < width + margin; x += world.width) {
        tiles.push([x, y])
      }
    }
    return tiles
  }

  #grow() {
    const needed = this.drawCount
    if (needed <= this.#length) return
    if (needed * FLAKE_FLOATS > this.flakes.length) {
      const grown = new Float32Array(Math.ceil(needed * 1.5) * FLAKE_FLOATS)
      grown.set(this.flakes)
      this.flakes = grown
    }
    for (let i = this.#length; i < needed; i++) this.#writeFlake(i)
    this.#length = needed
  }

  #writeFlake(index: number) {
    const { flakes, world, margin } = this
    const random = this.#random
    const o = index * FLAKE_FLOATS
    // Near flakes are larger, brighter and faster. Most are further away.
    const depth = random() ** 1.4
    const vary = (amount: number) => 1 + (random() - 0.5) * 2 * amount
    // Whole laps (or turns) per PERIOD, so the clock wraps without a jump.
    const laps = (perSecond: number, lap: number) =>
      Math.round((perSecond * PERIOD) / lap)

    flakes[o] = random() * world.width
    // Everything starts above the top edge, spread over one world height.
    // Below 0, a flake is waiting to enter the world and must not be drawn.
    // Likewise it reaches the next repeat down only after falling that far.
    const y = random() * world.height
    flakes[o + 1] = y < margin - MAX_SIZE * 1.5 ? y : y - world.height
    flakes[o + 2] =
      (laps(lerp(28, 50, depth) * vary(0.1), world.height) * world.height) /
      PERIOD
    flakes[o + 3] =
      (laps(lerp(10, 26, depth) * vary(0.5), world.width) * world.width) /
      PERIOD
    // Sway: amplitude (px), frequency (turns/s), phase (turns)
    flakes[o + 4] = lerp(6, MAX_SWAY * 0.7, random())
    flakes[o + 5] = laps(lerp(0.07, 0.2, random()), 1) / PERIOD
    flakes[o + 6] = random()
    // Spin: frequency (turns/s), phase (turns)
    flakes[o + 7] = laps(lerp(-0.09, 0.09, random()), 1) / PERIOD
    flakes[o + 8] = random()
    // Look: diameter (px), opacity, shape
    flakes[o + 9] = lerp(MIN_SIZE, MAX_SIZE, depth)
    flakes[o + 10] = Math.min(lerp(0.55, 0.9, depth) * vary(0.1), 1)
    flakes[o + 11] = Math.floor(random() * SHAPES)
  }
}
