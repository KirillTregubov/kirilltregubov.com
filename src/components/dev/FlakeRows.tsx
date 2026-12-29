import { useEffect, useRef, useState } from 'react'

import { drawFlake } from '../../lib/snow/sprites'

/** Mean flake diameter in CSS px, from the sizes in model.ts. */
const AVERAGE_SIZE = 9.7

const names = ['Star', 'Double', 'Wide', 'Plate']

function Flake({
  shape,
  size,
  dpr,
}: {
  shape: number
  size: number
  dpr: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Room for the flake, on whole device pixels.
  const pixels = Math.ceil((size + 4) * dpr)

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.reset()
    ctx.translate(pixels / 2, pixels / 2)
    drawFlake(ctx, shape, size * dpr)
  }, [shape, size, dpr, pixels])

  return (
    <canvas
      ref={canvas}
      width={pixels}
      height={pixels}
      style={{ width: pixels / dpr, height: pixels / dpr }}
    />
  )
}

/** Every flake shape, at twice its average falling size and at that size. */
export default function FlakeRows() {
  const [dpr, setDpr] = useState(window.devicePixelRatio)

  useEffect(() => {
    const onResize = () => setDpr(window.devicePixelRatio)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <ul className="flex">
      {names.map((name, shape) => (
        <li key={name} className="flex w-14 flex-col items-center gap-2">
          <Flake shape={shape} size={AVERAGE_SIZE * 2} dpr={dpr} />
          <Flake shape={shape} size={AVERAGE_SIZE} dpr={dpr} />
          <span className="text-xs text-neutral-500">{name}</span>
        </li>
      ))}
    </ul>
  )
}
