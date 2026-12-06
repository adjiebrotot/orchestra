import { describe, expect, it } from 'vitest';
import {
  BackSide,
  FrontSide,
  Group,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { Object3D } from 'three';

import {
  BEAM_LOOK,
  BeamDepth,
  NOISE_SIZE,
  createBeam,
  hazeCone,
  insideHaze,
  setBeamFrame,
  setBeamTier,
  tilingNoise,
} from './beam.ts';
import type { DepthDraw, DepthRenderer } from './beam.ts';
import { LAMP_RIG, lampBeam } from '@pawchestra/core/models/beam.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { TIER_SETTINGS } from './quality.ts';

describe('tilingNoise', () => {
  const noise = tilingNoise(NOISE_SIZE);
  const at = (x: number, y: number, z: number): number =>
    noise[(x % NOISE_SIZE) + NOISE_SIZE * ((y % NOISE_SIZE) + NOISE_SIZE * (z % NOISE_SIZE))] ?? 0;

  it('fills the cube with values that use most of the range', () => {
    expect(noise).toHaveLength(NOISE_SIZE ** 3);
    expect(Math.min(...noise)).toBeLessThan(64);
    expect(Math.max(...noise)).toBeGreaterThan(192);
  });

  it('wraps at the edges, so the beam shows no seam where the texture repeats', () => {
    // The step over the edge is as small as the largest step inside the cube.
    let inside = 0;
    let edge = 0;
    for (let y = 0; y < NOISE_SIZE; y++) {
      for (let z = 0; z < NOISE_SIZE; z++) {
        for (let x = 0; x + 1 < NOISE_SIZE; x++) {
          inside = Math.max(inside, Math.abs(at(x + 1, y, z) - at(x, y, z)));
        }
        edge = Math.max(edge, Math.abs(at(0, y, z) - at(NOISE_SIZE - 1, y, z)));
      }
    }
    expect(edge).toBeLessThanOrEqual(inside);
  });

  it('makes the same noise on each call', () => {
    expect(tilingNoise(8)).toEqual(tilingNoise(8));
  });
});

/**
 * Gives the point of a beam at a distance along its axis, and a step to the side.
 *
 * @param side The stage side, in meters.
 * @param along The distance from the lamp, in meters.
 * @param across The step across the axis, in meters, in the horizontal direction.
 * @returns The point.
 */
function onBeam(side: number, along: number, across = 0): [number, number, number] {
  const { apex, axis } = lampBeam(side, 0);
  const flat = Math.hypot(axis[0], axis[2]);
  return [
    apex[0] + axis[0] * along + (axis[2] / flat) * across,
    apex[1] + axis[1] * along,
    apex[2] + axis[2] * along - (axis[0] / flat) * across,
  ];
}

describe('hazeCone (design 4.5)', () => {
  const side = 11.19;

  it('puts the tip of the cone behind the lens and the end below the foot', () => {
    const beam = lampBeam(side, 0);
    const { tip, near, far } = hazeCone(beam);
    // The radius at the lens is the radius of the lens.
    expect(near * Math.tan(LAMP_RIG.halfAngle)).toBeCloseTo(LAMP_RIG.lens, 9);
    expect(far).toBeGreaterThan(near + beam.length);
    // The tip is on the axis, behind the lamp.
    expect(tip[1]).toBeGreaterThan(beam.apex[1]);
  });

  it('tells a point in the haze cone from a point outside it', () => {
    const { length } = lampBeam(side, 0);
    const beam = lampBeam(side, 0);
    expect(insideHaze(beam, onBeam(side, length / 2))).toBe(true);
    expect(insideHaze(beam, onBeam(side, length * 0.95))).toBe(true);
    expect(insideHaze(beam, onBeam(side, length / 2, 3))).toBe(false);
    expect(insideHaze(beam, onBeam(side, -1))).toBe(false);
    expect(insideHaze(beam, [0, -0.5, 0])).toBe(false);
  });
});

/**
 * Gives the parts of the beams of `createBeam()`: the cone and the motes of the haze of each lamp,
 * in the order of the lamps.
 *
 * @param beam The group of `createBeam()`.
 * @returns The cones and the motes.
 */
function hazeParts(beam: Object3D): Object3D[] {
  return beam.children.flatMap((haze) => haze.children);
}

/**
 * Gives the materials of the two sides of the haze cone of a beam.
 *
 * @param beam The group of `createBeam()`.
 * @returns The material of the back faces, then of the front faces.
 */
function coneSides(beam: Object3D): ShaderMaterial[] {
  const cone = hazeParts(beam).find((child) => child instanceof Mesh);
  if (!(cone instanceof Mesh) || !Array.isArray(cone.material)) {
    throw new Error('The beam has no cone with two sides.');
  }
  return cone.material.filter((material) => material instanceof ShaderMaterial);
}

describe('createBeam (design 2.6, 4.5)', () => {
  it('gives the high tier dust motes and the most noise samples', () => {
    const beam = createBeam(11.19, 'high');
    const motes = hazeParts(beam).find((child) => child instanceof Points);
    const sides = coneSides(beam);
    expect(sides.map((side) => side.side)).toEqual([BackSide, FrontSide]);
    for (const side of sides) {
      expect(side.defines['SAMPLES']).toBe(TIER_SETTINGS.high.beamSamples);
      expect(side.depthWrite).toBe(false);
      expect(side.fragmentShader).toContain('#include <colorspace_fragment>');
    }
    expect(motes).toBeInstanceOf(Points);
    // The beams share the motes of the tier.
    expect(motes?.geometry.getAttribute('seed').count).toBe(
      Math.ceil(TIER_SETTINGS.high.motes / LAMP_RIG.count),
    );
  });

  it('keeps the dust motes few and dim, and hides them in front of a surface', () => {
    // 350 bright motes read as a field of stars in the column.
    expect(TIER_SETTINGS.high.motes).toBeLessThanOrEqual(150);
    expect(BEAM_LOOK.moteStrength).toBeLessThanOrEqual(1);
    const motes = hazeParts(createBeam(11.19, 'high')).find((child) => child instanceof Points);
    if (!(motes?.material instanceof ShaderMaterial)) {
      throw new Error('The beam has no motes.');
    }
    expect(motes.material.fragmentShader).toContain('depthFade(scene - distance) * surface');
  });

  it('hides the dust motes on the low tier', () => {
    const beam = createBeam(11.19, 'low');
    const motes = hazeParts(beam).find((child) => child instanceof Points);
    expect(motes?.visible).toBe(false);
  });
});

describe('setBeamTier (design 2.6)', () => {
  it('changes the haze samples and the dust motes after the layout', () => {
    const beam = createBeam(11.19, 'high');
    const sides = coneSides(beam);
    const motes = hazeParts(beam).find((child) => child instanceof Points);
    if (!motes) {
      throw new Error('The beam has no motes.');
    }
    const versions = sides.map((side) => side.version);
    for (const tier of ['low', 'medium', 'high'] as const) {
      setBeamTier(beam, tier);
      for (const side of sides) {
        expect(side.defines['SAMPLES'], tier).toBe(TIER_SETTINGS[tier].beamSamples);
      }
      expect(motes.visible, tier).toBe(TIER_SETTINGS[tier].motes > 0);
      expect(motes.geometry.drawRange.count, tier).toBe(
        Math.ceil(TIER_SETTINGS[tier].motes / LAMP_RIG.count),
      );
    }
    // The shader compiles again for each change of the samples.
    for (const [i, side] of sides.entries()) {
      expect(side.version).toBeGreaterThan(versions[i] ?? 0);
    }
  });
});

/**
 * A renderer that records the state of the scene at each render. It is also the depth draw of the
 * pass, and records whether a render runs inside it.
 */
class RecordingRenderer implements DepthRenderer, DepthDraw {
  readonly shadowMap = { autoUpdate: true };
  readonly info = { render: { frame: 7 } };
  target: WebGLRenderTarget | null = null;
  /** True during {@link RecordingRenderer.renderDepth}. */
  #depth = false;
  readonly renders: { visible: boolean[]; override: boolean; target: boolean; shadows: boolean }[] =
    [];
  readonly #watched: readonly Object3D[];

  constructor(watched: readonly Object3D[]) {
    this.#watched = watched;
  }

  getRenderTarget(): WebGLRenderTarget | null {
    return this.target;
  }

  setRenderTarget(target: WebGLRenderTarget | null): void {
    this.target = target;
  }

  renderDepth(draw: () => void): void {
    this.#depth = true;
    draw();
    this.#depth = false;
  }

  render(): void {
    this.info.render.frame += 1;
    this.renders.push({
      visible: this.#watched.map((object) => object.visible),
      override: this.#depth,
      target: this.target !== null,
      shadows: this.shadowMap.autoUpdate,
    });
  }
}

describe('BeamDepth (design 4.5)', () => {
  it('renders the depth with the effects and the hall hidden, and then restores them', () => {
    const scene = new Scene();
    const beam = new Group();
    const hall = new Group();
    const player = new Group();
    scene.add(beam, hall, player);
    const renderer = new RecordingRenderer([beam, hall, player]);
    const depth = new BeamDepth();
    depth.setSize(2880, 1800);
    depth.render(renderer, scene, new PerspectiveCamera(), [beam, hall], renderer);

    expect(renderer.renders).toEqual([
      { visible: [false, false, true], override: true, target: true, shadows: true },
    ]);
    expect([beam.visible, hall.visible, player.visible]).toEqual([true, true, true]);
    expect(scene.overrideMaterial).toBeNull();
    expect(renderer.target).toBeNull();
    expect(renderer.shadowMap.autoUpdate).toBe(true);
    expect(depth.size).toEqual([2880, 1800]);
  });

  it('renders the shadow map of the frame', () => {
    const scene = new Scene();
    const renderer = new RecordingRenderer([]);
    const depth = new BeamDepth();
    depth.render(renderer, scene, new PerspectiveCamera(), [], renderer);
    expect(renderer.renders.map((render) => render.shadows)).toEqual([true]);
  });
});

describe('setBeamFrame (design 4.5, 5.6)', () => {
  const side = 11.19;
  const beam = createBeam(side, 'high');
  const depth = new BeamDepth();
  depth.setSize(1440, 900);
  const material = (kind: typeof Mesh | typeof Points): ShaderMaterial => {
    const child = hazeParts(beam).find((c) => c instanceof kind);
    if (!child || !(child instanceof Mesh || child instanceof Points)) {
      throw new Error('The beam has no such part.');
    }
    // The two sides of the cone share their uniforms, so the first side gives them.
    const first = Array.isArray(child.material) ? child.material[0] : child.material;
    if (!(first instanceof ShaderMaterial)) {
      throw new Error('The part has no shader.');
    }
    return first;
  };
  const uniforms = (kind: typeof Mesh | typeof Points): ShaderMaterial['uniforms'] =>
    material(kind).uniforms;
  const frame = (factor: number, position: Vec3): PerspectiveCamera => {
    const camera = new PerspectiveCamera(30, 1.6, 0.5, 80);
    camera.position.set(...position);
    setBeamFrame(beam, { stageSide: side, factor, camera, timeSec: 12, depth });
    return camera;
  };

  it('scales the haze and the motes by the factor of the camera', () => {
    frame(1, [0, 20, 40]);
    const full = uniforms(Mesh)['uStrength']?.value;
    expect(full).toBeCloseTo(BEAM_LOOK.strength / side, 12);
    frame(0.15, [0, 20, 40]);
    expect(uniforms(Mesh)['uStrength']?.value).toBeCloseTo(0.15 * full, 12);
    expect(uniforms(Points)['uStrength']?.value).toBeCloseTo(0.15 * BEAM_LOOK.moteStrength, 12);
    expect(uniforms(Points)['uTime']?.value).toBe(12);
  });

  it('gives the haze and the motes the depth of the scene and the camera range', () => {
    frame(1, [0, 20, 40]);
    for (const kind of [Mesh, Points]) {
      expect(uniforms(kind)['uDepth']?.value).toBe(depth.texture);
      expect(uniforms(kind)['uResolution']?.value.toArray()).toEqual([1440, 900]);
      expect(uniforms(kind)['uNear']?.value).toBe(0.5);
      expect(uniforms(kind)['uFar']?.value).toBe(80);
    }
    expect(uniforms(Points)['uPixels']?.value).toBe(900);
  });

  it('turns the cone and the motes of each lamp to its foot', () => {
    const camera = new PerspectiveCamera(30, 1.6, 0.5, 80);
    camera.position.set(0, 20, 40);
    const feet = [
      [3.9, 3.2],
      [0, 3.2],
      [-3.9, 3.2],
    ] as const;
    setBeamFrame(beam, { stageSide: side, factor: 1, camera, timeSec: 12, depth, feet });

    for (const [i, haze] of beam.children.entries()) {
      const { axis } = lampBeam(side, i, feet[i]);
      const cone = haze.children.find((child) => child instanceof Mesh);
      const first =
        cone instanceof Mesh && Array.isArray(cone.material) ? cone.material[0] : undefined;
      if (!(first instanceof ShaderMaterial)) {
        throw new Error('The haze has no cone with a shader.');
      }
      expect(first.uniforms['uAxis']?.value.toArray()).toEqual(axis);
      // The tip of the cone is on the line from the foot along the axis, behind the lamp.
      const tip = new Vector3().fromArray(first.uniforms['uTip']?.value.toArray());
      const { apex } = lampBeam(side, i, feet[i]);
      expect(tip.distanceTo(new Vector3(...apex))).toBeGreaterThan(0);
    }
  });

  it('draws the back faces with no depth test when the camera is inside a haze cone', () => {
    frame(1, [0, 20, 40]);
    expect(uniforms(Mesh)['uInside']?.value).toBe(0);
    expect(material(Mesh).depthTest).toBe(true);
    const { length } = lampBeam(side, 0);
    frame(1, onBeam(side, length / 2, 0.1));
    expect(uniforms(Mesh)['uInside']?.value).toBe(1);
    expect(material(Mesh).depthTest).toBe(false);
    frame(1, onBeam(side, length / 2, 5));
    expect(uniforms(Mesh)['uInside']?.value).toBe(0);
    expect(material(Mesh).depthTest).toBe(true);
  });
});
