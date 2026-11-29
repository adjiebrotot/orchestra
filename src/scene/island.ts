import { BackSide, BufferAttribute, DoubleSide, Group, Mesh, ShaderMaterial, Vector2 } from 'three';
import type { BufferGeometry, Vector3 } from 'three';

import type { Vec3 } from '../models/tuples.ts';
import { randomOf } from './christmas-town-mesh.ts';
import {
  addBoardwalk,
  addCanoe,
  addHut,
  addLighthouse,
  addPier,
  addRock,
  addSailboat,
  addStarfish,
  addSurfboard,
  hutCasters,
  ISLAND_BUILDINGS,
  lighthouseCasters,
} from './island-buildings.ts';
import type { PierPlan } from './island-buildings.ts';
import {
  groundAt,
  groundGeometry,
  planIsland,
  seaGeometry,
  shoreDistance,
  stageDistance,
} from './island-land.ts';
import type { IslandPlan } from './island-land.ts';
import { IslandFaces, NO_CUT } from './island-mesh.ts';
import type { Anchor, Caster, IslandBake } from './island-mesh.ts';
import { addBanana, addBush, addGrass, addPalm, palmCasters, trunkAt } from './island-plants.ts';
import type { Palm } from './island-plants.ts';
import {
  FAR_FRAGMENT,
  FAR_VERTEX,
  FLAT_FRAGMENT,
  FLOAT_VERTEX,
  GROUND_FRAGMENT,
  GROUND_VERTEX,
  GULL_VERTEX,
  NEAR_FRAGMENT,
  NEAR_VERTEX,
  SEA_FRAGMENT,
  SEA_VERTEX,
  SKY_FRAGMENT,
} from './island-shaders.ts';
import { cloudGeometry, farIslandGeometry, gullGeometry, skyGeometry } from './island-sky.ts';

/**
 * The sunny island (design 4.5, venues): the stage stands on a white beach of a tropical island
 * on a clear day. Turquoise shallows go to a deep blue sea behind the stage, with foam at the
 * shore and small waves. Coconut palms lean over the beach, a pier leads to huts on stilts in the
 * lagoon, a lighthouse stands on a rocky point, and a green volcano rises from the sea far away.
 * The values are in meters, unless a comment gives parts of the island unit `u`
 * (`islandUnit()` of `scene/island-land.ts`).
 */
export const ISLAND = {
  /**
   * The cutaway: a camera farther from the stage than a tall part sees no such part within this
   * angle of its own direction from the stage middle, so that no palm stands in front of the
   * orchestra.
   */
  cutaway: (38 * Math.PI) / 180,
  /** The turn of the clouds about the vertical axis, in radians each second. */
  cloudDrift: 0.0025,
  /** The palms near the stage: their lowest and their highest height. */
  palmHeight: [5.4, 7.6],
  /**
   * The boardwalk from the front edge of the stage toward the grove: its width, and its length
   * as a part of `u`.
   */
  boardwalk: { width: 1.5, length: 0.95 },
  /** The pier: its length into the lagoon before it turns, and its length after the turn, as parts of `u`. */
  pier: { out: 1.55, along: 1.4 },
} as const;

/**
 * Makes a material of baked colors for one part of the island.
 *
 * @param vertex The vertex shader.
 * @param fragment The fragment shader.
 * @param far True for a part at the far plane, with no depth test and no depth write.
 * @param colors True for a geometry with a color for each vertex.
 * @returns The material.
 */
function islandMaterial(
  vertex: string,
  fragment: string,
  far = false,
  colors = true,
): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: colors,
    uniforms: { uTime: { value: 0 } },
  });
  if (far) {
    material.depthTest = false;
    material.depthWrite = false;
  }
  // A depth pass keeps this material, so that the waves, the sway, and the cutaway match.
  material.allowOverride = false;
  return material;
}

/**
 * Makes a mesh of a part of the island.
 *
 * @param geometry The geometry.
 * @param material The material.
 * @param name The name.
 * @param order The order of the draw: the far parts first.
 * @returns The mesh.
 */
function part(
  geometry: BufferGeometry,
  material: ShaderMaterial,
  name: string,
  order: number,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.renderOrder = order;
  return mesh;
}

/**
 * Gives the anchor of the cutaway of a palm: the middle between its foot and its crown, with the
 * reach of its crown.
 *
 * @param palm The palm.
 * @returns The anchor.
 */
function palmAnchor(palm: Palm): Anchor {
  const top = trunkAt(palm, 1);
  return [(palm.base[0] + top[0]) / 2, (palm.base[2] + top[2]) / 2, 1.2 + palm.height * 0.22];
}

/**
 * Places the palms: rows along the beach at the two sides of the stage that lean out over the
 * sand, two at the back that lean over the water, a few on the rocky point, and a grove inland.
 *
 * @param plan The plan of the land.
 * @returns The palms.
 */
function placePalms(plan: IslandPlan): Palm[] {
  const random = randomOf(1977);
  const { half, unit } = plan;
  const [low, high] = ISLAND.palmHeight;
  const palms: Palm[] = [];
  const add = (
    x: number,
    z: number,
    lean: readonly [number, number],
    bend: number,
    scale = 1,
  ): void => {
    const l = Math.hypot(lean[0], lean[1]);
    const ground = groundAt(plan, x, z);
    if (ground.inland < 0.8) {
      return;
    }
    palms.push({
      base: [x, ground.y, z],
      height: (low + (high - low) * random()) * scale,
      lean: [lean[0] / l, lean[1] / l],
      bend,
      seed: Math.floor(random() * 1e9),
    });
  };
  for (const sign of [-1, 1]) {
    const x0 = sign * (half + 1.7);
    add(
      x0 + (sign > 0 ? 0 : -0.6),
      sign > 0 ? -half + 0.6 : -1.2,
      [sign * 0.8, sign > 0 ? -0.6 : -0.1],
      0.36,
    );
    add(x0 + sign * 2.4, -half + 3.2, [sign * 0.9, -0.2], 0.42);
    add(x0 + sign * 0.6, 0.6 + 0.4 * sign, [sign * 0.7, 0.25], 0.26, 1.08);
    add(x0 + sign * 3.6, half - 0.6, [sign * 0.85, 0.5], 0.42, 0.95);
    add(x0 + sign * 1.4, half + 2.6, [sign * 0.6, 0.8], 0.3, 1.1);
  }
  // Palms on the spit and on the rocky point, near the lighthouse.
  const [px, pz, pr] = plan.point;
  const [sx, sz] = plan.spit;
  add(sx + (px - sx) * 0.4, sz + (pz - sz) * 0.4, [-0.9, -0.3], 0.38, 0.95);
  add(px + pr * 0.7, pz + pr * 0.6, [0.5, -0.8], 0.3, 0.85);
  // The grove inland, in front of the stage, where the camera of the default view stands. Its
  // palms are taller than the palms of the beach.
  for (let k = 0; k < 24; k++) {
    const x = (random() - 0.5) * unit * 3.4;
    const z = half + unit * (0.85 + random() * 2.4);
    if (stageDistance(half, x, z) < unit * 0.8) {
      continue;
    }
    const out = Math.sign(x) || 1;
    add(
      x,
      z,
      [out * (0.4 + random()), random() - 0.3],
      0.15 + 0.25 * random(),
      1.0 + 0.35 * random(),
    );
  }
  return palms;
}

/**
 * Plans the pier: from the beach at the back right of the stage out over the lagoon, then along
 * the shore, with two huts at its sides and one at its end.
 *
 * @param plan The plan of the land.
 * @returns The pier.
 */
function planPier(plan: IslandPlan): PierPlan {
  const { half, unit } = plan;
  // The pier starts on the sand 1.5 m from the water, in a line from the back right corner.
  const out = [0.3, -0.954] as const;
  let x = half;
  let z = -half;
  for (let i = 0; i < 400 && shoreDistance(plan, x, z) < -1.5; i++) {
    x += out[0] * 0.05;
    z += out[1] * 0.05;
  }
  const bend: [number, number] = [
    x + out[0] * ISLAND.pier.out * unit,
    z + out[1] * ISLAND.pier.out * unit,
  ];
  const along = [0.95, -0.31] as const;
  const length = ISLAND.pier.along * unit;
  const end: [number, number] = [bend[0] + along[0] * length, bend[1] + along[1] * length];
  const { side } = ISLAND_BUILDINGS.hut;
  const gap = side / 2 + ISLAND_BUILDINGS.pier.width / 2 + 0.9;
  // The side of the path: to the left of the direction of the pier, and to the right.
  const left = [-along[1], along[0]] as const;
  const at = (t: number, sign: number): readonly [number, number, number] => {
    const cx = bend[0] + along[0] * length * t + left[0] * sign * gap;
    const cz = bend[1] + along[1] * length * t + left[1] * sign * gap;
    // The door of the hut (its local +z) faces the pier.
    return [cx, cz, Math.atan2(-left[0] * sign, -left[1] * sign)];
  };
  const tip = [
    end[0] + along[0] * (side / 2 + 0.6),
    end[1] + along[1] * (side / 2 + 0.6),
    Math.atan2(-along[0], -along[1]),
  ] as const;
  return {
    path: [[x, z], bend, end],
    huts: [at(0.45, 1), at(0.62, -1), tip],
  };
}

/**
 * Creates the sunny island around the stage (design 4.5, venues).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The group of the island.
 */
export function createSunnyIsland(stageSide: number): Group {
  const plan = planIsland(stageSide);
  const { unit, water } = plan;
  const palms = placePalms(plan);
  const pier = planPier(plan);
  const [px, pz] = plan.point;
  const lighthouseFoot: Vec3 = [px, groundAt(plan, px, pz).y, pz];
  const casters: Caster[] = [
    ...palms.flatMap(palmCasters),
    ...pier.huts.flatMap(([x, z]) => hutCasters([x, z], water)),
    ...lighthouseCasters(lighthouseFoot),
  ];
  const bake: IslandBake = { casters };
  const floorAt = (x: number, z: number): number => groundAt(plan, x, z).y;

  const skyMaterial = islandMaterial(FAR_VERTEX, SKY_FRAGMENT, true, false);
  skyMaterial.uniforms['uDrift'] = { value: 0 };
  // The camera sees the dome from inside.
  skyMaterial.side = BackSide;
  const sky = part(skyGeometry(), skyMaterial, 'sky', -30);
  sky.frustumCulled = false;
  // The capture of the environment sees the pale clear color of the venue in place of the deep
  // blue sky, because the blue reflection turned the warm floor of the stage lilac.
  sky.userData['captureHidden'] = true;
  const cloudMaterial = islandMaterial(FAR_VERTEX, FAR_FRAGMENT, true);
  cloudMaterial.uniforms['uDrift'] = { value: ISLAND.cloudDrift };
  cloudMaterial.uniforms['uHaze'] = { value: 0.5 };
  const clouds = part(cloudGeometry(), cloudMaterial, 'clouds', -25);
  clouds.frustumCulled = false;
  clouds.userData['captureHidden'] = true;
  const farMaterial = islandMaterial(FAR_VERTEX, FAR_FRAGMENT, true);
  farMaterial.uniforms['uDrift'] = { value: 0 };
  farMaterial.uniforms['uHaze'] = { value: 0.3 };
  const farIslands = part(farIslandGeometry(), farMaterial, 'far-islands', -22);
  farIslands.frustumCulled = false;
  farIslands.userData['captureHidden'] = true;

  const groundMaterial = islandMaterial(GROUND_VERTEX, GROUND_FRAGMENT);
  groundMaterial.uniforms['uWater'] = { value: water };
  const ground = part(groundGeometry(plan, bake), groundMaterial, 'ground', -17);
  const sea = part(
    seaGeometry(plan),
    islandMaterial(SEA_VERTEX, SEA_FRAGMENT, false, false),
    'sea',
    -16,
  );

  const near = new IslandFaces();
  for (const palm of palms) {
    near.anchor = palmAnchor(palm);
    addPalm(near, palm);
  }
  near.anchor = NO_CUT;
  near.bake = bake;
  addPier(near, pier, water, floorAt);
  near.bake = null;
  for (const [k, hut] of pier.huts.entries()) {
    near.anchor = [hut[0], hut[1], ISLAND_BUILDINGS.hut.side];
    addHut(near, hut, water, 50 + k);
  }
  near.anchor = [lighthouseFoot[0], lighthouseFoot[2], 2.6];
  addLighthouse(near, lighthouseFoot);
  near.anchor = NO_CUT;
  near.bake = bake;
  addPlantings(near, plan, palms);
  addBeachProps(near, plan);
  const nearMesh = part(near.geometry(), nearMaterial(), 'island-parts', -10);

  const boats = new IslandFaces();
  const pivots: number[] = [];
  const sail = (x: number, z: number, turn: number, size: number, phase: number): void => {
    const before = boats.positions.length / 3;
    addSailboat(boats, [x, water, z], turn, size);
    for (let k = before; k < boats.positions.length / 3; k++) {
      pivots.push(x, water, z, phase);
    }
  };
  sail(-unit * 0.45, -unit * 6, 1.3, 5.2, 0.1);
  sail(unit * 3.4, -unit * 11, -1.9, 6, 0.6);
  const boatGeometry = boats.geometry();
  boatGeometry.setAttribute('pivot', new BufferAttribute(new Float32Array(pivots), 4));
  const boatMaterial = islandMaterial(FLOAT_VERTEX, FLAT_FRAGMENT);
  boatMaterial.side = DoubleSide;
  const boatMesh = part(boatGeometry, boatMaterial, 'boats', -13);

  const gullMaterial = islandMaterial(GULL_VERTEX, FLAT_FRAGMENT);
  gullMaterial.side = DoubleSide;
  const gulls = part(gullGeometry(plan.center, unit, water), gullMaterial, 'gulls', -5);
  gulls.frustumCulled = false;
  gulls.userData['captureHidden'] = true;

  return new Group().add(sky, clouds, ground, sea, farIslands, boatMesh, nearMesh, gulls);
}

/**
 * Makes the material of the near parts: the sway of the wind, the cutaway, and a darker back of
 * each leaf and sail.
 *
 * @returns The material.
 */
function nearMaterial(): ShaderMaterial {
  const material = islandMaterial(NEAR_VERTEX, NEAR_FRAGMENT);
  material.side = DoubleSide;
  material.uniforms['uCamera'] = { value: new Vector2(0, 100) };
  material.uniforms['uCutaway'] = { value: Math.cos(ISLAND.cutaway) };
  return material;
}

/**
 * Adds the plants: bushes with flowers at the corners and the sides of the stage, banana plants
 * and bushes at the feet of the palms and along the edge of the grove, and tufts of beach grass.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 * @param palms The palms.
 */
function addPlantings(list: IslandFaces, plan: IslandPlan, palms: readonly Palm[]): void {
  const random = randomOf(4321);
  const { half, unit } = plan;
  const at = (x: number, z: number): Vec3 => [x, groundAt(plan, x, z).y - 0.04, z];
  for (const sign of [-1, 1]) {
    // A clump at each front corner of the stage, and one at each side.
    addBush(list, at(sign * (half + 1.0), half + 0.9), 1.05, 10 + sign, 5);
    addBush(list, at(sign * (half + 2.1), half + 0.3), 0.8, 20 + sign, 3);
    addBanana(list, at(sign * (half + 2.6), half + 1.9), 1.9, 30 + sign);
    addBush(list, at(sign * (half + 1.2), -0.4), 0.85, 40 + sign, 4);
    addBush(list, at(sign * (half + 0.9), -half + 0.8), 0.7, 50 + sign, 2);
    // A large clump at each lower corner of the default view.
    addBush(list, at(sign * (half + 0.2), half + 3.2), 1.25, 60 + sign, 6);
    addBanana(list, at(sign * (half - 1.3), half + 4.4), 2.1, 70 + sign);
  }
  for (const palm of palms) {
    if (random() < 0.55) {
      const a = random() * Math.PI * 2;
      const x = palm.base[0] + Math.sin(a) * 0.8;
      const z = palm.base[2] + Math.cos(a) * 0.8;
      if (stageDistance(half, x, z) > 0.8 && groundAt(plan, x, z).inland > 1.2) {
        if (random() < 0.4) {
          addBanana(list, at(x, z), 1.5 + random(), Math.floor(random() * 1e6));
        } else {
          addBush(
            list,
            at(x, z),
            0.6 + 0.5 * random(),
            Math.floor(random() * 1e6),
            Math.floor(random() * 4),
          );
        }
      }
    }
  }
  for (let k = 0; k < 90; k++) {
    const a = random() * Math.PI * 2;
    const r = unit * (0.7 + random() * 2.2);
    const x = Math.sin(a) * r * 1.4;
    const z = Math.cos(a) * r;
    const ground = groundAt(plan, x, z);
    if (stageDistance(half, x, z) < 0.9 || ground.inland < 2.5) {
      continue;
    }
    addGrass(list, [x, ground.y - 0.02, z], 0.35 + 0.3 * random(), k);
  }
  // The undergrowth of the grove: bushes, banana plants, and flowers on the grass.
  for (let k = 0; k < 34; k++) {
    const x = (random() - 0.5) * unit * 3.2;
    const z = half + unit * (0.8 + random() * 2.4);
    const ground = groundAt(plan, x, z);
    if (stageDistance(half, x, z) < unit * 0.75 || ground.inland < 2) {
      continue;
    }
    if (random() < 0.35) {
      addBanana(list, [x, ground.y - 0.04, z], 1.6 + random() * 0.9, 500 + k);
    } else {
      addBush(
        list,
        [x, ground.y - 0.04, z],
        0.7 + 0.6 * random(),
        600 + k,
        Math.floor(random() * 5),
      );
    }
  }
}

/**
 * Adds the props of the beach: rocks on the point and at the shore, an outrigger canoe on the
 * sand, surfboards beside the stage, and starfish.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 */
function addBeachProps(list: IslandFaces, plan: IslandPlan): void {
  const random = randomOf(999);
  const { half, unit } = plan;
  const floor = (x: number, z: number): number => groundAt(plan, x, z).y;
  const [px, pz, pr] = plan.point;
  // The boulders of the point: a ring at its shore, half in the water.
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + random() * 0.3;
    const r = pr * (0.95 + 0.35 * random());
    const x = px + Math.sin(a) * r;
    const z = pz + Math.cos(a) * r;
    addRock(list, [x, Math.min(floor(x, z), plan.water + 0.1), z], 0.5 + random() * 0.8, 300 + k);
  }
  // A few rocks along the shore, and two in the shallow water behind the stage.
  for (const [x, z, size] of [
    [half + 3.2, -half - 1.2, 0.5],
    [-half - 2.4, -half - 2.6, 0.7],
    [half * 0.4, -half - unit * 0.62 - 1.6, 0.55],
    [-half * 0.9, -half - unit * 0.62 - 2.6, 0.75],
    [half + unit * 0.75, 1.5, 0.6],
  ] as const) {
    addRock(list, [x, Math.min(floor(x, z), plan.water + 0.05), z], size, Math.floor(x * 100 + z));
  }
  // The boardwalk from the front of the stage, with small flowering bushes at its sides.
  const { width, length } = ISLAND.boardwalk;
  const end = half + unit * length;
  addBoardwalk(list, [0, half + 0.05], [0, end], width, floor);
  for (let z = half + 1.4, k = 0; z < end - 0.6; z += 1.9, k++) {
    for (const sign of [-1, 1]) {
      const x = sign * (width / 2 + 0.45 + 0.2 * random());
      addBush(list, [x, floor(x, z) - 0.03, z], 0.42 + 0.12 * random(), 700 + k * 2 + sign, 2);
    }
  }
  // The canoe on the sand at the back left, its bow toward the water.
  const cx = -(half + unit * 0.42);
  const cz = -(half - unit * 0.05);
  addCanoe(list, [cx, floor(cx, cz) - 0.04, cz], -2.6);
  // Three surfboards in the sand at the right of the stage.
  for (let k = 0; k < 3; k++) {
    const x = half + 1.4 + k * 0.62;
    const z = half - 1.6 + k * 0.25;
    list.anchor = [x, z, 0.8];
    addSurfboard(list, [x, floor(x, z), z], 0.35 + k * 0.12, 0.12 - k * 0.07, k);
  }
  list.anchor = NO_CUT;
  for (let k = 0; k < 7; k++) {
    const x = (random() - 0.5) * (half * 2 + unit);
    const z = half + 0.8 + random() * 2.5;
    addStarfish(list, [x, floor(x, z) + 0.005, z], 0.09 + 0.05 * random(), random() * 6);
  }
}

/**
 * Sets the time and the camera of a frame of the island: the waves, the sway of the palms, the
 * drift of the clouds, the boats, the gulls, and the cutaway of the tall parts.
 *
 * @param island The group of {@link createSunnyIsland}.
 * @param camera The camera position.
 * @param timeSec The effect time, in seconds.
 */
export function setSunnyIslandFrame(island: Group, camera: Vector3, timeSec: number): void {
  for (const child of island.children) {
    if (!(child instanceof Mesh)) {
      continue;
    }
    const material = child.material;
    if (!(material instanceof ShaderMaterial)) {
      continue;
    }
    const uniforms = material.uniforms;
    if (uniforms['uTime']) {
      uniforms['uTime'].value = timeSec;
    }
    const place = uniforms['uCamera']?.value;
    if (place instanceof Vector2) {
      place.set(camera.x, camera.z);
    }
  }
}
