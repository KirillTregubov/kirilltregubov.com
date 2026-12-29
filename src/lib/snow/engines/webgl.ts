import { type AnyCanvas, mountCanvas, type Renderer } from '../engine'
import { FLAKE_FLOATS, SHAPES, type SnowModel } from '../model'
import { COLUMNS, createSprites, type Sprites } from '../sprites'

/**
 * The flakes are uploaded once. After that the vertex shader works out every
 * position from the clock, so a frame costs a few uniforms and one draw call.
 * The motion here must match `canvas2d.ts` and `webgpu.ts`.
 */
const vertexShader = (simulated: boolean) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 a; // x, y, fall, drift
layout(location = 1) in vec4 b; // sway amplitude, frequency, phase, spin
layout(location = 2) in vec4 c; // angle, size, opacity, shape
layout(location = 3) in vec4 moved; // x, y, angle, when simulated on the CPU
uniform vec4 clock; // fall, drift, sway, spin
uniform vec3 world; // width, height, margin
uniform vec3 view; // width, height, dpr
uniform vec4 look; // size, sway, opacity, cell
uniform vec2 sizes; // smallest sprite, step between sprites
uniform vec2 tile;
out vec2 uv;
out float alpha;
const float TURN = 6.283185307179586;

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
${
  simulated
    ? `
  vec2 position = moved.xy;
  float angle = TURN * fract(moved.z);`
    : `
  vec2 position = mod(a.xy + vec2(a.w * clock.y, a.z * clock.x), world.xy) - world.z;
  // Only the fraction of a turn matters. Dropping the rest keeps precision.
  float phase = TURN * fract(b.y * clock.z + b.z);
  position.x += b.x * look.y * (sin(phase) + 0.35 * sin(phase * 2.0 + 1.7));
  float angle = TURN * fract(b.w * clock.w + c.x);`
}

  // Still above the sky. See writeFlake in model.ts.
  bool waiting = a.y + a.z * clock.x < tile.y;

  float size = c.y * look.x * view.z;
  float column = clamp(floor((size - sizes.x) / sizes.y + 0.5), 0.0, ${COLUMNS - 1}.0);
  // Sprites are drawn at twice their size, inside a slightly larger cell.
  float quad = look.w * size / (sizes.x + sizes.y * column) / 2.0;
  float s = sin(angle), k = cos(angle);
  vec2 pixel = (position + tile) * view.z + mat2(k, s, -s, k) * corner * quad;
  gl_Position = vec4(pixel / (view.xy * view.z) * vec2(2, -2) + vec2(-1, 1), 0, 1);

  uv = (vec2(column, c.w) + corner + 0.5) / vec2(${COLUMNS}, ${SHAPES});
  alpha = waiting ? 0.0 : min(c.z * look.z, 1.0);
}`

const fragmentShader = `#version 300 es
precision mediump float;
uniform sampler2D atlas;
in vec2 uv;
in float alpha;
out vec4 color;
void main() {
  color = texture(atlas, uv) * alpha; // premultiplied
}`

export function compile(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl
      .getAttachedShaders(program)
      ?.map((s) => gl.getShaderInfoLog(s))
    throw new Error(`Snow shader failed: ${logs?.join('\n')}`)
  }
  return program
}

export function getContext(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  }) as WebGL2RenderingContext | null
  if (!gl) throw new Error('WebGL2 is not available')
  return gl
}

/** Premultiplied, smoothed and without mipmaps: sprites are already to size. */
export function uploadSprites(gl: WebGL2RenderingContext, sprites: Sprites) {
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    sprites.canvas,
  )
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) {
    gl.texParameteri(gl.TEXTURE_2D, name, value)
  }
}

/** Returns x, y, angle in turns and an unused float for each drawn flake. */
export type Simulate = (model: SnowModel) => Float32Array

export const createWebglRenderer = (
  canvas: AnyCanvas,
  simulate?: Simulate,
): Renderer => {
  const gl = getContext(canvas)
  let program: WebGLProgram
  let flakeBuffer: WebGLBuffer
  let movedBuffer: WebGLBuffer
  let uniform: (name: string) => WebGLUniformLocation | null
  let sprites: Sprites
  let spriteKey = ''
  let uploaded = 0
  let dpr = 1

  const setup = () => {
    program = compile(gl, vertexShader(!!simulate), fragmentShader)
    const locations = new Map<string, WebGLUniformLocation | null>()
    uniform = (name) => {
      if (!locations.has(name)) {
        locations.set(name, gl.getUniformLocation(program, name))
      }
      return locations.get(name)!
    }
    gl.useProgram(program)
    flakeBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, flakeBuffer)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLAKE_FLOATS * 4, i * 16)
      gl.vertexAttribDivisor(i, 1)
    }
    if (simulate) {
      movedBuffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, movedBuffer)
      gl.enableVertexAttribArray(3)
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 16, 0)
      gl.vertexAttribDivisor(3, 1)
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    spriteKey = ''
    uploaded = 0
  }
  setup()

  // Phones drop the context to reclaim memory. Rebuild when it comes back.
  const onLost = (event: Event) => event.preventDefault()
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', setup)

  return {
    resize(width, height, ratio) {
      dpr = ratio
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    },
    draw(model: SnowModel) {
      if (gl.isContextLost()) return
      const { settings, world } = model
      const key = `${settings.size}/${dpr}`
      if (key !== spriteKey) {
        sprites = createSprites(settings.size, dpr)
        uploadSprites(gl, sprites)
        spriteKey = key
      }
      if (uploaded !== model.length) {
        gl.bindBuffer(gl.ARRAY_BUFFER, flakeBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, model.flakes, gl.STATIC_DRAW)
        uploaded = model.length
      }
      if (simulate) {
        gl.bindBuffer(gl.ARRAY_BUFFER, movedBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, simulate(model), gl.STREAM_DRAW)
      }

      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      const { fall, drift, sway, spin } = model
      gl.uniform4f(uniform('clock'), fall, drift, sway, spin)
      gl.uniform3f(uniform('world'), world.width, world.height, model.margin)
      gl.uniform3f(
        uniform('view'),
        canvas.width / dpr,
        canvas.height / dpr,
        dpr,
      )
      gl.uniform4f(
        uniform('look'),
        settings.size,
        settings.sway,
        settings.opacity,
        sprites.cell,
      )
      gl.uniform2f(
        uniform('sizes'),
        sprites.sizes[0],
        sprites.sizes[1] - sprites.sizes[0],
      )
      for (const [x, y] of model.tiles) {
        gl.uniform2f(uniform('tile'), x, y)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, model.drawCount)
      }
    },
    destroy() {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', setup)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

export default mountCanvas((canvas) => createWebglRenderer(canvas))
