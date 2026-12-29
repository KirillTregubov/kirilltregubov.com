import { animated, useReducedMotion, useSpring } from '@react-spring/three'
import { Preload, useGLTF } from '@react-three/drei'
import { Canvas, useFrame, useStore, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'

const DRAG_RADIANS_PER_PIXEL = 0.01
const MAX_DRAG_SPEED = 6
const MAX_MOMENTUM_SPEED = 2.5

interface SaturnSceneProps {
  onReady: () => void
  scale?: number
}

function Scene({ onReady, scale: targetScale = 0.1 }: SaturnSceneProps) {
  // source: https://science.nasa.gov/resource/saturn-3d-model/
  const { scene: cachedScene } = useGLTF('/assets/Saturn.glb')
  // useGLTF caches its scene. Each canvas needs its own Object3D graph because
  // a Three.js object can only belong to one parent at a time.
  const scene = useMemo(() => cachedScene.clone(true), [cachedScene])
  const sceneRef = useRef<THREE.Object3D>(null)
  const spinVelocityRef = useRef(0)
  const draggingRef = useRef(false)
  const canvas = useThree((state) => state.gl.domElement)
  const [shown, setShown] = useState(false)
  const reducedMotion = useReducedMotion()
  const initialScale = targetScale * 0.6
  const { scale } = useSpring({
    scale:
      reducedMotion || shown
        ? [targetScale, targetScale, targetScale]
        : [initialScale, initialScale, initialScale],
    config: { mass: 2, tension: 280, friction: 60 },
  })
  // const camera = useThree((state) => state.camera)

  useFrame((_, delta) => {
    if (sceneRef.current) {
      const momentum = draggingRef.current ? 0 : spinVelocityRef.current
      sceneRef.current.rotation.y += (0.06 + momentum) * delta

      spinVelocityRef.current *= Math.exp(-3.5 * delta)
      if (Math.abs(spinVelocityRef.current) < 0.001) {
        spinVelocityRef.current = 0
      }

      if (Math.abs(sceneRef.current.rotation.y) > Math.PI * 2) {
        sceneRef.current.rotation.y %= Math.PI * 2
      }
    }
  })

  useEffect(() => {
    setShown(true)
    return () => setShown(false)
  }, [])

  useEffect(() => {
    let activePointerId: number | null = null
    let lastPointerX = 0
    let lastPointerTime = 0

    const finishDrag = (event: PointerEvent) => {
      if (event.pointerId !== activePointerId) return

      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
      activePointerId = null
      draggingRef.current = false
      canvas.style.cursor = 'grab'
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return

      activePointerId = event.pointerId
      lastPointerX = event.clientX
      lastPointerTime = event.timeStamp
      spinVelocityRef.current = 0
      draggingRef.current = true
      canvas.setPointerCapture(event.pointerId)
      canvas.style.cursor = 'grabbing'
      event.preventDefault()
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== activePointerId || !sceneRef.current) return

      const deltaX = event.clientX - lastPointerX
      const elapsedSeconds =
        Math.max(event.timeStamp - lastPointerTime, 8) / 1000
      const requestedRotation = deltaX * DRAG_RADIANS_PER_PIXEL
      const maxRotation = MAX_DRAG_SPEED * elapsedSeconds
      const deltaRotation = Math.max(
        -maxRotation,
        Math.min(maxRotation, requestedRotation),
      )
      const velocity = deltaRotation / elapsedSeconds

      sceneRef.current.rotation.y += deltaRotation
      spinVelocityRef.current = reducedMotion
        ? 0
        : Math.max(
            -MAX_MOMENTUM_SPEED,
            Math.min(
              MAX_MOMENTUM_SPEED,
              spinVelocityRef.current * 0.65 + velocity * 0.35,
            ),
          )
      lastPointerX = event.clientX
      lastPointerTime = event.timeStamp
      event.preventDefault()
    }

    canvas.style.cursor = 'grab'
    canvas.addEventListener('pointerdown', handlePointerDown)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerup', finishDrag)
    canvas.addEventListener('pointercancel', finishDrag)

    return () => {
      canvas.style.cursor = ''
      canvas.removeEventListener('pointerdown', handlePointerDown)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerup', finishDrag)
      canvas.removeEventListener('pointercancel', finishDrag)
    }
  }, [canvas, reducedMotion])

  useEffect(() => {
    let secondFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(onReady)
    })

    return () => {
      cancelAnimationFrame(firstFrame)
      cancelAnimationFrame(secondFrame)
    }
  }, [onReady])

  // useEffect(() => {
  //   const ringsTop = scene.getObjectByName('RingsTop')
  //   const ringsBottom = scene.getObjectByName('RingsBottom')

  //   if (ringsTop && ringsBottom) {
  //     // const color = 0xffffff
  //     // ringsTop.material.color = new THREE.Color(color)
  //     // ringsTop.material.emissive = new THREE.Color(color)
  //     // ringsTop.material.emissive = new THREE.Color(0xffffff)
  //     // ringsTop.material.emissiveIntensity = 1
  //     // console.log(ringsTop, ringsTop.material)
  //   }
  // }, [scene])

  return (
    // @ts-expect-error Type instantiation is excessively deep and possibly infinite.
    <animated.primitive
      ref={sceneRef}
      object={scene}
      scale={scale}
      position={[0, 0, 0]}
    />
  )
}

function CanvasContent({ onReady, scale }: SaturnSceneProps) {
  const lightRef = useRef<THREE.PointLight>(null)

  return (
    <>
      <Scene onReady={onReady} scale={scale} />
      <Preload all />
      <pointLight
        ref={lightRef}
        position={[150, 85, 25]}
        // position={lightProps.position}
        intensity={12000}
      />
      {/* <directionalLight intensity={1.5} position={[1, 0.6, 0]} /> */}
    </>
  )
}

/**
 * Fiber resizes the canvas through React state, which can land several frames
 * after the page has changed, leaving Saturn at its old size in a corner. A
 * resize observer runs between layout and paint, so resizing and drawing there
 * gets the new size on screen in the same frame. Fiber's own update then finds
 * nothing to change.
 */
function ResizeBeforePaint() {
  const store = useStore()

  useEffect(() => {
    const container = store.getState().gl.domElement.parentElement
    if (!container) return

    const observer = new ResizeObserver(() => {
      const { width, height, top, left } = container.getBoundingClientRect()
      const { size, setSize, gl, scene, camera } = store.getState()
      if (!width || !height) return
      if (width === size.width && height === size.height) return
      setSize(width, height, top, left)
      // Resizing clears the canvas.
      gl.render(scene, camera)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [store])

  return null
}

function OuterCanvas({ onReady, scale }: SaturnSceneProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const camera = useMemo(() => {
    // Keep the camera owned by Canvas, including while Suspense hides the scene.
    // Fiber updates its aspect ratio and renderer size on resize and zoom.
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000)
    camera.position.set(150, 40, 150)
    camera.lookAt(0, 0, 0)
    camera.rotateZ(-0.3)
    return camera
  }, [])

  useEffect(() => {
    const canvas = ref.current
    if (canvas) canvas.style.touchAction = 'none'

    const handler = () => {
      if (!ref.current) return
      ref.current.style.opacity = '0'
    }

    window.addEventListener('beforeunload', handler)
    return () => {
      if (canvas) canvas.style.touchAction = ''
      window.removeEventListener('beforeunload', handler)
    }
  }, [])

  return (
    // Transparent canvas: the page background shows through instead of a
    // painted #171717, which some compositors (Chrome on Linux) render in a
    // different colour or as black while the canvas layer fades in.
    <Canvas
      ref={ref}
      camera={camera}
      gl={{ alpha: true, premultipliedAlpha: true }}
      onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
    >
      <ResizeBeforePaint />
      <Suspense fallback={null}>
        <CanvasContent onReady={onReady} scale={scale} />
      </Suspense>
    </Canvas>
  )
}

export default function SaturnScene({ onReady, scale }: SaturnSceneProps) {
  return <OuterCanvas onReady={onReady} scale={scale} />
}
