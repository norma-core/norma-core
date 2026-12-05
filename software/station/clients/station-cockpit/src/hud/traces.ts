import {
  BufferImageSource,
  Container,
  Mesh,
  MeshGeometry,
  Shader,
  UniformGroup,
  compileHighShaderGlProgram,
  compileHighShaderGpuProgram,
  localUniformBit,
  localUniformBitGl,
  roundPixelsBit,
  roundPixelsBitGl,
} from 'pixi.js';
import type { Scene } from './scene.ts';
import { toHalf } from './half.ts';


/**
 * Lanes drawn at once: eight to a site, and room for four sites. The shader's
 * arrays are sized once, at this; the grid has a row for every lane of every
 * site, and each lane says which row is its own.
 */
const MAX_TRACES = 32;

/**
 * Every signal trace, drawn by one shader.
 *
 * The traces used to be built as geometry: for each lane, the samples were
 * turned into a polyline on the main thread, posted to the worker, and
 * tessellated into a line by PixiJS on every scene. Now the main thread puts
 * each lane's samples across the window into a fixed grid of values, posted as
 * one typed array, and the GPU does the rest: a single quad covering the HUD,
 * and for each pixel the shader finds the stretch of line that reaches it,
 * from the samples in a texture, and measures its distance to it. One draw
 * call for all lanes, and nothing built per scene but a grid of numbers.
 *
 * The soft light around a trace is the same distance, fallen off: a halo
 * costs nothing extra.
 */
const TRACE_BIT = {
  name: 'trace-bit',
  fragment: {
    header: /* wgsl */ `
            // The samples are 16-bit floats, read one by one. In 32-bit floats, WebGPU would take the texture
            // for 'unfilterable' unless its device had a feature PixiJS does not ask for, and then not bind it here.
            @group(2) @binding(0) var uSamples: texture_2d<f32>;
            struct TraceUniforms {
                uSize: vec2<f32>,
                uOrigin: vec2<f32>,
                uLanes: f32,
                uCount: f32,
            }
            struct LaneUniforms {
                laneRect: array<vec4<f32>, ${MAX_TRACES}>,
                laneStyle: array<vec4<f32>, ${MAX_TRACES}>,
                laneShape: array<vec4<f32>, ${MAX_TRACES}>,
            }
            @group(2) @binding(1) var<uniform> traceUniforms: TraceUniforms;
            @group(2) @binding(2) var<uniform> laneUniforms: LaneUniforms;

            fn distanceToSegment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
                let ab = b - a;
                let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
                return length(p - (a + ab * t));
            }
        `,
    main: /* wgsl */ `
            var pixel = vUV * traceUniforms.uSize + traceUniforms.uOrigin;
            var coverage = 0.0;
            var glow = 0.0;
            var ink = vec3<f32>(0.0);
            let laneCount = min(i32(traceUniforms.uLanes), ${MAX_TRACES});
            let count = max(i32(traceUniforms.uCount), 2);

            for (var lane = 0; lane < laneCount; lane = lane + 1) {
                let rect = laneUniforms.laneRect[lane];
                let shape = laneUniforms.laneShape[lane];
                // The lane's own row of the grid, which lanes without samples before it do not move.
                let row = i32(shape.w);
                let halfWidth = shape.x * 0.5;
                // How far from the lane a pixel can still be touched: by the line, its light, and a pixel to spare.
                let reach = halfWidth + shape.z + 2.0;
                let local = pixel - rect.xy;
                if (local.x < -reach || local.x > rect.z + reach || local.y < -reach || local.y > rect.w + reach) {
                    continue;
                }

                let stepX = rect.z / f32(count - 1);
                let centre = i32(floor(local.x / stepX + 0.5));
                let spread = i32(ceil(reach / stepX)) + 1;
                var covered = 0.0;
                var halo = 0.0;
                for (var i = centre - spread; i <= centre + spread; i = i + 1) {
                    if (i < 0 || i >= count - 1) {
                        continue;
                    }
                    let first = textureLoad(uSamples, vec2<i32>(i, row), 0).r;
                    let second = textureLoad(uSamples, vec2<i32>(i + 1, row), 0).r;
                    // A sample below zero is a gap, which is what the grid's NaN becomes on its way to the texture:
                    // nothing is drawn from one side of it to the other. Not a NaN here: in a loop, the shader
                    // compiler takes a comparison of a value with itself for false.
                    if (first < 0.0 || second < 0.0) {
                        continue;
                    }
                    let a = vec2<f32>(f32(i) * stepX, rect.w - clamp(first, -0.25, 1.25) * rect.w);
                    let b = vec2<f32>(f32(i + 1) * stepX, rect.w - clamp(second, -0.25, 1.25) * rect.w);
                    let d = distanceToSegment(local, a, b);
                    covered = max(covered, 1.0 - smoothstep(halfWidth - 0.75, halfWidth + 0.75, d));
                    if (shape.z > 0.0) {
                        halo = max(halo, shape.y * exp(-(d * d) / (2.0 * shape.z * shape.z)));
                    }
                }
                // The line stays inside its lane, give or take its own width.
                let inside = smoothstep(-halfWidth, -halfWidth + 1.0, local.y) * (1.0 - smoothstep(rect.w + halfWidth - 1.0, rect.w + halfWidth, local.y));
                covered *= inside;
                if (covered > 0.0 || halo > 0.0) {
                    ink = laneUniforms.laneStyle[lane].rgb;
                    coverage = covered;
                    glow = halo;
                }
            }

            let alpha = min(coverage + glow, 1.0);
            // Premultiplied, which is what PixiJS's normal blend takes.
            outColor = vec4<f32>(ink * alpha, alpha);
        `,
  },
};

const TRACE_BIT_GL = {
  name: 'trace-bit',
  fragment: {
    header: /* glsl */ `
            // With this, PixiJS compiles the shader as GLSL 3.00, the language of WebGL2. Without it every shader is
            // compiled as 1.00, which has no texelFetch, no loop but from a constant to a constant, and reserves 'half'.
            #version 300 es
            uniform highp sampler2D uSamples;
            uniform vec2 uSize;
            uniform vec2 uOrigin;
            uniform float uLanes;
            uniform float uCount;
            uniform vec4 laneRect[${MAX_TRACES}];
            uniform vec4 laneStyle[${MAX_TRACES}];
            uniform vec4 laneShape[${MAX_TRACES}];

            float distanceToSegment(vec2 p, vec2 a, vec2 b) {
                vec2 ab = b - a;
                float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
                return length(p - (a + ab * t));
            }
        `,
    main: /* glsl */ `
            vec2 pixel = vUV * uSize + uOrigin;
            float coverage = 0.0;
            float glow = 0.0;
            vec3 ink = vec3(0.0);
            int laneCount = min(int(uLanes), ${MAX_TRACES});
            int count = max(int(uCount), 2);

            for (int lane = 0; lane < laneCount; lane++) {
                vec4 rect = laneRect[lane];
                vec4 shape = laneShape[lane];
                int row = int(shape.w);
                float halfWidth = shape.x * 0.5;
                float reach = halfWidth + shape.z + 2.0;
                vec2 local = pixel - rect.xy;
                if (local.x < -reach || local.x > rect.z + reach || local.y < -reach || local.y > rect.w + reach) {
                    continue;
                }

                float stepX = rect.z / float(count - 1);
                int centre = int(floor(local.x / stepX + 0.5));
                int spread = int(ceil(reach / stepX)) + 1;
                float covered = 0.0;
                float halo = 0.0;
                for (int i = centre - spread; i <= centre + spread; i++) {
                    if (i < 0 || i >= count - 1) {
                        continue;
                    }
                    float first = texelFetch(uSamples, ivec2(i, row), 0).r;
                    float second = texelFetch(uSamples, ivec2(i + 1, row), 0).r;
                    if (first < 0.0 || second < 0.0) {
                        continue;
                    }
                    vec2 a = vec2(float(i) * stepX, rect.w - clamp(first, -0.25, 1.25) * rect.w);
                    vec2 b = vec2(float(i + 1) * stepX, rect.w - clamp(second, -0.25, 1.25) * rect.w);
                    float d = distanceToSegment(local, a, b);
                    covered = max(covered, 1.0 - smoothstep(halfWidth - 0.75, halfWidth + 0.75, d));
                    if (shape.z > 0.0) {
                        halo = max(halo, shape.y * exp(-(d * d) / (2.0 * shape.z * shape.z)));
                    }
                }
                float inside = smoothstep(-halfWidth, -halfWidth + 1.0, local.y) * (1.0 - smoothstep(rect.w + halfWidth - 1.0, rect.w + halfWidth, local.y));
                covered *= inside;
                if (covered > 0.0 || halo > 0.0) {
                    ink = laneStyle[lane].rgb;
                    coverage = covered;
                    glow = halo;
                }
            }

            float alpha = min(coverage + glow, 1.0);
            outColor = vec4(ink * alpha, alpha);
        `,
  },
};

/** The one draw that makes every trace. */
export class Traces {
  private readonly mesh: Mesh<MeshGeometry, Shader>;
  private readonly traceUniforms = new UniformGroup({
    /** The size of the quad, and where its corner is in the HUD: lanes are placed in the HUD's own pixels. */
    uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
    uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
    uLanes: { value: 0, type: 'f32' },
    uCount: { value: 0, type: 'f32' },
  });
  private readonly laneUniforms = new UniformGroup({
    laneRect: { value: new Float32Array(MAX_TRACES * 4), type: 'vec4<f32>', size: MAX_TRACES },
    laneStyle: { value: new Float32Array(MAX_TRACES * 4), type: 'vec4<f32>', size: MAX_TRACES },
    laneShape: { value: new Float32Array(MAX_TRACES * 4), type: 'vec4<f32>', size: MAX_TRACES },
  });
  private source: BufferImageSource | null = null;
  private shader: Shader | null = null;
  /** The grid as the texture takes it: made once per size, filled per scene, never replaced. */
  private halves = new Uint16Array(0);

  constructor() {
    // A unit square (PixiJS's own default geometry), stretched to the HUD: what the shader draws is decided
    // by the uniforms, never by geometry.
    const geometry = new MeshGeometry({});
    this.mesh = new Mesh<MeshGeometry, Shader>({ geometry });
    this.mesh.state.blendMode = 'normal';
    // Never seen without its own shader. A mesh PixiJS has drawn once without one, it takes for a batched mesh of
    // its white texture, and when it is next made visible and given a shader in one update, it builds that
    // frame's drawing without asking the mesh again (8.23: a change of structure skips the check of what
    // changed): the quad stayed a white strip over every lane, under their text, for as long as the console ran.
    this.mesh.visible = false;
  }

  /** The mesh as the renderer adds it to the stage. A shader of its own, so PixiJS draws it on its own, not batched. */
  get view(): Container {
    return this.mesh;
  }

  draw(traces: Scene['traces'], width: number, height: number): void {
    if (!traces || traces.lanes.length === 0) {
      this.mesh.visible = false;
      return;
    }
    // The quad covers the lanes, and the reach of a trace beyond them, and nothing else: every pixel of it is
    // the shader's work, and in the rest of the HUD there is no trace to find.
    let left = Number.POSITIVE_INFINITY;
    let top = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let reach = 0;
    // The rows of the grid as far as the last one a lane draws from: the rows past it are not read.
    let rowsRead = 0;
    for (const lane of traces.lanes) {
      left = Math.min(left, lane.rect.x);
      top = Math.min(top, lane.rect.y);
      right = Math.max(right, lane.rect.x + lane.rect.w);
      bottom = Math.max(bottom, lane.rect.y + lane.rect.h);
      reach = Math.max(reach, lane.width * 0.5 + lane.haloSpread + 2);
      rowsRead = Math.max(rowsRead, lane.row + 1);
    }
    left = Math.max(0, left - reach);
    top = Math.max(0, top - reach);
    right = Math.min(width, right + reach);
    bottom = Math.min(height, bottom + reach);
    this.mesh.position.set(left, top);
    this.mesh.scale.set(right - left, bottom - top);

    // A row for every lane of every site, as the grid has: a site's lanes are read from its own rows, wherever it is.
    const rows = Math.max(1, Math.ceil(traces.values.length / traces.count));
    if (!this.source || this.source.width !== traces.count || this.source.height !== rows) {
      this.source?.destroy();
      this.halves = new Uint16Array(rows * traces.count);
      // A buffer source, not a plain one: a plain source has no upload method, so its texture is made and never written.
      this.source = new BufferImageSource({
        resource: this.halves,
        format: 'r16float',
        width: traces.count,
        height: rows,
        scaleMode: 'nearest',
      });
      this.shader?.destroy();
      this.shader = new Shader({
        gpuProgram: compileHighShaderGpuProgram({ name: 'trace-shader', bits: [localUniformBit, roundPixelsBit, TRACE_BIT] }),
        glProgram: compileHighShaderGlProgram({ name: 'trace-shader', bits: [localUniformBitGl, roundPixelsBitGl, TRACE_BIT_GL] }),
        resources: { uSamples: this.source, traceUniforms: this.traceUniforms, laneUniforms: this.laneUniforms },
      });
      this.mesh.shader = this.shader;
    }
    // Shown only now that it has its shader: what fails before this leaves the lanes empty, not white.
    this.mesh.visible = true;
    // The grid comes as a new array with every scene: its values are copied into the texture's own, as far as a lane reads them.
    const read = Math.min(rowsRead, rows) * traces.count;
    toHalf(this.halves.subarray(0, read), traces.values);
    this.source.update(0, read);

    const trace = this.traceUniforms.uniforms;
    trace.uSize[0] = right - left;
    trace.uSize[1] = bottom - top;
    trace.uOrigin[0] = left;
    trace.uOrigin[1] = top;
    trace.uLanes = traces.lanes.length;
    trace.uCount = traces.count;
    this.traceUniforms.update();
    const { laneRect: rect, laneStyle: style, laneShape: shape } = this.laneUniforms.uniforms;
    for (const [index, lane] of traces.lanes.entries()) {
      const at = index * 4;
      const { x, y, w, h } = lane.rect;
      rect[at] = x;
      rect[at + 1] = y;
      rect[at + 2] = w;
      rect[at + 3] = h;
      style[at] = ((lane.color >> 16) & 255) / 255;
      style[at + 1] = ((lane.color >> 8) & 255) / 255;
      style[at + 2] = (lane.color & 255) / 255;
      style[at + 3] = 1;
      shape[at] = lane.width;
      shape[at + 1] = lane.haloAlpha;
      shape[at + 2] = lane.haloSpread;
      shape[at + 3] = lane.row;
    }
    this.laneUniforms.update();
  }

  destroy(): void {
    this.shader?.destroy();
    this.source?.destroy();
    this.mesh.destroy({ children: true });
  }
}
