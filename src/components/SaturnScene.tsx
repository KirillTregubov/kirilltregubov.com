import { animated, useReducedMotion, useSpring } from '@react-spring/three'
import { Preload, useGLTF } from '@react-three/drei'
import { Canvas, useFrame, useStore, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'

const DRAG_RADIANS_PER_PIXEL = 0.01
const MAX_DRAG_SPEED = 6
const MAX_MOMENTUM_SPEED = 2.5
/** In percent of the canvas height. */
const HIT_PADDING = 10

interface SaturnSceneProps {
  onReady: () => void
  scale?: number
  title?: string
}

interface SceneProps extends Omit<SaturnSceneProps, 'title'> {
  hitArea: HTMLElement | null
}

/**
 * The outermost of `points` in evenly spaced directions, in order. `padding`
 * moves them outwards, which also rounds the corners.
 */
function outline(points: THREE.Vector2[], padding = 0, directions = 48) {
  return Array.from({ length: directions }, (_, i) => {
    const angle = (i / directions) * Math.PI * 2
    const direction = new THREE.Vector2(Math.cos(angle), Math.sin(angle))
    let best = points[0]
    let furthest = -Infinity
    for (const point of points) {
      const distance = point.dot(direction)
      if (distance > furthest) {
        best = point
        furthest = distance
      }
    }
    return best.clone().addScaledVector(direction, padding)
  })
}

/**
 * A `clip-path` around everything the model covers as it spins, worked out
 * from its geometry. The camera's field of view is vertical, so in units of
 * the container's height it holds at any size.
 */
function hitAreaPath(
  model: THREE.Object3D,
  scale: number,
  camera: THREE.Camera,
) {
  model.updateWorldMatrix(true, true)
  const toModel = model.matrixWorld.clone().invert()
  const point = new THREE.Vector3()
  // Spinning around Y, a vertex is just a distance from the axis and a height.
  const profile: THREE.Vector2[] = []
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    const matrix = toModel.clone().multiply(object.matrixWorld)
    const { position } = object.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(matrix)
      point.multiplyScalar(scale)
      profile.push(new THREE.Vector2(Math.hypot(point.x, point.z), point.y))
    }
  })
  if (profile.length === 0) return ''

  camera.updateMatrixWorld()
  const { aspect } = camera as THREE.PerspectiveCamera
  const projected = outline(profile).flatMap(({ x: radius, y }) =>
    Array.from({ length: 48 }, (_, i) => {
      const angle = (i / 48) * Math.PI * 2
      point.set(radius * Math.cos(angle), y, radius * Math.sin(angle))
      point.project(camera)
      return new THREE.Vector2(point.x * aspect * 50, point.y * -50)
    }),
  )
  const corners = outline(projected, HIT_PADDING).map(
    ({ x, y }) =>
      `calc(50% + ${x.toFixed(2)}cqh) calc(50% + ${y.toFixed(2)}cqh)`,
  )
  return `polygon(${corners.join(', ')})`
}

function Scene({ onReady, scale: targetScale = 0.1, hitArea }: SceneProps) {
  // source: https://science.nasa.gov/resource/saturn-3d-model/
  const { scene: cachedScene } = useGLTF('/assets/Saturn.glb')
  // useGLTF caches its scene. Each canvas needs its own Object3D graph because
  // a Three.js object can only belong to one parent at a time.
  const scene = useMemo(() => cachedScene.clone(true), [cachedScene])
  const sceneRef = useRef<THREE.Object3D>(null)
  const spinVelocityRef = useRef(0)
  const draggingRef = useRef(false)
  const camera = useThree((state) => state.camera)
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
    if (hitArea)
      hitArea.style.clipPath = hitAreaPath(scene, targetScale, camera)
  }, [camera, hitArea, scene, targetScale])

  useEffect(() => {
    if (!hitArea) return

    let activePointerId: number | null = null
    let lastPointerX = 0
    let lastPointerTime = 0

    const finishDrag = (event: PointerEvent) => {
      if (event.pointerId !== activePointerId) return

      if (hitArea.hasPointerCapture(event.pointerId)) {
        hitArea.releasePointerCapture(event.pointerId)
      }
      activePointerId = null
      draggingRef.current = false
      hitArea.style.cursor = 'grab'
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return

      activePointerId = event.pointerId
      lastPointerX = event.clientX
      lastPointerTime = event.timeStamp
      spinVelocityRef.current = 0
      draggingRef.current = true
      hitArea.setPointerCapture(event.pointerId)
      hitArea.style.cursor = 'grabbing'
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

    hitArea.style.cursor = 'grab'
    hitArea.addEventListener('pointerdown', handlePointerDown)
    hitArea.addEventListener('pointermove', handlePointerMove)
    hitArea.addEventListener('pointerup', finishDrag)
    hitArea.addEventListener('pointercancel', finishDrag)

    return () => {
      hitArea.style.cursor = ''
      hitArea.removeEventListener('pointerdown', handlePointerDown)
      hitArea.removeEventListener('pointermove', handlePointerMove)
      hitArea.removeEventListener('pointerup', finishDrag)
      hitArea.removeEventListener('pointercancel', finishDrag)
    }
  }, [hitArea, reducedMotion])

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

function CanvasContent(props: SceneProps) {
  const lightRef = useRef<THREE.PointLight>(null)

  return (
    <>
      <Scene {...props} />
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

function OuterCanvas({ onReady, scale, title }: SaturnSceneProps) {
  const [hitArea, setHitArea] = useState<HTMLElement | null>(null)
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
    const handler = () => {
      if (!ref.current) return
      ref.current.style.opacity = '0'
    }

    window.addEventListener('beforeunload', handler)
    return () => {
      window.removeEventListener('beforeunload', handler)
    }
  }, [])

  return (
    // Transparent canvas: the page background shows through instead of a
    // painted #171717, which some compositors (Chrome on Linux) render in a
    // different colour or as black while the canvas layer fades in.
    <div className="@container-size relative h-full w-full">
      <Canvas
        ref={ref}
        style={{ pointerEvents: 'none' }}
        camera={camera}
        gl={{ alpha: true, premultipliedAlpha: true }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
      >
        <ResizeBeforePaint />
        <Suspense fallback={null}>
          <CanvasContent onReady={onReady} scale={scale} hitArea={hitArea} />
        </Suspense>
      </Canvas>
      {/* Only Saturn itself reacts to the pointer, not the space around it. */}
      <div
        ref={setHitArea}
        title={title}
        className="absolute inset-0 touch-none"
      ></div>
    </div>
  )
}

export default function SaturnScene(props: SaturnSceneProps) {
  return <OuterCanvas {...props} />
}
