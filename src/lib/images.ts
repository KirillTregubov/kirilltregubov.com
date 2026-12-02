import type { ImageMetadata } from 'astro'
import { getImage } from 'astro:assets'

// Images stay in `public/` so their original URLs keep working (downloads,
// generated OG images), but importing them lets `astro:assets` optimize them.
const publicImages = import.meta.glob<ImageMetadata>(
  [
    '../../public/assets/blog/*.{jpg,jpeg,png,webp,avif}',
    '../../public/assets/projects/**/*.{jpg,jpeg,png,webp,avif}',
  ],
  { eager: true, import: 'default' },
)

/** Returns local image metadata for a `/assets/...` URL, or `undefined`. */
export const getPublicImage = (url: string): ImageMetadata | undefined =>
  publicImages[`../../public${url.replace(/\?.*$/, '')}`]

/** Like `getPublicImage`, for images that must exist: throws when one doesn't. */
export const requirePublicImage = (url: string): ImageMetadata => {
  const image = getPublicImage(url)
  if (!image) throw new Error(`${url} is not an image in public/assets`)
  return image
}

/** Resolves a `/assets/...` URL to an optimizable `src` for `<Image>`. */
export const resolvePublicImage = (url: string) => {
  const image = getPublicImage(url)
  return image ? { src: image } : { src: url }
}

/** The full image an `<ImagePreview>` opens. */
export type PreviewImage = {
  /** The original, re-encoded at full size. */
  src: string
  /** Smaller copies of the original, for the browser to pick from. */
  srcSet: string
  width: number
  height: number
  alt: string
}

/**
 * The image for `<ImagePreview>`: the original `/assets/...` file at its own
 * size and shape, not the card's crop, so the preview shows all of it.
 *
 * It comes with a `srcset` of smaller copies, from Astro's standard screen
 * widths up to the original, so opening it loads one that fits the screen;
 * the preview asks for the original only once you zoom in. Re-encoded as WebP
 * because the sources are large JPEGs (the 5120px blog cover drops from
 * 3.7 MB to ~640 KB at full size). AVIF came out no smaller at that size and
 * took about 30x as long to encode.
 */
export const getPreviewImage = async (
  url: string,
  alt: string,
): Promise<PreviewImage> => {
  const image = requirePublicImage(url)
  // `constrained` at the original width: every standard width below it, plus
  // the original itself.
  const { src, srcSet } = await getImage({
    src: image,
    format: 'webp',
    layout: 'constrained',
    width: image.width,
  })
  return {
    src,
    srcSet: srcSet.attribute,
    width: image.width,
    height: image.height,
    alt,
  }
}
