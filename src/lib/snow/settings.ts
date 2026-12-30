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

/** Density on a phone, and the most the site uses on any screen. */
const PHONE_DENSITY = 120
const PHONE_AREA = 390 * 844

/**
 * Flakes are the same size on every screen, so an even density gets busier as
 * screens grow. Their number grows with the square root of the area instead:
 * four times the screen has twice the flakes.
 *
 * Takes the screen, not the viewport, so a resize never adds or removes flakes.
 */
function densityFor(screen: { width: number; height: number }) {
  const area = Math.max(screen.width * screen.height, PHONE_AREA)
  return Math.round(PHONE_DENSITY * Math.sqrt(PHONE_AREA / area))
}

/** What the site uses on this screen. */
export const defaultSettingsFor = (screen: {
  width: number
  height: number
}): SnowSettings => ({
  density: densityFor(screen),
  size: 1,
  speed: 1,
  wind: 1,
  sway: 1,
  spin: 1,
  opacity: 0.4,
  maxDpr: 3,
})
