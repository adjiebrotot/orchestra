import {
  AlwaysDepth,
  BufferGeometry,
  DepthTexture,
  Float32BufferAttribute,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  NoBlending,
  OrthographicCamera,
  RGBAFormat,
  RGBFormat,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedInt101111Type,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import type { Object3D, PerspectiveCamera, Scene, Texture, WebGLRenderer } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';

import type { DepthDraw } from './beam.ts';
import { LENS } from '@pawchestra/core/lens/focus.ts';
import { cropTarget } from './letterbox.ts';
import type { UvRect } from './letterbox.ts';
import { gradeLut } from './grade.ts';
import { compileInto, programsReadySteps, setUniform } from './programs.ts';
import type { UniformValue } from './programs.ts';
import type { Focus } from '@pawchestra/core/lens/focus.ts';
import {
  BLOOM_DOWN_FRAGMENT,
  BLOOM_UP_FRAGMENT,
  BLUR_GATHER_FRAGMENT,
  BLUR_PREPARE_FRAGMENT,
  DEPTH_COPY_FRAGMENT,
  FINAL_FRAGMENT,
  FULL_SCREEN_VERTEX,
  RAW_FRAGMENT,
} from './post-shaders.ts';
import { TIER_SETTINGS } from './quality.ts';
import type { QualityTier } from './quality.ts';
import {
  SURFACE_BLUR_FRAGMENT,
  SURFACE_FRAGMENT,
  SURFACE_ROWS_FRAGMENT,
  setSurfaceCamera,
  surfaceUniforms,
} from './surface.ts';

/** The point at the origin: a box of the room haze that has no size is no box. */
const ZERO_POINT: Vec3 = [0, 0, 0];

/** The values of the post effects (design 4.5). */
export const POST_LOOK = {
  /** In linear values. */
  bloomThreshold: 1.8,
  bloomKnee: 0.5,
  bloomStrength: 0.14,
  /**
   * The part of all the light that the bloom keeps below its threshold, for a wide soft glow as
   * around the lit fur in `orchestra-latest.png`.
   */
  diffusion: 0.015,
  /** The factor of the bloom for each channel, for the warm halation of film around a light. */
  halation: [1.15, 0.95, 0.8],
  vignette: 0.45,
  /** In display values. */
  grain: 0.035,
} as const;

/** The lateral color of the lens (design 4.5). */
export const LENS_FRINGE = {
  /**
   * The shift of the red and of the blue at a corner of the frame, as a part of the distance from
   * the middle: about 3 px at a corner of a frame of 1440 × 617 CSS pixels.
   */
  shift: 0.004,
} as const;

/**
 * The oval vignette of the letterbox in Cinematic mode (design 2.5, 4.5). The round vignette of
 * `POST_LOOK` darkened the middle of the top edge by only about 12%.
 */
export const FRAME_VIGNETTE = {
  /**
   * The part of the light that the vignette takes from the corners of the frame. A close shot
   * multiplies it by the ratio of `SHOT_LOOK.vignette` to `POST_LOOK.vignette`.
   */
  strength: 0.55,
  /**
   * The start and the end of the fall from the middle of the frame: 1 at the middle of each edge,
   * and the square root of 2 at the corners.
   */
  fall: [0.3, Math.SQRT2],
} as const;

/** The room haze of the final pass behind the subject, as in `orchestra-latest.png` (design 4.5). */
export const ROOM_HAZE = {
  /** For each stage side of distance. */
  density: 0.17,
  /**
   * In linear values, before the phase. The glow of the hall above the stage in
   * `orchestra-latest.png` has a luma p90 of 49, and `[0.03, 0.0175, 0.00875]` gave 22.
   */
  color: [0.045, 0.02625, 0.013125],
  /** The g of the Henyey-Greenstein phase, scattering forward toward the rim light. */
  forward: 0.6,
} as const;

export interface HazeFrame {
  /** The full-size depth with no hall and no light effects (`BeamDepth`). */
  readonly depth: Texture;
  /** The distance from the camera at which the haze starts, in meters. */
  readonly start: number;
  /** In meters. */
  readonly stageSide: number;
  /** The position of the light that the haze scatters: the rim light on the stage axis. */
  readonly light: Vec3;
  /** In meters. */
  readonly floorY: number;
  /** In linear values, or {@link ROOM_HAZE}.color by default. */
  readonly color?: readonly [number, number, number];
  /** For each stage side, or {@link ROOM_HAZE}.density by default. */
  readonly density?: number;
  /** The default is {@link ROOM_HAZE}.forward. */
  readonly forward?: number;
  /** From 0 to 1, clearing on upward sky rays. The default is 0. */
  readonly skyFade?: number;
  /**
   * The low and high corners of the room box in meters, replacing the far plane for pixels with no
   * depth.
   */
  readonly shell?: readonly [Vec3, Vec3];
  /**
   * In meters: no haze below the first height, full density above the second, or `null` for an
   * even density.
   */
  readonly height: readonly [number, number] | null;
  /** The longest path of the haze, in stage sides, or `null` for no limit. */
  readonly reach: number | null;
}

/** The part of the canvas that shows the scene in one frame (design 2.5, 4.5). */
export interface PostView {
  /** The letterbox part, or `null` for the full canvas. */
  readonly rect: UvRect | null;
  /** The height of the image of the camera divided by the height of the canvas. */
  readonly imageHeight: number;
  /** The share of the letterbox, from 0 (Free mode) to 1 (Cinematic mode). */
  readonly cinema: number;
}

/** The depth pass of the beam of one frame (`BeamDepth`, design 4.5). */
export interface SceneDepth {
  readonly texture: Texture;
  /** Objects already in `texture`, hidden when the depth of field adds the hall. */
  readonly parts: readonly Object3D[];
}

interface PostFrame {
  readonly haze: HazeFrame | null;
  readonly depth: SceneDepth | null;
  readonly vignette: number;
  readonly view: PostView;
  /** In linear values, or {@link POST_LOOK}.bloomThreshold by default. */
  readonly bloomThreshold?: number;
  /** The default is {@link POST_LOOK}.bloomStrength. */
  readonly bloomStrength?: number;
  /** The default is {@link POST_LOOK}.diffusion. */
  readonly bloomDiffusion?: number;
  /** Added to the dark parts after the grade, for each channel, or none by default. */
  readonly shadowTint?: readonly [number, number, number];
  /** Added after the grade to lower the dark parts, or 0 by default. */
  readonly toe?: number;
  /** The soft floor of each display channel after the grade, or none by default. */
  readonly black?: readonly [number, number, number];
  /** The default is {@link POST_LOOK}.grain. */
  readonly grain?: number;
  /** The factor on `FLOOR_GLOSS`, or 1 by default. */
  readonly floorGloss?: number;
  /** The factor on `CONTACT_SHADE`, or 1 by default. */
  readonly contactShade?: number;
}

export function gradeUniforms() {
  return { uGradeLut: { value: gradeLut() } };
}

/** The number of samples of the multisample target of the scene (design 2.6). */
const MSAA_SAMPLES = 4;

/** Changes each second, as film at 24 frames each second. */
export const GRAIN_RATE = 24;

/**
 * Gives the seed of the film grain from 0 to 1024 at `timeSec` in seconds, changing
 * {@link GRAIN_RATE} times each second (design 4.5).
 */
export function grainSeed(timeSec: number): number {
  return (Math.floor(timeSec * GRAIN_RATE) * 17.31) % 1024;
}

/** In sRGB. */
export const CLEAR_COLOR = '#0b0807';

/**
 * The color format of the targets of the scene and of the bloom (design 2.6). `packed` holds three
 * small floats in 32 bits (R11F_G11F_B10F), and needs `EXT_color_buffer_float`. `half` holds four
 * half floats in 64 bits, and needs `EXT_color_buffer_half_float`. With `none`, the scene renders
 * to the canvas with no post effects. The packed format halved the time of the scene pass on the
 * development Mac: 1.9 ms against 3.4 ms at 2880 × 1800 with MSAA.
 */
export type TargetFormat = 'packed' | 'half' | 'none';

export function targetFormatOf(renderer: WebGLRenderer): TargetFormat {
  if (renderer.extensions.has('EXT_color_buffer_float')) {
    return 'packed';
  }
  if (renderer.extensions.has('EXT_color_buffer_half_float')) {
    return 'half';
  }
  return 'none';
}

/** Calculates the width and the height in pixels of each bloom level, halving down to at least 1 pixel. */
export function bloomSizes(width: number, height: number, levels: number): [number, number][] {
  const sizes: [number, number][] = [];
  let w = width;
  let h = height;
  for (let i = 0; i < levels; i++) {
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
    sizes.push([w, h]);
  }
  return sizes;
}

/** Creates a float render target; `packed` has no alpha channel. */
function floatTarget(
  width: number,
  height: number,
  format: TargetFormat,
  samples = 0,
): WebGLRenderTarget {
  const packed = format === 'packed';
  return new WebGLRenderTarget(width, height, {
    type: packed ? UnsignedInt101111Type : HalfFloatType,
    format: packed ? RGBFormat : RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    samples,
    depthBuffer: samples > 0,
  });
}

type PassUniforms = Record<string, { value: UniformValue }>;

function passMaterial(
  fragmentShader: string,
  uniforms: PassUniforms,
  defines: Record<string, string | number> = {},
): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader,
    uniforms,
    defines,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    // The passes into a target take no tone mapping. The final pass to the canvas takes it.
    toneMapped: false,
  });
}

function focusUniforms() {
  return {
    uDepth: { value: null },
    uNear: { value: 0.1 },
    uFar: { value: 100 },
    uFocus: { value: 10 },
    uBlurScale: { value: 0 },
    uMaxBlur: { value: LENS.maxBlur },
    uMaxNearBlur: { value: LENS.maxNearBlur },
    uPixelsPerBlur: { value: 1 },
    uBand: { value: new Vector4(0, 0, 1, 1) },
    uBandBlur: { value: new Vector3() },
  };
}

/** Sets the sample clamp uniform to the middles of the first and the last written pixels (`SOURCE_CLAMP`). */
function setClamp(material: ShaderMaterial, name: string, source: WebGLRenderTarget): void {
  const clamp = material.uniforms[name]?.value;
  if (!(clamp instanceof Vector4)) {
    return;
  }
  if (!source.scissorTest) {
    clamp.set(0, 0, 1, 1);
    return;
  }
  const { x, y, z, w } = source.scissor;
  clamp.set(
    (x + 0.5) / source.width,
    (y + 0.5) / source.height,
    (x + z - 0.5) / source.width,
    (y + w - 0.5) / source.height,
  );
}

function setTexel(material: ShaderMaterial, source: WebGLRenderTarget): void {
  const texel = material.uniforms['uTexel']?.value;
  if (texel instanceof Vector2) {
    texel.set(1 / source.width, 1 / source.height);
  }
}

interface Targets {
  readonly scene: WebGLRenderTarget;
  readonly bloomDown: readonly WebGLRenderTarget[];
  readonly bloomUp: readonly WebGLRenderTarget[];
  readonly depth: WebGLRenderTarget | null;
  readonly blurPrepare: WebGLRenderTarget | null;
  readonly blurGather: WebGLRenderTarget | null;
  readonly surface: WebGLRenderTarget | null;
  /** The floor gloss after the first half of its blur, along the rows, or `null` with no gloss. */
  readonly surfaceRows: WebGLRenderTarget | null;
  readonly surfaceBlur: WebGLRenderTarget | null;
  readonly all: readonly WebGLRenderTarget[];
}

interface DepthSources {
  readonly effects: readonly Object3D[];
  readonly depth: SceneDepth | null;
}

interface TierPasses {
  readonly blurGather: ShaderMaterial;
  readonly surface: ShaderMaterial;
  readonly surfaceBlur: ShaderMaterial;
  readonly final: ShaderMaterial;
}

/** A pass material and its target for a compile, or `null` for the canvas. */
type PassCompile = readonly [ShaderMaterial, WebGLRenderTarget | null];

interface TierChange {
  readonly tier: QualityTier;
  readonly passes: TierPasses;
  readonly steps: Steps<undefined>;
}

/**
 * The post effects of the stage (design 2.6, 4.5). The scene renders with MSAA into a target of
 * floats, then the bloom, the depth of field, and one final pass make the image of the canvas.
 *
 * ```text
 * scene ──> [scene target, MSAA] ──┬──> bloom down 1/2 ... ──> bloom up ──────────┐
 *                                  └──> blur prepare 1/2 ──> blur gather 1/2 ──┐  │
 * beam depth + hall ──> [depth 1/2] ──────────^ (only with a shallow focus)    v  v
 *           [scene target] ───────────────────────────────────────────────> final pass ──> canvas
 * ```
 */
export class PostPipeline {
  readonly #renderer: WebGLRenderer;
  readonly #format: TargetFormat;
  #tier: QualityTier;
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #quad: Mesh;
  #targets: Targets | null = null;
  readonly #bloomPrefilter: ShaderMaterial;
  readonly #bloomDown: ShaderMaterial;
  readonly #bloomUp: ShaderMaterial;
  readonly #blurPrepare: ShaderMaterial;
  readonly #depthCopy: ShaderMaterial;
  #blurGather: ShaderMaterial;
  #surface: ShaderMaterial;
  readonly #surfaceRows: ShaderMaterial;
  #surfaceBlur: ShaderMaterial;
  #final: ShaderMaterial;
  #raw: ShaderMaterial | null = null;
  #change: TierChange | null = null;
  /**
   * The resolve of the depth of the multisample target cost 2.1 ms on the development Mac, so the
   * depth of field uses a separate pass at half size.
   */
  readonly #depth: DepthDraw;
  /** Reused visibility flags for hidden objects during the depth pass. */
  readonly #depthShown: boolean[] = [];
  #width = 0;
  #height = 0;

  /** `format` must not be `'none'`. The targets follow {@link PostPipeline.setSize}. */
  constructor(renderer: WebGLRenderer, format: TargetFormat, tier: QualityTier, depth: DepthDraw) {
    this.#renderer = renderer;
    this.#format = format;
    this.#tier = tier;
    this.#depth = depth;
    const geometry = new BufferGeometry();
    // One triangle that covers the view.
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.#quad = new Mesh(geometry);
    this.#quad.frustumCulled = false;

    const down = () => ({
      uSource: { value: null },
      uTexel: { value: new Vector2() },
      uThreshold: { value: POST_LOOK.bloomThreshold },
      uKnee: { value: POST_LOOK.bloomKnee },
      uDiffusion: { value: POST_LOOK.diffusion },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
    });
    this.#bloomPrefilter = passMaterial(BLOOM_DOWN_FRAGMENT, down(), { PREFILTER: 1 });
    this.#bloomDown = passMaterial(BLOOM_DOWN_FRAGMENT, down());
    this.#bloomUp = passMaterial(BLOOM_UP_FRAGMENT, {
      uSource: { value: null },
      uBase: { value: null },
      uTexel: { value: new Vector2() },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
    });
    this.#blurPrepare = passMaterial(BLUR_PREPARE_FRAGMENT, {
      uColor: { value: null },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
      ...focusUniforms(),
    });
    this.#depthCopy = depthCopyMaterial();
    this.#surfaceRows = passMaterial(SURFACE_ROWS_FRAGMENT, {
      uSource: { value: null },
      uTexel: { value: new Vector2() },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
    });
    const passes = createTierPasses(tier);
    this.#blurGather = passes.blurGather;
    this.#surface = passes.surface;
    this.#surfaceBlur = passes.surfaceBlur;
    this.#final = passes.final;
  }

  /** Sets the size of the targets in drawing buffer pixels. */
  setSize(width: number, height: number): void {
    if (width === this.#width && height === this.#height && this.#targets) {
      return;
    }
    this.#width = width;
    this.#height = height;
    this.#disposeTargets();
    this.#targets = this.#createTargets();
  }

  /**
   * Changes the quality tier, keeping the old tier until the new pass programs compile and link
   * across frames (design 2.6).
   */
  setTier(tier: QualityTier, target: WebGLRenderTarget): void {
    if (tier === (this.#change?.tier ?? this.#tier)) {
      return;
    }
    this.#dropChange();
    if (tier === this.#tier) {
      return;
    }
    const passes = createTierPasses(tier);
    const steps = this.#compilePassSteps([
      [passes.blurGather, target],
      [passes.surface, target],
      [passes.surfaceBlur, target],
      [passes.final, null],
    ]);
    this.#change = { tier, passes, steps };
  }

  #followChange(): void {
    const change = this.#change;
    if (!change || !change.steps.next().done) {
      return;
    }
    this.#change = null;
    this.#tier = change.tier;
    this.#blurGather.dispose();
    this.#surface.dispose();
    this.#surfaceBlur.dispose();
    this.#final.dispose();
    this.#blurGather = change.passes.blurGather;
    this.#surface = change.passes.surface;
    this.#surfaceBlur = change.passes.surfaceBlur;
    this.#final = change.passes.final;
    this.#disposeTargets();
    this.#targets = this.#createTargets();
  }

  #dropChange(): void {
    const change = this.#change;
    if (!change) {
      return;
    }
    this.#change = null;
    change.steps.return(undefined);
    for (const material of Object.values(change.passes)) {
      material.dispose();
    }
  }

  /** Renders a frame with the post effects to the canvas. `timeSec` is in seconds for {@link grainSeed}. */
  render(
    scene: Scene,
    camera: PerspectiveCamera,
    focus: Focus,
    effects: readonly Object3D[],
    timeSec: number,
    frame: PostFrame,
  ): void {
    this.#followChange();
    const targets = this.#targets;
    if (!targets) {
      return;
    }
    const { view } = frame;
    this.#crop(targets, view.rect);
    const renderer = this.#renderer;
    renderer.setRenderTarget(targets.scene);
    renderer.render(scene, camera);

    const depth = frame.depth;
    const surface = depth
      ? this.#renderSurface(
          targets,
          camera,
          depth.texture,
          frame.floorGloss ?? 1,
          frame.contactShade ?? 1,
        )
      : null;
    setUniform(
      this.#bloomPrefilter.uniforms,
      'uThreshold',
      frame.bloomThreshold ?? POST_LOOK.bloomThreshold,
    );
    setUniform(
      this.#bloomPrefilter.uniforms,
      'uDiffusion',
      frame.bloomDiffusion ?? POST_LOOK.diffusion,
    );
    const bloom = this.#renderBloom(targets);
    const blur = focus.active
      ? this.#renderBlur(targets, scene, camera, focus, { effects, depth }, view.imageHeight)
      : null;

    const final = this.#final;
    setUniform(final.uniforms, 'uScene', targets.scene.texture);
    setUniform(final.uniforms, 'uBloom', bloom?.texture ?? null);
    setUniform(final.uniforms, 'uBloomStrength', frame.bloomStrength ?? POST_LOOK.bloomStrength);
    setUniform(final.uniforms, 'uBlur', blur?.texture ?? null);
    setUniform(final.uniforms, 'uBlurOn', blur ? 1 : 0);
    setUniform(final.uniforms, 'uSurface', surface?.texture ?? null);
    setUniform(final.uniforms, 'uSurfaceOn', surface ? 1 : 0);
    // The bloom and the blur have the same half size, so one clamp serves both. The surface pass
    // can have a quarter size, so it has its own clamp.
    const half = bloom ?? blur;
    if (half) {
      setClamp(final, 'uHalfClamp', half);
    }
    if (surface) {
      setClamp(final, 'uSurfaceClamp', surface);
    }
    const rect = view.rect;
    const frameRect = final.uniforms['uFrame']?.value;
    if (frameRect instanceof Vector4) {
      frameRect.set(rect?.left ?? 0, rect?.bottom ?? 0, rect?.right ?? 1, rect?.top ?? 1);
    }
    this.#setFocus(final, camera, focus, (this.#height / 2) * view.imageHeight);
    setUniform(final.uniforms, 'uAspect', this.#width / this.#height);
    this.#setHaze(final, camera, frame.haze);
    setUniform(final.uniforms, 'uVignette', frame.vignette);
    const tint = final.uniforms['uShadowTint']?.value;
    if (tint instanceof Vector3) {
      tint.set(...(frame.shadowTint ?? [0, 0, 0]));
    }
    setUniform(final.uniforms, 'uToe', frame.toe ?? 0);
    const black = final.uniforms['uBlack']?.value;
    if (black instanceof Vector3) {
      black.set(...(frame.black ?? [0, 0, 0]));
    }
    setUniform(final.uniforms, 'uCinema', view.cinema);
    setUniform(final.uniforms, 'uGrain', frame.grain ?? POST_LOOK.grain);
    setUniform(final.uniforms, 'uSeed', grainSeed(timeSec));
    setUniform(final.uniforms, 'uFringe', LENS_FRINGE.shift);
    this.#pass(final, null);
  }

  /**
   * Renders into the multisampled scene target and blits it straight to the canvas with letterbox
   * bars and no post effects, for wireframe mode (design 2.8, 4.5).
   */
  renderRaw(draw: () => void, view: PostView): void {
    this.#followChange();
    const targets = this.#targets;
    if (!targets) {
      return;
    }
    cropTarget(targets.scene, view.rect);
    this.#renderer.setRenderTarget(targets.scene);
    draw();
    const raw = this.#rawPass();
    setUniform(raw.uniforms, 'uScene', targets.scene.texture);
    const rect = view.rect;
    const frameRect = raw.uniforms['uFrame']?.value;
    if (frameRect instanceof Vector4) {
      frameRect.set(rect?.left ?? 0, rect?.bottom ?? 0, rect?.right ?? 1, rect?.top ?? 1);
    }
    this.#pass(raw, null);
  }

  #rawPass(): ShaderMaterial {
    this.#raw ??= passMaterial(RAW_FRAGMENT, {
      uScene: { value: null },
      uFrame: { value: new Vector4(0, 0, 1, 1) },
    });
    return this.#raw;
  }

  #crop(targets: Targets, rect: UvRect | null): void {
    for (const target of targets.all) {
      cropTarget(target, rect);
    }
  }

  /**
   * Compiles the pass programs in steps (design 7.2). Offscreen passes compile into `target`
   * because three.js builds different programs for a target than for the canvas.
   */
  *compileSteps(target: WebGLRenderTarget): Steps<undefined> {
    yield* this.#compileEachSteps([
      [this.#bloomPrefilter, target],
      [this.#bloomDown, target],
      [this.#bloomUp, target],
      [this.#depthCopy, target],
      [this.#blurPrepare, target],
      [this.#blurGather, target],
      [this.#surface, target],
      [this.#surfaceRows, target],
      [this.#surfaceBlur, target],
      [this.#final, null],
    ]);
    return undefined;
  }

  *#compilePassSteps(passes: readonly PassCompile[]): Steps<undefined> {
    yield* this.#compileEachSteps(passes);
    yield* programsReadySteps(this.#renderer);
    return undefined;
  }

  *#compileEachSteps(passes: readonly PassCompile[]): Steps<undefined> {
    const renderer = this.#renderer;
    for (const [material, into] of passes) {
      this.#quad.material = material;
      compileInto(renderer, into, () => {
        renderer.compile(this.#quad, this.#camera);
      });
      yield;
    }
    return undefined;
  }

  #createTargets(): Targets {
    const width = this.#width;
    const height = this.#height;
    const format = this.#format;
    const settings = TIER_SETTINGS[this.#tier];
    const sizes = bloomSizes(width, height, settings.bloomLevels);
    const blur = settings.blurSamples > 0;
    const [halfWidth, halfHeight] = bloomSizes(width, height, 1)[0] ?? [1, 1];
    let depth: WebGLRenderTarget | null = null;
    if (blur) {
      depth = new WebGLRenderTarget(halfWidth, halfHeight, { type: UnsignedByteType });
      depth.depthTexture = new DepthTexture(halfWidth, halfHeight, UnsignedIntType);
    }
    const scene = floatTarget(width, height, format, MSAA_SAMPLES);
    // No pass reads the depth of the scene target, so the resolve of its samples copies only the
    // color. The depth of field and the haze read the depth pass of the beam.
    scene.resolveDepthBuffer = false;
    const bloomDown = sizes.map(([w, h]) => floatTarget(w, h, format));
    const bloomUp = sizes.slice(0, -1).map(([w, h]) => floatTarget(w, h, format));
    // The blur of each pixel needs the alpha channel.
    const blurPrepare = blur ? floatTarget(halfWidth, halfHeight, 'half') : null;
    const blurGather = blur ? floatTarget(halfWidth, halfHeight, format) : null;
    // The contact shade is in the alpha channel. The pass has half or a quarter of the size.
    const shade = settings.contactSamples > 0 || settings.floorGloss;
    const level = settings.surfaceLevel;
    const [surfaceWidth, surfaceHeight] = bloomSizes(width, height, level)[level - 1] ?? [1, 1];
    const surface = shade ? floatTarget(surfaceWidth, surfaceHeight, 'half') : null;
    const surfaceRows = settings.floorGloss
      ? floatTarget(surfaceWidth, surfaceHeight, 'half')
      : null;
    const surfaceBlur = shade ? floatTarget(surfaceWidth, surfaceHeight, 'half') : null;
    const all = [
      scene,
      ...bloomDown,
      ...bloomUp,
      depth,
      blurPrepare,
      blurGather,
      surface,
      surfaceRows,
      surfaceBlur,
    ].filter((target) => target !== null);
    return {
      scene,
      bloomDown,
      bloomUp,
      depth,
      blurPrepare,
      blurGather,
      surface,
      surfaceRows,
      surfaceBlur,
      all,
    };
  }

  #renderSurface(
    targets: Targets,
    camera: PerspectiveCamera,
    depth: Texture,
    floorGloss: number,
    contactShade: number,
  ): WebGLRenderTarget | null {
    const { surface, surfaceRows, surfaceBlur } = targets;
    if (!surface || !surfaceBlur) {
      return null;
    }
    const pass = this.#surface;
    setUniform(pass.uniforms, 'uDepth', depth);
    setUniform(pass.uniforms, 'uScene', targets.scene.texture);
    const texel = pass.uniforms['uDepthTexel']?.value;
    if (texel instanceof Vector2) {
      texel.set(1 / this.#width, 1 / this.#height);
    }
    setClamp(pass, 'uClamp', targets.scene);
    setSurfaceCamera(pass, camera, floorGloss, contactShade);
    this.#pass(pass, surface);
    if (surfaceRows) {
      const rows = this.#surfaceRows;
      setUniform(rows.uniforms, 'uSource', surface.texture);
      setTexel(rows, surface);
      setClamp(rows, 'uClamp', surface);
      this.#pass(rows, surfaceRows);
    }
    const blur = this.#surfaceBlur;
    setUniform(blur.uniforms, 'uSource', surface.texture);
    setUniform(blur.uniforms, 'uRows', surfaceRows?.texture ?? null);
    setTexel(blur, surface);
    setClamp(blur, 'uClamp', surface);
    this.#pass(blur, surfaceBlur);
    return surfaceBlur;
  }

  #renderBloom(targets: Targets): WebGLRenderTarget | null {
    const levels = targets.bloomDown;
    let source = targets.scene;
    for (const [i, level] of levels.entries()) {
      const material = i === 0 ? this.#bloomPrefilter : this.#bloomDown;
      setUniform(material.uniforms, 'uSource', source.texture);
      setTexel(material, source);
      setClamp(material, 'uClamp', source);
      this.#pass(material, level);
      source = level;
    }
    // Each level of the upsample has its own target, so that no pass writes a target that the
    // frame already wrote. The second write of a target cost 0.4 ms for each level on the
    // development Mac.
    for (let i = levels.length - 2; i >= 0; i--) {
      const base = levels[i];
      const to = targets.bloomUp[i];
      if (base && to) {
        setUniform(this.#bloomUp.uniforms, 'uSource', source.texture);
        setUniform(this.#bloomUp.uniforms, 'uBase', base.texture);
        setTexel(this.#bloomUp, source);
        setClamp(this.#bloomUp, 'uClamp', source);
        this.#pass(this.#bloomUp, to);
        source = to;
      }
    }
    return levels.length > 0 ? source : null;
  }

  #renderBlur(
    targets: Targets,
    scene: Scene,
    camera: PerspectiveCamera,
    focus: Focus,
    sources: DepthSources,
    imageHeight: number,
  ): WebGLRenderTarget | null {
    const { depth, blurPrepare, blurGather } = targets;
    if (!depth || !blurPrepare || !blurGather) {
      return null;
    }
    this.#renderDepth(depth, scene, camera, sources);
    const pixelsPerBlur = (blurPrepare.height / 2) * imageHeight;
    const prepare = this.#blurPrepare;
    setUniform(prepare.uniforms, 'uColor', targets.scene.texture);
    setClamp(prepare, 'uClamp', targets.scene);
    this.#setFocus(prepare, camera, focus, pixelsPerBlur);
    this.#pass(prepare, blurPrepare);
    const gather = this.#blurGather;
    setUniform(gather.uniforms, 'uSource', blurPrepare.texture);
    setTexel(gather, blurPrepare);
    setClamp(gather, 'uClamp', blurPrepare);
    setUniform(gather.uniforms, 'uPixelsPerBlur', pixelsPerBlur);
    this.#pass(gather, blurGather);
    return blurGather;
  }

  /**
   * Renders the depth at half size for the depth of field. With a beam depth pass, it copies that
   * depth and draws only the hall, so each player and each prop draws its depth one time in each
   * frame.
   */
  #renderDepth(
    depth: WebGLRenderTarget,
    scene: Scene,
    camera: PerspectiveCamera,
    sources: DepthSources,
  ): void {
    const renderer = this.#renderer;
    const beam = sources.depth;
    // The shadow map of the frame is ready, so the depth pass needs no new one.
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const hidden = beam ? [...sources.effects, ...beam.parts] : sources.effects;
    if (beam) {
      const copy = this.#depthCopy;
      setUniform(copy.uniforms, 'uSceneDepth', beam.texture);
      const scale = copy.uniforms['uScale']?.value;
      if (scale instanceof Vector2) {
        scale.set(this.#width / depth.width, this.#height / depth.height);
      }
      // The copy writes the depth of each pixel of the crop, so the draw of the hall clears
      // nothing.
      this.#pass(copy, depth);
    }
    const shown = this.#depthShown;
    shown.length = 0;
    for (const object of hidden) {
      shown.push(object.visible);
      object.visible = false;
    }
    renderer.setRenderTarget(depth);
    const autoClear = renderer.autoClear;
    renderer.autoClear = !beam;
    this.#depth.renderDepth(() => {
      renderer.render(scene, camera);
    });
    renderer.autoClear = autoClear;
    for (const [k, object] of hidden.entries()) {
      object.visible = shown[k] ?? true;
    }
    renderer.shadowMap.autoUpdate = shadows;
  }

  #setHaze(material: ShaderMaterial, camera: PerspectiveCamera, haze: HazeFrame | null): void {
    setUniform(material.uniforms, 'uHazeOn', haze ? 1 : 0);
    setUniform(material.uniforms, 'uSceneDepth', haze?.depth ?? null);
    if (!haze) {
      return;
    }
    const uniforms = material.uniforms;
    const inverse = uniforms['uHazeInverse']?.value;
    if (inverse instanceof Matrix4) {
      inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    }
    const from = uniforms['uHazeCamera']?.value;
    if (from instanceof Vector3) {
      from.copy(camera.position);
    }
    const light = uniforms['uHazeLight']?.value;
    if (light instanceof Vector3) {
      light
        .set(...haze.light)
        .sub(camera.position)
        .normalize();
    }
    const color = uniforms['uHazeColor']?.value;
    if (color instanceof Vector3) {
      const [r, g, b] = haze.color ?? ROOM_HAZE.color;
      color.set(r, g, b);
    }
    const values = uniforms['uHaze']?.value;
    if (values instanceof Vector4) {
      values.set(
        haze.start,
        (haze.density ?? ROOM_HAZE.density) / haze.stageSide,
        haze.forward ?? ROOM_HAZE.forward,
        haze.floorY,
      );
    }
    setUniform(uniforms, 'uHazeSkyFade', haze.skyFade ?? 0);
    const low = uniforms['uHazeShellLow']?.value;
    const high = uniforms['uHazeShellHigh']?.value;
    if (low instanceof Vector3 && high instanceof Vector3) {
      // A box with no size means no shell.
      const [corner, opposite] = haze.shell ?? [ZERO_POINT, ZERO_POINT];
      low.set(...corner);
      high.set(...opposite);
    }
    const height = uniforms['uHazeHeight']?.value;
    if (height instanceof Vector2) {
      // A fade with no height means an even density.
      height.set(...(haze.height ?? [0, 0]));
    }
    // No limit is a path longer than any room.
    setUniform(uniforms, 'uHazeReach', (haze.reach ?? 1e4) * haze.stageSide);
  }

  #setFocus(
    material: ShaderMaterial,
    camera: PerspectiveCamera,
    focus: Focus,
    pixelsPerBlur: number,
  ): void {
    setUniform(material.uniforms, 'uDepth', this.#targets?.depth?.depthTexture ?? null);
    setUniform(material.uniforms, 'uNear', camera.near);
    setUniform(material.uniforms, 'uFar', camera.far);
    setUniform(material.uniforms, 'uFocus', focus.distance);
    setUniform(material.uniforms, 'uBlurScale', focus.scale);
    setUniform(material.uniforms, 'uMaxNearBlur', focus.nearBlur);
    setUniform(material.uniforms, 'uPixelsPerBlur', pixelsPerBlur);
    const { band } = focus;
    const range = material.uniforms['uBand']?.value;
    if (range instanceof Vector4) {
      range.set(band.near, band.far, band.nearRamp, band.farRamp);
    }
    const blur = material.uniforms['uBandBlur']?.value;
    if (blur instanceof Vector3) {
      blur.set(band.nearBlur, band.farBlur, focus.bandShare);
    }
  }

  #pass(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.#quad.material = material;
    const renderer = this.#renderer;
    renderer.setRenderTarget(target);
    // Each pass writes each pixel of its target, so it clears nothing.
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.#quad, this.#camera);
    renderer.autoClear = autoClear;
  }

  #disposeTargets(): void {
    const targets = this.#targets;
    if (!targets) {
      return;
    }
    targets.depth?.depthTexture?.dispose();
    for (const target of targets.all) {
      target.dispose();
    }
    this.#targets = null;
  }
}

function depthCopyMaterial(): ShaderMaterial {
  const material = passMaterial(DEPTH_COPY_FRAGMENT, {
    uSceneDepth: { value: null },
    uScale: { value: new Vector2(2, 2) },
  });
  // A depth test that always passes, because WebGL writes no depth with the test off.
  material.depthTest = true;
  material.depthFunc = AlwaysDepth;
  material.depthWrite = true;
  material.colorWrite = false;
  return material;
}

function createBlurGather(tier: QualityTier): ShaderMaterial {
  return passMaterial(
    BLUR_GATHER_FRAGMENT,
    {
      uSource: { value: null },
      uTexel: { value: new Vector2() },
      uPixelsPerBlur: { value: 1 },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
    },
    { SAMPLES: Math.max(1, TIER_SETTINGS[tier].blurSamples) },
  );
}

function createSurface(tier: QualityTier): ShaderMaterial {
  const settings = TIER_SETTINGS[tier];
  const defines: Record<string, number> = {};
  if (settings.contactSamples > 0) {
    defines['CONTACT_SAMPLES'] = settings.contactSamples;
  }
  if (settings.floorGloss) {
    defines['FLOOR_GLOSS'] = 1;
  }
  return passMaterial(SURFACE_FRAGMENT, surfaceUniforms(), defines);
}

function createSurfaceBlur(tier: QualityTier): ShaderMaterial {
  const defines: Record<string, number> = {};
  if (TIER_SETTINGS[tier].floorGloss) {
    defines['FLOOR_GLOSS'] = 1;
  }
  return passMaterial(
    SURFACE_BLUR_FRAGMENT,
    {
      uSource: { value: null },
      uRows: { value: null },
      uTexel: { value: new Vector2() },
      uClamp: { value: new Vector4(0, 0, 1, 1) },
    },
    defines,
  );
}

function createFinal(tier: QualityTier): ShaderMaterial {
  const settings = TIER_SETTINGS[tier];
  const defines: Record<string, number> = {};
  if (settings.bloomLevels > 0) {
    defines['BLOOM'] = 1;
  }
  if (settings.blurSamples > 0) {
    defines['DEPTH_OF_FIELD'] = 1;
  }
  if (settings.lensFringe) {
    defines['LENS_FRINGE'] = 1;
  }
  if (settings.contactSamples > 0 || settings.floorGloss) {
    defines['SURFACE'] = 1;
  }
  if (settings.floorGloss) {
    defines['FLOOR_GLOSS'] = 1;
  }
  const look = POST_LOOK;
  const material = passMaterial(
    FINAL_FRAGMENT,
    {
      uFrame: { value: new Vector4(0, 0, 1, 1) },
      uHalfClamp: { value: new Vector4(0, 0, 1, 1) },
      uScene: { value: null },
      uBloom: { value: null },
      uBlur: { value: null },
      uBlurOn: { value: 0 },
      uSurface: { value: null },
      uSurfaceOn: { value: 0 },
      uSurfaceClamp: { value: new Vector4(0, 0, 1, 1) },
      uBloomStrength: { value: look.bloomStrength },
      uHalation: { value: new Vector3(...look.halation) },
      uShadowTint: { value: new Vector3() },
      uToe: { value: 0 },
      uBlack: { value: new Vector3() },
      uSceneDepth: { value: null },
      uHazeOn: { value: 0 },
      uHazeInverse: { value: new Matrix4() },
      uHazeCamera: { value: new Vector3() },
      uHazeLight: { value: new Vector3(0, 1, 0) },
      uHazeColor: { value: new Vector3(...ROOM_HAZE.color) },
      uHaze: { value: new Vector4() },
      uHazeSkyFade: { value: 0 },
      uHazeShellLow: { value: new Vector3() },
      uHazeShellHigh: { value: new Vector3() },
      uHazeHeight: { value: new Vector2() },
      uHazeReach: { value: 1e4 },
      ...gradeUniforms(),
      uVignette: { value: look.vignette },
      uAspect: { value: 1 },
      uCinema: { value: 0 },
      // The fall does not change, so no frame sets it.
      uFrameVignette: { value: new Vector2(...FRAME_VIGNETTE.fall) },
      uGrain: { value: look.grain },
      uSeed: { value: 0 },
      uFringe: { value: LENS_FRINGE.shift },
      ...focusUniforms(),
    },
    defines,
  );
  // The final pass draws to the canvas, so it takes the tone mapping of the renderer.
  material.toneMapped = true;
  return material;
}

function createTierPasses(tier: QualityTier): TierPasses {
  return {
    blurGather: createBlurGather(tier),
    surface: createSurface(tier),
    surfaceBlur: createSurfaceBlur(tier),
    final: createFinal(tier),
  };
}
