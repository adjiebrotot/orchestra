import { describe, expect, it } from 'vitest';

import type { Vec3 } from '../models/tuples.ts';
import { AdditiveBlending, Mesh, Points, ShaderMaterial, Vector3 } from 'three';

import {
  HALL,
  HALL_FLOOR,
  buildHall,
  createHall,
  hallCutaway,
  hallUnit,
  setHallCamera,
} from './hall.ts';
import { HALL_KIND } from './hall-shader.ts';
import { STAGE_THICKNESS } from '../models/stage.ts';
import { rimLightPlace } from '../models/beam.ts';

/** Gives the corners and the normal of each triangle of a hall mesh. */
function triangles(positions: Float32Array): { center: Vec3; normal: Vec3 }[] {
  const list = [];
  for (let t = 0; t < positions.length / 9; t++) {
    const p = (k: number): Vec3 => [
      positions[t * 9 + k * 3] ?? 0,
      positions[t * 9 + k * 3 + 1] ?? 0,
      positions[t * 9 + k * 3 + 2] ?? 0,
    ];
    const [a, b, c] = [p(0), p(1), p(2)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal: Vec3 = [
      (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
      (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
      (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
    ];
    const center: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    list.push({ center, normal });
  }
  return list;
}

describe('buildHall (design 4.5, hall)', () => {
  const side = 11.19;
  const unit = hallUnit(side);
  const hall = buildHall(side);
  const centerZ = HALL.centerZ * unit;

  // The pipes of the organ stand free: their faces turn outward from their axes.
  const isPipe = (triangle: number): boolean => hall.shell.kinds[triangle * 3] === HALL_KIND.pipe;

  it('turns each vertical face of the shell to the ring center', () => {
    for (const [t, { center, normal }] of triangles(hall.shell.positions).entries()) {
      if (isPipe(t)) {
        continue;
      }
      const horizontal = Math.hypot(normal[0], normal[2]);
      if (horizontal < 1e-9) {
        continue;
      }
      const toCenter = [-center[0], centerZ - center[2]];
      expect(normal[0] * (toCenter[0] ?? 0) + normal[2] * (toCenter[1] ?? 0)).toBeGreaterThan(0);
    }
  });

  it('keeps the hall away from the stage outline', () => {
    for (let v = 0; v < hall.shell.positions.length / 3; v++) {
      const x = Math.abs(hall.shell.positions[v * 3] ?? 0);
      const z = Math.abs(hall.shell.positions[v * 3 + 2] ?? 0);
      // The distance outside the octagon of the stage, with its cut corners.
      const outside = Math.max(x - side / 2, z - side / 2, (x + z - 0.9 * side) / Math.SQRT2);
      expect(outside).toBeGreaterThan(1.2);
    }
  });

  it('puts a lamp in each bay on the rails of the two tiers and above the terraces', () => {
    const centers = hall.lampList.map((lamp) => lamp.center);
    const heights = [...new Set(centers.map((c) => Math.round(c[1] * 100)))];
    // The two rails, the wall above the terraces, and the uplights of the organ.
    expect(heights).toHaveLength(HALL.tiers.length + 2);
    const glows = new Set(hall.lampList.map((lamp) => lamp.glow));
    expect([...glows].toSorted((a, b) => a - b)).toEqual([HALL.glow.rail, HALL.glow.wall]);
    for (const row of hall.rows) {
      expect(centers.filter((c) => Math.abs(c[1] - row) < 1e-6).length).toBeGreaterThan(0);
    }
  });

  it('keeps the wall lamps off the wall behind the stage, and at the sides', () => {
    const lowY = hall.rows[0];
    // The angle of each wall lamp from the back of the hall (-z), seen from the ring center.
    const fromBack = hall.lampList
      .filter((lamp) => Math.abs(lamp.center[1] - lowY) < 1e-6)
      .map((lamp) => Math.PI - Math.abs(Math.atan2(lamp.center[0], lamp.center[2] - centerZ)));
    expect(Math.min(...fromBack)).toBeGreaterThanOrEqual(HALL.wallLamps.backGap);
  });

  it('gives each lamp a glow that faces the camera and writes no depth', () => {
    const glows = createHall(side).children.find((child) => child instanceof Points);
    if (!(glows instanceof Points) || !(glows.material instanceof ShaderMaterial)) {
      throw new Error('The hall has no lamp glows.');
    }
    expect(glows.geometry.getAttribute('position').count).toBe(hall.lampList.length);
    expect(glows.material.depthWrite).toBe(false);
    expect(glows.material.blending).toBe(AdditiveBlending);
  });

  it('gives the floor the gloss of the rim light', () => {
    const floor = createHall(side).children[0];
    if (!(floor instanceof Mesh) || !(floor.material instanceof ShaderMaterial)) {
      throw new Error('The hall has no floor.');
    }
    const uniforms = floor.material.uniforms;
    expect(uniforms['uGlossLight']?.value.toArray()).toEqual(rimLightPlace(side));
    expect(uniforms['uShine']?.value).toBe(HALL_FLOOR.shine);
    expect(uniforms['uFloorY']?.value).toBe(-STAGE_THICKNESS);
    expect(floor.material.fragmentShader).toContain('pow(max(h.y, 0.0), uShine)');
  });

  it('gives the glows the cutaway of the camera and the size of the drawing buffer', () => {
    const group = createHall(side);
    const radius = HALL.wallRadius * unit;
    setHallCamera(group, side, new Vector3(0, 2, centerZ + 1.01 * radius), 1800);
    const glows = group.children.find((child) => child instanceof Points);
    if (!(glows instanceof Points) || !(glows.material instanceof ShaderMaterial)) {
      throw new Error('The hall has no lamp glows.');
    }
    expect(glows.material.uniforms['uCutaway']?.value).toBeCloseTo(Math.cos(HALL.cutawayAngle), 12);
    expect(glows.material.uniforms['uPixels']?.value).toBe(1800);
  });

  it('gives the two triangles of each quad one anchor, so the cutaway keeps or drops both', () => {
    const anchors = hall.shell.anchors;
    expect(anchors).toHaveLength((hall.shell.positions.length / 3) * 2);
    // The shell is a list of quads: six vertices each. The pipes are in the last part of the list.
    const quads = hall.shell.kinds.findIndex((kind) => kind === HALL_KIND.pipe);
    expect(quads).toBeGreaterThan(0);
    for (let v = 0; v + 6 <= quads; v += 6) {
      for (let k = 1; k < 6; k++) {
        expect(anchors[(v + k) * 2]).toBe(anchors[v * 2]);
        expect(anchors[(v + k) * 2 + 1]).toBe(anchors[v * 2 + 1]);
      }
    }
  });

  it('gives the lamps a light above 1, so that the bloom takes them', () => {
    expect(Math.min(...hall.lamps.colors)).toBeGreaterThan(1);
  });

  it('gives each vertex of the shell a normal, a kind, and a height on the face', () => {
    const count = hall.shell.positions.length / 3;
    expect(hall.shell.normals).toHaveLength(count * 3);
    expect(hall.shell.kinds).toHaveLength(count);
    expect(hall.shell.locals).toHaveLength(count);
  });
});

describe('hallCutaway (design 4.5, hall)', () => {
  const side = 11.19;
  const unit = hallUnit(side);
  const radius = HALL.wallRadius * unit;
  const centerZ = HALL.centerZ * unit;

  it('cuts nothing for a camera inside the ring, as in a close shot', () => {
    expect(hallCutaway(side, [0, 2, centerZ + 0.5 * radius]).limit).toBe(2);
  });

  it('cuts the side of the camera for a camera outside the ring', () => {
    const cut = hallCutaway(side, [0, 18, centerZ + 2 * radius]);
    expect(cut.limit).toBeCloseTo(Math.cos(HALL.cutawayAngle), 12);
    expect(cut.direction[0]).toBeCloseTo(0, 12);
    expect(cut.direction[1]).toBeCloseTo(1, 12);
  });

  it('opens the cut step by step near the wall, so a move of the camera has no jump', () => {
    const limits = [0.8, 0.88, 0.92, 0.96, 1.01].map(
      (share) => hallCutaway(side, [share * radius, 2, centerZ]).limit,
    );
    expect(limits).toEqual(limits.toSorted((a, b) => b - a));
    expect(limits[0]).toBe(2);
    expect(limits.at(-1)).toBeCloseTo(Math.cos(HALL.cutawayAngle), 12);
  });

  it('keeps the cutaway in the depth pass of the post effects (review of step 8, U2)', () => {
    const cutaway = createHall(side).children.flatMap((child) =>
      child instanceof Mesh &&
      child.material instanceof ShaderMaterial &&
      child.material.uniforms['uCutaway']
        ? [child.material]
        : [],
    );
    // The shell, the lamps, and the window shafts.
    expect(cutaway).toHaveLength(3);
    // The override material of the depth pass has no cutaway, so it does not replace these.
    for (const material of cutaway) {
      expect(material.allowOverride).toBe(false);
    }
  });
});
