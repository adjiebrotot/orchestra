import { Group, Mesh, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';

import { srgb } from '@pawchestra/core/models/mesh.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { FloorPoint } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { loftSurface } from './wood-hall-loft.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';
import { WOOD_KIND, WoodHallFaces } from './wood-hall-mesh.ts';
import type { FaceLook, WoodKind } from './wood-hall-mesh.ts';
import {
  WOOD_ORGAN,
  WOOD_ORGAN_BACK,
  organBackGrid,
  organBaseGrid,
  organCaseGrid,
  organPipes,
  pipeGrid,
} from './wood-hall-organ.ts';
import { WOOD_ROOM, planPoint, woodHallUnit } from './wood-hall-room.ts';
import { gridOccluder, gridShares, lightShare } from './wood-hall-shade.ts';
import type { Occluder } from './wood-hall-shade.ts';
import { WOOD_HALL_FRAGMENT, WOOD_HALL_VERTEX } from './wood-hall-shader.ts';
import {
  COVE_SIDES,
  DOWNLIGHT_LAYERS,
  WOOD_PLINTH,
  WOOD_SHELLS,
  coveDistances,
  downlightSpots,
  plinthGrid,
  roomHeart,
  shellGrid,
} from './wood-hall-shells.ts';
import type { ShellLayer } from './wood-hall-shells.ts';
import { WOOD_SEATS, stallSeats, terraceRows } from './wood-hall-terraces.ts';
import { addTiers } from './wood-hall-tiers.ts';
import type { SeatPlace, TerraceRow } from './wood-hall-terraces.ts';
import { addStageLip } from './wood-hall-stage.ts';

export { woodHallStage } from './wood-hall-stage.ts';

/** The colors of the wood hall, as sRGB (design 4.5, wood hall). */
export const WOOD_HALL_COLORS = {
  /** Light maple. Each shell changes it a little (`WOOD_HALL.tone`). */
  shell: '#b8721a',
  /** The thin edge and the back of a shell. */
  edge: '#8a4f22',
  plaster: '#e6ddd2',
  seat: '#b85a32',
  cushion: '#a24a29',
  /** The seats of the side terraces: a muted warm brown with lit tops, as in the app image. */
  balconySeat: '#b48c78',
  balconyCushion: '#a47a66',
  deck: '#6f4a2c',
  floor: '#a8784a',
  tin: '#a8742e',
  slat: '#a8693a',
  tier: '#c98a4e',
  riser: '#a8642c',
  /** The smooth dark wood of the walls behind the shells and under the terrace fronts. */
  wall: '#a85a22',
  /** The slat wall at the base of the organ. */
  base: '#5c3519',
  /** The dark wall behind the pipes of the organ. */
  gap: '#1a0c03',
  /** The lit wall above the pipes of the organ. */
  backdrop: '#e6ddd2',
} as const;

/** The build values of the wood hall (design 4.5, wood hall). */
export const WOOD_HALL = {
  /** The thickness of a shell, in meters. */
  thickness: 0.06,
  /** The thickness of a terrace front, in meters: a parapet is a thick band. */
  parapet: 0.3,
  /**
   * The downlights of a leaf of the canopy: rows along it, lamps in each row, a radius in meters, and
   * the brightness of a lamp as a part of a full lamp.
   */
  downlights: { lines: 1, perLine: 4, radius: 0.04, glow: 0.7 },
  /** The largest change of the tone of the wood from one shell to the next, as a factor. */
  tone: 0.24,
  /** The stride of the grid of a shell in its occluder (`gridOccluder()`). */
  occluderStride: 2,
  /**
   * The seat: its width, the depth and the height of its cushion, and the height and the depth of
   * its back, in meters.
   */
  seat: { width: 0.46, depth: 0.44, height: 0.42, back: 0.86, backDepth: 0.14 },
  /** The height of the top of the plaster wall, in hall units above the stage top. */
  wallTop: 1.2,
} as const;

/**
 * The light of the wood hall (design 4.5, wood hall). The mesh takes no scene light: the shader
 * gives each face the glow of the lit stage, with the baked shade of the shells in front of it.
 */
export const WOOD_HALL_LIGHT = {
  /** The place of the light of the stage, in hall units from the stage center. */
  place: [0, 0.22, 0.05],
  /** The places of the lights of the baked shade, in hall units. A few places give a soft edge. */
  bake: [
    [0, 0.22, 0],
    [-0.32, 0.2, 0.05],
    [0.32, 0.2, 0.05],
    [0, 0.2, 0.36],
  ],
  /** In linear values. */
  glow: [1.8, 0.98, 0.4],
  /** The distance at which the glow halves, in hall units. */
  reach: 1.0,
  /** How far the glow goes around a face that turns away, from 0 to 1. */
  wrap: 0.3,
  /** The light from the lit stage and the floor on a face that turns down. */
  below: 0.55,
  /** The height at which that light falls to 1/e, in hall units. */
  belowReach: 0.9,
  /** In linear values: the pale light of the dome on a face that turns up, high in the room. */
  sky: [0.08, 0.04, 0.02],
  /** In linear values. */
  ambient: [0.045, 0.022, 0.01],
  /** The strength and the exponent of the sheen of the wood, and the strength of its rim. */
  sheen: [0.1, 18, 0.35],
  /**
   * The strength of the veneer bands of a shell, of the fine grain near the camera, and of the fine
   * lines along a ribbon.
   */
  grain: [0.26, 0.08, 0.05],
  /** In linear values: the even light of the hidden lamps on the plaster behind the shells. */
  plaster: [0.3, 0.22, 0.15],
  /** The part of that light that the plaster keeps at the top of the wall. */
  plasterTop: 0.45,
  /** The least light share of a terrace and of its seats, behind the front that hides the stage. */
  houseShare: 0.4,
  /** In linear values: the light of the hidden lamp at the foot of a tall shell. */
  wash: [0.5, 0.25, 0.07],
  /** The distance along the shell at which that light falls to 1/e, in hall units. */
  washReach: 0.22,
  /** In linear values: the light that the room gives back to a seat, from any side. */
  fill: [0.3, 0.14, 0.07],
  /** In linear values: the light of a cove lamp on the wood next to it, at its edge. */
  cove: [3.0, 1.45, 0.42],
  /** The distance at which that light falls to 1/e, in hall units, and the width of the lamp in meters. */
  coveReach: 0.13,
  coveWidth: 0.05,
  /**
   * The light structure of a ribbon across its width, from the lit edge at 0 to the far edge at 1:
   * the part of the width in which the lit band falls to 1/e, the strength of that band as a part of
   * the cove light, the place where the far side starts to darken, and the part of the light that
   * the far edge keeps.
   */
  ribbon: [0.25, 0.7, 0.15, 0.14],
  /** The part of the light that a canopy leaf keeps at its far edge. */
  leafFar: 0.5,
  /**
   * The strength of the lit strip along the front edge of a canopy leaf, as a part of a cove strip,
   * and how many times wider it is. The strip is thus a soft glow and not a line.
   */
  leafRim: [0.3, 3],
  /**
   * The part of the light that a ribbon keeps on a face that turns away from the stage, and the
   * range of the cosine to the stage over which the face goes from dark to lit. A twist of the
   * ribbon thus shows as a change of the shade.
   */
  ribbonTurn: [0.3, -0.3, 0.4],
  /** In linear values: the gold highlight of a pipe. */
  gold: [4.5, 3.1, 1.05],
  /**
   * The place of the main highlight across a pipe, from -1 to 1, its width, the part of the light
   * that the bronze body keeps at the edge of a pipe, and the strength of the second highlight on
   * the other side.
   */
  pipe: [-0.3, 0.17, 0.05, 0.15],
  /** In linear values: the color of a lamp. It is above 1, so that the bloom makes a glow. */
  lamp: [2.8, 1.2, 0.36],
  /**
   * The light structure of a big wall across its width, from the lit edge at 0 to the far edge at
   * 1: the part of the width in which the lit band falls to 1/e, the strength of that band as a
   * part of the cove light, the place where the far side starts, and the part of the light that
   * the far side keeps. A wall has no darker face that turns away, so each half is as lit as the
   * other.
   */
  wall: [0.3, 0.75, 0.2, 0.5],
  /**
   * In linear values: the pale core color of the lit edge of a big wall, and how many times wider
   * than a cove strip the edge is.
   */
  wallLine: [2.8, 1.9, 1, 3],
  /**
   * The part of the light that a shell keeps at the floor, and the height of this shade in meters.
   */
  contact: [0.75, 0.8],
} as const;

/** The seed of the tones of the shells. */
const TONE_SEED = 7;

/** The kind of face that each shell layer takes. */
const LAYER_KINDS: Readonly<Record<ShellLayer, WoodKind>> = {
  front: WOOD_KIND.sail,
  ribbon: WOOD_KIND.wall,
  wing: WOOD_KIND.wall,
  canopy: WOOD_KIND.leaf,
};

function scaled(color: Rgb, factor: number): Rgb {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

function meters(place: readonly [number, number, number], unit: number): Vec3 {
  return [place[0] * unit, place[1] * unit, place[2] * unit];
}

interface BakeLight {
  readonly lights: readonly Vec3[];
  readonly occluders: readonly Occluder[];
}

function shareAt(bake: BakeLight, point: Vec3): number {
  return lightShare(point, bake.lights, bake.occluders, -1);
}

function addSeat(
  faces: WoodHallFaces,
  seat: SeatPlace,
  share: number,
  colors: { readonly back: Rgb; readonly cushion: Rgb },
): void {
  const size = WOOD_HALL.seat;
  const [x, y, z] = seat.position;
  faces.addBox([x, y, z], [size.width / 2, size.height, size.depth / 2], seat.facing, {
    color: colors.cushion,
    kind: WOOD_KIND.seat,
    share,
  });

  // The back has a round top: half of a circle of the radius of half its thickness.
  const r = size.backDepth / 2;
  const top = size.back;
  const profile = [
    [-r, 0],
    [-r, top - r],
    [-r * Math.SQRT1_2, top - r + r * Math.SQRT1_2],
    [0, top],
    [r * Math.SQRT1_2, top - r + r * Math.SQRT1_2],
    [r, top - r],
    [r, 0],
  ] as const;
  const back = size.depth / 2 + r;
  const sin = Math.sin(seat.facing);
  const cos = Math.cos(seat.facing);
  faces.addPrism([x - sin * back, y, z - cos * back], seat.facing, size.width / 2, profile, {
    color: colors.back,
    kind: WOOD_KIND.seat,
    share,
  });
}

interface Palette {
  readonly shell: Rgb;
  readonly edge: Rgb;
  readonly plaster: Rgb;
  readonly seat: Rgb;
  readonly cushion: Rgb;
  readonly balconySeat: Rgb;
  readonly balconyCushion: Rgb;
  readonly deck: Rgb;
  readonly floor: Rgb;
  readonly tin: Rgb;
  readonly slat: Rgb;
  readonly tier: Rgb;
  readonly riser: Rgb;
  readonly wall: Rgb;
  readonly base: Rgb;
  readonly gap: Rgb;
  readonly backdrop: Rgb;
}

/** Adds the terrace behind a front. `front` is the index of the occluder of that front. */
function addTerrace(
  faces: WoodHallFaces,
  rows: readonly TerraceRow[],
  front: number,
  bake: BakeLight,
  palette: Palette,
): void {
  const ground = -STAGE_THICKNESS - 0.05;

  for (const row of rows) {
    const middle = row.inner[Math.floor(row.inner.length / 2)] ?? [0, 0];
    const lit = lightShare([middle[0], row.y + 1, middle[1]], bake.lights, bake.occluders, front);
    const share = WOOD_HALL_LIGHT.houseShare + (1 - WOOD_HALL_LIGHT.houseShare) * lit;
    const look: FaceLook = { color: palette.deck, kind: WOOD_KIND.deck, share };

    const at = ([x, z]: FloorPoint, y: number): Vec3 => [x, y, z];
    for (let k = 0; k + 1 < row.inner.length; k++) {
      const a = row.inner[k] ?? middle;
      const b = row.inner[k + 1] ?? middle;
      const c = row.outer[k + 1] ?? middle;
      const d = row.outer[k] ?? middle;
      faces.addQuad([at(a, row.y), at(b, row.y), at(c, row.y), at(d, row.y)], look, [0, 1, 0]);
      faces.addQuad(
        [at(d, row.y), at(c, row.y), at(c, row.y + row.wall), at(d, row.y + row.wall)],
        look,
        [a[0] - d[0], 0, a[1] - d[1]],
      );
    }
    // The wall at each end of the row, from below the floor of the hall to the next row.
    const last = row.inner.length - 1;
    for (const [end, next] of [
      [0, 1],
      [last, last - 1],
    ] as const) {
      const a = row.inner[end] ?? middle;
      const d = row.outer[end] ?? middle;
      const inward = row.inner[next] ?? middle;
      faces.addQuad(
        [at(a, ground), at(d, ground), at(d, row.y + row.wall), at(a, row.y + row.wall)],
        look,
        [a[0] - inward[0], 0, a[1] - inward[1]],
      );
    }
    for (const seat of row.seats) {
      addSeat(faces, seat, share, { back: palette.balconySeat, cushion: palette.balconyCushion });
    }
  }
}

/** Adds the plaster wall and the dome behind the shells, and the floor of the hall. */
function addRoom(faces: WoodHallFaces, unit: number, bake: BakeLight, palette: Palette): void {
  const { wall } = WOOD_ROOM;
  const wallTop = WOOD_HALL.wallTop;
  const heart = roomHeart(unit);
  const around = (s: number, scale: number, y: number): Vec3 => {
    const [x, z] = planPoint(2 * Math.PI * s, scale);
    return [x * unit, y * unit, z * unit];
  };
  const wallGrid = (from: number, to: number, columns: number): SurfaceGrid =>
    loftSurface(
      (s, t) => around(from + (to - from) * s, wall, -0.07 + (wallTop + 0.07) * t),
      columns,
      6,
      heart,
    );
  const slats = WOOD_ROOM.slatShare;
  const dome = loftSurface(
    (s, t) => {
      const turn = (t * 0.97 * Math.PI) / 2;
      return around(
        s,
        wall * Math.cos(turn),
        wallTop + (WOOD_ROOM.dome - wallTop) * Math.sin(turn),
      );
    },
    72,
    8,
    heart,
  );
  const walls: readonly (readonly [SurfaceGrid, Rgb])[] = [
    [wallGrid(0, slats, 24), palette.wall],
    [wallGrid(slats, 1 - slats, 48), palette.plaster],
    [wallGrid(1 - slats, 1, 24), palette.wall],
    [dome, palette.plaster],
  ];
  for (const [grid, color] of walls) {
    faces.addGrid(
      grid,
      color,
      WOOD_KIND.plaster,
      gridShares(grid, bake.lights, bake.occluders, -1),
    );
  }

  // The cap closes the small hole at the top of the dome.
  const cap = 0.1 * wall;
  const capY = wallTop + (WOOD_ROOM.dome - wallTop) * Math.sin((0.97 * Math.PI) / 2) - 0.002;
  const shade: FaceLook = { color: palette.plaster, kind: WOOD_KIND.plaster, share: 0 };
  faces.addQuad(
    [
      around(0, cap, capY),
      around(0.25, cap, capY),
      around(0.5, cap, capY),
      around(0.75, cap, capY),
    ],
    shade,
    [0, -1, 0],
  );

  const floorY = -STAGE_THICKNESS / unit;
  const corner = (x: number, z: number): Vec3 => [
    x * wall * WOOD_ROOM.halfWidth * unit,
    floorY * unit,
    (WOOD_ROOM.centerZ + z * wall * (z < 0 ? WOOD_ROOM.reach[0] : WOOD_ROOM.reach[1])) * unit,
  ];
  faces.addQuad(
    [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)],
    { color: palette.floor, kind: WOOD_KIND.floor, share: 1 },
    [0, 1, 0],
  );
}

/** Gives a stable value from 0 to 1 for the place of a pipe. */
function pipeShine(place: number): number {
  const wave = Math.sin(place * 12.9898) * 43758.5453;
  return wave - Math.floor(wave);
}

/** Adds the pipes of the organ. */
function addOrgan(faces: WoodHallFaces, unit: number, bake: BakeLight, palette: Palette): void {
  faces.addGrid(organBackGrid(unit, 'gap'), palette.gap, WOOD_KIND.deck, 1);
  const above = organBackGrid(unit, 'above');
  const ramp = WOOD_ORGAN_BACK.shares;
  const shares = new Float32Array((above.columns + 1) * (above.rows + 1));
  for (let k = 0; k < shares.length; k++) {
    shares[k] = k < above.columns + 1 ? ramp[0] : ramp[1];
  }
  faces.addGrid(above, palette.backdrop, WOOD_KIND.plaster, shares);
  for (const pipe of organPipes(unit)) {
    const [fx, fz] = pipe.toRoom;
    const front: Vec3 = [
      pipe.foot[0] + fx * pipe.radius * 2,
      pipe.foot[1] + pipe.length / 2,
      pipe.foot[2] + fz * pipe.radius * 2,
    ];
    // Each pipe takes a slightly different shine, as the metal of a real organ does.
    const shine = (0.8 + 0.4 * pipeShine(pipe.foot[0] + pipe.foot[2] * 3.1)) * pipe.tone;
    faces.addGrid(pipeGrid(pipe), scaled(palette.tin, shine), WOOD_KIND.pipe, shareAt(bake, front));
  }
  const wall = organCaseGrid(unit);
  faces.addGrid(
    wall,
    palette.slat,
    WOOD_KIND.slat,
    gridShares(wall, bake.lights, bake.occluders, -1),
  );
  const base = organBaseGrid(unit);
  faces.addGrid(
    base,
    palette.base,
    WOOD_KIND.slat,
    gridShares(base, bake.lights, bake.occluders, -1),
  );
}

function hallMaterial(unit: number): ShaderMaterial {
  const light = WOOD_HALL_LIGHT;
  const material = new ShaderMaterial({
    vertexShader: WOOD_HALL_VERTEX,
    fragmentShader: WOOD_HALL_FRAGMENT,
    vertexColors: true,
    uniforms: {
      uUnit: { value: unit },
      uStage: { value: new Vector3(...meters(light.place, unit)) },
      uGlow: { value: new Vector3(...light.glow) },
      uLight: { value: new Vector4(light.reach, light.wrap, light.below, light.belowReach) },
      uSky: { value: new Vector3(...light.sky) },
      uAmbient: { value: new Vector3(...light.ambient) },
      uSheen: { value: new Vector3(...light.sheen) },
      uGrain: { value: new Vector3(...light.grain) },
      uRibbon: { value: new Vector4(...light.ribbon) },
      uLeafFar: { value: light.leafFar },
      uLeafRim: { value: new Vector2(...light.leafRim) },
      uTurn: { value: new Vector3(...light.ribbonTurn) },
      uWall: { value: new Vector4(...light.wall) },
      uWallLine: { value: new Vector4(...light.wallLine) },
      uWash: { value: new Vector4(...light.wash, light.washReach) },
      uContact: { value: new Vector2(...light.contact) },
      uMouth: { value: new Vector2(...WOOD_ORGAN.mouth).multiplyScalar(unit) },
      uGold: { value: new Vector3(...light.gold) },
      uPipe: { value: new Vector4(...light.pipe) },
      uPlaster: { value: new Vector4(...light.plaster, light.plasterTop) },
      uLamp: { value: new Vector3(...light.lamp) },
      uCove: { value: new Vector4(...light.cove, light.coveReach) },
      uBand: { value: light.coveWidth },
      uFill: { value: new Vector3(...light.fill) },
    },
  });
  material.allowOverride = false;
  return material;
}

/**
 * Creates the wood hall in steps (`stageSide` in meters; design 4.5, wood hall, and 7.2). The hall
 * is one mesh with one draw call. It takes no scene light and casts no shadow.
 */
export function* createWoodHallSteps(stageSide: number): Steps<Group> {
  const unit = woodHallUnit(stageSide);
  const palette: Palette = {
    shell: srgb(WOOD_HALL_COLORS.shell),
    edge: srgb(WOOD_HALL_COLORS.edge),
    plaster: srgb(WOOD_HALL_COLORS.plaster),
    seat: srgb(WOOD_HALL_COLORS.seat),
    cushion: srgb(WOOD_HALL_COLORS.cushion),
    balconySeat: srgb(WOOD_HALL_COLORS.balconySeat),
    balconyCushion: srgb(WOOD_HALL_COLORS.balconyCushion),
    deck: srgb(WOOD_HALL_COLORS.deck),
    floor: srgb(WOOD_HALL_COLORS.floor),
    tin: srgb(WOOD_HALL_COLORS.tin),
    slat: srgb(WOOD_HALL_COLORS.slat),
    tier: srgb(WOOD_HALL_COLORS.tier),
    riser: srgb(WOOD_HALL_COLORS.riser),
    wall: srgb(WOOD_HALL_COLORS.wall),
    base: srgb(WOOD_HALL_COLORS.base),
    gap: srgb(WOOD_HALL_COLORS.gap),
    backdrop: srgb(WOOD_HALL_COLORS.backdrop),
  };
  const faces = new WoodHallFaces();

  const grids = [];
  for (const shell of WOOD_SHELLS) {
    grids.push(shellGrid(shell.spec, stageSide));
    yield;
  }
  const bake: BakeLight = {
    lights: WOOD_HALL_LIGHT.bake.map((place) => meters(place, unit)),
    occluders: grids.map((grid) => gridOccluder(grid, WOOD_HALL.occluderStride)),
  };
  yield;

  const random = mulberry32(TONE_SEED);
  for (const [index, grid] of grids.entries()) {
    const tone = 1 + WOOD_HALL.tone * (random() - 0.5);
    const shares = gridShares(grid, bake.lights, bake.occluders, index);
    const layer = WOOD_SHELLS[index]?.layer ?? 'front';
    faces.addShell(
      grid,
      layer === 'front' ? WOOD_HALL.parapet : WOOD_HALL.thickness,
      {
        color: scaled(palette.shell, tone),
        edge: scaled(palette.edge, tone),
        kind: LAYER_KINDS[layer],
        lamp: false,
      },
      shares,
      coveDistances(grid, COVE_SIDES[layer]),
    );
    if (DOWNLIGHT_LAYERS.includes(layer)) {
      const lamp: FaceLook = {
        color: palette.shell,
        kind: WOOD_KIND.lamp,
        share: WOOD_HALL.downlights.glow,
      };
      for (const spot of downlightSpots(
        grid,
        WOOD_HALL.downlights.lines,
        WOOD_HALL.downlights.perLine,
      )) {
        const lift = WOOD_HALL.thickness * 0.1;
        const center: Vec3 = [
          spot.center[0] + spot.normal[0] * lift,
          spot.center[1] + spot.normal[1] * lift,
          spot.center[2] + spot.normal[2] * lift,
        ];
        faces.addDisc(center, spot.normal, WOOD_HALL.downlights.radius, lamp);
      }
    }
    yield;
  }

  addRoom(faces, unit, bake, palette);
  const tierLook = {
    tread: palette.tier,
    riser: palette.riser,
    share: shareAt(bake, [0, 3, -WOOD_ROOM.reach[0] * unit]),
  };
  addTiers(faces, unit, tierLook);
  addStageLip(faces, stageSide, { color: palette.tier, kind: WOOD_KIND.lamp, share: 1 });
  yield;

  for (const [index, shell] of WOOD_SHELLS.entries()) {
    if (shell.layer === 'front') {
      addTerrace(faces, terraceRows(shell.spec, stageSide), index, bake, palette);
      faces.addGrid(
        plinthGrid(shell.spec, stageSide),
        palette.slat,
        WOOD_KIND.slat,
        WOOD_PLINTH.share,
      );
      yield;
    }
  }
  const stalls = stallSeats(stageSide);
  for (const [index, seat] of stalls.entries()) {
    const [x, y, z] = seat.position;
    addSeat(faces, seat, shareAt(bake, [x, y + WOOD_SEATS.rise, z]), {
      back: palette.seat,
      cushion: palette.cushion,
    });
    if (index % 200 === 199) {
      yield;
    }
  }
  yield;
  addOrgan(faces, unit, bake, palette);
  yield;

  const mesh = new Mesh(faces.build(), hallMaterial(unit));
  mesh.name = 'wood-hall';
  return new Group().add(mesh);
}
