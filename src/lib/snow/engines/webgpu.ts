import { type CreateRenderer, mountCanvas } from '../engine'
import { FLAKE_FLOATS, SHAPES, type SnowModel } from '../model'
import { COLUMNS, createSprites, type Sprites } from '../sprites'

// TypeScript's DOM types leave out these globals.
declare const GPUBufferUsage: Record<'VERTEX' | 'UNIFORM' | 'COPY_DST', number>
declare const GPUTextureUsage: Record<
  'TEXTURE_BINDING' | 'COPY_DST' | 'RENDER_ATTACHMENT',
  number
>

/** The same shader as `webgl.ts`, in WGSL. */
const shader = `
struct Frame {
  clock: vec4f, // fall, drift, sway, spin
  world: vec4f, // width, height, margin
  view: vec4f, // width, height, dpr
  look: vec4f, // size, sway, opacity, cell
  sizes: vec4f, // smallest sprite, step between sprites, repeats per row
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var atlas: texture_2d<f32>;
@group(0) @binding(2) var smooth_sampler: sampler;

struct Varyings {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) alpha: f32,
}
const TURN = 6.283185307179586;

@vertex fn vertex(
  @builtin(vertex_index) vertex_index: u32,
  @location(0) a: vec4f, // x, y, fall, drift
  @location(1) b: vec4f, // sway amplitude, frequency, phase, spin
  @location(2) c: vec4f, // angle, size, opacity, shape
) -> Varyings {
  // Six vertices per repeat of the world.
  let repeat = vertex_index / 6u;
  var corners = array<vec2f, 6>(
    vec2f(-0.5, -0.5), vec2f(0.5, -0.5), vec2f(-0.5, 0.5),
    vec2f(-0.5, 0.5), vec2f(0.5, -0.5), vec2f(0.5, 0.5),
  );
  let corner = corners[vertex_index % 6u];
  let columns = u32(frame.sizes.z);
  let tile = vec2f(f32(repeat % columns), f32(repeat / columns)) * frame.world.xy;

  // Unlike GLSL's mod, % is negative for flakes that are still waiting.
  // Those are hidden below.
  var position = (a.xy + vec2f(a.w * frame.clock.y, a.z * frame.clock.x)) % frame.world.xy - frame.world.z;
  let phase = TURN * fract(b.y * frame.clock.z + b.z);
  position.x += b.x * frame.look.y * (sin(phase) + 0.35 * sin(phase * 2.0 + 1.7));
  let angle = TURN * fract(b.w * frame.clock.w + c.x);

  let size = c.y * frame.look.x * frame.view.z;
  let column = clamp(floor((size - frame.sizes.x) / frame.sizes.y + 0.5), 0.0, ${COLUMNS - 1}.0);
  let quad = frame.look.w * size / (frame.sizes.x + frame.sizes.y * column) / 2.0;
  let s = sin(angle);
  let k = cos(angle);
  let pixel = (position + tile) * frame.view.z + mat2x2f(k, s, -s, k) * corner * quad;

  var out: Varyings;
  out.position = vec4f(pixel / (frame.view.xy * frame.view.z) * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
  out.uv = (vec2f(column, c.w) + corner + 0.5) / vec2f(${COLUMNS}.0, ${SHAPES}.0);
  // Still above the sky. See writeFlake in model.ts.
  let waiting = a.y + a.z * frame.clock.x < tile.y;
  out.alpha = select(min(c.z * frame.look.z, 1.0), 0.0, waiting);
  return out;
}

@fragment fn fragment(in: Varyings) -> @location(0) vec4f {
  return textureSample(atlas, smooth_sampler, in.uv) * in.alpha; // premultiplied
}`

const createWebgpuRenderer: CreateRenderer = async (canvas) => {
  if (!navigator.gpu) {
    throw new Error(
      window.isSecureContext
        ? 'This browser has no WebGPU'
        : 'WebGPU needs https or localhost',
    )
  }
  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: 'low-power',
  })
  if (!adapter) throw new Error('No WebGPU adapter')
  const device = await adapter.requestDevice()
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null
  if (!context) throw new Error('No WebGPU context')
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: 'premultiplied' })

  const module = device.createShaderModule({ code: shader })
  const blend: GPUBlendComponent = {
    srcFactor: 'one',
    dstFactor: 'one-minus-src-alpha',
  }
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: {
      module,
      buffers: [
        {
          arrayStride: FLAKE_FLOATS * 4,
          stepMode: 'instance',
          attributes: [0, 1, 2].map((i) => ({
            shaderLocation: i,
            offset: i * 16,
            format: 'float32x4' as const,
          })),
        },
      ],
    },
    fragment: {
      module,
      targets: [{ format, blend: { color: blend, alpha: blend } }],
    },
  })
  const uniforms = new Float32Array(20)
  const uniformBuffer = device.createBuffer({
    size: uniforms.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const sampler = device.createSampler({
    minFilter: 'linear',
    magFilter: 'linear',
  })
  let texture: GPUTexture | undefined
  let bindGroup: GPUBindGroup
  let flakes: GPUBuffer | undefined
  let uploaded = 0
  let sprites: Sprites
  let spriteKey = ''
  let dpr = 1
  let lost = false
  void device.lost.then(() => {
    lost = true
  })

  return {
    resize(width, height, ratio) {
      dpr = ratio
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    },
    draw(model: SnowModel) {
      if (lost) return
      const { settings, world, tiles } = model
      const key = `${settings.size}/${dpr}`
      if (key !== spriteKey) {
        spriteKey = key
        sprites = createSprites(settings.size, dpr)
        const size = [sprites.canvas.width, sprites.canvas.height]
        texture?.destroy()
        texture = device.createTexture({
          size,
          format: 'rgba8unorm',
          usage:
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_DST |
            GPUTextureUsage.RENDER_ATTACHMENT,
        })
        device.queue.copyExternalImageToTexture(
          { source: sprites.canvas },
          { texture, premultipliedAlpha: true },
          size,
        )
        bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniformBuffer } },
            { binding: 1, resource: texture.createView() },
            { binding: 2, resource: sampler },
          ],
        })
      }
      if (uploaded !== model.length) {
        flakes?.destroy()
        flakes = device.createBuffer({
          size: model.flakes.byteLength,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        })
        device.queue.writeBuffer(
          flakes,
          0,
          model.flakes as Float32Array<ArrayBuffer>,
        )
        uploaded = model.length
      }
      const columns = tiles.filter(([, y]) => y === 0).length
      uniforms.set([model.fall, model.drift, model.sway, model.spin])
      uniforms.set([world.width, world.height, model.margin], 4)
      uniforms.set([canvas.width / dpr, canvas.height / dpr, dpr], 8)
      uniforms.set(
        [settings.size, settings.sway, settings.opacity, sprites.cell],
        12,
      )
      uniforms.set(
        [sprites.sizes[0], sprites.sizes[1] - sprites.sizes[0], columns],
        16,
      )
      device.queue.writeBuffer(uniformBuffer, 0, uniforms)

      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      pass.setVertexBuffer(0, flakes!)
      pass.draw(6 * tiles.length, model.drawCount)
      pass.end()
      device.queue.submit([encoder.finish()])
    },
    destroy() {
      device.destroy()
    },
  }
}

export default mountCanvas(createWebgpuRenderer)
