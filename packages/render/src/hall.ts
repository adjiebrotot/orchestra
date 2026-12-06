import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import type { DataTexture } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { runAll } from '@pawchestra/core/score/steps.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { srgb } from '@pawchestra/core/models/mesh.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import { createFloor } from './hall-floor.ts';
import { addSconce, createGlows, lampMaterial } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { TriangleList } from './hall-mesh.ts';
import type { HallMesh } from './hall-mesh.ts';
import { BALCONY, addBalconies, balconyStations } from './hall-balcony.ts';
import { addBoxesSteps, boxUniforms } from './hall-boxes.ts';
import { addCeiling, ceilingPlan, ceilingUniforms } from './hall-ceiling.ts';
import { nameUniforms } from './hall-names.ts';
import { frontCenter, stageFront } from './hall-front.ts';
import { ORGAN, addOrgan, organUniforms } from './hall-organ.ts';
import { addOrder, orderUniforms } from './hall-order.ts';
import { addWalls, oddBays, roomCenter } from './hall-room.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { SEAT_PITCH, addCarpets, addStalls } from './hall-seats.ts';
import { SPLAY, addSplay } from './hall-splay.ts';
import { SKIRT, addApron, apronHeight } from './hall-apron.ts';
import { HALL_SLOTS, slotAims, slotLamps } from './hall-slots.ts';
import type { SlotAim } from './hall-slots.ts';
import {
  CHANDELIER_SLOTS,
  FIXED_KIND,
  HALL_KIND,
  LAMP_SLOTS,
  SHELL_FRAGMENT,
  SHELL_VERTEX,
  isFixedKind,
} from './hall-shader.ts';
import { addWallBox, addWallPilasters } from './hall-pilaster.ts';
import { addStatues } from './hall-statues.ts';
import { STAGE_WALL, addStageWall, stageDoorBay } from './hall-stage-wall.ts';
import { SEE_KEY, SeeThrough, seePartsSteps } from './see-through.ts';

/**
 * The concert hall around the stage (design 4.5, hall), in hall units `h` ({@link hallUnit}): a
 * shoebox hall as the Golden Hall of Vienna or Boston Symphony Hall. All faces point into the
 * hall, so a camera outside sees through the near wall.
 */
export const HALL = {
  /** In meters, so that a small stage still stands in a large hall. */
  minUnit: 9,
  halfWidth: 0.9,
  length: 3.04,
  /**
   * The middle of the room in front of the stage center (+z). With `length`, the wall behind the
   * stage stands about 1.7 m behind the stage outline (`docs/reference/hall-target.webp`), and the
   * wall at the audience end stands behind the default camera at about 1.9 stage sides.
   */
  centerZ: 0.88,
  /**
   * How far the apex stands in front of the stage outline, and how far the edge falls back at each
   * side wall. The arc keeps every footprint of the layout on the stage.
   */
  front: { apex: 0.108, sag: 0.37 },
  wallHeight: 1.5,
  bay: 0.22,
  /** The number of see-through bays of the floor plan ({@link hallBay}). */
  segments: 36,
  bayColumns: 3,
  wainscot: 0.1,
  tiers: [
    { height: 0.42, depth: 0.12 },
    { height: 0.64, depth: 0.1 },
  ],
  /** The top of the arch stays under the capitals of the order (`ORDER.top`). */
  window: { bottom: 0.76, top: 1.12 },
  /** Above the balcony floor. */
  railHeight: 0.05,
  /** The thickness of the slab of a balcony, below its floor. */
  slab: 0.03,
  /** In meters. */
  lampSize: 0.26,
  /** The gilded plate behind a lamp on the wall, in meters. */
  sconce: { width: 0.2, height: 0.42, depth: 0.07 },
  /** Above the top of the rail, above the cap and the red cushion. */
  lampLift: 0.015,
  /**
   * `height` and `backGap` are in hall units, and `size` is in meters. The wall behind the stage
   * has no lamp within `backGap`, because a lamp there floated above the players near the title of
   * the first screen.
   */
  wallLamps: {
    height: 0.28,
    size: 0.12,
    backGap: 0.55,
  },
  /**
   * The radius of the soft glow around a lamp, in meters, as in `mockup.png` and `scene.png`. The
   * bloom alone gave a lamp of 0.14 m a halo of 1 to 2 pixels in the wide views.
   */
  glow: { rail: 0.45, wall: 0.7, chandelier: 0.9 },
  /**
   * The cell size of the see-through test ({@link SeeThrough}), in meters. A cell of 0.5 m gave
   * 8,800 boxes and 1.0 ms a frame; a cell of 1 m gives 1,950 boxes and 0.3 ms.
   */
  seeCell: 1,
  /**
   * The least and the largest opacity of a bay that hides a player. A ghost of the dark seats and
   * balconies showed as blocks over the reflections of the polished floor, so the bay fades out
   * fully.
   */
  seeOpacity: [0, 0],
} as const;

/** The colors of the hall, as sRGB (design 4.5, scene colors). */
export const HALL_COLORS = {
  wood: '#4a1d10',
  plaster: '#e9c69c',
  /** The wood of the panelled wall behind the stage and of the fields of the walls. */
  shell: '#6c2c15',
  caseWood: '#7a3418',
  /** Lighter than the case, so that the slat walls glow warm, as in `hall-target.webp`. */
  slat: '#bd5518',
  gold: '#d9a441',
  fabric: '#7d1b26',
  underside: '#120d0a',
  /** In linear values above 1, so that the bloom takes it. */
  lamp: [9, 5.2, 2.4],
} as const;

/** The tone of the wood of the hall (design 4.5, hall; `docs/reference/hall-target.webp`). */
export const HALL_WOOD = {
  /** In linear values. It pulls the walnut of the stage toward red brown for the hall only. */
  stageTint: [1, 0.88, 0.8],
  /** In linear values. It makes the dark skirt of the choir risers read as red brown wood steps for the hall only. */
  stepTone: [2.6, 2.2, 1.9],
  slatTone: 0.22,
  /** The share of red against yellow from one slat to the next. */
  slatHue: 0.12,
  /** In linear values, for the hidden lamp along the foot of a slat wall. */
  slatGlow: 0.38,
  /** The height over which that lamp falls to 1/e, in hall units. */
  slatReach: 0.13,
  /** As a factor of the color of the wood: from the floor, from the ceiling, and a base. */
  slatWash: { floor: 0.7, top: 0.42, base: 0.13 },
  /** The height over which the wash falls to 1/e, from the floor and from the ceiling, in hall units. */
  slatWashReach: [0.5, 0.25],
  /** As a factor of the wash. */
  slatBand: 0.7,
} as const;

/** The soft dark in the corners of the hall shell (design 4.5, hall), with no sample of the depth. */
export const HALL_AO = {
  corner: 0.5,
  /** In hall units. */
  reach: 0.05,
  seat: 0.5,
} as const;

/** The look of the metal and of the cloth of the hall shell (design 4.5, hall). */
export const HALL_MATERIAL = {
  metalRim: 0.5,
  metalSheen: 2,
  velvet: 0.5,
  /**
   * Toward the ring of each chandelier, as a factor of the color of the gold, so the gilding
   * sparkles and never looks wet or plastic.
   */
  metalGlint: 1.5,
} as const;

/**
 * The finish of the hall floor in the post effects (design 4.5, hall;
 * `docs/reference/hall-target.webp`). Both are factors on `FLOOR_GLOSS` and `CONTACT_SHADE` of
 * `surface.ts`, for the hall only.
 */
export const HALL_FINISH = {
  floorGloss: 2,
  contactShade: 1.35,
} as const;

/**
 * The light of the hall shell: `glowReach` is the half-distance in hall units, and `top` is the
 * light at the top of the walls as a part of the light at the floor.
 */
export const HALL_LIGHT = {
  ambient: 0.055,
  glow: 1.1,
  glowReach: 0.45,
  top: 0.6,
  /** In hall units: the light of the stage falls by the factor e at this distance, in addition to `glowReach`. */
  fall: 1.2,
  /** In linear values. It lights the tops of the pipes while the case below stays darker. */
  organWash: [1.5, 0.9, 0.3],
  /** In linear values. It keeps the rows of an empty house from reading as a black hole. */
  seatEdge: [0.15, 0.068, 0.022],
  /** As a factor of the seat color, so a seat reads as red velvet and not as a black slab. */
  seatGlow: 0.5,
  /** The strength, and the reach above and below a row, in hall units. */
  lampWash: [0.2, 0.5, 0.08],
  /** As a factor of the pool color, on the fronts of the boxes and of the balconies. */
  boxWash: 0.7,
  apronSpill: 0.7,
  /** The warm base of the ceiling, and the strength of the pool of each chandelier. */
  ceiling: [0.12, 0.6],
  /** In linear values, so the stage end ranks above the side walls. */
  endWash: 0.35,
  /**
   * The linear amber light of the stage and of the room above (`docs/reference/hall-target.webp`).
   * The earlier white light and its cool room made the plaster pale and cold.
   */
  warm: [1, 0.72, 0.42],
  cool: [0.42, 0.28, 0.17],
  pool: [1.1, 0.62, 0.3],
  /** In linear values. The hall is at night, so no window gives a cool or a bright light. */
  moon: [0.03, 0.017, 0.007],
} as const;

interface HallData {
  readonly shell: HallMesh;
  readonly lamps: HallMesh;
  readonly lampList: readonly HallLamp[];
  readonly rows: readonly [number, number, number];
}

/** In meters. */
export function hallUnit(stageSide: number): number {
  return Math.max(stageSide, HALL.minUnit);
}

/** Gives the plan of the room in meters (design 4.5, hall; `stageSide` in meters). */
export function hallRoom(stageSide: number): HallRoom {
  const unit = hallUnit(stageSide);
  const floorY = -STAGE_THICKNESS;
  const halfX = HALL.halfWidth * unit;
  const halfZ = (HALL.length * unit) / 2;
  const centerZ = HALL.centerZ * unit;
  const bay = HALL.bay * unit;
  return {
    unit,
    floorY,
    top: floorY + HALL.wallHeight * unit,
    stageWallTop: floorY + STAGE_WALL.height * unit,
    x0: -halfX,
    x1: halfX,
    z0: centerZ - halfZ,
    z1: centerZ + halfZ,
    front: stageFront(stageSide / 2 + HALL.front.apex * unit, halfX, HALL.front.sag * unit),
    tiers: HALL.tiers.map((tier) => ({
      floor: floorY + tier.height * unit,
      underside: floorY + (tier.height - HALL.slab) * unit,
      rail: floorY + (tier.height + HALL.railHeight) * unit,
      depth: tier.depth * unit,
    })),
    bayWidth: [(2 * halfZ) / oddBays(2 * halfZ, bay), (2 * halfX) / oddBays(2 * halfX, bay)],
  };
}

function roomPlan(room: HallRoom): [number, number, number, number] {
  const [x, z] = roomCenter(room);
  return [x, z, (room.x1 - room.x0) / 2, (room.z1 - room.z0) / 2];
}

/** The heights of the lamp rows, in meters: the wall, and the two rails. */
function lampRows(room: HallRoom): [number, number, number] {
  const [low, high] = room.tiers;
  return [
    room.floorY + HALL.wallLamps.height * room.unit,
    (low?.rail ?? 0) + HALL.lampSize + HALL.lampLift * room.unit,
    (high?.rail ?? 0) + HALL.lampSize + HALL.lampLift * room.unit,
  ];
}

/**
 * Builds the hall in steps so that the build runs in short tasks (design 4.5, hall; design 7.2).
 * `stageSide` is in meters.
 */
export function* buildHallSteps(stageSide: number): Steps<HallData> {
  const room = hallRoom(stageSide);
  const shell = new TriangleList();
  const palette: HallPalette = {
    wood: srgb(HALL_COLORS.wood),
    gold: srgb(HALL_COLORS.gold),
    fabric: srgb(HALL_COLORS.fabric),
    dark: srgb(HALL_COLORS.underside),
    plaster: srgb(HALL_COLORS.plaster),
    shell: srgb(HALL_COLORS.shell),
    caseWood: srgb(HALL_COLORS.caseWood),
    slat: srgb(HALL_COLORS.slat),
  };
  addWalls(shell, room, palette);
  yield;
  addStageWall(shell, room, palette);
  yield;
  addWallPilasters(shell, room, palette);
  yield;
  addOrder(shell, room, palette);
  yield;
  addStatues(shell, room, palette);
  yield;
  addBalconies(shell, room, palette);
  yield;
  addOrgan(shell, room, palette);
  yield;
  addSplay(shell, room, palette);
  yield;
  addStalls(shell, room, palette);
  yield;
  addCarpets(shell, room, palette);
  yield;
  addApron(shell, room, palette);
  yield;

  const lamps = new TriangleList();
  const lampList: HallLamp[] = [];
  const lampColor: Rgb = [...HALL_COLORS.lamp];
  const rows = lampRows(room);
  const [bayZ, bayX] = room.bayWidth;
  const low = HALL.wallLamps;
  const inset = low.size;
  const sconce = (x: number, z: number, inward: readonly [number, number]): void => {
    const center: Vec3 = [x, rows[0], z];
    lampList.push({ center, glow: HALL.glow.wall });
    addSconce(lamps, center, low.size, { inward, reach: inset }, lampColor);
    const at: readonly [number, number] = [x - inward[0] * inset, z - inward[1] * inset];
    const plate = HALL.sconce;
    const span: readonly [number, number] = [
      rows[0] - plate.height / 2,
      rows[0] + plate.height / 2,
    ];
    const look = [palette.gold, HALL_KIND.ornament + FIXED_KIND, false] as const;
    addWallBox(shell, { at, inward }, [plate.width / 2, plate.depth], span, look);
  };
  for (const [index, tier] of room.tiers.entries()) {
    for (const [x, z] of balconyStations(room, tier)) {
      const center: Vec3 = [x, rows[index + 1] ?? 0, z];
      lampList.push({ center, glow: HALL.glow.rail });
      addSconce(lamps, center, HALL.lampSize, { foot: tier.rail }, lampColor);
    }
  }
  // The boxes at the start of each side wall have their own lamps.
  yield* addBoxesSteps(shell, lamps, lampList, room, palette, lampColor, HALL.glow.rail);
  for (let k = SPLAY.bays + BALCONY.boxBays; k * bayZ < room.z1 - room.z0 - 1e-6; k++) {
    const z = room.z0 + (k + 0.5) * bayZ;
    sconce(room.x0 + inset, z, [1, 0]);
    sconce(room.x1 - inset, z, [-1, 0]);
  }
  for (let k = 0; k * bayX < room.x1 - room.x0 - 1e-6; k++) {
    const x = room.x0 + (k + 0.5) * bayX;
    sconce(x, room.z1 - inset, [0, -1]);
    if (Math.abs(x) >= low.backGap * room.unit) {
      sconce(x, room.z0 + inset, [0, 1]);
    }
  }
  yield;
  addCeiling(
    shell,
    {
      bodies: lamps,
      list: lampList,
      color: lampColor,
      radius: HALL.lampSize * 0.6,
      glow: HALL.glow.chandelier,
    },
    room,
    palette,
  );
  yield;
  const shellMesh = shell.build();
  yield;
  return { shell: shellMesh, lamps: lamps.build(), lampList, rows };
}

export function buildHall(stageSide: number): HallData {
  return runAll(buildHallSteps(stageSide));
}

/**
 * The floor of the hall (design 4.5, hall). It takes no scene light, because the lights cost
 * 0.7 ms on the large floor at 2880 × 1800 on the development Mac.
 */
export const HALL_FLOOR = {
  /** In sRGB. In `mockup.png`, the dark floor has a value of 17. */
  far: '#2a1b12',
  /** In sRGB. In `mockup.png`, the floor below the lip has 36. */
  edge: '#3a2416',
  /** The largest rise near a wall, and the distance in hall units at which it falls to a third. */
  house: [1.2, 0.25],
  /** The distance from the stage edge where the spill halves, in stage sides. */
  reach: 0.12,
  /** The Blinn-Phong exponent of the rim light reflection (`RIM_LIGHT` of `lights.ts`, `mockup.png`). */
  shine: 60,
  /** As a part of the color of the rim light. */
  gloss: 0.015,
} as const;

/** In linear values. */
export const GLOW_LIGHT: Rgb = [0.45, 0.2, 0.075];

/**
 * Gives the see-through bay index (0 to {@link HALL}.segments - 1) for a point on the floor,
 * counted from the wall behind the stage toward +z and from the left wall toward +x.
 */
export function hallBay(unit: number, x: number, z: number): number {
  const columns = HALL.bayColumns;
  const bands = HALL.segments / columns;
  const halfX = HALL.halfWidth * unit;
  const length = HALL.length * unit;
  const back = HALL.centerZ * unit - length / 2;
  const column = Math.floor(((x + halfX) / (2 * halfX)) * columns);
  const band = Math.floor(((z - back) / length) * bands);
  return (
    Math.min(bands - 1, Math.max(0, band)) * columns + Math.min(columns - 1, Math.max(0, column))
  );
}

function shellMaterial(
  room: HallRoom,
  rows: readonly [number, number, number],
  slots: readonly SlotAim[],
  uSee: { value: DataTexture },
): ShaderMaterial {
  const light = HALL_LIGHT;
  const { unit, floorY } = room;
  const [low, high] = room.tiers;
  const ceiling = ceilingPlan(room);
  const material = new ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: SHELL_FRAGMENT,
    vertexColors: true,
    uniforms: {
      uSee,
      ...orderUniforms(room),
      ...boxUniforms(room),
      ...ceilingUniforms(room),
      ...nameUniforms(room),
      uRoom: { value: new Vector4(...roomPlan(room)) },
      uBay: { value: new Vector2(...room.bayWidth) },
      uUnit: { value: unit },
      uSeat: { value: SEAT_PITCH },
      uCoffer: { value: new Vector2(...ceiling.coffer) },
      uSlots: {
        value: Array.from(
          { length: LAMP_SLOTS },
          (_, k) => new Vector4(...(slots[k] ?? [1e6, 1e6, 0, 0])),
        ),
      },
      uSlotSize: {
        value: new Vector4(
          HALL_SLOTS.half[0] * unit,
          HALL_SLOTS.half[1] * unit,
          HALL_SLOTS.lens,
          HALL_SLOTS.inside,
        ),
      },
      uSlotLens: { value: new Vector3(...HALL_SLOTS.lensLight) },
      uChand: {
        value: Array.from(
          { length: CHANDELIER_SLOTS },
          (_, k) => new Vector2(...(ceiling.chandeliers[k] ?? [1e6, 1e6])),
        ),
      },
      ...organUniforms(),
      uFloorY: { value: floorY },
      uWallHeight: { value: HALL.wallHeight },
      uGlow: { value: new Vector4(light.glow, light.glowReach, light.ambient, light.fall) },
      uTop: { value: light.top },
      uRows: { value: new Vector3(...rows) },
      uOrganWash: { value: new Vector3(...light.organWash) },
      uSeatEdge: { value: new Vector3(...light.seatEdge) },
      uSeatGlow: { value: light.seatGlow },
      uGlint: { value: HALL_MATERIAL.metalGlint },
      uLampWash: { value: new Vector3(...light.lampWash) },
      uBoxWash: { value: light.boxWash },
      uApronSpill: { value: light.apronSpill },
      uCeilingLight: { value: new Vector2(...light.ceiling) },
      uEndWash: { value: light.endWash },
      uOrgan: {
        value: new Vector2(floorY + ORGAN.base * unit, (ORGAN.halfWidth + 0.2) * unit),
      },
      uWindow: { value: new Vector2(HALL.window.bottom * unit, HALL.window.top * unit) },
      uMoon: { value: new Vector3(...HALL_LIGHT.moon) },
      uSpans: {
        value: [
          new Vector2(HALL.wainscot * unit, (low?.underside ?? 0) - floorY),
          new Vector2((low?.rail ?? 0) - floorY, (high?.underside ?? 0) - floorY),
          new Vector2((high?.rail ?? 0) - floorY, HALL.wallHeight * unit),
        ],
      },
      uWarm: { value: new Vector3(...light.warm) },
      uCool: { value: new Vector3(...light.cool) },
      uGold: { value: new Vector3(...srgb(HALL_COLORS.gold)) },
      uWood: { value: new Vector3(...srgb(HALL_COLORS.wood)) },
      uPlaster: { value: new Vector3(...srgb(HALL_COLORS.plaster)) },
      uShell: { value: new Vector3(...srgb(HALL_COLORS.shell)) },
      uStageWall: {
        value: new Vector4(
          room.stageWallTop - floorY,
          stageDoorBay(Math.round((room.x1 - room.x0) / room.bayWidth[1])),
          STAGE_WALL.door.height * unit,
          STAGE_WALL.door.half * unit,
        ),
      },
      uFront: {
        value: new Vector3(apronHeight(room), ORGAN.ledge.height * unit, SKIRT.plinth.height),
      },
      uArc: { value: new Vector2(frontCenter(room.front), room.front.radius) },
      uStageBand: { value: new Vector2(STAGE_WALL.cornice * unit, STAGE_WALL.frieze * unit) },
      uFabric: { value: new Vector3(...srgb(HALL_COLORS.fabric)) },
      uPoolColor: { value: new Vector3(...light.pool) },
      uAo: { value: new Vector3(HALL_AO.corner, HALL_AO.reach, HALL_AO.seat) },
      uMat: {
        value: new Vector3(HALL_MATERIAL.metalRim, HALL_MATERIAL.metalSheen, HALL_MATERIAL.velvet),
      },
      uWoodTone: {
        value: new Vector4(
          HALL_WOOD.slatTone,
          HALL_WOOD.slatHue,
          HALL_WOOD.slatGlow,
          HALL_WOOD.slatReach,
        ),
      },
      uSlatWash: {
        value: new Vector4(
          HALL_WOOD.slatWash.floor,
          HALL_WOOD.slatWash.top,
          HALL_WOOD.slatWash.base,
          HALL_WOOD.slatBand,
        ),
      },
      uSlatReach: { value: new Vector2(...HALL_WOOD.slatWashReach) },
    },
  });
  material.allowOverride = false;
  material.alphaToCoverage = true;
  return material;
}

/** Sets the drawing buffer height `pixels` for the size of the lamp glows (design 4.5, hall). */
export function setHallCamera(hall: Group, pixels: number): void {
  for (const child of hall.children) {
    if (
      (child instanceof Mesh || child instanceof Points) &&
      child.material instanceof ShaderMaterial
    ) {
      const uniforms = child.material.uniforms;
      const height = uniforms['uPixels'];
      if (height) {
        height.value = pixels;
      }
    }
  }
}

function hallGeometry(mesh: HallMesh, bays: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new BufferAttribute(mesh.colors, 3));
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('kind', new BufferAttribute(mesh.kinds, 1));
  geometry.setAttribute('local', new BufferAttribute(mesh.locals, 1));
  geometry.setAttribute('see', new BufferAttribute(bays, 1));
  geometry.setAttribute('anchor', new BufferAttribute(mesh.anchors, 2));
  return geometry;
}

/** Gives the low corner and the high corner of the room for the room haze, in meters (`stageSide` in meters). */
export function hallShell(stageSide: number): readonly [Vec3, Vec3] {
  const room = hallRoom(stageSide);
  return [
    [room.x0, room.floorY, room.z0],
    [room.x1, room.top, room.z1],
  ];
}

/**
 * Creates the hall in steps (`stageSide` in meters; design 4.5, hall, and 7.2). The meshes take no
 * light and cast no shadow, so they cost one draw call each.
 */
export function* createHallSteps(stageSide: number): Steps<Group> {
  const data = yield* buildHallSteps(stageSide);
  yield;
  const room = hallRoom(stageSide);
  const unit = room.unit;
  const bayOf = (x: number, z: number): number => hallBay(unit, x, z);
  const baysOf = (mesh: HallMesh): Float32Array =>
    Float32Array.from({ length: mesh.anchors.length / 2 }, (_, k) => {
      if (isFixedKind(mesh.kinds[k] ?? 0)) {
        return -1;
      }
      return bayOf(mesh.anchors[k * 2] ?? 0, mesh.anchors[k * 2 + 1] ?? 0);
    });
  // The walls and the ceiling face into the hall, so a camera outside never sees them, and they
  // take no part.
  const shellBays = baysOf(data.shell);
  yield;
  const parts = yield* seePartsSteps(
    data.shell.positions,
    shellBays,
    HALL.segments,
    HALL.seeCell,
    (corner) => !isFixedKind(data.shell.kinds[corner] ?? 0),
  );
  const see = new SeeThrough(parts, HALL.seeOpacity);
  const plan = roomPlan(room);
  const shell = new Mesh(
    hallGeometry(data.shell, shellBays),
    shellMaterial(room, data.rows, slotAims(stageSide, slotLamps(room, stageSide)), see.uniform),
  );
  yield;
  const lamps = new Mesh(
    hallGeometry(data.lamps, baysOf(data.lamps)),
    lampMaterial(plan, see.uniform),
  );
  yield;
  const floor = createFloor(stageSide, HALL_FLOOR, room, data.rows, HALL_LIGHT.pool);
  const hall = new Group().add(
    floor,
    shell,
    lamps,
    createGlows(data.lampList, plan, GLOW_LIGHT, see.uniform, bayOf),
  );
  hall.userData[SEE_KEY] = see;
  return hall;
}

export function createHall(stageSide: number): Group {
  return runAll(createHallSteps(stageSide));
}
