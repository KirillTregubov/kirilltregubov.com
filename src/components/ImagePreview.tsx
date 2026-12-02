import type { PreviewImage } from '@lib/images'
import { useLightboxContext, useLightboxTriggerContext } from '@ramka/react'
import * as Lightbox from '@ramka/react/lightbox'
import { XIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

type Props = {
  /** The full image shown in the preview (`getPreviewImage`). */
  image: PreviewImage
  /** Accessible name of the trigger button. */
  label: string
  className?: string
  /** The page's own image, rendered by Astro and passed in as a slot. */
  children?: ReactNode
}

/**
 * Wraps the page's image, which comes from Astro as static HTML, so it's
 * found in the DOM rather than given a ref. Hands it to ramka, which paints
 * it under the preview image while that loads, and reports whether the card
 * crops the image to another shape.
 */
function TriggerImage({
  aspect,
  onCropped,
  children,
}: {
  /** The preview image's width / height. */
  aspect: number
  onCropped: (cropped: boolean) => void
  children?: ReactNode
}) {
  const imageRef = useLightboxTriggerContext()?.imageRef
  const host = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!imageRef) return
    imageRef(host.current?.querySelector('img') ?? null)
    return () => imageRef(null)
  }, [imageRef])

  useLayoutEffect(() => {
    const image = host.current?.querySelector('img')
    if (!image?.offsetWidth || !image.offsetHeight) return
    const shown = image.offsetWidth / image.offsetHeight
    onCropped(Math.abs(shown / aspect - 1) > 0.02)
  }, [aspect, onCropped])

  return (
    <span ref={host} className="contents">
      {children}
    </span>
  )
}

/**
 * The slide around the image. A plain click on the empty space around the
 * image closes the preview, but not one that ends a drag (pull to close,
 * panning a zoomed image).
 *
 * The image is picked from `srcSet` for the largest it can be shown at, the
 * whole viewport at the image's shape, so opening loads a copy that fits the
 * screen. Zooming in switches `sizes` to the original's width, so the browser
 * fetches the original for the detail (ramka's zoom limit follows the loaded
 * image's size, so it rises once that arrives).
 */
function PreviewSlide({ image }: { image: PreviewImage }) {
  const { setOpen } = useLightboxContext()
  const press = useRef<{ x: number; y: number } | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const aspect = image.width / image.height

  return (
    <Lightbox.Slide
      className="h-full min-w-full flex-[0_0_100%] px-(--lb-inset-inline) pt-(--lb-inset-top) pb-(--lb-inset-bottom)"
      onPointerDown={(event) => {
        const onImage = (event.target as Element).closest('[data-ramka-media]')
        press.current = onImage ? null : { x: event.clientX, y: event.clientY }
      }}
      onClick={(event) => {
        const start = press.current
        press.current = null
        if (
          start &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6
        ) {
          setOpen(false)
        }
      }}
    >
      <Lightbox.Item index={0} itemId="preview" aria-label={image.alt}>
        <Lightbox.Zoom onZoomChange={(zoom) => zoom > 1 && setZoomed(true)}>
          <Lightbox.Media
            width={image.width}
            height={image.height}
            className="overflow-hidden after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] md:rounded-lg md:after:shadow-[inset_0_0_0_0.5px_rgb(255_255_255/0.12)] [&_img]:select-none"
          >
            <img
              src={image.src}
              srcSet={image.srcSet}
              sizes={
                zoomed
                  ? `${image.width}px`
                  : `min(100vw, ${aspect.toFixed(4)} * 100vh)`
              }
              width={image.width}
              height={image.height}
              alt={image.alt}
              decoding="async"
            />
          </Lightbox.Media>
        </Lightbox.Zoom>
      </Lightbox.Item>
    </Lightbox.Slide>
  )
}

/**
 * Single-image preview built on ramka (https://ramka.dev). Each instance is
 * its own lightbox with one item, so there is never a gallery to swipe or
 * step through: the card morphs into the full image and back.
 *
 * Styled after ramka's own default preset (`apps/docs/app/(docs)/presets/
 * default/tailwind` in its repo): a solid backdrop, and a dialog that fades
 * on the morph's clock. The backdrop is solid, and the page's colour, because
 * iOS Safari tints its status bar and toolbar from it: a translucent one left
 * the page showing under the bars, and black made the status bar jump to
 * black while the rest of the page was still fading.
 */
export default function ImagePreview({
  image,
  label,
  className,
  children,
}: Props) {
  // A card that crops the image to another shape can't morph straight into
  // it, so the two dissolve into each other instead.
  const [cropped, setCropped] = useState(false)

  return (
    <Lightbox.Root>
      <Lightbox.Trigger
        itemId="preview"
        aria-label={label}
        className={className}
        crossfade={cropped ? 'both' : undefined}
      >
        <TriggerImage
          aspect={image.width / image.height}
          onCropped={setCropped}
        >
          {children}
        </TriggerImage>
      </Lightbox.Trigger>
      <Lightbox.Portal className="[--lb-ease-out-expo:cubic-bezier(0.16,1,0.3,1)]">
        <Lightbox.Backdrop className="fixed inset-0 z-1000 bg-neutral-900 opacity-0 transition-opacity duration-[var(--lightbox-pull-snap-duration,var(--lightbox-vt-duration,360ms))] ease-[var(--lightbox-pull-snap-easing,var(--lb-ease-out-expo))] data-open:opacity-[calc(1_-_var(--lightbox-pull-progress,0)*0.6)] data-pulling:transition-none data-open:starting:opacity-0" />
        <Lightbox.Content
          aria-label={image.alt || 'Image preview'}
          className="fixed inset-0 z-1000 flex flex-col overscroll-contain opacity-0 transition-opacity duration-[var(--lightbox-vt-duration,360ms)] ease-(--lb-ease-out-expo) outline-none [--lb-inset-bottom:calc(4rem_+_env(safe-area-inset-bottom,0px))] [--lb-inset-inline:0px] [--lb-inset-top:calc(4rem_+_env(safe-area-inset-top,0px))] data-open:opacity-100 md:[--lb-inset-bottom:calc(4.5rem_+_env(safe-area-inset-bottom,0px))] md:[--lb-inset-inline:3rem] md:[--lb-inset-top:calc(4.5rem_+_env(safe-area-inset-top,0px))] data-open:starting:opacity-0"
        >
          <div className="absolute end-3 top-[calc(0.75rem_+_env(safe-area-inset-top,0px))] z-3 flex gap-2">
            <Lightbox.Close
              aria-label="Close preview"
              className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-neutral-900/45 text-white shadow-[0_0_0_0.5px_#000,0_0.5px_1px_rgb(0_0_0/0.45),0_1px_2px_rgb(0_0_0/0.35),inset_0_0.5px_0_rgb(255_255_255/0.14)] backdrop-blur-[40px] backdrop-saturate-150 transition-[background-color,box-shadow,scale] duration-150 ease-out outline-none hover:[background-image:linear-gradient(rgb(255_255_255/0.08),rgb(255_255_255/0.08))] focus-visible:shadow-[0_0_0_2px_rgb(255_255_255/0.4)] active:scale-[0.96]"
            >
              <XIcon
                className="size-4.5"
                strokeWidth={2.25}
                aria-hidden="true"
              />
            </Lightbox.Close>
          </div>
          <Lightbox.Slides
            aria-label={image.alt || 'Image preview'}
            className="flex-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <PreviewSlide image={image} />
          </Lightbox.Slides>
        </Lightbox.Content>
      </Lightbox.Portal>
    </Lightbox.Root>
  )
}
