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

/** Resolves a `/assets/...` URL to an optimizable `src` for `<Image>`. */
export const resolvePublicImage = (url: string) => {
  const image = getPublicImage(url)
  return image ? { src: image } : { src: url }
}

/** The full image an `<ImagePreview>` opens. */
export type PreviewImage = {
  src: string
  width: number
  height: number
  alt: string
}

/**
 * The image for `<ImagePreview>`: the original `/assets/...` file at its full
 * size and shape, not the card's crop, so the preview shows all of it and
 * has the most detail to zoom into. It's re-encoded as WebP at the original
 * size because the source files are large JPEGs (the 5120px blog cover drops
 * from 3.7 MB to ~640 KB). AVIF came out no smaller at this size and took
 * about 30x as long to encode.
 */
export const getPreviewImage = async (
  url: string,
  alt: string,
): Promise<PreviewImage> => {
  const image = getPublicImage(url)
  if (!image) {
    throw new Error(`getPreviewImage: ${url} is not an image in public/assets`)
  }
  const { src } = await getImage({ src: image, format: 'webp' })
  return { src, width: image.width, height: image.height, alt }
}
