// oxlint-disable eslint/no-underscore-dangle -- the steps of the PMREM generator of three.js have
// names with an underscore, and this module is the one place that calls them.
import { Color, CubeCamera, PerspectiveCamera } from 'three';
import type {
  CubeTexture,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';

import type { Steps } from '@pawchestra/core/score/steps.ts';
import { compileInto, gpuDoneSteps, programsReadySteps } from './programs.ts';

declare module 'three' {
  /**
   * The private steps of `fromScene()` and `fromCubemap()` of three.js r187, which
   * {@link fromSceneSteps} and {@link fromCubemapSteps} run in separate tasks (design 7.2). The
   * types of three.js do not declare them.
   */
  interface PMREMGenerator {
    /** Set after the first {@link PMREMGenerator._blur}. */
    readonly _blurMaterial: ShaderMaterial | null;
    /** Set after the first `_applyPMREM()`. */
    readonly _ggxMaterial: ShaderMaterial | null;
    /** Set after the first `_applyPMREM()`. */
    readonly _integrationMaterial: ShaderMaterial | null;
    /** Set after `compileCubemapShader()`. */
    readonly _cubemapMaterial: ShaderMaterial | null;
    /** Must be a power of two, 256 or more. */
    _setSize(cubeSize: number): void;
    _allocateTarget(): WebGLCubeRenderTarget;
    /** The generator keeps the returned target. */
    _getSourceTarget(depthBuffer?: boolean): WebGLCubeRenderTarget;
    _compileMaterial(material: ShaderMaterial): void;
    _renderCube(target: WebGLCubeRenderTarget, lod: number, material: ShaderMaterial): void;
    _textureToCubemap(texture: CubeTexture): void;
    /** Blurs the source cube in two passes, with level 0 of `target` between them. */
    _blur(target: WebGLCubeRenderTarget, sigma: number): void;
    _applyPMREM(target: WebGLCubeRenderTarget): void;
  }
}

/**
 * Makes the blur, the GGX, and the integration materials of the generator without drawing, because
 * three.js makes them only in the first draw.
 */
function createMaterials(generator: PMREMGenerator, target: WebGLCubeRenderTarget): void {
  // An own property hides the draw of the prototype until the delete.
  Object.defineProperty(generator, '_renderCube', { value: () => {}, configurable: true });
  try {
    generator._blur(target, 0);
    generator._applyPMREM(target);
  } finally {
    Reflect.deleteProperty(generator, '_renderCube');
  }
}

interface SceneSource {
  readonly scene: Scene;
  /** In pixels. */
  readonly size: number;
  /** In radians. */
  readonly sigma: number;
}

/**
 * Renders the scene into the source cube from the origin, as `fromScene()` of three.js r187 does.
 */
function captureScene(renderer: WebGLRenderer, scene: Scene, cube: WebGLCubeRenderTarget): void {
  const { autoClear, autoClearColor, autoClearDepth, autoClearStencil } = renderer;
  const background = scene.background;
  renderer.autoClear = true;
  renderer.autoClearColor = true;
  renderer.autoClearDepth = true;
  renderer.autoClearStencil = true;
  scene.background ??= renderer.getClearColor(new Color());
  new CubeCamera(0.1, 100, cube).update(renderer, scene);
  renderer.autoClear = autoClear;
  renderer.autoClearColor = autoClearColor;
  renderer.autoClearDepth = autoClearDepth;
  renderer.autoClearStencil = autoClearStencil;
  scene.background = background;
}

/**
 * Makes the PMREM of a scene in steps, as `fromScene()` of three.js r187 does (design 7.2). Each
 * step sets the render target back at its end, because the frames of the page render between the
 * steps. The caller frees the returned target.
 */
export function* fromSceneSteps(
  renderer: WebGLRenderer,
  generator: PMREMGenerator,
  compileTarget: WebGLRenderTarget,
  source: SceneSource,
): Steps<WebGLRenderTarget> {
  generator._setSize(source.size);
  const target = generator._allocateTarget();
  const cube = generator._getSourceTarget(true);
  createMaterials(generator, target);
  compileInto(renderer, compileTarget, () => {
    renderer.compile(source.scene, new PerspectiveCamera());
    // The call makes the cube material of the captures (design 4.5).
    generator.compileCubemapShader();
    const materials = [
      generator._blurMaterial,
      generator._ggxMaterial,
      generator._integrationMaterial,
    ];
    for (const material of materials) {
      if (material) {
        generator._compileMaterial(material);
      }
    }
  });
  let done = false;
  try {
    yield* programsReadySteps(renderer);
    const saved = renderer.getRenderTarget();
    // The blur makes the mipmaps of the source cube, so the capture makes none.
    cube.texture.mipmapsAutoUpdate = source.sigma <= 0;
    captureScene(renderer, source.scene, cube);
    cube.texture.mipmapsAutoUpdate = true;
    renderer.setRenderTarget(saved);
    yield;
    if (source.sigma > 0) {
      generator._blur(target, source.sigma);
      renderer.setRenderTarget(saved);
      yield;
    }
    generator._applyPMREM(target);
    renderer.setRenderTarget(saved);
    yield* gpuDoneSteps(renderer);
    done = true;
    return target;
  } finally {
    // A stopped run also frees the target (`runSliced()`).
    if (!done) {
      target.dispose();
    }
  }
}

/**
 * Makes the PMREM of a cube texture in steps, as `fromCubemap()` of three.js r187 does (design
 * 7.2). Call after {@link fromSceneSteps}; `size` is in pixels. The caller frees the returned
 * target.
 */
export function* fromCubemapSteps(
  renderer: WebGLRenderer,
  generator: PMREMGenerator,
  texture: CubeTexture,
  size: number,
): Steps<WebGLRenderTarget> {
  const saved = renderer.getRenderTarget();
  generator._setSize(size);
  const target = generator._allocateTarget();
  let done = false;
  try {
    generator._textureToCubemap(texture);
    renderer.setRenderTarget(saved);
    yield;
    generator._applyPMREM(target);
    renderer.setRenderTarget(saved);
    yield* gpuDoneSteps(renderer);
    done = true;
    return target;
  } finally {
    // A stopped run also frees the target (`runSliced()`).
    if (!done) {
      target.dispose();
    }
  }
}
