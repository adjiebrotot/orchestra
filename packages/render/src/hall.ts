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
 * The concert hall around the stage (design 4.5, hall). The values are parts of the hall unit
 * `h`, the stage side with a minimum (see {@link hallUnit}). The hall is a shoebox hall, as the
 * Golden Hall of Vienna or Boston Symphony Hall: a tall room with straight walls, the stage at
 * one end, and the audience in front of it. All its faces point into the hall, so a camera
 * outside the room sees through the near wall to the inside.
 */
export const HALL = {
  /** The smallest hall unit, in meters, so that a small stage still stands in a large hall. */
  minUnit: 9,
  /** The distance from the stage axis to a side wall. */
  halfWidth: 0.9,
  /** The length of the room, from the wall behind the stage to the wall at the audience end. */
  length: 3.04,
  /**
   * The middle of the room is this far in front of the stage center (+z). With the length, it puts
   * the wall behind the stage 0.64 units behind the stage center: about 1.7 m behind the back edge
   * of the stage outline of the layout, so that the stage is as deep as the orchestra and the choir
   * need, with no empty floor behind them (`docs/reference/hall-target.webp`). The wall at the
   * audience end stands behind the default camera, which is at about 1.9 stage sides.
   */
  centerZ: 0.88,
  /**
   * The curved front edge of the stage, as parts of the hall unit: how far the apex stands in
   * front of the stage outline of the layout, which holds the players, and how far the edge falls
   * back at each side wall. The arc keeps every footprint of the layout on the stage.
   */
  front: { apex: 0.108, sag: 0.37 },
  /** The height of the walls above the floor. */
  wallHeight: 1.5,
  /** The wanted width of a bay of a wall: a pilaster and a panel. */
  bay: 0.22,
  /**
   * The number of see-through bays of the floor plan ({@link hallBay}). The plan has
   * {@link HALL}.bayColumns columns across the room, and the rest of the bays along it.
   */
  segments: 36,
  /** The number of columns of the bays across the room. */
  bayColumns: 3,
  /** The height of the dark wainscot at the foot of the wall. */
  wainscot: 0.1,
  /** The balcony tiers: the height of the balcony floor, and its depth from the wall. */
  tiers: [
    { height: 0.42, depth: 0.12 },
    { height: 0.64, depth: 0.1 },
  ],
  /**
   * The height of the bottom and of the top of the tall windows above the balconies. The top of
   * the arch stays under the capitals of the order (`ORDER.top` of `scene/hall-order.ts`).
   */
  window: { bottom: 0.76, top: 1.12 },
  /** The height of the rail at the front of a balcony, above its floor. */
  railHeight: 0.05,
  /** The thickness of the slab of a balcony: the front of the balcony falls this far below its floor. */
  slab: 0.03,
  /** The size of a lamp on a rail, in meters: the shade of its sconce is a little higher. */
  lampSize: 0.26,
  /** The gilded plate behind a lamp on the wall, in meters: its width, its height, and its depth. */
  sconce: { width: 0.2, height: 0.42, depth: 0.07 },
  /** The height of a lamp on a rail above the top of the rail: the cap and the red cushion are under it. */
  lampLift: 0.015,
  /**
   * The lamps on the wall under the first balcony: their height above the floor, in hall units,
   * their size, in meters, and the half width of the part of the wall behind the stage that has no
   * lamp, in hall units. The default view sees the wall behind the stage above the orchestra, so
   * a lamp there floated above the players near the title of the first screen.
   */
  wallLamps: {
    height: 0.28,
    size: 0.12,
    backGap: 0.55,
  },
  /**
   * The radius of the soft glow around a lamp, in meters: on a rail, on the wall, and on a chandelier. The glow is a
   * disc that faces the camera, as the soft lamps of `mockup.png` and the out of focus lamps of
   * `scene.png`. The bloom alone gave a lamp of 0.14 m a halo of 1 to 2 pixels in the wide views.
   */
  glow: { rail: 0.45, wall: 0.7, chandelier: 0.9 },
  /**
   * The size of a cell of the solid parts of a bay for the see-through test, in meters. A bay
   * becomes see-through only where a seat row, a balcony, or an organ pipe of the bay hides a
   * player ({@link SeeThrough}). A cell of 0.5 m gave 8,800 boxes, and the test took 1.0 ms of
   * the main thread in each frame, because the rows of the stalls near the curved stage edge stand
   * in the view of the players. A cell of 1 m gives 1,950 boxes and 0.3 ms.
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
  /** The deep red brown wood of the wainscot at the foot of the walls, and of the skirt of the stage. */
  wood: '#4a1d10',
  /** The warm ivory plaster of the pilasters, the entablature, the attic, and the ceiling. */
  plaster: '#e9c69c',
  /** The red brown wood of the panelled wall behind the stage and of the fields of the walls. */
  shell: '#6c2c15',
  /** The deep red brown wood of the organ case, of the lower pilasters, and of the stage front. */
  caseWood: '#7a3418',
  /**
   * The rich orange brown wood of the slats at the stage end, lighter than the case, so that the
   * slat walls glow warm, as in `hall-target.webp`.
   */
  slat: '#bd5518',
  /** The gilded edges, beads, frames, and carving. */
  gold: '#d9a441',
  /** The cloth of the seats. */
  fabric: '#7d1b26',
  underside: '#120d0a',
  /** The light of a lamp, in linear values above 1, so that the bloom takes it. */
  lamp: [9, 5.2, 2.4],
} as const;

/**
 * The tone of the wood of the hall (design 4.5, hall). The target image of the hall
 * (`docs/reference/hall-target.webp`) shows a deep red brown wood on the slat walls, the organ case,
 * the skirt, and the boards. The change of the tone from one board to the next keeps the wood from
 * reading as one flat color.
 */
export const HALL_WOOD = {
  /**
   * The color factor of the boards of the stage, in linear values. It pulls the walnut of the
   * stage toward red brown and leaves the other venues alone.
   */
  stageTint: [1, 0.88, 0.8],
  /**
   * The color factor of the dark skirt of the choir risers, in linear values. It makes the skirt a
   * red brown wood with a board line every 0.3 m, so that the risers read as wood steps. The
   * other venues leave the skirt as it is.
   */
  stepTone: [2.6, 2.2, 1.9],
  /** The largest change of the tone from one slat of a slat wall to the next, as a factor. */
  slatTone: 0.22,
  /** The largest change of the hue from one slat to the next: the share of red against yellow. */
  slatHue: 0.12,
  /** The strength of the hidden lamp along the foot of a slat wall, in linear values. */
  slatGlow: 0.38,
  /** The height over which the light of that lamp falls to 1/e, in hall units. */
  slatReach: 0.13,
  /**
   * The wash of light on a slat wall, as a factor of the color of the wood: the light that grazes up
   * from the lit floor, the light that falls down from the ceiling, and a base along the height.
   */
  slatWash: { floor: 0.7, top: 0.42, base: 0.13 },
  /** The height over which the wash falls to 1/e: from the floor and from the ceiling, in hall units. */
  slatWashReach: [0.5, 0.25],
  /** The strength of the band of light that a polished slat catches, as a factor of the wash. */
  slatBand: 0.7,
} as const;

/**
 * The soft dark in the corners of the hall shell (design 4.5, hall), as the ambient occlusion of a
 * film render. The shell shader finds it from the height above the floor and the height under a
 * slab, so it costs no sample of the depth.
 */
export const HALL_AO = {
  /** The part of the light that the corner of a wall with the floor, a slab, or a ceiling loses. */
  corner: 0.5,
  /** The reach of the shade from the corner, in hall units. */
  reach: 0.05,
  /** The part of the light that the foot of a seat back loses, in the shade of its row. */
  seat: 0.5,
} as const;

/**
 * The look of the metal and of the cloth of the hall shell (design 4.5, hall). Gilding reflects the
 * lit stage as a highlight that moves with the view, and velvet is brighter at the edges.
 */
export const HALL_MATERIAL = {
  /** The light of the gilding at a flat angle, as a factor of its color and the light. */
  metalRim: 0.5,
  /** The strength of the highlight of the gilding, as a factor of its color and the light. */
  metalSheen: 2,
  /** The light that velvet adds at a flat angle, as a factor of its color and the light. */
  velvet: 0.5,
  /**
   * The glint of the gilding: the light of a tight lobe toward the ring of each chandelier, as a
   * factor of the color of the gold. The gilding sparkles and never looks wet or plastic.
   */
  metalGlint: 1.5,
} as const;

/**
 * The finish of the hall floor in the post effects (design 4.5, hall). The polished boards of the
 * target image of the hall (`docs/reference/hall-target.webp`) reflect the players and the lights,
 * and each foot and each chair leg has a soft dark contact shadow. Both are factors on the values of
 * the surface pass (`FLOOR_GLOSS`, `CONTACT_SHADE` of `scene/surface.ts`), for the hall only.
 */
export const HALL_FINISH = {
  /** The factor of the floor gloss of the hall. The other venues take 1 or 0. */
  floorGloss: 2,
  /** The factor of the strength and of the reach of the contact shade of the hall. */
  contactShade: 1.35,
} as const;

/**
 * The light of the hall shell, in the fragment shader: the light everywhere, the light from the
 * stage at the stage, the distance at which it halves (in hall units), and the light at the top of
 * the walls as a part of the light at the floor.
 */
export const HALL_LIGHT = {
  ambient: 0.055,
  glow: 1.1,
  glowReach: 0.45,
  top: 0.6,
  /**
   * The far fall of the light of the stage, in hall units: the light of the stage falls by the
   * factor e at this distance, in addition to the fall of the reach. The walls near the stage
   * glow, and the back of the room falls into a deep warm shade.
   */
  fall: 1.2,
  /**
   * The warm wash of the pipes of the organ from above, as a color. The pipes glow gold at their
   * tops, as in the target image, and the case below them stays darker.
   */
  organWash: [1.5, 0.9, 0.3],
  /**
   * The faint warm edge on the cap of each seat back, as a color. The rows of an empty house
   * read as velvet and not as a black hole. The edge falls with the distance from the stage
   * ({@link HALL_LIGHT}.fall), so the rows nearest to the camera fall into a deep warm shade.
   */
  seatEdge: [0.15, 0.068, 0.022],
  /**
   * The strength of the soft warm fall of the light on the red cloth of the seats, as a factor of
   * its color. A seat reads as rich red velvet in a soft fall of the light and never as a black
   * slab. The fall ends with the distance from the stage ({@link HALL_LIGHT}.fall).
   */
  seatGlow: 0.5,
  /**
   * The soft wash of the lamps of the three rows on the walls around them: its strength, and the
   * reach of its fall above and below a row, in hall units. The light reaches farther up than
   * down, so the upper order, the box fronts, and the walls above them glow warm and are never
   * black.
   */
  lampWash: [0.2, 0.5, 0.08],
  /**
   * The warm wash of the sconces and of the spill of the stage on the fronts of the boxes and of
   * the balconies, as a color factor of the pool color. The ivory reads as warm ivory and the
   * gilding catches the light, as in the target image, below the players in the rank of the light.
   */
  boxWash: 0.7,
  /**
   * The warm spill of the lit stage on the paneled skirt of its front, as a color factor. The
   * panels and the gilded bead read, as the lit stage edge of the target image.
   */
  apronSpill: 0.7,
  /**
   * The light of the ceiling: a faint warm base for the whole ceiling, so that the coffers read in
   * the dark, and the strength of the pool of each chandelier on it.
   */
  ceiling: [0.12, 0.6],
  /**
   * The warm wash of the lamps on the stage end, in linear values: the wall behind the players,
   * the case of the organ, and its ledge. The stage end ranks above the side walls.
   */
  endWash: 0.35,
  /**
   * The amber color of the light of the stage and of the lamps, and the dim amber color of the
   * room above. The target image of the hall (`docs/reference/hall-target.webp`) shows warm wood,
   * cream, and gold in amber light, with a room above the stage that is darker than the stage.
   * The earlier white light and its cool room made the plaster pale and cold.
   */
  warm: [1, 0.72, 0.42],
  cool: [0.42, 0.28, 0.17],
  /** The color and the strength of the pool of light around a lamp. */
  pool: [1.1, 0.62, 0.3],
  /**
   * The faint warm reflection of the room in the dark glass of the tall windows, in linear values.
   * The hall is at night, so no window gives a cool or a bright light.
   */
  moon: [0.03, 0.017, 0.007],
} as const;

/** The hall: the shell, and the lamps. */
interface HallData {
  /** The walls, the seats, and the balconies. */
  readonly shell: HallMesh;
  /** The small bright bodies of the lamps. */
  readonly lamps: HallMesh;
  /** Each lamp, for its glow. */
  readonly lampList: readonly HallLamp[];
  /** The heights of the three rows of lamps, for the pools of light. */
  readonly rows: readonly [number, number, number];
}

/**
 * Gives the hall unit: the stage side, but at least {@link HALL}.minUnit.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The hall unit `h`, in meters.
 */
export function hallUnit(stageSide: number): number {
  return Math.max(stageSide, HALL.minUnit);
}

/**
 * Gives the plan of the room for a stage (design 4.5, hall).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The plan, in meters, in the axes of the stage.
 */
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

/**
 * Gives the plan of the room on the floor for the shaders: the x and the z of its middle, and its
 * half width and half length.
 *
 * @param room The plan.
 * @returns The four values.
 */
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
 * Builds the hall around a stage in steps (design 4.5, hall): the four walls and the lamps on
 * them. The floor is a separate mesh. Each step adds one part, so that the build of the scene
 * runs in short tasks (design 7.2).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The steps, which return the shell and the lamps.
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
  // A sconce is a lamp on a gilded plate that stands on the wall. The direction goes from the wall
  // into the room.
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
    // The wall behind the stage has no lamp above the orchestra.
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

/**
 * Builds the hall around a stage in one call, as {@link buildHallSteps} does.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The shell and the lamps.
 */
export function buildHall(stageSide: number): HallData {
  return runAll(buildHallSteps(stageSide));
}

/**
 * The floor of the hall (design 4.5, hall): dark wood with the baked spill of the stage light. It
 * takes no light, because the lights cost 0.7 ms on the large floor at 2880 × 1800 on the
 * development Mac. The spill fades with the distance from the stage edge.
 */
export const HALL_FLOOR = {
  /** The floor far from the stage, in sRGB. In `mockup.png`, the dark floor has a value of 17. */
  far: '#2a1b12',
  /** The floor at the stage edge, in sRGB. In `mockup.png`, the floor below the lip has 36. */
  edge: '#3a2416',
  /**
   * The house light on the floor near a wall: the largest rise of the color, and the distance in
   * hall units at which it falls to a third.
   */
  house: [1.2, 0.25],
  /** The distance from the stage edge where the spill halves, in stage sides. */
  reach: 0.12,
  /**
   * The gloss of the polished floor: the reflection of the rim light on the stage axis
   * (`RIM_LIGHT` of scene/lights.ts), as a Blinn-Phong highlight with this exponent. In
   * `mockup.png`, the floor in front of the podium shows a warm smear of light from the stage.
   * The light stands behind the stage, so the default view sees its reflection in front of the
   * stage.
   */
  shine: 60,
  /** The light of the middle of the gloss, as a part of the color of the rim light. */
  gloss: 0.015,
} as const;

/** The light of the middle of a lamp glow, in linear values. */
export const GLOW_LIGHT: Rgb = [0.45, 0.2, 0.075];

/**
 * Gives the bay of the hall that holds a point on the floor. The bays are the cells of a grid
 * over the floor plan: {@link HALL}.bayColumns columns across the room, and bands along it. A
 * bay is one see-through object ({@link SeeThrough}).
 *
 * @param unit The hall unit.
 * @param x The x of the point.
 * @param z The z of the point.
 * @returns The index of the bay, from 0 to {@link HALL}.segments - 1. The bays count from the
 *   wall behind the stage toward +z, and in each band from the left wall toward +x.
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

/**
 * Creates the material of the shell: the panels, the seats, and the light of each pixel
 * ({@link SHELL_FRAGMENT}), with the opacity of the bay.
 *
 * @param room The plan.
 * @param rows The heights of the three rows of lamps.
 * @param slots The slots of the lamps in the ceiling ({@link slotAims}).
 * @param uSee The uniform of the opacities of the bays.
 * @returns The material. It takes no light of the scene.
 */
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

/**
 * Sets the size of the lamp glows for the drawing buffer of a frame (design 4.5, hall). The
 * opacity of each bay follows the camera in {@link SeeThrough}.
 *
 * @param hall The group of {@link createHall}.
 * @param pixels The height of the drawing buffer, in pixels, for the size of the lamp glows.
 */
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

/**
 * Makes a geometry of a hall mesh.
 *
 * @param mesh The positions and the colors.
 * @param bays The bay of each corner.
 * @returns The geometry.
 */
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

/**
 * Gives the box of the room for the room haze: the low corner and the high corner, in meters. The
 * floor is at the bottom, and the ceiling is at the top.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The low corner and the high corner.
 */
export function hallShell(stageSide: number): readonly [Vec3, Vec3] {
  const room = hallRoom(stageSide);
  return [
    [room.x0, room.floorY, room.z0],
    [room.x1, room.top, room.z1],
  ];
}

/**
 * Creates the hall around a stage in steps (design 4.5, hall, and 7.2): the floor, the shell with
 * its baked light, the lamps, and their glows. They take no light and cast no shadow, so they cost
 * one draw call each and no light math.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The steps, which return a group with the floor, the shell, and the lamps.
 */
export function* createHallSteps(stageSide: number): Steps<Group> {
  const data = yield* buildHallSteps(stageSide);
  yield;
  const room = hallRoom(stageSide);
  const unit = room.unit;
  const bayOf = (x: number, z: number): number => hallBay(unit, x, z);
  // A face that stays solid in each view has no bay: the walls, the ceiling, the chandeliers, and
  // the ornaments on a wall.
  const baysOf = (mesh: HallMesh): Float32Array =>
    Float32Array.from({ length: mesh.anchors.length / 2 }, (_, k) => {
      if (isFixedKind(mesh.kinds[k] ?? 0)) {
        return -1;
      }
      return bayOf(mesh.anchors[k * 2] ?? 0, mesh.anchors[k * 2 + 1] ?? 0);
    });
  // A bay hides a player where its seats, balconies, or organ stand. The walls and the ceiling
  // face into the hall, so a camera outside never sees them, and they take no part.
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

/**
 * Creates the hall around a stage in one call, as {@link createHallSteps} does.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns A group with the floor, the shell, and the lamps.
 */
export function createHall(stageSide: number): Group {
  return runAll(createHallSteps(stageSide));
}
