export interface SnowSettings {
  /** Flakes per million CSS px², about half a 1920x1080 screen. */
  density: number
  /** Multipliers. */
  size: number
  speed: number
  wind: number
  sway: number
  spin: number
  opacity: number
  /** Cap on device pixels per CSS pixel. */
  maxDpr: number
}

/** What the site uses. */
export const defaultSettings: SnowSettings = {
  density: 120,
  size: 1,
  speed: 1,
  wind: 1,
  sway: 1,
  spin: 1,
  opacity: 0.4,
  maxDpr: 3,
}
