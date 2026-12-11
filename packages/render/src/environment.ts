import {
  BackSide,
  BoxGeometry,
  Color,
  CubeCamera,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  Scene,
  SphereGeometry,
  WebGLCubeRenderTarget,
} from 'three';
import type { Object3D, PMREMGenerator, WebGLRenderTarget, WebGLRenderer } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { fromCubemapSteps, fromSceneSteps } from './pmrem-steps.ts';

/**
 * The environment of the reflections, as the hall of `scene.png` (design 4.5). With no
 * environment, metal looked dim.
 */
export const ENVIRONMENT = {
  /** In sRGB. */
  room: '#0b0807',
  /** In linear values. */
  lamp: [6, 3.4, 1.6],
  lamps: 10,
  /** In linear values. */
  top: [3, 2, 1.2],
  intensity: 0.6,
} as const;

/** The colors and lamps of the fallback reflection environment (design 4.5). */
export interface EnvironmentPalette {
  /** In sRGB. */
  readonly room: string;
  /** In linear values. */
  readonly lamp: readonly [number, number, number];
  readonly lamps: number;
  /** In linear values. */
  readonly top: readonly [number, number, number];
  readonly intensity: number;
}

/**
 * Builds the scene of the environment around the origin. It holds no light, so the boxes show only
 * their colors.
 */
export function buildEnvironmentScene(palette: EnvironmentPalette = ENVIRONMENT): Scene {
  const scene = new Scene();
  scene.add(
    new Mesh(
      new SphereGeometry(20, 16, 8),
      new MeshBasicMaterial({ color: new Color(palette.room), side: BackSide }),
    ),
  );
  const lamp = new MeshBasicMaterial({ color: new Color().setRGB(...palette.lamp) });
  const lampBox = new BoxGeometry(1.2, 0.6, 1.2);
  for (let i = 0; i < palette.lamps; i++) {
    const angle = ((i + 0.5) / palette.lamps) * Math.PI * 2;
    const box = new Mesh(lampBox, lamp);
    // Two rows of lamps, as the two balcony tiers or building stories.
    box.position.set(15 * Math.sin(angle), i % 2 === 0 ? 2 : 5, 15 * Math.cos(angle));
    scene.add(box);
  }
  const top = new Mesh(
    new BoxGeometry(6, 0.5, 6),
    new MeshBasicMaterial({ color: new Color().setRGB(...palette.top) }),
  );
  top.position.set(0, 16, 0);
  scene.add(top);
  return scene;
}

/** In pixels. */
const ENVIRONMENT_SIZE = 256;

/** In radians: the `sigma` of `fromScene()`. */
export const ENVIRONMENT_BLUR = 0.04;

/**
 * Creates the PMREM environment texture in steps (design 4.5, 7.2). `compileTarget` is needed
 * because a program of a render target differs from a program of the canvas. The caller frees the
 * returned target.
 */
export function* createEnvironmentSteps(
  renderer: WebGLRenderer,
  generator: PMREMGenerator,
  compileTarget: WebGLRenderTarget,
  palette: EnvironmentPalette = ENVIRONMENT,
): Steps<WebGLRenderTarget> {
  const scene = buildEnvironmentScene(palette);
  const target = yield* fromSceneSteps(renderer, generator, compileTarget, {
    scene,
    size: ENVIRONMENT_SIZE,
    sigma: ENVIRONMENT_BLUR,
  });
  scene.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      if (object.material instanceof MeshBasicMaterial) {
        object.material.dispose();
      }
    }
  });
  return target;
}

/**
 * The values of the captured environment (design 4.5): each layout renders its hall and lit stage
 * into a cube so the materials reflect the real lamps and the warm floor.
 */
export const CAPTURE = {
  /** In pixels. */
  size: 256,
  /** In meters above the stage top: about a seated head. */
  height: 1.2,
  /** 1 is the physical light. */
  intensity: 1,
} as const;

export interface CaptureOptions {
  readonly position: Vec3;
  readonly hidden: readonly Object3D[];
}

/**
 * Captures the environment of a layout into a half-float cube and makes a PMREM in steps (design
 * 4.5, 7.2). The renderer gives no tone mapping to a render target, so the cube holds linear
 * light. Call after {@link createEnvironmentSteps}. The caller frees the returned target.
 */
export function* captureEnvironmentSteps(
  renderer: WebGLRenderer,
  generator: PMREMGenerator,
  scene: Scene,
  options: CaptureOptions,
): Steps<WebGLRenderTarget> {
  const cube = new WebGLCubeRenderTarget(CAPTURE.size, { type: HalfFloatType });
  // A stopped capture also frees its cube (`runSliced()`).
  try {
    const camera = new CubeCamera(0.05, 500, cube);
    camera.position.set(...options.position);
    camera.updateMatrixWorld();

    const shown = options.hidden.map((object) => object.visible);
    for (const object of options.hidden) {
      object.visible = false;
    }
    const saved = renderer.getRenderTarget();
    camera.update(renderer, scene);
    renderer.setRenderTarget(saved);
    for (const [i, object] of options.hidden.entries()) {
      object.visible = shown[i] ?? true;
    }
    yield;

    return yield* fromCubemapSteps(renderer, generator, cube.texture, CAPTURE.size);
  } finally {
    cube.dispose();
  }
}
