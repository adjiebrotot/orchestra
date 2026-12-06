import {
  BackSide,
  BufferAttribute,
  DoubleSide,
  Group,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import type { BufferGeometry, DataTexture } from 'three';

import { STAGE_CORNER_CUT } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import {
  addBoardwalk,
  addCanoe,
  addCrab,
  addDeckSteps,
  addDinghy,
  addDriftwood,
  addHut,
  addLantern,
  addLighthouse,
  addLounger,
  addParasol,
  addPier,
  addRock,
  addSailboat,
  addStarfish,
  addSurfboard,
  BUILDING_COLORS,
  hutCasters,
  ISLAND_BUILDINGS,
  lighthouseCasters,
} from './island-buildings.ts';
import type { PierPlan } from './island-buildings.ts';
import {
  groundAt,
  groundGeometry,
  ISLAND_LAND,
  planIsland,
  seaGeometry,
  shoreDistance,
  stageDistance,
} from './island-land.ts';
import type { IslandPlan } from './island-land.ts';
import { BOULDER, IslandFaces, NO_CUT, addBand, addCap } from './island-mesh.ts';
import type { Anchor, Caster, IslandBake } from './island-mesh.ts';
import {
  addBanana,
  addBush,
  addClump,
  addCoconut,
  addFern,
  addGrass,
  addPalm,
  addPalmDetail,
  FLOWER_COLORS,
  PLANT_COLORS,
  palmCasters,
  trunkAt,
} from './island-plants.ts';
import type { Palm } from './island-plants.ts';
import {
  FAR_FRAGMENT,
  FAR_VERTEX,
  FLAT_FRAGMENT,
  FLOAT_VERTEX,
  GROUND_FRAGMENT,
  GROUND_VERTEX,
  GULL_VERTEX,
  ISLAND_WATER,
  NEAR_FRAGMENT,
  NEAR_VERTEX,
  SEA_FRAGMENT,
  SEA_VERTEX,
  SKY_FRAGMENT,
} from './island-shaders.ts';
import { bakeShadowMap } from './island-shadow.ts';
import type { QualityTier } from './quality.ts';
import { SEE_KEY, SeeThrough, seePartsSteps } from './see-through.ts';
import { DECK, DECK_SHADOW, deckLanternSpots } from './island-stage.ts';
export { ISLAND_STAGE } from './island-stage.ts';
import type { ShadowFrame } from './island-shadow.ts';
import {
  cloudGeometry,
  farIslandGeometry,
  farPeaks,
  gullGeometry,
  skyGeometry,
} from './island-sky.ts';

/**
 * The sunny island (design 4.5, venues): the stage stands on a white beach of a tropical island
 * on a clear day. Turquoise shallows go to a deep blue sea behind the stage, with foam at the
 * shore and small waves. Coconut palms lean over the beach, a pier leads to huts on stilts in the
 * lagoon, a lighthouse stands on a rocky point, and a green volcano rises from the sea far away.
 * The values are in meters, unless a comment gives parts of the island unit `u`
 * (`islandUnit()` of `scene/island-land.ts`).
 */
const ISLAND = {
  /**
   * The size of a cell of the solid parts of an object for the see-through test, in meters. A
   * palm, a hut, a plant, or the lighthouse becomes see-through only where it hides a player
   * ({@link SeeThrough}).
   */
  seeCell: 0.5,
  /** The turn of the clouds about the vertical axis, in radians each second. */
  cloudDrift: 0.0025,
  /** The palms near the stage: their lowest and their highest height. */
  palmHeight: [5.4, 7.6],
  /**
   * The boardwalk from the front edge of the stage toward the grove: its width, and its length
   * as a part of `u`.
   */
  boardwalk: { width: DECK.steps.width, length: 1.9 },
  /** The width of the glass of a lantern on a corner post of the deck of the stage, in meters. */
  lantern: 0.25,
  /** The pier: its length into the lagoon before it turns, and its length after the turn, as parts of `u`. */
  pier: { out: 1.55, along: 1.4 },
} as const;

/**
 * The render order of the parts at the far plane (the sky, the clouds, the far hills). They draw
 * after the opaque parts, with the depth test and no depth write, so they shade only the pixels
 * that no part covers. They still draw before the blended parts.
 */
const FAR_ORDER = 1000;

/**
 * The first corner of the detail of the high tier in the geometry of the near parts of each island
 * ({@link setSunnyIslandTier}).
 */
const DETAIL_STARTS = new WeakMap<BufferGeometry, number>();

/**
 * Sets the quality tier of the island (design 2.6, 4.5). The high tier draws all the near parts.
 * The medium and the low tiers do not draw the detail at their end: the more fronds of the crowns
 * of the palms (`addPalmDetail()` of `scene/island-plants.ts`). Thus their frame time stays near
 * their cost with no detail. The shadow map holds the detail on each tier.
 *
 * @param island The group of {@link createSunnyIslandSteps}.
 * @param tier The quality tier.
 */
export function setSunnyIslandTier(island: Group, tier: QualityTier): void {
  for (const child of island.children) {
    const start = child instanceof Mesh ? DETAIL_STARTS.get(child.geometry) : undefined;
    if (child instanceof Mesh && start !== undefined) {
      child.geometry.setDrawRange(0, tier === 'high' ? Infinity : start);
    }
  }
}

/**
 * Makes a material of baked colors for one part of the island.
 *
 * @param vertex The vertex shader.
 * @param fragment The fragment shader.
 * @param far True for a part at the far plane, with no depth write ({@link FAR_ORDER}).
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
    material.depthWrite = false;
  }
  // A depth pass keeps this material, so that the waves, the sway, and the opacity match.
  material.allowOverride = false;
  return material;
}

/**
 * Makes a mesh of a part of the island.
 *
 * @param geometry The geometry.
 * @param material The material.
 * @param name The name.
 * @param order The order of the draw: the far parts after the opaque parts ({@link FAR_ORDER}).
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
 * The draws of the grove (`placePalms()`) that make no palm: two palms in front of the right half
 * of the stage, beside the boardwalk. Their trunks and crowns crossed the default view of the
 * stage behind the conductor in a tall window.
 */
const CLEAR_GROVE: ReadonlySet<number> = new Set([10, 14]);

/**
 * Places the palms: rows along the beach at the two sides of the stage that lean out over the
 * sand, two at the back that lean over the water, a few on the rocky point, and a grove inland.
 *
 * @param plan The plan of the land.
 * @returns The palms.
 */
function placePalms(plan: IslandPlan): Palm[] {
  const random = mulberry32(1977);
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
    // This palm leans in over the side of the stage, so its crown hangs into the top corner of the
    // default view, and the shadows of its fronds fall on the deck.
    add(x0 + sign * 0.6, 0.6 + 0.4 * sign, [-sign * 0.9, 0.3], 0.3, 0.95);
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
    const lean: [number, number] = [out * (0.4 + random()), random() - 0.3];
    const bend = 0.15 + 0.25 * random();
    const scale = 1.0 + 0.35 * random();
    if (CLEAR_GROVE.has(k)) {
      // Take the two random values of `add()`, so that the next palms keep their heights and
      // their seeds.
      random();
      random();
      continue;
    }
    add(x, z, lean, bend, scale);
  }
  // No palm stands beside the boardwalk, near the default camera: two palms there showed
  // see-through over the stage behind the conductor.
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
 * Creates the sunny island around the stage (design 4.5, venues), in steps (design 7.2), so
 * that a venue switch does not stop the frames for the whole build.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The steps, which give the group of the island.
 */
export function* createSunnyIslandSteps(stageSide: number): Steps<Group> {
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
  const sky = part(skyGeometry(), skyMaterial, 'sky', FAR_ORDER);
  sky.frustumCulled = false;
  // The capture of the environment sees the pale clear color of the venue in place of the deep
  // blue sky, because the blue reflection turned the warm floor of the stage lilac.
  sky.userData['captureHidden'] = true;
  const cloudMaterial = islandMaterial(FAR_VERTEX, FAR_FRAGMENT, true);
  cloudMaterial.uniforms['uDrift'] = { value: ISLAND.cloudDrift };
  cloudMaterial.uniforms['uHaze'] = { value: 0.5 };
  cloudMaterial.uniforms['uDetail'] = { value: 0 };
  cloudMaterial.uniforms['uMist'] = { value: 0.006 };
  const clouds = part(cloudGeometry(), cloudMaterial, 'clouds', FAR_ORDER + 1);
  clouds.frustumCulled = false;
  clouds.userData['captureHidden'] = true;
  const farMaterial = islandMaterial(FAR_VERTEX, FAR_FRAGMENT, true);
  farMaterial.uniforms['uDrift'] = { value: 0 };
  farMaterial.uniforms['uHaze'] = { value: 0.05 };
  farMaterial.uniforms['uDetail'] = { value: 1 };
  farMaterial.uniforms['uPeaks'] = { value: farPeaks() };
  farMaterial.uniforms['uMist'] = { value: 0.0045 };
  const farIslands = part(farIslandGeometry(), farMaterial, 'far-islands', FAR_ORDER + 2);
  farIslands.frustumCulled = false;
  farIslands.userData['captureHidden'] = true;

  yield;
  const near = new IslandFaces();
  for (const palm of palms) {
    near.anchor = palmAnchor(palm);
    addPalm(near, palm);
  }
  near.anchor = NO_CUT;
  near.bake = bake;
  yield;
  addPier(near, pier, water, floorAt);
  near.bake = null;
  for (const [k, hut] of pier.huts.entries()) {
    near.anchor = [hut[0], hut[1], ISLAND_BUILDINGS.hut.side];
    addHut(near, hut, water, 50 + k);
  }
  near.anchor = [lighthouseFoot[0], lighthouseFoot[2], 2.6];
  yield;
  addLighthouse(near, lighthouseFoot);
  near.anchor = NO_CUT;
  near.bake = bake;
  yield;
  addPlantings(near, plan, palms);
  yield;
  addFramePlants(near, plan);
  yield;
  addBeachProps(near, plan, palms);
  addDeckFoot(near, plan);
  addDeckLanterns(near, plan);
  // The detail of the high tier comes last, so that a lower tier draws the parts before it
  // ({@link setSunnyIslandTier}).
  const detailStart = near.positions.length / 3;
  near.bake = null;
  for (const palm of palms) {
    // The palms of the grove in front of the stage keep thin crowns, so that a fuller crown does
    // not hide more of the stage from the default view in a tall window.
    if (palm.base[2] > plan.half + 0.5) {
      continue;
    }
    near.anchor = palmAnchor(palm);
    addPalmDetail(near, palm);
  }
  near.anchor = NO_CUT;
  yield;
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
  sail(-unit * 7, -unit * 24, 0.7, 7, 0.8);
  // A rowing boat on the lagoon beside the first part of the pier.
  const [start, bend] = [pier.path[0]!, pier.path[1]!];
  const dinghy: Vec3 = [
    start[0] + (bend[0] - start[0]) * 0.62 - 2.1,
    water,
    start[1] + (bend[1] - start[1]) * 0.62 - 0.4,
  ];
  const first = boats.positions.length / 3;
  addDinghy(boats, dinghy, 0.5);
  for (let k = first; k < boats.positions.length / 3; k++) {
    pivots.push(...dinghy, 0.35);
  }
  const boatGeometry = boats.geometry();
  boatGeometry.setAttribute('pivot', new BufferAttribute(new Float32Array(pivots), 4));
  const boatMaterial = islandMaterial(FLOAT_VERTEX, FLAT_FRAGMENT);
  boatMaterial.side = DoubleSide;
  const boatMesh = part(boatGeometry, boatMaterial, 'boats', -13);

  // The shadow map takes the shadows of the near parts, of the boats, and of the stage. The ground, the sea, and
  // the planks read it.
  yield;
  const frame = shadowFrame(plan, pier);
  const shadows: ShadowUniforms = {
    uShadow: { value: bakeShadowMap(frame, [near, boats, stageFaces(plan)]) },
    uShadowFrame: { value: new Vector4(frame.x, frame.z, 1 / frame.span, frame.y) },
    uWater: { value: water },
  };
  // The deck of the stage reads the same map (`DECK_SHADOW`).
  DECK_SHADOW.uShadow.value = shadows.uShadow.value;
  DECK_SHADOW.uShadowFrame.value.copy(shadows.uShadowFrame.value);
  // The ground and the sea calculate the distance to the shore at each pixel, for the swash.
  const shore: ShoreUniforms = {
    uIsle: { value: new Vector4(plan.center[0], plan.center[1], plan.radii[0], plan.radii[1]) },
    uPoint: { value: new Vector4(plan.point[0], plan.point[1], plan.point[2], unit / 9) },
    uSpit: { value: new Vector3(plan.spit[0], plan.spit[1], plan.spit[2]) },
  };
  yield;
  const groundMaterial = islandMaterial(GROUND_VERTEX, GROUND_FRAGMENT, false, false);
  Object.assign(groundMaterial.uniforms, shadows, shore);
  const ground = part(groundGeometry(plan), groundMaterial, 'ground', -17);
  const seaMaterial = islandMaterial(SEA_VERTEX, SEA_FRAGMENT, false, false);
  // The reef lies at a distance from the shore that grows with the island, past the huts.
  const reef = { uReef: { value: ISLAND_WATER.reef.distance * unit } };
  Object.assign(seaMaterial.uniforms, shadows, shore, reef);
  const sea = part(seaGeometry(plan), seaMaterial, 'sea', -16);
  // A palm, a hut, a plant, or the lighthouse is solid until it hides a player.
  const see = new SeeThrough(
    yield* seePartsSteps(near.positions, near.sees, near.seeCount, ISLAND.seeCell),
  );
  const nearMesh = part(near.geometry(), nearMaterial(shadows, see.uniform), 'island-parts', -10);
  DETAIL_STARTS.set(nearMesh.geometry, detailStart);

  const gullMaterial = islandMaterial(GULL_VERTEX, FLAT_FRAGMENT);
  gullMaterial.side = DoubleSide;
  const gulls = part(gullGeometry(plan.center, unit, water), gullMaterial, 'gulls', -5);
  gulls.frustumCulled = false;
  gulls.userData['captureHidden'] = true;

  const island = new Group().add(sky, clouds, ground, sea, farIslands, boatMesh, nearMesh, gulls);
  island.userData[SEE_KEY] = see;
  return island;
}

/** The uniforms of the shadow map and of the height of the water, which three materials share. */
interface ShadowUniforms {
  /** The shadow map. */
  readonly uShadow: { value: DataTexture };
  /** The least x and z of the map, one divided by its side, and the height of its plane. */
  readonly uShadowFrame: { value: Vector4 };
  /** The height of the still water. */
  readonly uWater: { value: number };
}

/** The uniforms of the plan of the shore (`shoreAt()` of `scene/island-shaders.ts`). */
interface ShoreUniforms {
  /** The middle of the island (x, z), and its radii in x and in z. */
  readonly uIsle: { value: Vector4 };
  /** The rocky point (x, z, radius), and the island unit divided by 9. */
  readonly uPoint: { value: Vector4 };
  /** The root of the spit on the beach (x, z), and its half width. */
  readonly uSpit: { value: Vector3 };
}

/**
 * Gives the square of the shadow map: it holds the island, the point, and the pier with its huts,
 * with a margin for the length of the shadows.
 *
 * @param plan The plan of the land.
 * @param pier The plan of the pier.
 * @returns The square, with its plane at the foot of the stage.
 */
function shadowFrame(plan: IslandPlan, pier: PierPlan): ShadowFrame {
  const [cx, cz] = plan.center;
  const [a, b] = plan.radii;
  const [px, pz, pr] = plan.point;
  const reach = ISLAND_BUILDINGS.hut.side + 6;
  const xs = [cx - a - 3, cx + a + 3, px - pr - 4, ...pier.huts.map((hut) => hut[0] + reach)];
  const zs = [cz + b + 2, pz - pr - 6, ...pier.huts.map((hut) => hut[1] - reach)];
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const span = Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0);
  return { x: x0, z: z0, span, y: plan.floor };
}

/**
 * Makes the faces of the stage for the shadow map: the outline of its top with the cut corners,
 * and its sides down to the ground.
 *
 * @param plan The plan of the land.
 * @returns The faces. They cast a shadow, and no mesh shows them.
 */
function stageFaces(plan: IslandPlan): IslandFaces {
  const { half, floor } = plan;
  const cut = STAGE_CORNER_CUT * 2 * half;
  const outline: readonly (readonly [number, number])[] = [
    [half - cut, half],
    [half, half - cut],
    [half, cut - half],
    [half - cut, -half],
    [cut - half, -half],
    [-half, cut - half],
    [-half, half - cut],
    [cut - half, half],
  ];
  const list = new IslandFaces();
  const top = outline.map(([x, z]): Vec3 => [x, 0, z]);
  addBand(
    list,
    outline.map(([x, z]): Vec3 => [x, floor, z]),
    top,
    [1, 1, 1],
  );
  addCap(list, top, [0, 0, 0], [1, 1, 1]);
  return list;
}

/**
 * Makes the material of the near parts: the sway of the wind, the opacity of the see-through
 * objects, the patterns of the surfaces, and the leaves that the shader cuts from their strips.
 *
 * @param shadows The uniforms of the shadow map.
 * @param uSee The uniform of the opacities of the see-through objects.
 * @returns The material.
 */
function nearMaterial(shadows: ShadowUniforms, uSee: { value: DataTexture }): ShaderMaterial {
  const material = islandMaterial(NEAR_VERTEX, NEAR_FRAGMENT);
  material.side = DoubleSide;
  // The multisample target turns the alpha of a leaf into its cover, so the cut edge is smooth.
  material.alphaToCoverage = true;
  Object.assign(material.uniforms, shadows);
  material.uniforms['uSee'] = uSee;
  return material;
}

/**
 * Tells if a point lies in front of the stage in the view of the default camera, where a tall
 * plant near the camera hides the stage.
 *
 * @param half The half of the stage side.
 * @param x The x of the point.
 * @param z The z of the point.
 * @returns True for a point in the wedge in front of the stage.
 */
function inFront(half: number, x: number, z: number): boolean {
  return z > half - 1 && Math.abs(x) < half * 0.5 + 2 + (z - half) * 0.6;
}

/**
 * Adds the plants: wide low clumps with flowers and a fern in front of each front corner of the
 * stage, bushes and ferns at the sides and the back corners, banana plants behind them, plants at
 * the feet of the palms, the undergrowth of the grove, and tufts of beach grass. In front of the
 * stage, only low plants grow ({@link inFront}). A tall plant takes the cutaway.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 * @param palms The palms.
 */
function addPlantings(list: IslandFaces, plan: IslandPlan, palms: readonly Palm[]): void {
  const random = mulberry32(4321);
  const { half, unit } = plan;
  const at = (x: number, z: number): Vec3 => [x, groundAt(plan, x, z).y - 0.04, z];
  const banana = (x: number, z: number, size: number, seed: number): void => {
    list.anchor = [x, z, size * 0.5];
    addBanana(list, at(x, z), size, seed);
    list.anchor = NO_CUT;
  };
  for (const sign of [-1, 1]) {
    // Three wide low clumps of broad leaves with flowers in front of each front corner of the
    // stage, in a bottom corner of the default view, and a fern. They stay low, because the low
    // cameras of Cinematic mode pass here. A bush at each side and at each back corner, with a
    // banana plant behind the bush of the side.
    const tint = FLOWER_COLORS[0]!;
    addClump(list, at(sign * (half - 0.3), half + 2.7), 0.5, 10 + sign, 4, tint, 2.2);
    addClump(list, at(sign * (half + 2.4), half + 0.9), 0.7, 15 + sign, 4, tint, 1.9);
    addClump(list, at(sign * (half + 1.0), half + 3.8), 0.5, 12 + sign, 3, tint, 2.2);
    addFern(list, at(sign * (half + 2.2), half + 0.3), 0.7, 20 + sign);
    addBush(list, at(sign * (half + 1.2), -0.4), 0.85, 40 + sign, 4);
    addFern(list, at(sign * (half + 1.5), 1.2), 0.7, 45 + sign);
    addBush(list, at(sign * (half + 0.9), -half + 0.8), 0.7, 50 + sign, 2);
    banana(sign * (half + 2.9), -1.6 - sign * 0.5, 1.9, 30 + sign);
  }
  for (const palm of palms) {
    if (random() < 0.6) {
      const a = random() * Math.PI * 2;
      const x = palm.base[0] + Math.sin(a) * 0.8;
      const z = palm.base[2] + Math.cos(a) * 0.8;
      const kind = random();
      const size = random();
      if (stageDistance(half, x, z) > 0.8 && groundAt(plan, x, z).inland > 1.2) {
        if (kind < 0.3 && !inFront(half, x, z)) {
          banana(x, z, 1.5 + size, Math.floor(random() * 1e6));
        } else if (kind < 0.65) {
          addFern(list, at(x, z), 0.55 + 0.35 * size, Math.floor(random() * 1e6));
        } else {
          addBush(
            list,
            at(x, z),
            0.5 + 0.35 * size,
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
    const size = 0.35 + 0.3 * random();
    // No tuft grows near the stage, at the water, or on the boardwalk. A tuft grows only at the
    // foot of a palm, so that the open sand stays clean.
    const onWalk = z > half && Math.abs(x) < ISLAND.boardwalk.width / 2 + 0.3;
    const nearPalm = palms.some((palm) => Math.hypot(palm.base[0] - x, palm.base[2] - z) < 1.6);
    if (stageDistance(half, x, z) < 0.9 || ground.inland < 2.5 || onWalk || !nearPalm) {
      continue;
    }
    addGrass(list, [x, ground.y - 0.02, z], size, k);
  }
  // The undergrowth of the grove: ferns, bushes, and banana plants on the grass. No single plant
  // grows on the open sand in front of the stage.
  for (let k = 0; k < 40; k++) {
    const x = (random() - 0.5) * unit * 3.4;
    const z = half + unit * (0.8 + random() * 2.4);
    const ground = groundAt(plan, x, z);
    const kind = random();
    const size = random();
    if (stageDistance(half, x, z) < unit * 0.75 || ground.inland < 2 || Math.abs(x) < 1.6) {
      continue;
    }
    if (inFront(half, x, z)) {
      continue;
    }
    if (kind < 0.3) {
      banana(x, z, 1.6 + size * 0.9, 500 + k);
    } else if (kind < 0.6) {
      addFern(list, [x, ground.y - 0.04, z], 0.55 + 0.4 * size, 550 + k);
    } else {
      addBush(list, [x, ground.y - 0.04, z], 0.6 + 0.4 * size, 600 + k, Math.floor(random() * 5));
    }
  }
}

/**
 * Adds the plants and the boulders that frame the default view (`VENUE_VIEW` of
 * `scene/venue.ts`), as in `island-target.webp`: at each side of the boardwalk, in the bottom
 * corners of the view, two wide low clumps with flowers and round boulders. A clump and a banana
 * plant also grow at each side of the deck. The plants beside the boardwalk are low and stay in
 * each view. A camera in front of them looks over them at the stage.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 */
function addFramePlants(list: IslandFaces, plan: IslandPlan): void {
  const { half, unit } = plan;
  const [red, pink] = [FLOWER_COLORS[0]!, FLOWER_COLORS[1]!];
  const at = (x: number, z: number): Vec3 => [x, groundAt(plan, x, z).y - 0.04, z];
  // The distance of the group from the front edge of the stage: a little nearer to the stage than
  // the foot of the default view on the ground.
  const front = half + unit * 0.42;
  const side = ISLAND.boardwalk.width / 2;
  for (const sign of [-1, 1]) {
    // The right group stands a little nearer to the camera than the left group.
    const x = (out: number): number => sign * (side + out);
    const z = (back: number): number => front + back + (sign > 0 ? 0.25 : 0);
    const tint = sign < 0 ? red : pink;
    addClump(list, at(x(2.6), z(0.1)), 0.6, 851 + sign, 3, tint, 1.9);
    addClump(list, at(x(1.7), z(0.9)), 0.6, 841 + sign, 4, tint, 1.8);
    addRock(list, at(x(1.0), z(1.5)), 0.42, 811 + sign, 0.09, BOULDER.nearSplits);
    addRock(list, at(x(2.0), z(1.9)), 0.3, 831 + sign, 0.09, BOULDER.nearSplits);
    addRock(list, at(x(0.55), z(2.2)), 0.3, 821 + sign, 0.09, BOULDER.nearSplits);
    // The plants at the side of the deck. A banana plant takes the cutaway, because it is tall.
    const beside = sign * (half + 1.0);
    addClump(list, at(beside, 2.4), 0.75, 891 + sign, 4, sign < 0 ? pink : red);
    addFern(list, at(beside - sign * 0.1, 3.5), 0.6, 901 + sign);
    addRock(list, at(beside + sign * 0.5, 3.9), 0.4, 911 + sign, 0.09, BOULDER.nearSplits);
    list.anchor = [beside + sign * 0.7, 0.9, 0.8];
    addBanana(list, at(beside + sign * 0.7, 0.9), 1.7, 921 + sign);
    list.anchor = NO_CUT;
  }
}

/**
 * Adds the props of the beach: rocks on the point and at the shore, the steps of the stage, the
 * boardwalk, an outrigger canoe on the sand, surfboards and a parasol with a lounger beside the
 * stage, driftwood, coconuts under the palms, and starfish on the wet sand.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 * @param palms The palms.
 */
function addBeachProps(list: IslandFaces, plan: IslandPlan, palms: readonly Palm[]): void {
  const random = mulberry32(999);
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
  // A few rocks along the shore, and a few in the water of the lagoon behind the stage.
  for (const [x, z, size] of [
    [half + 3.2, -half - 1.2, 0.5],
    [-half - 2.4, -half - 2.6, 0.7],
    [half * 0.4, -half - unit * 0.62 - 1.6, 0.4],
    [-half * 0.9, -half - unit * 0.62 - 2.6, 0.55],
    [-unit * 0.2, -half - unit * 1.55, 0.8],
    [-unit * 0.32, -half - unit * 1.62, 0.45],
    [half + unit * 0.75, 1.5, 0.6],
  ] as const) {
    // A rock in deep water stands with its foot a little below the surface.
    const foot = Math.max(Math.min(floor(x, z), plan.water + 0.05), plan.water - size * 0.3);
    addRock(list, [x, foot, z], size, Math.floor(x * 100 + z));
  }
  // The steps at the front edge of the deck of the stage, and the boardwalk from their foot into
  // the grove, with low plants at its sides.
  const { width, length } = ISLAND.boardwalk;
  const end = half + unit * length;
  const top = half + DECK.nosing[1];
  addDeckSteps(list, [0, top], DECK.steps, floor);
  addBoardwalk(list, [0, top + DECK.steps.count * DECK.steps.depth + 0.03], [0, end], width, floor);
  for (let z = half + 1.4, k = 0; z < end - 0.6; z += 1.7 + random(), k++) {
    const sign = k % 2 === 0 ? -1 : 1;
    const x = sign * (width / 2 + 0.45 + 0.25 * random());
    if (random() < 0.5) {
      addBush(list, [x, floor(x, z) - 0.03, z], 0.4 + 0.12 * random(), 700 + k, 2);
    } else {
      addFern(list, [x, floor(x, z) - 0.03, z], 0.42 + 0.12 * random(), 700 + k);
    }
  }
  // The canoe on the sand at the back left, its bow toward the water.
  const cx = -(half + unit * 0.42);
  const cz = -(half - unit * 0.05);
  addCanoe(list, [cx, floor(cx, cz) - 0.04, cz], -2.6);
  // Three surfboards in the sand at the right of the stage.
  for (let k = 0; k < 3; k++) {
    const x = half + 2.2 + k * 0.62;
    const z = half - 1.6 + k * 0.25;
    list.anchor = [x, z, 0.8];
    addSurfboard(list, [x, floor(x, z), z], 0.35 + k * 0.12, 0.12 - k * 0.07, k);
  }
  // A parasol and a lounger on the beach behind the stage, at the left.
  const ux = -(half + unit * 0.16);
  const uz = -(half + unit * 0.3);
  list.anchor = [ux, uz, 1.3];
  addParasol(list, [ux, floor(ux, uz), uz], 2.4, [
    BUILDING_COLORS.clothCoral,
    BUILDING_COLORS.white,
  ]);
  addLounger(list, [ux + 1.0, floor(ux + 1.0, uz - 0.3), uz - 0.3], 0.5, BUILDING_COLORS.cloth);
  list.anchor = NO_CUT;
  // Driftwood at the back beach and at the front right.
  for (const [x, z, turn, size] of [
    [-half * 0.2, -half - unit * 0.34, 1.2, 1.9],
    [half + unit * 0.55, half + unit * 0.12, 0.5, 1.5],
  ] as const) {
    addDriftwood(list, [x, floor(x, z), z], turn, size);
  }
  // A few coconuts on the sand under the palms.
  for (const palm of palms) {
    if (random() < 0.3) {
      const a = random() * Math.PI * 2;
      const x = palm.base[0] + Math.sin(a) * (0.7 + random());
      const z = palm.base[2] + Math.cos(a) * (0.7 + random());
      if (stageDistance(half, x, z) > 0.5) {
        addCoconut(list, [x, floor(x, z) + 0.1, z], PLANT_COLORS.coconutRipe, 2);
      }
    }
  }
  // Starfish on the wet sand of the beach behind the stage.
  for (let k = 0; k < 6; k++) {
    const x = (random() - 0.5) * (half * 2 + unit);
    const back = -half - unit * ISLAND_LAND.back;
    const z = back + 0.5 + random() * 1.6;
    addStarfish(list, [x, floor(x, z) + 0.005, z], 0.09 + 0.05 * random(), random() * 6);
  }
}

/**
 * Adds the small things at the foot of the deck of the stage (`scene/island-stage.ts`): tufts of
 * beach grass at some posts of the sides and of the back, and a crab on the sand. The front of
 * the stage stays clear, so that no tuft hides a player.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 */
function addDeckFoot(list: IslandFaces, plan: IslandPlan): void {
  const random = mulberry32(1883);
  const { half } = plan;
  // A point at a distance out of the stage: on a side (sign of x), or behind the stage.
  const beside = (sign: number, along: number, out: number): Vec3 => {
    const x = sign === 0 ? along : sign * (half + out);
    const z = sign === 0 ? -half - out : along;
    return [x, groundAt(plan, x, z).y, z];
  };
  const spots: readonly (readonly [sign: number, share: number])[] = [
    [-1, -0.55],
    [-1, 0.1],
    [-1, 0.62],
    [1, -0.3],
    [1, 0.45],
    [0, -0.6],
    [0, -0.05],
    [0, 0.5],
  ];
  for (const [k, [sign, share]] of spots.entries()) {
    // Two tufts stand close together at each place.
    for (let i = 0; i < 2; i++) {
      const at = beside(sign, (share + 0.05 * i) * half, 0.16 + 0.3 * random());
      addGrass(list, [at[0], at[1] - 0.02, at[2]], 0.24 + 0.2 * random(), 950 + k * 2 + i);
    }
  }
  const crab = beside(1, half * 0.15, 0.8);
  addCrab(list, crab, 2.2);
}

/**
 * Adds the lanterns of the deck of the stage: one on each corner post. A lantern is low, so it
 * hides no player, and it stays in each view.
 *
 * @param list The triangles, with the bake of the shadows.
 * @param plan The plan of the land.
 */
function addDeckLanterns(list: IslandFaces, plan: IslandPlan): void {
  for (const spot of deckLanternSpots(plan.half * 2)) {
    addLantern(list, spot, ISLAND.lantern);
  }
}

/**
 * Sets the time of a frame of the island: the waves, the sway of the palms, the drift of the
 * clouds, the boats, the gulls, and the shadows of the leaves on the deck of the stage. The
 * opacity of the see-through objects follows the camera in {@link SeeThrough}.
 *
 * @param island The group of {@link createSunnyIslandSteps}.
 * @param timeSec The effect time, in seconds.
 */
export function setSunnyIslandFrame(island: Group, timeSec: number): void {
  DECK_SHADOW.uIslandTime.value = timeSec;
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
  }
}
