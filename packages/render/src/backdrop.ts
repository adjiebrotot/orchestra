import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  Vector2,
  Vector3,
  VideoTexture,
} from 'three';
import type { Object3D, Texture } from 'three';

import { STAGE_THICKNESS, keepsStageMargin } from '@pawchestra/core/models/stage.ts';
import { rimLightPlace } from '@pawchestra/core/models/beam.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { DEFAULT_BACKDROP, isVideoId, screenFrame } from './backdrop-settings.ts';
import type {
  Arrangement,
  BackdropSettings,
  BannerCut,
  BannerSettings,
  FlagSettings,
  LightSettings,
  ScreenCue,
  ScreenMaterial,
  WindSettings,
} from './backdrop-settings.ts';
import {
  addToClearance,
  addWidened,
  clearanceBounds,
  columnHits,
  copyClearance,
  emptyClearance,
  emptyLike,
  markBox,
  markColumn,
} from './clearance.ts';
import type { Clearance } from './clearance.ts';
import { addPlaced, crossesVenue, itemTriangles, shiftedCrossesVenue } from './venue-triangles.ts';
import type { ClothPad, MeshTest, PlacedTriangles, VenueTriangles } from './venue-triangles.ts';
import { CLOTH, Cloth, ClothBatch, fixedPlan } from './cloth.ts';
import { DressingShade, HALL_SHADE, venueShade } from './dressing-shade.ts';
import type { GroundSampler, ShadeCaster } from './dressing-shade.ts';
import type { ClothPlan, ClothPlane } from './cloth.ts';
import { FLAG_ASPECT, drawFlag, flagArtReady } from './country-flags.ts';
import { STAGE_STYLES } from './stage-style.ts';
import type { DressingStyle } from './stage-style.ts';
import { hallRoom } from './hall/hall.ts';
import type { WallFrame } from './hall/hall-mesh.ts';
import { ORDER } from './hall/hall-order.ts';
import { PILASTER } from './hall/hall-pilaster.ts';
import { SPLAY, splayWalls } from './hall/hall-splay.ts';
import { groundAt, planIsland } from './island/island-land.ts';
import { DEFAULT_SCENE } from './venue.ts';
import type { SceneId } from './venue.ts';
import { WOOD_GALLERY, WOOD_ROOM, planPoint, woodHallUnit } from './wood-hall/wood-hall-room.ts';
import { woodStageGround } from './wood-hall/wood-hall-stage.ts';
import { windAt, windState } from './wind.ts';
import type { WindState } from './wind.ts';

/**
 * The places and the sizes of the stage dressing (design 4.5, backdrop), in meters, or in stage
 * sides `S` where a name says so. The stage axes have +z to the audience, so the back of the
 * stage is at -S/2. The objects stand on the hall floor, in the dark behind the stage, so the
 * lit players stay the subject of each shot.
 */
export const BACKDROP = {
  /** The standing banners: a row on poles just behind the stage. */
  standing: {
    /** The distance behind the back edge of the stage. */
    behind: 0.7,
    /** Half the width of the row, in stage sides. */
    halfSpan: 0.47,
    /** The width of a banner. */
    width: 0.75,
    /** The aspect of a built-in flag on a banner that follows the image. */
    flagAspect: 3,
    /** The height of the lowest point of a banner above the hall floor. */
    clearance: 0.7,
    /** The gap between the screen and the nearest banner. */
    screenGap: 0.45,
    /** The height of the pole above the top of the banner. */
    poleTop: 0.18,
    poleRadius: 0.022,
    baseRadius: 0.24,
  },
  /** The hanging banners: a row on a batten high behind the screen. */
  hanging: {
    behind: 2.3,
    /** Half the width of the row, in stage sides. */
    halfSpan: 0.66,
    width: 1.05,
    flagAspect: 2.6,
    /**
     * The height of the batten above the hall floor. The wide shots look down on the stage, so a
     * higher batten took the banners out of the frame.
     */
    batten: 4.9,
    /** The drop of the banner rod below the batten. */
    drop: 0.35,
    /**
     * The gap between the screen and the nearest banner. It is wider than the gap of the standing
     * banners, so the two rows do not stand in one line.
     */
    screenGap: 1.2,
    /** The distance of a row on brackets from its wall. */
    wallGap: 0.08,
    /**
     * The truss of a row on posts: the side of the square beam and posts, the height of a post
     * above the batten, and the side of its foot plate.
     */
    truss: { side: 0.16, above: 0.3, foot: 0.55 },
  },
  /** The flagpole groups beside the back corners of the stage. */
  flags: {
    /** The distance of the first group from the side of the stage. */
    side: 1.1,
    /** The distance between two groups on one side. */
    spacing: 4.6,
    /** The distance in front of the back edge of the stage. A group farther out stands farther back. */
    forward: 1.1,
    /** The step back of each next group. */
    stepBack: 0.9,
    /**
     * The distance behind the back edge of the middle group of an odd count. With the screen, the
     * middle group stands on top of the screen frame, so its flags fly above the screen.
     */
    middleBehind: 1.2,
    /** The height of the pole of a middle group on top of the screen. */
    middlePole: 1.7,
    poleHeight: 3.4,
    poleRadius: 0.045,
    /** The angle of a staff from the vertical, in radians. */
    staffTilt: (40 * Math.PI) / 180,
    /** The width of a flag, from the hoist to the fly. */
    flagWidth: 1.25,
    /** The height step between two pairs of staffs on a pole. */
    pairStep: 1.1,
    /**
     * The cloth of a flag (design 4.5, cloth): the particles across the width and down the
     * height, the mass in kilograms per square meter (FlagWaver), and the stiffness of the bend
     * springs at the limpness 0 and 1 (`FlagSettings.limpness`).
     */
    cloth: { cols: 12, rows: 8, density: 0.11, bend: [0.3, 0.03] },
    /**
     * The lean of each lower pair of staffs toward the audience, in radians. The flags of two
     * pairs hang one above the other, so the lean keeps the lower pair in front of the upper one.
     */
    pairLean: (14 * Math.PI) / 180,
    /**
     * The floor stands: the distance between two poles, the pole height, its radius, and the
     * radius of a round metal base. The distance is a little more than the width of a flag, so a
     * flag that flies along the row in a side wind stays clear of the next pole.
     */
    floor: { spacing: 1.4, height: 2.8, poleRadius: 0.024, baseRadius: 0.22 },
    /**
     * The search for a free place of a flag group (`freeSpot()`): the farthest move from the
     * place of the venue and the step of the search, the gap to the stage and the height of the
     * room of the players above it, the gap to the other items of the dressing, the stretch of a
     * flag and a gap around it, and the space of a rod: the length of a part, the gap, and the
     * radius of a base. An item that does not fit (`Backdrop.#place()`) moves out from its wall in
     * steps (`outStep`), at most `outs` times, and gets smaller in steps (`fitStep`), at most
     * `fits` times. A screen or a row of hanging banners also moves down and up in steps
     * (`liftStep`), at most `lifts` heights in all, and a row of hanging banners moves along its
     * wall away from the middle in steps (`slideStep`), at most `slides` places in all.
     */
    place: {
      shift: 10,
      step: 0.2,
      stageGap: 0.15,
      headroom: 4.5,
      itemGap: 0.5,
      stretch: 0.06,
      swing: 0.1,
      rodStep: 0.25,
      rodGap: 0.06,
      base: 0.35,
      fits: 9,
      fitStep: 0.05,
      outs: 5,
      outStep: 0.1,
      lifts: 7,
      liftStep: 0.25,
      slides: 3,
      slideStep: 0.25,
    },
    /**
     * The fan stand: the length of a pole, the angle between two poles, the largest angle from
     * upright, the lean back of each pole out from the middle, the radius of a pole, and the
     * radius of the base, in meters and radians.
     */
    fan: {
      length: 2.9,
      step: (20 * Math.PI) / 180,
      maxAngle: (40 * Math.PI) / 180,
      backLean: 0.12,
      poleRadius: 0.024,
      baseRadius: 0.26,
    },
    /**
     * The wall poles, as the flags on the front of a building: the height of the root of each
     * pole above the floor, the distance between two poles along a flat wall, the angle of a pole
     * above the horizontal, the length of the pole beyond the hoist, the radius of a pole, and
     * the side of the plate on the wall. On a pilaster (`DressingAnchors.flags.pilasters`), the
     * poles fan out from one plate. Where the venue has no wall at a group
     * (`DressingAnchors.flags.wall`), each pole stands on its own mast with a round base, and the
     * masts stand in a row at a right angle to the poles (`mastSpacing`), so the flags hang side
     * by side in parallel planes.
     */
    wall: {
      root: 3.1,
      spacing: 1.0,
      mastSpacing: 1.2,
      rise: (22 * Math.PI) / 180,
      beyond: 0.2,
      poleRadius: 0.022,
      plate: 0.14,
      mastRadius: 0.04,
      /**
       * The poles of a group on a pilaster: the turn between two poles, the largest turn from
       * straight out, both in radians, and the distance of the hoist from the root of a pole, so
       * the flags of two poles start apart.
       */
      fan: (32 * Math.PI) / 180,
      fanMax: (64 * Math.PI) / 180,
      fanStart: 0.3,
    },
  },
  /**
   * The share of the width of a flag on a staff that its pinned fly gives as slack with a fixed
   * position (`FlagSettings.fixed`, `fixedPlan()` of `cloth.ts`).
   */
  fixedSlack: 0.01,
  /**
   * The cloth of a banner (design 4.5, cloth): the particles across and down, the mass in
   * kilograms per square meter (a heavier cloth with a weighted hem), the stiffness of the bend
   * springs, and the share of the width that the top edge gathers into soft folds.
   */
  bannerCloth: {
    standing: { cols: 8, rows: 12, density: 0.35, bend: 0.3, gather: 0.04, folds: 2.5 },
    hanging: { cols: 8, rows: 12, density: 0.3, bend: 0.25, gather: 0.08, folds: 3 },
  },
  /** The screen behind the orchestra, above the heads of the back row. */
  screen: {
    behind: 1.3,
    /**
     * The width of a 16:9 screen, in stage sides, with a cap in meters. A screen of another
     * aspect keeps the area of the 16:9 screen (`screenSize()`).
     */
    width: 0.37,
    maxWidth: 5.5,
    /** The largest width of a screen of another aspect, as a part of the width of the 16:9 screen. */
    maxWide: 1.4,
    /**
     * The largest height of a screen of another aspect, as a part of the width of the 16:9
     * screen, so a tall screen does not go out of the top of a wide shot.
     */
    maxTall: 0.8,
    /** The limits of the aspect of an image that the screen follows, as the height over the width. */
    follow: [0.25, 2.5],
    /**
     * The height of the bottom edge above the stage top: above the heads of the back row, as the
     * organ above the orchestra of the fourth reference image.
     */
    bottom: 1.55,
    /** The frame of an LED wall around the image. */
    bezel: 0.12,
    /**
     * The light of a full white pixel, as a part of 1. A low value keeps the screen below the
     * players and the lit stage, as an LED wall that a lighting designer dims for a concert. The
     * stage style scales it (`DressingStyle.screenLevel`).
     */
    level: { led: 0.22, cloth: 0.17 },
    /** The LED dots across the width, which show only in a close shot. */
    ledColumns: 192,
    /** The legs of a screen on the floor: the side of a leg, and the length of its foot. */
    legs: { side: 0.1, foot: 0.9 },
  },
  colors: {
    /** The color under a transparent part of an image. */
    cloth: '#e9e4da',
  },
} as const;

/**
 * The baked light of the dressing (design 4.5, backdrop): the light of a dark room around a lit
 * stage, as the hall of the fork had it. The cloth and the screen shaders read it, so the dressing
 * stays darker than the lit stage.
 */
export interface DressingLight {
  /** The light everywhere, as a part of the base color. */
  readonly ambient: number;
  /** The light from the stage, as a part of the base color, at the stage. */
  readonly glow: number;
  /** The distance at which the glow halves, in meters. */
  readonly reach: number;
  /** The light at the top of the walls, as a part of the light at the floor. */
  readonly top: number;
  /** The height of the walls above the floor, in meters. */
  readonly wallHeight: number;
  /** The hall unit, in meters. */
  readonly unit: number;
  /** The light that gives the sheen of the cloth and the metal, in meters. */
  readonly sheen: Vec3;
}

/**
 * The place of one item of the dressing: a point of the floor plan, the height of its foot, and
 * its turn. Each item is built in its own axes (+x along the item, +y up, +z to its front), and
 * then moved to its spot. Thus one item can stand along a wall, in a corner, or at an angle.
 */
export interface DressingSpot {
  readonly x: number;
  /** The height of the foot: the floor under the item, or the batten of a hanging row. */
  readonly y: number;
  readonly z: number;
  /** The turn about +y, in radians: 0 faces the audience (+z), and a positive turn faces +x. */
  readonly yaw: number;
}

/** A row of banners: its middle, and half its width. */
export interface BannerRow {
  readonly spot: DressingSpot;
  /** Half the width of the row, in meters. */
  readonly halfSpan: number;
  /**
   * True for a row in front of the middle screen or behind it: the row leaves the screen free
   * while the screen shows.
   */
  readonly screenGap: boolean;
}

/**
 * The support of a hanging row: cables from the ceiling, brackets on a wall, or a truss on two
 * posts that stand on the floor.
 */
export type HangingMount = 'cables' | 'wall' | 'posts';

/** The support of a screen: cables from the ceiling, or two legs on the floor. */
export type ScreenMount = 'cables' | 'legs';

/**
 * The anchors of the stage dressing in one venue (design 4.5, stage dressing), in meters in the
 * stage axes: +x to the right, +y up from the stage top, and +z to the audience. Each item of the
 * dressing takes its place from these anchors and its own sizes of {@link BACKDROP}.
 */
export interface DressingAnchors {
  /** The y of the floor around the dressing. */
  readonly floorY: number;
  /**
   * True for a venue where the screens and the rows stand on open ground, so an item that meets
   * a part of the venue moves to a free place (`Backdrop.#place()`).
   */
  readonly moves: boolean;
  readonly screen: {
    /**
     * One spot for a screen in the middle, or two for a pair of side screens, from the left. The
     * pair shows the same image.
     */
    readonly spots: readonly DressingSpot[];
    /** The height of the bottom edge above the foot of a spot. */
    readonly bottom: number;
    readonly mount: ScreenMount;
  };
  /** The rows of the standing banners, from the left. Two rows share the banners. */
  readonly standing: readonly BannerRow[];
  /** The rows of the hanging banners, from the left. The spot is the middle of the batten. */
  readonly hanging: { readonly rows: readonly BannerRow[]; readonly mount: HangingMount };
  readonly flags: {
    /**
     * The places of the flag groups of the right side, from the first group. The left side
     * mirrors them. A venue gives at least half of `BACKDROP_LIMITS.groups`.
     */
    readonly side: readonly DressingSpot[];
    /** The group in the middle of an odd count, or `null` for none. */
    readonly middle: DressingSpot | null;
    /**
     * The distance from a side group and from the middle group back to the wall behind it (-z of
     * the spot), for the wall poles. `null` gives no wall, so each wall pole stands on a mast.
     */
    readonly wall: { readonly side: number | null; readonly middle: number | null };
    /**
     * The pilasters that carry the side groups of the wall poles, or `null` for none: a spot on
     * the wall at the axis of each pilaster of the right side, from the first group, and the
     * depth of the shaft out of the wall. The left side mirrors them. Each group of wall poles
     * then fans out from the face of its pilaster, as the flag brackets on the pillars of a hall.
     */
    readonly pilasters: {
      readonly spots: readonly DressingSpot[];
      readonly depth: number;
    } | null;
  };
  /**
   * Gives the height of the ground at a point of the floor plan, so the foot of each flag stand
   * stands on the ground: the floor of a hall, the snow of the town, or the sand of the island.
   */
  readonly ground: (x: number, z: number) => number;
  readonly light: DressingLight;
}

/**
 * The places of the dressing in each venue (design 4.5, stage dressing), in meters, in hall units
 * `u` where a name says so, or in stage sides `S`. Angles are in degrees.
 */
export const DRESSING_PLACES = {
  hall: {
    /** How far the screen stands out of the panelled wall behind the stage, in `u`. */
    screenOut: 0.11,
    /** The height of the bottom of the screen above the top of the panelled wall. */
    screenAboveWall: 0.55,
    /** How far the standing banners stand out of the panelled wall. */
    standingOut: 0.5,
    /** The distance of the outer banner from a slat wall. */
    standingMargin: 1.1,
    /** The height of the batten of a hanging row on a slat wall, in `u`, with a cap in meters. */
    hangingTop: 0.66,
    hangingTopMax: 6.6,
    /** The part of a bay that each end of a hanging row keeps free. */
    bayMargin: 0.5,
    /** The distance of a flag group from a slat wall, and the places of the groups along it. */
    flagFromWall: 0.75,
    flagAlong: [0.5, 0.78, 0.97],
    /**
     * The pilasters of a slat wall that carry the groups of wall poles, from the first group, as
     * the count of bays from the organ. The middle pilaster of the wall comes first, so one group
     * at each side stands where the audience sees it best. The pilaster at the boxes is not used,
     * because the boxes hide it from the audience.
     */
    flagPilasters: [2, 1, 0],
  },
  woodHall: {
    /**
     * The screen: its plan scale, just in front of the low middle of the wall behind the tiers,
     * and the height of its bottom above the stage top. `wood-hall-shells.ts` gives the wall.
     */
    screenScale: 1.19,
    screenBottom: 1.95,
    /** The two standing rows on the top tier: the angle of their middles, and their plan scale. */
    standingAngle: 19,
    standingScale: 1.15,
    /** The two hanging rows in front of the outer pipes of the organ, under the canopy. */
    hangingAngle: 36,
    hangingScale: 1.22,
    hangingTop: 6,
    /** The half width of the rows, in `u`. */
    standingHalf: 0.18,
    hangingHalf: 0.2,
    /** The flag groups on the floor beside the tiers: their angles and their plan scale. */
    flagAngles: [40, 52, 64],
    flagScale: 0.93,
  },
  town: {
    /**
     * The middle that each row behind the stage leaves free for the Christmas tree, in `u`.
     * `christmas-town.ts` places the tree, the stalls, and the lanterns.
     */
    treeGap: 0.3,
    /** The distance of the standing rows and of the trusses behind the back edge of the stage. */
    standingBehind: 1.0,
    hangingBehind: 2.2,
    /** The height of the batten of a truss above the stage top. */
    hangingTop: 5.4,
    /**
     * The side screens: the distance of the middle out of the side of the stage and in front of
     * the back edge, the turn, and the height of the bottom above the ground, above the ridges of the
     * stalls. The inner end stays
     * outside the truss tower of the lamps (`beam-lamp.ts`) in the default view, and the outer end
     * stays behind the first market stall.
     */
    screenOut: 2.4,
    screenForward: -0.8,
    screenYaw: 30,
    screenBottom: 2.8,
  },
  island: {
    /** The middle that each row behind the stage leaves free for the view of the sea, in `S`. */
    seaGap: 0.2,
    standingBehind: 0.9,
    hangingBehind: 2.0,
    hangingTop: 5,
    screenOut: 2.4,
    screenForward: -0.6,
    screenYaw: 30,
    screenBottom: 1.6,
  },
  /**
   * The flag groups of an outdoor venue, on the open ground beside the stage: the distance out of
   * the side of the stage, the distance from the back edge toward the front in `S`, and the turn
   * of each group. The flags stand far enough out that a flag that flies toward the stage stays
   * off the deck. In the town, the groups stand on the snow in front of the market stalls, so no
   * flag flies into a stall, and they keep clear of the lamp posts and the snowmen. On the
   * island, the groups stand between the palms and the surfboards, clear of the trunks.
   */
  townFlags: [
    { out: 1.6, forward: 0.68, yaw: -75 },
    { out: 1.6, forward: 0.8, yaw: -78 },
    { out: 1.6, forward: 0.92, yaw: -80 },
  ],
  islandFlags: [
    { out: 1.6, forward: 0.6, yaw: -75 },
    { out: 1.6, forward: 0.32, yaw: -65 },
    { out: 1.6, forward: 0.08, yaw: -60 },
  ],
} as const;

/**
 * Gives the light of the dressing: the values of the first hall of the fork, which keep the
 * cloth readable in each venue.
 *
 * @param side The stage side, in meters.
 * @returns The light.
 */
function dressingLight(side: number): DressingLight {
  const unit = Math.max(side, 9);
  return {
    ambient: 0.18,
    glow: 2.2,
    reach: 0.7 * unit,
    top: 0.35,
    wallHeight: 1.5 * unit,
    unit,
    sheen: rimLightPlace(side),
  };
}

/**
 * Gives the spot of a wall frame of the hall.
 *
 * @param frame The wall.
 * @param s The distance along the wall from its origin.
 * @param d The distance into the room.
 * @param y The height.
 * @returns The spot, which faces into the room.
 */
function wallSpot(frame: WallFrame, s: number, d: number, y: number): DressingSpot {
  const { origin, along, inward } = frame;
  return {
    x: origin[0] + along[0] * s + inward[0] * d,
    y,
    z: origin[1] + along[1] * s + inward[1] * d,
    yaw: Math.atan2(inward[0], inward[1]),
  };
}

/**
 * The anchors of the concert hall. The deck of the hall runs to its walls, so each item stands on
 * the deck (y 0). The screen hangs on cables in front of the organ, above the cornice of the
 * panelled wall behind the stage. The standing banners stand in a row along that wall, below the
 * screen. The hanging banners hang on brackets high on the two slat walls that turn the stage end
 * toward the audience. The flags stand on the deck in front of the same walls, so they face the
 * middle of the hall at about 45°.
 *
 * @param side The stage side, in meters.
 * @returns The anchors.
 */
function hallAnchors(side: number): DressingAnchors {
  const place = DRESSING_PLACES.hall;
  const room = hallRoom(side);
  const unit = room.unit;
  const walls = splayWalls(room);
  const wallTop = room.stageWallTop;
  const hangY = Math.min(place.hangingTop * unit, place.hangingTopMax);
  const rows: BannerRow[] = [];
  const flags: DressingSpot[] = [];
  for (const wall of walls) {
    rows.push({
      spot: wallSpot(wall.frame, wall.length / 2, BACKDROP.hanging.wallGap, hangY),
      halfSpan: wall.length / 2 - wall.bay * place.bayMargin,
      screenGap: false,
    });
  }
  const right = walls[1];
  const pilasters: DressingSpot[] = [];
  if (right) {
    for (const share of place.flagAlong) {
      flags.push(wallSpot(right.frame, share * right.length, place.flagFromWall, 0));
    }
    // The pilasters of the slat wall stand at each bay, and the last one keeps the margin of the
    // order from the end of the wall (`addOrder()` of `hall-order.ts`).
    const margin = Math.max(...ORDER.pilaster.map((block) => block.half)) * unit;
    for (const bay of place.flagPilasters) {
      const s = Math.min(right.length - margin, Math.max(margin, bay * right.bay));
      pilasters.push(wallSpot(right.frame, s, 0, 0));
    }
  }
  return {
    floorY: 0,
    moves: false,
    screen: {
      spots: [{ x: 0, y: 0, z: room.z0 + place.screenOut * unit, yaw: 0 }],
      bottom: wallTop + place.screenAboveWall,
      mount: 'cables',
    },
    standing: [
      {
        spot: { x: 0, y: 0, z: room.z0 + place.standingOut, yaw: 0 },
        halfSpan: SPLAY.inner * unit - place.standingMargin,
        screenGap: false,
      },
    ],
    hanging: { rows, mount: 'wall' },
    flags: {
      side: flags,
      middle: { x: 0, y: 0, z: room.z0 + place.standingOut + 0.5, yaw: 0 },
      wall: { side: place.flagFromWall, middle: place.standingOut + 0.5 },
      pilasters: { spots: pilasters, depth: PILASTER.depth * unit },
    },
    ground: () => 0,
    light: dressingLight(side),
  };
}

/**
 * The anchors of the wood hall. Behind the stage, three tiers rise to a wall with a low wave in
 * its middle, and the organ stands behind the wall. The screen hangs on cables above the low
 * middle of the wall, in front of the middle pipes. A row of standing banners stands on the top
 * tier at each side of the screen, and a row of hanging banners hangs in front of the outer pipes
 * at each side, under the canopy. The flags stand on the floor beside the ends of the tiers. Each
 * item faces the middle of the room.
 *
 * @param side The stage side, in meters.
 * @returns The anchors.
 */
function woodHallAnchors(side: number): DressingAnchors {
  const place = DRESSING_PLACES.woodHall;
  const unit = woodHallUnit(side);
  const gallery = WOOD_GALLERY.tiers * WOOD_GALLERY.rise * unit;
  const floor = -STAGE_THICKNESS;
  const heartZ = WOOD_ROOM.centerZ * unit;
  // A spot on the plan that faces the middle of the room.
  const spot = (degrees: number, scale: number, y: number): DressingSpot => {
    const [x, z] = planPoint((degrees * Math.PI) / 180, scale);
    return { x: x * unit, y, z: z * unit, yaw: Math.atan2(-x * unit, heartZ - z * unit) };
  };
  const pair = (degrees: number, scale: number, y: number, half: number): BannerRow[] =>
    [-degrees, degrees].map((angle) => ({
      spot: spot(angle, scale, y),
      halfSpan: half * unit,
      screenGap: false,
    }));
  return {
    floorY: floor,
    moves: false,
    screen: {
      spots: [spot(0, place.screenScale, 0)],
      bottom: place.screenBottom,
      mount: 'cables',
    },
    standing: pair(place.standingAngle, place.standingScale, gallery, place.standingHalf),
    hanging: {
      rows: pair(place.hangingAngle, place.hangingScale, place.hangingTop, place.hangingHalf),
      mount: 'cables',
    },
    flags: {
      side: place.flagAngles.map((angle) => spot(angle, place.flagScale, floor)),
      middle: null,
      wall: { side: null, middle: null },
      pilasters: null,
    },
    ground: woodStageGround(side),
    light: dressingLight(side),
  };
}

/** The place of a flag group of an outdoor venue (`DRESSING_PLACES.townFlags`). */
interface OutdoorFlag {
  readonly out: number;
  readonly forward: number;
  readonly yaw: number;
}

/** The places of an outdoor venue, the town or the island. */
interface OutdoorPlaces {
  readonly standingBehind: number;
  readonly hangingBehind: number;
  readonly hangingTop: number;
  readonly screenOut: number;
  readonly screenForward: number;
  readonly screenYaw: number;
  readonly screenBottom: number;
}

/**
 * The anchors of an outdoor venue: the town square or the island. The view behind the stage, the
 * tree of the town or the sea, stays open in the middle. Thus the dressing frames it: a pair of
 * side screens on legs at the back corners turn toward the audience, a short row of standing
 * banners stands at each side of the middle, and the hanging banners hang from two trusses on
 * posts, one at each side of the middle. The flags stand on the ground around the stage at 45°
 * and more.
 *
 * @param side The stage side, in meters.
 * @param place The places of the venue.
 * @param gap The half width of the free middle, in meters.
 * @returns The anchors.
 */
function outdoorAnchors(
  side: number,
  place: OutdoorPlaces,
  gap: number,
  flagPlaces: readonly OutdoorFlag[],
  ground: (x: number, z: number) => number,
): DressingAnchors {
  const floor = -STAGE_THICKNESS;
  const half = side / 2;
  const yaw = (place.screenYaw * Math.PI) / 180;
  const screenX = half + place.screenOut;
  const screenZ = -half + place.screenForward;
  const pair = (y: number, behind: number, reach: number): BannerRow[] => {
    const rowHalf = (reach - gap) / 2;
    return [-1, 1].map((sign) => ({
      spot: { x: sign * (gap + rowHalf), y, z: -half - behind, yaw: 0 },
      halfSpan: rowHalf,
      screenGap: false,
    }));
  };
  return {
    floorY: floor,
    moves: true,
    screen: {
      spots: [
        { x: -screenX, y: floor, z: screenZ, yaw },
        { x: screenX, y: floor, z: screenZ, yaw: -yaw },
      ],
      bottom: place.screenBottom,
      mount: 'legs',
    },
    standing: pair(floor, place.standingBehind, half),
    hanging: { rows: pair(place.hangingTop, place.hangingBehind, half + 0.5), mount: 'posts' },
    flags: {
      side: flagPlaces.map((spot): DressingSpot => ({
        x: half + spot.out,
        y: floor,
        z: -half + spot.forward * side,
        yaw: (spot.yaw * Math.PI) / 180,
      })),
      middle: null,
      wall: { side: null, middle: null },
      pilasters: null,
    },
    ground,
    light: dressingLight(side),
  };
}

/**
 * The anchors of the dressing of each venue (design 4.5, stage dressing).
 */
const DRESSING_ANCHORS: Readonly<Record<SceneId, (side: number) => DressingAnchors>> = {
  hall: hallAnchors,
  'wood-hall': woodHallAnchors,
  'christmas-town': (side) =>
    outdoorAnchors(
      side,
      DRESSING_PLACES.town,
      DRESSING_PLACES.town.treeGap * Math.max(side, 9),
      DRESSING_PLACES.townFlags,
      // The square is flat. A bank of snow covers the foot of a stand.
      () => -STAGE_THICKNESS,
    ),
  'sunny-island': (side) => {
    const plan = planIsland(side);
    return outdoorAnchors(
      side,
      DRESSING_PLACES.island,
      DRESSING_PLACES.island.seaGap * side,
      DRESSING_PLACES.islandFlags,
      (x, z) => groundAt(plan, x, z).y,
    );
  },
};

/**
 * Gives the anchors of the stage dressing of a venue (design 4.5, stage dressing). `side` is the
 * stage side, in meters.
 */
export function dressingAnchors(scene: SceneId, side: number): DressingAnchors {
  return DRESSING_ANCHORS[scene](side);
}

/** The images of the stage dressing: a texture for an image id, and the aspect of the image. */
export interface BackdropImageSource {
  /**
   * Gives the canvas of an image of the user.
   *
   * @param id The image id.
   * @returns The canvas, or `null` for an image that is not there.
   */
  canvasOf(id: string): HTMLCanvasElement | null;
  /**
   * Gives the video element of a video of the user.
   *
   * @param id The video id.
   * @returns The video, or `null` for a video that is not there.
   */
  videoOf(id: string): HTMLVideoElement | null;
}

/**
 * The play of a video on the screen. The time of the video follows the song time from the cue
 * that brought it on, so a seek, a pause, and a change of the speed stay in step.
 */
const SCREEN_VIDEO = {
  /** The largest gap of the video time from its song time, in seconds, before a seek. */
  drift: 0.3,
  /** The gap of a paused video from its song time, in seconds, before a seek. */
  stillDrift: 0.04,
  /** The smallest and the largest play rate of a video. */
  rates: [0.0625, 16],
  /** The step of the play rate, so that a small change of the rate does not reset the decoder. */
  rateStep: 0.05,
} as const;

/**
 * The place of one flag group: its spot, the height of the foot of a tall pole and the pole
 * height, the distance back to a wall, and the depth of a pilaster that carries wall poles.
 */
interface FlagPlace {
  readonly spot: DressingSpot;
  readonly foot: number;
  readonly height: number;
  readonly wall: number | null;
  readonly face: number | null;
}

/**
 * A rod of a flag stand (design 4.5, cloth): a pole, a staff, or a mast. Each flag stays clear of
 * each rod that does not carry it ({@link rodPlanes}).
 */
interface StandRod {
  readonly from: Vector3;
  readonly to: Vector3;
  readonly radius: number;
  /** The index of the flag that the rod carries, or -1 for a rod that carries no flag. */
  readonly carrier: number;
  /**
   * The side of a staff of a tall pole: -1 or 1. A staff keeps clear only the flags of its own
   * side, because the pole keeps the two sides apart. Each other rod has the side 0.
   */
  readonly side: number;
}

/**
 * A flag of a stand while the stand builds: the planes that keep it in its cell, the index of the
 * flag, its side on a tall pole (`StandRod.side`), the middle of its hoist, and the farthest
 * distance of a point of the flag from that middle.
 */
interface FlagCell {
  readonly planes: ClothPlane[];
  readonly carrier: number;
  readonly side: number;
  readonly hoist: Vector3;
  readonly reach: number;
  /**
   * The direction of the fly of a flag on a staff at its first place, across the ground, or
   * `null` for a flag on a wall pole.
   */
  readonly fly: Vector3 | null;
  /** The pole of a flag on a wall pole: its root and its end at the hoist, or `null`. */
  readonly pole: readonly [root: Vector3, end: Vector3] | null;
}

/**
 * The spread of a flag across the ground from the middle of its hoist (`flagReach()`), in meters:
 * the spread in still air, the added spread for each meter per second of the wind in its
 * gusts, and the step of the spread. The spread on the side away from the side to which the flag
 * flies (`back`) holds the flutter of the cloth and the turn of the wind in a gust.
 */
const FLAG_SPREAD = { still: 0.7, perSpeed: 0.12, step: 0.25, back: 0.5 } as const;

/**
 * Gives the distance across the ground from a point to a segment.
 *
 * @param x The x of the point.
 * @param z The z of the point.
 * @param from The start of the segment.
 * @param to The end of the segment.
 * @returns The distance, in meters.
 */
function planDistance(x: number, z: number, from: Vector3, to: Vector3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = dx * dx + dz * dz;
  const t =
    length > 0 ? Math.min(1, Math.max(0, ((x - from.x) * dx + (z - from.z) * dz) / length)) : 0;
  return Math.hypot(x - from.x - t * dx, z - from.z - t * dz);
}

/**
 * Gives the spread of a flag in a wind (`FLAG_SPREAD`), up in steps, so a small change of the
 * wind does not build the flags again.
 *
 * @param wind The wind.
 * @returns The spread, in meters.
 */
function flagSpread(wind: WindState): number {
  const speed = wind.speed * (1 + wind.gust);
  const spread = FLAG_SPREAD.still + FLAG_SPREAD.perSpeed * speed;
  return Math.ceil(spread / FLAG_SPREAD.step) * FLAG_SPREAD.step;
}

/**
 * A round column of the space that a flag group can fill (design 4.5, flag places), in the axes
 * of the group: the middle, the radius, and the height range.
 */
interface ReachColumn {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly low: number;
  readonly high: number;
  /** True for a column that keeps clear of the parts of the grid. */
  readonly grid: boolean;
  /** True for the column of a flag, which keeps clear of a higher part of the ground. */
  readonly cloth: boolean;
  /** True for the base of a rod, which stands on level ground (`FOOT_RISE`). */
  readonly foot: boolean;
}

/** A planned flag group: its parts, its flags, and the space that they can fill. */
interface FlagGroupPlan {
  readonly metal: Triangles;
  readonly wood: Triangles;
  readonly cloths: readonly PlannedCloth[];
  readonly reach: readonly ReachColumn[];
  /** The plane under each flag, which `Backdrop.#addFlagGroup()` lifts over the ground. */
  readonly floors: readonly ClothPlane[];
}

/**
 * Gives the space that a flag group can fill (design 4.5, flag places). A flag stays in the cell
 * of its planes, no farther from the middle of its hoist than its farthest point in any wind. So
 * its space is the part of that ball in its cell: a thin column at each point of a plan grid in
 * that part. A flag stays below the top of its stand, so no column goes higher than the highest
 * rod. A flag on a staff flies to the side to which the wind blows, no farther across the ground
 * than its spread in that wind (`flagSpread()`). A flag with a fixed position stays on the side
 * of its fly. So its space is the part of the ball on that side, with a gap (`FLAG_SPREAD.back`).
 * A change of the wind that changes the side or the spread builds the flags again. A column for each flag keeps the ground under the flag lower than the flag, and a thin
 * column runs along each rod.
 *
 * @param cells The flags of the group.
 * @param rods The rods of the stand.
 * @param foot The height of the foot of the stand.
 * @param air The side of each flag: the direction to which the wind blows across the ground, in
 *   the axes of the group, or `null` for still air; true for flags with a fixed position, which
 *   stay on the side of their fly; and the spread across the ground (`flagSpread()`).
 * @returns The columns, in the axes of the group.
 */
function flagReach(
  cells: readonly FlagCell[],
  rods: readonly StandRod[],
  foot: number,
  air: { readonly downwind: Vector3 | null; readonly fixed: boolean; readonly spread: number },
): ReachColumn[] {
  const place = BACKDROP.flags.place;
  const step = place.step;
  // The columns of the flags, one for each point of the plan grid of the group.
  const spaces = new Map<string, ReachColumn>();
  const point = new Vector3();
  const top = Math.max(...rods.map((rod) => Math.max(rod.from.y, rod.to.y))) + place.swing;
  for (const { hoist, reach, planes, fly, pole } of cells) {
    const radius = reach * (1 + place.stretch) + place.swing;
    const low = Math.max(foot + FLAG_FOOT, hoist.y - radius);
    const high = Math.min(top, hoist.y + radius);
    const side = fly ? (air.fixed ? fly : air.downwind) : null;
    // A flag on a wall pole hangs below its pole and swings across it, no farther from the pole
    // than its spread. A flag on a staff spreads from its hoist.
    const spread = (fly && !air.fixed) || pole ? Math.min(radius, air.spread) : radius;
    const levels = [hoist.y - radius / 2, hoist.y, hoist.y + radius / 2];
    const steps = Math.ceil(radius / step);
    for (let i = -steps; i <= steps; i++) {
      for (let k = -steps; k <= steps; k++) {
        const x = Math.round(hoist.x / step + i) * step;
        const z = Math.round(hoist.z / step + k) * step;
        const away = pole
          ? planDistance(x, z, pole[0], pole[1])
          : Math.hypot(x - hoist.x, z - hoist.z);
        if (away > spread + step) {
          continue;
        }
        if (side && (x - hoist.x) * side.x + (z - hoist.z) * side.z < -FLAG_SPREAD.back - step) {
          continue;
        }
        const inside = levels.some((y) =>
          planes.every((plane) => point.set(x, y, z).sub(plane.point).dot(plane.normal) > -step),
        );
        if (!inside) {
          continue;
        }
        const key = `${Math.round(x / step)},${Math.round(z / step)}`;
        const old = spaces.get(key);
        spaces.set(key, {
          x,
          z,
          radius: step * Math.SQRT1_2 + place.swing,
          low: Math.min(old?.low ?? low, low),
          high: Math.max(old?.high ?? high, high),
          grid: true,
          cloth: false,
          foot: false,
        });
      }
    }
  }
  const columns: ReachColumn[] = [...spaces.values()];
  for (const { hoist, reach } of cells) {
    const radius = reach * (1 + place.stretch) + place.swing;
    columns.push({
      x: hoist.x,
      z: hoist.z,
      radius,
      low: Math.max(foot + FLAG_FOOT, hoist.y - radius),
      high: Math.min(top, hoist.y + radius),
      grid: false,
      cloth: true,
      foot: false,
    });
  }
  for (const rod of rods) {
    const steps = Math.max(1, Math.ceil(rod.from.distanceTo(rod.to) / place.rodStep));
    for (let k = 0; k <= steps; k++) {
      point.lerpVectors(rod.from, rod.to, k / steps);
      columns.push({
        x: point.x,
        z: point.z,
        radius: rod.radius + place.rodGap,
        low: point.y - place.rodStep,
        high: point.y + place.rodStep,
        grid: true,
        cloth: false,
        foot: false,
      });
    }
    // A rod on the floor stands on a base.
    if (Math.min(rod.from.y, rod.to.y) < foot + place.rodStep) {
      columns.push({
        x: rod.from.x,
        z: rod.from.z,
        radius: place.base,
        low: foot,
        high: foot + 0.2,
        grid: true,
        cloth: false,
        foot: true,
      });
    }
  }
  return columns;
}

/**
 * Counts the full cells of a grid in the space of a flag group at a spot.
 *
 * @param room The grid.
 * @param reach The space of the group, in its axes.
 * @param spot The spot.
 * @param first True to stop at the first full cell.
 * @param ground The height of the ground, or `null` to skip the ground.
 * @returns The count.
 */
function reachHits(
  room: Clearance,
  reach: readonly ReachColumn[],
  spot: DressingSpot,
  first: boolean,
  ground: ((x: number, z: number) => number) | null,
): number {
  const cos = Math.cos(spot.yaw);
  const sin = Math.sin(spot.yaw);
  let hits = 0;
  for (const column of reach) {
    const x = spot.x + column.x * cos + column.z * sin;
    const z = spot.z - column.x * sin + column.z * cos;
    const y: [number, number] = [spot.y + column.low, spot.y + column.high];
    if (column.grid) {
      hits += columnHits(room, x, z, column.radius, y, first);
    }
    // A flag droops no lower than its foot, so the ground under it stays lower.
    if (ground && column.cloth && groundTop(ground, x, z, column.radius) - spot.y > MAX_RISE) {
      hits += 1;
    }
    // A base stands on level ground: the edge of a step or of a deck does not cut into it.
    if (ground && column.foot && groundTop(ground, x, z, column.radius) - spot.y > FOOT_RISE) {
      hits += 1;
    }
    if (first && hits > 0) {
      return hits;
    }
  }
  return hits;
}

/**
 * Gives the space of a built item (design 4.5, dressing places): a column for each cell of the
 * grid that its parts fill, with a gap for the sway of its cloths.
 *
 * @param room A grid with the cells of the room.
 * @param group The item at its spot, with its world matrices.
 * @param spot The spot.
 * @param ground The height of the ground.
 * @returns The columns, in the axes of the item.
 */
function itemReach(
  room: Clearance,
  group: Group,
  spot: DressingSpot,
  ground: (x: number, z: number) => number,
): ReachColumn[] {
  const grid = emptyLike(room);
  addToClearance(grid, group, ground);
  const cos = Math.cos(spot.yaw);
  const sin = Math.sin(spot.yaw);
  const radius = grid.cell * Math.SQRT1_2 + BACKDROP.flags.place.swing;
  const columns: ReachColumn[] = [];
  for (let j = 0; j < grid.nz; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const cell = j * grid.nx + i;
      const dx = grid.x0 + (i + 0.5) * grid.cell - spot.x;
      const dz = grid.z0 + (j + 0.5) * grid.cell - spot.z;
      for (const [low, high] of [
        [grid.low[cell]!, grid.high[cell]!],
        [grid.overLow[cell]!, grid.overHigh[cell]!],
      ] as const) {
        if (low !== Infinity) {
          columns.push({
            x: dx * cos - dz * sin,
            z: dx * sin + dz * cos,
            radius,
            low: low - spot.y,
            high: high - spot.y,
            grid: true,
            cloth: false,
            foot: false,
          });
        }
      }
    }
  }
  return columns;
}

/** The count of the points on a ring around a flag where the search tests the ground. */
const GROUND_SAMPLES = 12;

/**
 * The most that the ground under a flag rises above the foot of its stand, in meters. Each flag
 * keeps above the highest ground under it (`groundRise()`).
 */
const MAX_RISE = 0.6;

/** The gap between the lowest point of a flag and the highest ground under it, in meters. */
const GROUND_GAP = 0.12;

/**
 * The fit of an item that gets smaller or moves out from its wall (`Backdrop.#place()`): the
 * scale of its full size, the distance out from its wall along the axis of its spot and the
 * distance up, in meters, and true to build its cables and its brackets.
 */
interface ItemFit {
  readonly scale: number;
  readonly out: number;
  readonly lift: number;
  /** The distance along the wall, along the x axis of the spot, in meters. */
  readonly slide: number;
  readonly mounts: boolean;
}

/** The moves that an item can make in a venue where it keeps its place (`Backdrop.#hallFit()`). */
interface ItemMoves {
  /** The number of heights to try (`BACKDROP.flags.place.lifts`). */
  readonly lifts: number;
  /** The number of places along the wall to try (`BACKDROP.flags.place.slides`). */
  readonly slides: number;
  /** True for cloths with a fixed position (`clothPad()`). */
  readonly fixed: boolean;
}

/**
 * Moves a spot along its x axis.
 *
 * @param spot The spot.
 * @param slide The distance, in meters.
 * @returns The spot that moved.
 */
function slideSpot(spot: DressingSpot, slide: number): DressingSpot {
  return slide === 0
    ? spot
    : {
        ...spot,
        x: spot.x + slide * Math.cos(spot.yaw),
        z: spot.z - slide * Math.sin(spot.yaw),
      };
}

/**
 * The margin of a cloth past its settled form in the test of an item (`clothPad()`), in meters:
 * the margin in still air, the growth of the side margin with the speed of the gusts, in seconds,
 * the front margin, which grows faster to its largest value, and the back margin in a wind. A
 * gust swings a hanging banner downwind and makes a standing banner bulge to the front.
 */
const CLOTH_PAD = {
  still: 0.05,
  perSpeed: 0.02,
  frontPerSpeed: 0.0625,
  frontMost: 0.25,
  back: 0.1,
};

/**
 * Gives the margin of a cloth past its settled form in the test of an item (`itemTriangles()`),
 * in the axes of the item: to each side, to the front, and to the back. A cloth with a fixed
 * position swings little in any wind, so it keeps the margin of still air, twice to the front.
 *
 * @param wind The wind.
 * @param fixed True for a cloth with a fixed position.
 * @returns The margins, in meters.
 */
function clothPad(wind: WindState, fixed = false): ClothPad {
  if (fixed) {
    return { side: CLOTH_PAD.still, front: 2 * CLOTH_PAD.still, back: CLOTH_PAD.still };
  }
  // The speed rounds up to a whole meter per second, so a small change of the gusts does not
  // build the cloths again (`Backdrop.setWind()`).
  const speed = Math.ceil(wind.speed * (1 + wind.gust));
  if (speed <= 0) {
    return { side: CLOTH_PAD.still, front: CLOTH_PAD.still, back: CLOTH_PAD.still };
  }
  return {
    side: CLOTH_PAD.still + CLOTH_PAD.perSpeed * speed,
    front: CLOTH_PAD.still + Math.min(CLOTH_PAD.frontMost, CLOTH_PAD.frontPerSpeed * speed),
    back: CLOTH_PAD.back,
  };
}

/**
 * Tells how a mesh of a screen or of a row counts in the test of an item (`crossesVenue()`).
 *
 * @param mesh The mesh.
 * @returns A cloth for a banner, else a solid part.
 */
function itemTest(mesh: Mesh): MeshTest {
  return mesh.name.endsWith('banners') ? 'cloth' : 'solid';
}

/** The shift of the wall poles out from the wall in their test (`crossesVenue()`), in meters. */
const WALL_PUSH = 0.03;

/**
 * Tells how a mesh of wall poles counts in the test of an item (`crossesVenue()`). A pole starts
 * on its plate on the wall, so the test shifts the poles a little out (`WALL_PUSH`).
 *
 * @param mesh The mesh.
 * @returns A cloth for a flag, and a solid part for a pole.
 */
function wallTest(mesh: Mesh): MeshTest {
  return mesh.name === 'flags' ? 'cloth' : mesh.name === 'flag-poles' ? 'solid' : 'skip';
}

/**
 * Tells how a mesh of a flag group on the floor counts in the exact test of a hall
 * (`crossesVenue()`).
 *
 * @param mesh The mesh.
 * @returns A cloth for a flag, and a solid part for a pole or a stand.
 */
function standTest(mesh: Mesh): MeshTest {
  return mesh.name === 'flags' ? 'cloth' : 'solid';
}

/** The number of free places that a flag group on the floor of a hall tries (`freeSpot()`). */
const FREE_TRIES = 4;

/** The x of each cable or leg of the screen, in screen widths from its middle. */
const SCREEN_CABLE = 0.35;

/** The gap between the frame of the screen and the foot of the pole on it, in meters. */
const MOUNT_GAP = 0.01;

/** The most that the ground under the base of a rod rises above the foot of its stand, in meters. */
const FOOT_RISE = 0.1;

/**
 * Gives the highest ground under a round column: at its middle and on three rings.
 *
 * @param ground The height of the ground.
 * @param x The x of the middle.
 * @param z The z of the middle.
 * @param radius The radius of the column.
 * @returns The height.
 */
function groundTop(
  ground: (x: number, z: number) => number,
  x: number,
  z: number,
  radius: number,
): number {
  let top = ground(x, z);
  for (const part of [1 / 3, 2 / 3, 1]) {
    for (let k = 0; k < GROUND_SAMPLES; k++) {
      const angle = (k / GROUND_SAMPLES) * 2 * Math.PI;
      top = Math.max(
        top,
        ground(x + part * radius * Math.cos(angle), z + part * radius * Math.sin(angle)),
      );
    }
  }
  return top;
}

/**
 * Gives the rise of the highest ground under the flags of a group above its foot.
 *
 * @param reach The space of the group, in its axes.
 * @param spot The spot of the group.
 * @param ground The height of the ground.
 * @returns The rise, 0 or more, in meters.
 */
function groundRise(
  reach: readonly ReachColumn[],
  spot: DressingSpot,
  ground: (x: number, z: number) => number,
): number {
  const cos = Math.cos(spot.yaw);
  const sin = Math.sin(spot.yaw);
  let rise = 0;
  for (const column of reach) {
    if (column.cloth) {
      const x = spot.x + column.x * cos + column.z * sin;
      const z = spot.z - column.x * sin + column.z * cos;
      rise = Math.max(rise, groundTop(ground, x, z, column.radius) - spot.y);
    }
  }
  return rise;
}

/**
 * Marks the space of a flag group at a spot in a grid, so the next group keeps clear of it.
 *
 * @param room The grid, which this changes.
 * @param reach The space of the group, in its axes.
 * @param spot The spot.
 */
function markReach(room: Clearance, reach: readonly ReachColumn[], spot: DressingSpot): void {
  const cos = Math.cos(spot.yaw);
  const sin = Math.sin(spot.yaw);
  for (const column of reach) {
    if (!column.grid) {
      continue;
    }
    const x = spot.x + column.x * cos + column.z * sin;
    const z = spot.z - column.x * sin + column.z * cos;
    markColumn(room, x, z, column.radius, [spot.y + column.low, spot.y + column.high]);
  }
}

/**
 * Gives the free spot nearest to the place of an item in the venue (design 4.5, dressing
 * places): the space of the item meets no part of the grid. The search goes out in rings. In
 * each ring, it tries each turn of the item from the smallest, and the spots farthest out from
 * the stage and back from the audience first.
 *
 * @param room The grid.
 * @param reachOf Gives the space of the item, in its axes, for a turn of the spot.
 * @param start The place of the item.
 * @param settle Puts a spot on the ground.
 * @param ground The height of the ground for the flags, or `null` for an item with no flag.
 * @param turns The turns to try, in radians, from the first.
 * @returns The spot, or `null` when no spot in reach is free.
 */
function freeSpot(
  room: Clearance,
  reachOf: (yaw: number) => readonly ReachColumn[],
  start: DressingSpot,
  settle: (spot: DressingSpot) => DressingSpot,
  ground: ((x: number, z: number) => number) | null,
  turns: readonly number[],
): DressingSpot | null {
  const { shift, step } = BACKDROP.flags.place;
  if (reachHits(room, reachOf(start.yaw), start, true, ground) === 0) {
    return start;
  }
  const side = Math.abs(start.x) < 0.5 ? 0 : Math.sign(start.x);
  const awayX = side / Math.hypot(side, 0.5);
  const awayZ = -0.5 / Math.hypot(side, 0.5);
  for (let radius = 0; radius <= shift + 1e-6; radius += step) {
    const count = Math.max(1, Math.ceil((2 * Math.PI * radius) / step));
    const ring: [number, number, number][] = [];
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * 2 * Math.PI;
      const dx = radius * Math.cos(angle);
      const dz = radius * Math.sin(angle);
      ring.push([dx * awayX + dz * awayZ, dx, dz]);
    }
    const order = ring.toSorted((a, b) => b[0] - a[0]);
    for (const turn of turns) {
      const yaw = start.yaw + turn;
      const reach = reachOf(yaw);
      for (const [, dx, dz] of order) {
        const at = settle({ ...start, x: start.x + dx, z: start.z + dz, yaw });
        if (reachHits(room, reach, at, true, ground) === 0) {
          return at;
        }
      }
    }
  }
  return null;
}

/** The turns that a flag group tries in the search for a free place, in radians. */
const GROUP_TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];

/**
 * Gives the turns that a flag group tries in the search for a free place (`freeSpot()`): the
 * small turns from its place first (`GROUP_TURNS`), then each eighth of a full turn, so a long
 * row can stand along a narrow strip of the floor.
 *
 * @param yaw The yaw of the place of the group, in radians.
 * @returns The turns, in radians.
 */
function groupTurns(yaw: number): number[] {
  const turns = [...GROUP_TURNS];
  for (let k = 0; k < 8; k++) {
    const turn = Math.atan2(Math.sin((k * Math.PI) / 4 - yaw), Math.cos((k * Math.PI) / 4 - yaw));
    if (turns.every((other) => Math.abs(other - turn) > 0.1)) {
      turns.push(turn);
    }
  }
  return turns;
}

/**
 * Adds a flag on a staff: its image, the tip of its staff, the direction down the staff, the
 * direction of a stiff flag, the index of the flag, and its side on a tall pole (`StandRod.side`).
 */
type HangFlag = (
  id: string,
  tip: Vector3,
  along: Vector3,
  out: Vector3,
  carrier: number,
  side?: number,
) => void;

/**
 * The distance from the line of a rod below which a hoist counts as on the rod, as the flag on
 * top of a tall pole: such a rod gets no plane.
 */
const ROD_LINE = 0.1;

/** The gap between a flag and a rod of its stand that does not carry it, in m. */
const ROD_GAP = 0.03;

/** The height of the lowest place of a flag above the foot of its stand, in m. */
const FLAG_FOOT = 0.15;

/**
 * The part of the wind across the poles of a floor stand above which the flags hang on the side
 * to which the wind blows.
 */
const FLOOR_SIDE_WIND = 0.5;

/**
 * Gives the planes that keep a flag clear of the rods of its stand (design 4.5, cloth). Each
 * plane is parallel to the line of a rod and faces the hoist of the flag. The plane of a rod that
 * does not carry the flag is at the radius of the rod and a small gap (`ROD_GAP`) from its axis.
 * The plane of the rod that carries the flag is halfway between the side of the rod and the
 * hoist. The flag thus stays in a convex cell with no rod in it, so no part of the flag goes
 * through a rod, also in a strong wind.
 *
 * @param rods The rods of the stand.
 * @param carrier The index of the flag.
 * @param side The side of the flag on a tall pole, or 0.
 * @param hoist The middle of the hoist of the flag.
 * @returns The planes.
 */
function rodPlanes(
  rods: readonly StandRod[],
  carrier: number,
  side: number,
  hoist: Vector3,
): ClothPlane[] {
  const planes: ClothPlane[] = [];
  for (const rod of rods) {
    const own = rod.carrier === carrier;
    if (!own && rod.side !== 0 && side !== 0 && rod.side !== side) {
      continue;
    }
    const axis = rod.to.clone().sub(rod.from).normalize();
    const normal = hoist.clone().sub(rod.from);
    normal.addScaledVector(axis, -normal.dot(axis));
    const gap = normal.length();
    // The rod that carries the flag gets its plane halfway between its side and the hoist.
    const offset = own ? (rod.radius + gap) / 2 : rod.radius + ROD_GAP;
    if (own ? gap <= rod.radius : gap < ROD_LINE) {
      continue;
    }
    normal.divideScalar(gap);
    planes.push({ point: rod.from.clone().addScaledVector(normal, offset), normal });
  }
  return planes;
}

/** A cloth to build: its image, and its plan in the axes of the item. */
interface PlannedCloth {
  readonly texture: ClothTexture;
  readonly plan: ClothPlan;
}

/**
 * A cloth in the wind: the cosine and the sine of the turn of its item, the place of its middle in
 * the stage axes, where it feels the wind, and its fixed position, which keeps it in still air.
 */
interface MovingCloth {
  readonly cloth: Cloth;
  readonly fixed: boolean;
  readonly cos: number;
  readonly sin: number;
  readonly x: number;
  readonly z: number;
}

/** The air of one step of a cloth, which each step changes. */
interface ClothAirState {
  readonly wind: Vector3;
  ripple: number;
  time: number;
}

const CLOTH_AIR: ClothAirState = { wind: new Vector3(), ripple: 0, time: 0 };

/** A list of triangles: positions and texture coordinates. */
class Triangles {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];

  /**
   * Adds the triangles of a geometry, moved by a matrix.
   *
   * @param geometry The geometry.
   * @param matrix The matrix.
   */
  addGeometry(geometry: BufferGeometry, matrix: Matrix4): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.applyMatrix4(matrix);
    const position = flat.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      this.positions.push(position.getX(i), position.getY(i), position.getZ(i));
      this.uvs.push(0, 0);
    }
    flat.dispose();
    geometry.dispose();
  }

  /** True with no triangle. */
  get empty(): boolean {
    return this.positions.length === 0;
  }

  /**
   * Makes the geometry.
   *
   * @returns The geometry.
   */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/**
 * Gives the rise of the bottom edge of a banner above its lowest point.
 *
 * @param cut The cut of the bottom edge.
 * @param u The place across the banner, from 0 at the left to 1 at the right.
 * @param width The width of the banner.
 * @returns The rise, in meters.
 */
export function bannerRise(cut: BannerCut, u: number, width: number): number {
  const x = Math.min(1, Math.abs(2 * u - 1));
  switch (cut) {
    case 'point':
      return 0.34 * width * x;
    case 'swallowtail':
      return 0.3 * width * (1 - x);
    case 'curved':
      return 0.45 * width * (1 - (1 - x) ** 1.6);
    case 'round':
      return 0.5 * width * (1 - Math.sqrt(1 - x * x));
    case 'straight':
      return 0;
  }
}

/** The cloth of one row of banners: see {@link BACKDROP}.bannerCloth. */
interface BannerCloth {
  readonly cols: number;
  readonly rows: number;
  readonly density: number;
  readonly bend: number;
  /** The share of the width that the top edge gathers. */
  readonly gather: number;
  /** The count of the folds across the width. */
  readonly folds: number;
}

/**
 * Gives the plan of a banner cloth (design 4.5, cloth): a grid that hangs down from its pinned
 * top edge, with a cut bottom edge. Each column runs from the top edge to the cut, so the
 * texture covers the box of the banner and a cut removes a part of the image. The top edge
 * gathers a part of the width into soft folds. The depth of the folds keeps the length of the
 * top edge: a sine of the amplitude `a` with `k` waves over the width `w` is longer than `w` by
 * about (π a k / w)².
 *
 * @param top The top middle of the banner.
 * @param width The width.
 * @param height The height, from the top edge to the lowest point.
 * @param cut The cut of the bottom edge.
 * @param cloth The cloth of the row.
 * @param planes The planes that the cloth stays in front of.
 * @returns The plan.
 */
export function bannerPlan(
  top: Vector3,
  width: number,
  height: number,
  cut: BannerCut,
  cloth: BannerCloth,
  planes: readonly ClothPlane[],
): ClothPlan {
  const { cols, rows } = cloth;
  const count = (cols + 1) * (rows + 1);
  const flat = new Float32Array(count * 3);
  const start = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const depth = (width * Math.sqrt(cloth.gather)) / (Math.PI * cloth.folds);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const n = i + j * (cols + 1);
      const u = i / cols;
      const y = ((-height + bannerRise(cut, u, width)) * j) / rows;
      const x = (u - 0.5) * width;
      flat.set([top.x + x, top.y + y, top.z], 3 * n);
      const fold = depth * Math.sin(u * Math.PI * 2 * cloth.folds + 0.7);
      start.set([top.x + x * (1 - cloth.gather), top.y + y, top.z + fold], 3 * n);
      uvs.set([u, 1 + y / height], 2 * n);
    }
  }
  return {
    cols,
    rows,
    flat,
    start,
    uvs,
    pinned: 'row',
    density: cloth.density,
    bend: cloth.bend,
    planes,
    fixed: false,
  };
}

/** The distance of the hoist of a flag from the axis of its staff, in meters: the sleeve. */
const FLAG_CORE = 0.035;

/**
 * The first folds of a flag cloth: the count of the waves across the cloth, and their depth at
 * the free edge, in meters. A flat cloth in still air stays flat, so the first places of a flag
 * have small waves, and gravity deepens them into folds.
 */
const FLAG_FOLDS = { count: 1.5, depth: 0.04 } as const;

/**
 * Gives the depth of the first fold of a flag at a place across it ({@link FLAG_FOLDS}).
 *
 * @param u The place across the cloth, from 0 to 1.
 * @returns The depth, in meters.
 */
function foldOf(u: number): number {
  return FLAG_FOLDS.depth * Math.sin(2 * Math.PI * FLAG_FOLDS.count * u);
}

/**
 * Gives the stiffness of the bend springs of a flag at a limpness (design 4.5, cloth).
 *
 * @param limpness The limpness, from 0 to 1.
 * @returns The stiffness, from 0 to 1.
 */
export function flagBend(limpness: number): number {
  const [stiff, soft] = BACKDROP.flags.cloth.bend;
  const t = Math.min(1, Math.max(0, limpness));
  return stiff + (soft - stiff) * t;
}

/**
 * Gives the plan of a flag on a staff (design 4.5, cloth). The hoist runs down the staff from its
 * tip, and the pinned hoist holds the cloth. The cloth starts flat, out from the staff, and
 * gravity and the wind bring it to its hang before the first frame (`CLOTH.settleSec`).
 *
 * @param tip The tip of the staff.
 * @param along The unit direction down the staff, from the tip.
 * @param out The unit direction from the hoist to the fly of the flat flag, at a right angle to
 *   the staff.
 * @param width The width, from the hoist to the fly.
 * @param height The height, along the staff.
 * @param mirror True to show the image mirrored, as the back of the flag.
 * @param bend The stiffness of the bend springs ({@link flagBend}).
 * @param planes The planes that the cloth stays in front of.
 * @returns The plan.
 */
export function flagPlan(
  tip: Vector3,
  along: Vector3,
  out: Vector3,
  width: number,
  height: number,
  mirror: boolean,
  bend: number,
  planes: readonly ClothPlane[],
): ClothPlan {
  const { cols, rows, density } = BACKDROP.flags.cloth;
  const count = (cols + 1) * (rows + 1);
  const flat = new Float32Array(count * 3);
  const start = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const normal = new Vector3().crossVectors(along, out).normalize();
  const point = new Vector3();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const n = i + j * (cols + 1);
      const f = i / cols;
      const s = j / rows;
      point
        .copy(tip)
        .addScaledVector(along, s * height)
        .addScaledVector(out, FLAG_CORE + f * width);
      flat.set([point.x, point.y, point.z], 3 * n);
      point.addScaledVector(normal, foldOf(f) * f);
      start.set([point.x, point.y, point.z], 3 * n);
      uvs.set([mirror ? 1 - f : f, 1 - s], 2 * n);
    }
  }
  return {
    cols,
    rows,
    flat,
    start,
    uvs,
    pinned: 'col',
    density,
    bend,
    planes,
    fixed: false,
  };
}

/**
 * Gives the plan of a flag that hangs from a wall pole (design 4.5, cloth), as the flags on the
 * front of a building. The hoist runs along the pole, and the cloth hangs straight down from it.
 * The top edge of the flag (with the canton) is at the tip of the pole, so the texture of an
 * upright banner (`drawFlag()` with `upright`) shows it the right way from the side where the
 * tip is at the left. The other side shows the back of the flag.
 *
 * @param root The point of the pole where the hoist starts, near the wall.
 * @param pole The unit direction of the pole, out from the wall.
 * @param hoist The length of the hoist along the pole.
 * @param drop The length of the cloth down from the pole.
 * @param bend The stiffness of the bend springs ({@link flagBend}).
 * @param planes The planes that the cloth stays in front of.
 * @returns The plan.
 */
export function wallFlagPlan(
  root: Vector3,
  pole: Vector3,
  hoist: number,
  drop: number,
  bend: number,
  planes: readonly ClothPlane[],
): ClothPlan {
  // The hoist runs across the grid and the drop down it, so the columns follow the short side.
  const { cols: rows, rows: cols, density } = BACKDROP.flags.cloth;
  const count = (cols + 1) * (rows + 1);
  const flat = new Float32Array(count * 3);
  const start = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const normal = new Vector3(pole.z, 0, -pole.x).normalize();
  const point = new Vector3();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const n = i + j * (cols + 1);
      const a = i / cols;
      const s = j / rows;
      point.copy(root).addScaledVector(pole, a * hoist);
      point.y -= FLAG_CORE + s * drop;
      flat.set([point.x, point.y, point.z], 3 * n);
      point.addScaledVector(normal, foldOf(a) * s);
      start.set([point.x, point.y, point.z], 3 * n);
      uvs.set([1 - a, 1 - s], 2 * n);
    }
  }
  return {
    cols,
    rows,
    flat,
    start,
    uvs,
    pinned: 'row',
    density,
    bend,
    planes,
    fixed: false,
  };
}

/**
 * Adds a box.
 *
 * @param list The triangles.
 * @param center The center.
 * @param size The size on x, y, and z.
 */
function addBox(list: Triangles, center: Vector3, size: Vector3): void {
  const [sx, sy, sz] = [size.x / 2, size.y / 2, size.z / 2];
  const c = (x: number, y: number, z: number): Vector3 =>
    new Vector3(center.x + x * sx, center.y + y * sy, center.z + z * sz);
  const quad = (a: Vector3, b: Vector3, d: Vector3, e: Vector3): void => {
    for (const p of [a, b, d, a, d, e]) {
      list.positions.push(p.x, p.y, p.z);
      list.uvs.push(0, 0);
    }
  };
  quad(c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1));
  quad(c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1));
  quad(c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1), c(-1, 1, -1));
  quad(c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1));
  quad(c(1, -1, 1), c(1, -1, -1), c(1, 1, -1), c(1, 1, 1));
  quad(c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1));
}

/**
 * Adds a rod between two points: a prism of six faces, as the low-poly props.
 *
 * @param list The triangles.
 * @param from One end.
 * @param to The other end.
 * @param radius The radius.
 */
function addRod(list: Triangles, from: Vector3, to: Vector3, radius: number): void {
  const axis = new Vector3().subVectors(to, from);
  const length = axis.length();
  if (length <= 0) {
    return;
  }
  axis.divideScalar(length);
  const side = Math.abs(axis.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = new Vector3().crossVectors(axis, side).normalize();
  const v = new Vector3().crossVectors(axis, u);
  const ring = (center: Vector3, k: number): Vector3 => {
    const a = (k / 6) * Math.PI * 2;
    return center
      .clone()
      .addScaledVector(u, radius * Math.cos(a))
      .addScaledVector(v, radius * Math.sin(a));
  };
  for (let k = 0; k < 6; k++) {
    const a = ring(from, k);
    const b = ring(from, k + 1);
    const c = ring(to, k + 1);
    const d = ring(to, k);
    for (const p of [a, b, c, a, c, d]) {
      list.positions.push(p.x, p.y, p.z);
      list.uvs.push(0, 0);
    }
  }
}

/**
 * Adds a small ball: an octahedron, as the lamps of the hall.
 *
 * @param list The triangles.
 * @param center The center.
 * @param radius The radius.
 */
function addKnob(list: Triangles, center: Vector3, radius: number): void {
  const top = center.clone().setY(center.y + radius);
  const bottom = center.clone().setY(center.y - radius);
  const ring = [
    new Vector3(radius, 0, 0),
    new Vector3(0, 0, radius),
    new Vector3(-radius, 0, 0),
    new Vector3(0, 0, -radius),
  ].map((p) => p.add(center));
  for (let i = 0; i < 4; i++) {
    const a = ring[i] ?? top;
    const b = ring[(i + 1) % 4] ?? top;
    for (const p of [a, b, top, a, bottom, b]) {
      list.positions.push(p.x, p.y, p.z);
      list.uvs.push(0, 0);
    }
  }
}

/**
 * Adds a round base on the floor: a flat cone of eight sides.
 *
 * @param list The triangles.
 * @param center The center on the floor.
 * @param radius The radius.
 */
function addBase(list: Triangles, center: Vector3, radius: number): void {
  const top = center.clone().setY(center.y + 0.06);
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2;
    const a1 = ((k + 1) / 8) * Math.PI * 2;
    const a = new Vector3(Math.cos(a0), 0, Math.sin(a0)).multiplyScalar(radius).add(center);
    const b = new Vector3(Math.cos(a1), 0, Math.sin(a1)).multiplyScalar(radius).add(center);
    for (const p of [a, top, b]) {
      list.positions.push(p.x, p.y, p.z);
      list.uvs.push(0, 0);
    }
  }
}

/**
 * Gives the plane that keeps the banners of a row at one side of the stage on that side of the
 * middle of the stage, so the banners of two rows do not meet in a side wind.
 *
 * @param row The group of the row at its place, which can differ from its spot
 *   (`Backdrop.#place()`).
 * @param reach The distance from the middle of the row to the outer edge of its last banner.
 * @returns The plane in the axes of the row, or none for a row across the middle.
 */
function middlePlane(row: Object3D, reach: number): ClothPlane[] {
  const { x, z } = row.position;
  if (Math.abs(x) - reach * Math.abs(Math.cos(row.rotation.y)) < ROD_GAP) {
    return [];
  }
  const side = Math.sign(x);
  const cos = Math.cos(row.rotation.y);
  const sin = Math.sin(row.rotation.y);
  const dx = (side * ROD_GAP) / 2 - x;
  const dz = -z;
  return [
    {
      point: new Vector3(dx * cos - dz * sin, 0, dx * sin + dz * cos),
      normal: new Vector3(side * cos, 0, side * sin),
    },
  ];
}

/**
 * Gives a row at a smaller scale (`Backdrop.#place()`): the row keeps its middle, and its half
 * span gets smaller. The banners keep their width, so the half span keeps room for each banner.
 *
 * @param row The row.
 * @param scale The scale, 1 for the full row.
 * @param count The count of the banners of the row.
 * @param width The width of a banner, in meters.
 * @returns The row.
 */
function fitRow(row: BannerRow, scale: number, count: number, width: number): BannerRow {
  const least = (Math.max(count, 1) - 1) * (width + FIT_ROW_GAP) * 0.5;
  return { ...row, halfSpan: Math.max(Math.min(least, row.halfSpan), row.halfSpan * scale) };
}

/**
 * Gives the planes that keep a banner of a row in its own cell, halfway to each banner next to
 * it, so the banners of a row do not meet in a strong side wind (design 4.5, cloth).
 *
 * @param slots The x of each banner of the row, from the left, in the axes of the row.
 * @param i The index of the banner.
 * @returns The planes in the axes of the row.
 */
function slotPlanes(slots: readonly number[], i: number): ClothPlane[] {
  const planes: ClothPlane[] = [];
  const x = slots[i] ?? 0;
  const left = slots[i - 1];
  const right = slots[i + 1];
  if (left !== undefined) {
    planes.push({
      point: new Vector3((left + x + ROD_GAP) / 2, 0, 0),
      normal: new Vector3(1, 0, 0),
    });
  }
  if (right !== undefined) {
    planes.push({
      point: new Vector3((x + right - ROD_GAP) / 2, 0, 0),
      normal: new Vector3(-1, 0, 0),
    });
  }
  return planes;
}

/** The gap between the pole of a standing banner and the plane that keeps the banner off it. */
const POLE_GAP = 0.012;

/** The least gap between two banners of a row that gets smaller (`fitRow()`), in meters. */
const FIT_ROW_GAP = 0.1;

/**
 * Gives the x of the slots of a symmetrical row.
 *
 * @param count The number of slots.
 * @param inner The x of the innermost slot of each side, or `null` to spread the row over the
 *   full width with no gap in the middle.
 * @param outer The x of the outermost slot.
 * @returns The x of each slot, from the left.
 */
export function rowSlots(count: number, inner: number | null, outer: number): number[] {
  if (count <= 0) {
    return [];
  }
  if (count === 1) {
    return [0];
  }
  if (inner === null || inner >= outer) {
    return Array.from({ length: count }, (_, i) => -outer + (2 * outer * i) / (count - 1));
  }
  const side = Math.floor(count / 2);
  const right = Array.from({ length: side }, (_, i) =>
    side === 1 ? (inner + outer) / 2 : inner + ((outer - inner) * i) / (side - 1),
  );
  const middle = count % 2 === 1 ? [0] : [];
  return [...right.map((x) => -x).toReversed(), ...middle, ...right];
}

/**
 * Adds the plinth of a floor stand: a low square block with a smaller block on top.
 *
 * @param list The triangles.
 * @param foot The middle of the bottom of the plinth.
 */
function addPlinth(list: Triangles, foot: Vector3): void {
  addBox(list, foot.clone().setY(foot.y + 0.04), new Vector3(0.36, 0.08, 0.36));
  addBox(list, foot.clone().setY(foot.y + 0.11), new Vector3(0.18, 0.06, 0.18));
}

/**
 * Adds the round base of a metal floor stand: a low disc with a dome and a collar.
 *
 * @param list The triangles.
 * @param foot The middle of the bottom of the base.
 */
function addRoundBase(list: Triangles, foot: Vector3): void {
  addBase(list, foot, BACKDROP.flags.floor.baseRadius);
  addKnob(list, foot.clone().setY(foot.y + 0.06), 0.08);
  addRod(list, foot.clone().setY(foot.y + 0.1), foot.clone().setY(foot.y + 0.22), 0.035);
}

/**
 * Adds the finial of a flag pole: a ball with a point above it.
 *
 * @param list The triangles.
 * @param top The top of the pole.
 */
function addFinial(list: Triangles, top: Vector3): void {
  addKnob(list, top.clone().setY(top.y + 0.04), 0.04);
  addRod(list, top.clone().setY(top.y + 0.07), top.clone().setY(top.y + 0.17), 0.012);
}

/**
 * Gives the image of a slot in a list of slots (design 4.5, backdrop).
 *
 * - `mirror`: when the pairs of the row can show each image, the outer pair shows the first
 *   image, the next pair the second, and so on, so the row stays symmetrical (ABCCBA). Else the
 *   slots show the images in their order from left to right, so each image shows.
 * - `repeat`: the images repeat from left to right (ABCABC).
 * - `group`: each image fills a block of next slots (AABBCC). With more images than slots, each
 *   slot shows the next image.
 *
 * @param count The number of slots.
 * @param images The images.
 * @param arrangement The order of the images.
 * @returns The image of each slot, from the left, or `null` with no image.
 */
export function slotImages(
  count: number,
  images: readonly string[],
  arrangement: Arrangement = 'mirror',
): (string | null)[] {
  const n = images.length;
  const pairs = Math.ceil(count / 2);
  const mirror = arrangement === 'mirror' && n <= pairs;
  return Array.from({ length: count }, (_, i) => {
    let rank = i;
    if (mirror) {
      rank = Math.min(i, count - 1 - i);
    } else if (arrangement === 'group' && n < count) {
      rank = Math.floor((i * n) / count);
    }
    return n === 0 ? null : (images[rank % n] ?? null);
  });
}

/**
 * Gives the flags of one flagpole group (design 4.5, backdrop). Each group has a staff for each
 * flag. A symmetrical or an alternating order gives each group all the flags. A grouped order
 * runs over the staffs of all the groups from the left, so each flag fills a block of next
 * staffs (AABBCC), and a group can show one flag on all its staffs.
 *
 * @param images The flags.
 * @param arrangement The order of the flags.
 * @param group The place of the group from the left.
 * @param groups The number of groups.
 * @returns The flag of each staff of the group.
 */
export function flagsOfGroup(
  images: readonly string[],
  arrangement: Arrangement,
  group: number,
  groups: number,
): (string | null)[] {
  if (arrangement !== 'group') {
    return [...images];
  }
  const n = images.length;
  const all = slotImages(n * groups, images, 'group');
  return all.slice(group * n, group * n + n);
}

const CLOTH_VERTEX = /* glsl */ `
uniform float uPlaneZ;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  // A camera behind the dressing sees no part of it, as the cutaway of the hall.
  if (cameraPosition.z < uPlaneZ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// The light of the cloth is the baked light of the hall (\`hallLight()\`): the ambient light, and
// the glow of the lit stage from a point above the stage center. The normal of each facet comes
// from the screen derivatives, so the folds have the flat facets of the low-poly props.
const CLOTH_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uUvBox;
uniform vec3 uBase;
uniform vec3 uTint;
uniform float uUnit;
uniform float uLevel;
uniform float uSheen;
uniform vec3 uSheenLight;
uniform vec3 uSheenColor;
uniform float uAmbient;
uniform float uGlow;
uniform float uReach;
uniform float uTop;
uniform float uWallHeight;
uniform float uFloorY;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 view = normalize(cameraPosition - vWorld);
  if (dot(n, view) < 0.0) {
    n = -n;
  }
  vec3 to = vec3(0.0, 0.25 * uUnit, 0.0) - vWorld;
  float distance = length(to);
  float facing = max(0.0, dot(n, to / distance));
  float glow = uGlow / (1.0 + pow(distance / uReach, 2.0));
  float height = clamp((vWorld.y - uFloorY) / uWallHeight, 0.0, 1.0);
  float light = (uAmbient + glow * (0.3 + 0.7 * facing)) * mix(1.0, uTop, height);
  // The texture has premultiplied alpha, so a filtered edge of a transparent image gets no dark
  // fringe.
  vec4 image = texture2D(uMap, uUvBox.xy + vUv * uUvBox.zw);
  vec3 albedo = (uBase * (1.0 - image.a) + image.rgb) * uTint;
  vec3 h = normalize(normalize(uSheenLight - vWorld) + view);
  float sheen = uSheen * pow(max(dot(n, h), 0.0), 28.0);
  gl_FragColor = vec4((albedo * light + sheen * uSheenColor) * uLevel, 1.0);
  #include <colorspace_fragment>
}
`;

const SCREEN_VERTEX = /* glsl */ `
uniform float uPlaneZ;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  if (cameraPosition.z < uPlaneZ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// The screen mixes two images. Each image fits inside the screen with dark bars. An LED wall
// shows a grid of dots in a close shot, and it fades the grid out where the dots get smaller than
// a pixel, so a wide shot shows no moire. A cloth shows a soft projection: less contrast, a
// warm hot spot in the middle, and the stage glow on the white cloth.
const SCREEN_FRAGMENT = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform vec2 uFromFit;
uniform vec2 uToFit;
uniform float uMix;
uniform float uLed;
uniform float uLevel;
uniform vec3 uTint;
uniform vec2 uGrid;
uniform float uUnit;
uniform float uGlow;
uniform float uReach;
varying vec2 vUv;
varying vec3 vWorld;
vec3 fitted(sampler2D map, vec2 fit) {
  vec2 q = (vUv - 0.5) / fit + 0.5;
  vec2 inside = step(vec2(0.0), q) * step(q, vec2(1.0));
  vec4 color = texture2D(map, clamp(q, 0.0, 1.0));
  return color.rgb * inside.x * inside.y;
}
void main() {
  vec3 image = mix(fitted(uFrom, uFromFit), fitted(uTo, uToFit), uMix) * uTint;
  vec3 color;
  if (uLed > 0.5) {
    vec2 cell = vUv * uGrid;
    float dot = smoothstep(0.48, 0.3, length(fract(cell) - 0.5));
    float fine = clamp(1.6 - 1.4 * max(fwidth(cell.x), fwidth(cell.y)), 0.0, 1.0);
    color = image * uLevel * mix(1.0, 0.45 + 0.9 * dot, fine) + vec3(0.006, 0.005, 0.005);
  } else {
    float distance = length(vec3(0.0, 0.25 * uUnit, 0.0) - vWorld);
    float glow = uGlow / (1.0 + pow(distance / uReach, 2.0));
    vec2 c = vUv - 0.5;
    float spot = 1.08 - 0.5 * dot(c, c);
    vec3 cloth = vec3(0.62, 0.6, 0.56) * (0.05 + 0.04 * glow);
    vec3 soft = mix(vec3(dot(image, vec3(0.3, 0.55, 0.15))), image, 0.85);
    color = cloth + soft * uLevel * spot * vec3(1.0, 0.97, 0.9);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/** A white texture of one pixel, for the parts with no image. */
function whiteTexture(): DataTexture {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** A black texture of one pixel, for a dark screen. */
function blackTexture(): DataTexture {
  const texture = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/** The part of a texture that a cloth shows: the offset and the scale of the coordinates. */
type UvBox = readonly [number, number, number, number];

/** The full texture. */
const FULL_BOX: UvBox = [0, 0, 1, 1];

/**
 * Gives the part of an image that covers a cloth of another aspect: the middle of the image, as
 * the fit "cover" of CSS.
 *
 * @param imageAspect The height over the width of the image.
 * @param clothAspect The height over the width of the cloth.
 * @returns The box of the coordinates.
 */
export function coverBox(imageAspect: number, clothAspect: number): UvBox {
  if (!(imageAspect > 0) || !(clothAspect > 0)) {
    return FULL_BOX;
  }
  if (imageAspect > clothAspect) {
    const share = clothAspect / imageAspect;
    return [0, (1 - share) / 2, 1, share];
  }
  const share = imageAspect / clothAspect;
  return [(1 - share) / 2, 0, share, 1];
}

/** One cloth of the dressing: its image, the aspect of its texture, and its part of it. */
interface ClothTexture {
  readonly texture: Texture;
  readonly box: UvBox;
}

/**
 * The stage dressing behind the stage (design 4.5, backdrop): the standing banners, the hanging
 * banners, the flagpole groups, and the screen. It takes no light, as the hall: each cloth takes
 * the baked light of the hall at its place, so the dressing stays darker than the lit stage. It
 * casts its shadows on the ground in the light of the venue ({@link DressingShade}). The group lives in the hall group of the shown layout, so the depth of
 * field reads its depth and the depth pass of the beam skips it.
 */
/**
 * Gives the cutaway plane of an item (the uniform `uPlaneZ`): a camera with a smaller z sees
 * nothing of it, as the cutaway of the hall.
 *
 * @param spot The spot of the item.
 * @param half Half the width of the item.
 * @returns The z of the plane.
 */
function cutawayZ(spot: DressingSpot, half: number): number {
  return spot.z - half * Math.abs(Math.sin(spot.yaw)) - 0.3;
}

/**
 * Gives the banners of each row of a list of banners (design 4.5, stage dressing). One row takes
 * each banner. Two rows stand at the two sides: the left row takes the first half and the right
 * row the last half, so a symmetrical order stays symmetrical. With an odd count, both rows show
 * the middle banner.
 *
 * @param count The number of banners.
 * @param rows The number of rows: 1 or 2.
 * @returns The indices of the banners of each row, from the left.
 */
export function rowShares(count: number, rows: number): number[][] {
  if (rows <= 1) {
    return [Array.from({ length: count }, (_, i) => i)];
  }
  const each = Math.ceil(count / 2);
  return [
    Array.from({ length: each }, (_, i) => i),
    Array.from({ length: each }, (_, i) => count - each + i),
  ];
}

export class Backdrop {
  /** The group of the dressing. */
  readonly group = new Group();
  /** The group that {@link Backdrop.#add} adds to: the group of the item that builds. */
  #target: Group = this.group;
  readonly #images: BackdropImageSource;
  readonly #white = whiteTexture();
  readonly #black = blackTexture();
  /** The textures of the built-in flags and of the images of the user, by a key. */
  readonly #textures = new Map<string, Texture>();
  /** The keys of the textures of the last build. */
  #used = new Set<string>();
  #settings: BackdropSettings = DEFAULT_BACKDROP;
  /** The look of the dressing in the stage style of the settings. */
  #style: DressingStyle = STAGE_STYLES[DEFAULT_BACKDROP.style].dressing;
  #stageSide = 0;
  /** The venue of the last build. */
  #scene: SceneId = DEFAULT_SCENE;
  /** The anchors of the venue of the last build. */
  #anchors: DressingAnchors = dressingAnchors(DEFAULT_SCENE, 1);
  #screenCues: readonly ScreenCue[] = [];
  #screen: ShaderMaterial | null = null;
  /** The light of the screen before the factor of the user (`LightSettings.screen`). */
  #screenLevel = 1;
  /** The height over the width of the screen of the last build. */
  #screenAspectBuilt = 9 / 16;
  /** The cloths of the last build, with their places in the wind. */
  readonly #cloths: MovingCloth[] = [];
  /** The meshes of the cloths, which take the new places after each frame. */
  readonly #batches: ClothBatch[] = [];
  /** The wind of the settings in the venue of the last build. */
  #wind: WindState = windState(DEFAULT_BACKDROP.wind, DEFAULT_SCENE);
  /** The free space of the venue, or `null` before the venue tells it. */
  #clearance: Clearance | null = null;
  /** The free space for the next item while the dressing builds, or `null`. */
  #room: Clearance | null = null;
  /** The stage and the items of the dressing in a build, with no venue (`Backdrop.#newRoom()`). */
  #others: Clearance | null = null;
  /** The test triangles of the items of a hall in a build (`Backdrop.#hallFit()`), or `null`. */
  #placed: PlacedTriangles | null = null;
  /** The time of the moving effects at the last frame, or `NaN` before the first frame. */
  #clothTime = Number.NaN;
  /** The time of the last frame that the steps of the cloth did not use, in seconds. */
  #clothDebt = 0;
  /** The videos that the screen plays. */
  readonly #videos = new Set<HTMLVideoElement>();
  /** The song time of the last frame, in seconds, for the play rate of the videos. */
  #lastSongSec = 0;
  /** The wall time of the last frame, in seconds, for the play rate of the videos. */
  #lastWallSec = 0;
  /** The shadows of the dressing on the ground, or `null` with none. */
  #shade: DressingShade | null = null;
  /**
   * The group that held the dressing when its shadows were made, or `undefined` when the
   * shadows must be made again (after a build).
   */
  #shadeHolder: Object3D | null | undefined = undefined;
  /**
   * The meshes of the cloths in the wind, whose shadows move. A cloth with a fixed position stays
   * still.
   */
  readonly #clothMeshes = new Set<Mesh>();

  /**
   * Creates the dressing. It is empty until {@link Backdrop.build}.
   *
   * @param images The images of the user.
   */
  constructor(images: BackdropImageSource) {
    this.#images = images;
    this.group.name = 'backdrop';
  }

  /** The settings of the last build. */
  get settings(): BackdropSettings {
    return this.#settings;
  }

  /**
   * Sets the light controls of the user (design 4.5, light controls) with no new build: the light
   * of the screen changes at once.
   *
   * @param light The light controls.
   */
  setLight(light: LightSettings): void {
    this.#settings = { ...this.#settings, light };
    const level = this.#screen?.uniforms['uLevel'];
    if (level) {
      level.value = this.#screenLevel * light.screen;
    }
  }

  /**
   * Sets the wind of the user (design 4.5, wind): the cloths feel the new wind from the next
   * frame. A new side of the wind, a change between still air and wind, or a new spread of the
   * flags builds the flags again, because the side to which each flag flies and its spread set its
   * space (`flagReach()`), and the side of the wind sets the side of the floor stands.
   *
   * @param wind The wind settings.
   */
  setWind(wind: WindSettings): void {
    const side = wind.from !== this.#settings.wind.from;
    this.#settings = { ...this.#settings, wind };
    const old = this.#wind;
    this.#wind = windState(wind, this.#scene);
    // The side of the wind sets the side of the floor stands. The side and the spread of each
    // flag set its space (`flagReach()`), and the margin of a cloth sets the test of each item
    // (`clothPad()`).
    const still = this.#wind.speed <= 0 !== old.speed <= 0;
    const pad = clothPad(this.#wind);
    const oldPad = clothPad(old);
    const spread =
      flagSpread(this.#wind) !== flagSpread(old) ||
      pad.side !== oldPad.side ||
      pad.front !== oldPad.front;
    const settings = this.#settings;
    const cloth = settings.flags.on || settings.standing.on || settings.hanging.on;
    if ((side || still || spread) && cloth) {
      this.rebuild();
    }
  }

  /**
   * Builds the dressing again for a stage, the settings, and a venue. The venue gives the anchors
   * of the dressing ({@link dressingAnchors}). With no venue, the venue of the last build stays.
   *
   * @param stageSide The stage side `S`, in meters, or 0 before the first stage.
   * @param settings The settings.
   * @param scene The venue.
   * @param clearance The free space of the venue ({@link Clearance}), or `null` for none. With
   *   no value, the last one stays for the same venue and stage.
   */
  build(
    stageSide: number,
    settings: BackdropSettings,
    scene: SceneId = this.#scene,
    clearance?: Clearance | null,
  ): void {
    if (clearance !== undefined) {
      this.#clearance = clearance;
    } else if (scene !== this.#scene || stageSide !== this.#stageSide) {
      this.#clearance = null;
    }
    this.#stageSide = stageSide;
    this.#settings = settings;
    this.#scene = scene;
    this.#anchors = dressingAnchors(scene, Math.max(stageSide, 1));
    this.#style = STAGE_STYLES[settings.style].dressing;
    this.#wind = windState(settings.wind, scene);
    this.#clear();
    if (stageSide <= 0) {
      return;
    }
    this.#room = this.#newRoom(true);
    this.#others = this.#newRoom(false);
    this.#placed = { corners: [], buckets: new Map() };
    const used = new Set<string>();
    const full = settings.screen.on ? screenSize(stageSide, this.#screenAspect()) : null;
    const fit = full ? this.#buildScreen(full, settings.screen.material, used) : null;
    const screen = fit?.size ?? null;
    if (settings.standing.on) {
      this.#buildStanding(settings.standing, screen, used);
    }
    if (settings.hanging.on) {
      this.#buildHanging(settings.hanging, screen, used);
    }
    if (settings.flags.on) {
      this.#buildFlags(settings.flags, fit, used);
    }
    for (const [key, texture] of this.#textures) {
      if (!used.has(key)) {
        texture.dispose();
        this.#textures.delete(key);
      }
    }
    this.#used = used;
    this.#room = null;
    this.#others = null;
    this.#placed = null;
  }

  /**
   * Builds the dressing again with the last settings, for example after a new image.
   */
  rebuild(): void {
    this.build(this.#stageSide, this.#settings);
  }

  /**
   * Forgets the texture of an image of the user, after a change of the image.
   *
   * @param id The image id.
   */
  forget(id: string): void {
    for (const [key, texture] of this.#textures) {
      if (key === id) {
        texture.dispose();
        this.#textures.delete(key);
      }
    }
  }

  /**
   * Sets the screen cues of the piece.
   *
   * @param cues The cues, sorted by time.
   */
  setScreenCues(cues: readonly ScreenCue[]): void {
    this.#screenCues = cues;
  }

  /**
   * Moves the dressing to a frame: the image of the screen, and the cloths in the wind.
   *
   * @param songSec The song time, for the screen cues.
   * @param timeSec The time of the moving effects, in seconds (`effectTime()`). A time that does
   *   not move (reduced motion) keeps each cloth at its settled hang.
   */
  frame(songSec: number, timeSec: number): void {
    this.#moveCloths(timeSec);
    this.#updateShade(timeSec);
    const screen = this.#screen;
    const wallSec = performance.now() / 1000;
    const songRate =
      wallSec > this.#lastWallSec
        ? (songSec - this.#lastSongSec) / (wallSec - this.#lastWallSec)
        : 0;
    this.#lastSongSec = songSec;
    this.#lastWallSec = wallSec;
    if (!screen) {
      this.#playVideos(new Map(), 0);
      return;
    }
    const first = this.#settings.screen.images[0] ?? null;
    const shown = screenFrame(this.#screenCues, first, songSec);
    this.#setScreenImage(screen, 'uFrom', 'uFromFit', shown.from);
    this.#setScreenImage(screen, 'uTo', 'uToFit', shown.to);
    const mix = screen.uniforms['uMix'];
    if (mix) {
      mix.value = shown.mix;
    }

    const targets = new Map<HTMLVideoElement, number>();
    const parts: readonly (readonly [string | null, number])[] = [
      [shown.to, shown.toSince],
      [shown.mix < 1 ? shown.from : null, shown.fromSince],
    ];
    for (const [id, since] of parts) {
      const video = id && isVideoId(id) ? this.#images.videoOf(id) : null;
      if (video && !targets.has(video)) {
        targets.set(video, Math.max(0, songSec - since));
      }
    }
    this.#playVideos(targets, songRate);
  }

  /**
   * Moves the cloths by the fixed steps of {@link CLOTH} up to a time (design 4.5, cloth). A
   * frame gives at most `CLOTH.maxSteps` steps, so a slow frame or a hidden page drops time and
   * the cloth does not jump.
   *
   * @param timeSec The time of the moving effects, in seconds.
   */
  #moveCloths(timeSec: number): void {
    const last = this.#clothTime;
    this.#clothTime = timeSec;
    if (this.#cloths.length === 0 || !(timeSec > last)) {
      return;
    }
    const step = CLOTH.step;
    const debt = this.#clothDebt + Math.min(timeSec - last, CLOTH.maxSteps * step);
    const steps = Math.floor(debt / step);
    this.#clothDebt = debt - steps * step;
    for (let k = 0; k < steps; k++) {
      const time = timeSec - (steps - 1 - k) * step;
      for (const moving of this.#cloths) {
        moving.cloth.step(step, this.#airOf(moving, time));
      }
    }
    if (steps > 0) {
      for (const batch of this.#batches) {
        batch.sync();
      }
    }
  }

  /**
   * Keeps the shadows of the dressing (design 4.5, backdrop). The shadows are made again after a
   * build and when the dressing moves to the hall of another layout, whose venue gives the light
   * and the ground. The shadows of the cloths follow the cloths in the wind.
   *
   * @param timeSec The time of the moving effects, in seconds.
   */
  #updateShade(timeSec: number): void {
    const holder = this.group.parent;
    if (holder !== this.#shadeHolder) {
      this.#makeShade(holder);
    }
    // The shadows of the cloths with a fixed position stay still.
    if (this.#shade?.moves) {
      this.#shade.refresh(timeSec);
    }
  }

  /**
   * Makes the shadows of the dressing in the light of the venue that holds it
   * (`setVenueShade()`). A hall sets no light, so it gets {@link HALL_SHADE}.
   *
   * @param holder The group that holds the dressing.
   */
  #makeShade(holder: Object3D | null): void {
    this.#shade?.dispose();
    this.#shade?.mesh.removeFromParent();
    this.#shade = null;
    this.#shadeHolder = holder;
    const side = this.#stageSide;
    if (side <= 0 || this.group.children.length === 0) {
      return;
    }
    const venue = venueShade(holder);
    const land = venue?.ground ?? this.#anchors.ground;
    // A shadow also falls on the top of the stage.
    const ground: GroundSampler = (x, z) =>
      keepsStageMargin(x, z, side, 0) ? Math.max(0, land(x, z)) : land(x, z);
    this.group.updateMatrixWorld(true);
    const inverse = this.group.matrixWorld.clone().invert();
    const still: ShadeCaster[] = [];
    const moving: ShadeCaster[] = [];
    const foot = new Vector3();
    this.group.traverse((child) => {
      if (!(child instanceof Mesh)) {
        return;
      }
      const matrix = inverse.clone().multiply(child.matrixWorld);
      foot.setFromMatrixPosition(matrix);
      const caster = { geometry: child.geometry, matrix, floor: ground(foot.x, foot.z) };
      (this.#clothMeshes.has(child) ? moving : still).push(caster);
    });
    this.#shade = new DressingShade(venue?.light ?? HALL_SHADE, ground, still, moving);
    this.group.add(this.#shade.mesh);
  }

  /**
   * Gives the air of a cloth at a time: the wind at the middle of the cloth, in the axes of its
   * mesh.
   *
   * @param moving The cloth.
   * @param time The time, in seconds.
   * @returns The air. The same object comes back on each call.
   */
  #airOf(moving: MovingCloth, time: number): ClothAirState {
    const air = CLOTH_AIR;
    air.time = time;
    if (moving.fixed) {
      // A cloth with a fixed position hangs in still air.
      air.wind.set(0, 0, 0);
      air.ripple = 0;
      return air;
    }
    const wind = windAt(this.#wind, time, moving.x, moving.z, air.wind);
    const { x, z } = wind;
    wind.x = x * moving.cos - z * moving.sin;
    wind.z = x * moving.sin + z * moving.cos;
    air.ripple = this.#wind.ripple;
    return air;
  }

  /**
   * Plays the videos on the screen at their song times, and pauses each other video.
   *
   * @param targets The time of each video on the screen, in seconds from its start.
   * @param songRate The song seconds in each wall second: 0 while the song pauses.
   */
  #playVideos(targets: ReadonlyMap<HTMLVideoElement, number>, songRate: number): void {
    const v = SCREEN_VIDEO;
    for (const video of this.#videos) {
      if (!targets.has(video)) {
        video.pause();
        this.#videos.delete(video);
      }
    }
    for (const [video, since] of targets) {
      this.#videos.add(video);
      const length = video.duration;
      if (!Number.isFinite(length) || length <= 0) {
        continue;
      }
      const target = since % length;
      // The gap goes around the loop: the end of the video is next to its start.
      const gap = ((((video.currentTime - target) % length) + 1.5 * length) % length) - length / 2;
      const playing = songRate > 0.01;
      if (!playing) {
        video.pause();
        if (Math.abs(gap) > v.stillDrift && !video.seeking) {
          video.currentTime = target;
        }
        continue;
      }
      const rate = Math.min(v.rates[1], Math.max(v.rates[0], songRate));
      const stepped = Math.max(v.rates[0], Math.round(rate / v.rateStep) * v.rateStep);
      if (Math.abs(video.playbackRate - stepped) > v.rateStep / 2) {
        video.playbackRate = stepped;
      }
      if (Math.abs(gap) > v.drift && !video.seeking) {
        video.currentTime = target;
      }
      if (video.paused) {
        video.play().catch(() => undefined);
      }
    }
  }

  /** Frees the GPU resources. */
  dispose(): void {
    this.#playVideos(new Map(), 0);
    this.#clear();
    for (const texture of this.#textures.values()) {
      texture.dispose();
    }
    this.#textures.clear();
    this.#white.dispose();
    this.#black.dispose();
  }

  /** Removes and frees the meshes and the materials. The textures stay for the next build. */
  #clear(): void {
    this.#shade?.dispose();
    this.#shade = null;
    this.#shadeHolder = undefined;
    this.#clothMeshes.clear();
    this.group.traverse((child) => {
      if (child instanceof Mesh) {
        child.geometry.dispose();
        if (child.material instanceof ShaderMaterial) {
          child.material.dispose();
        }
      }
    });
    this.group.clear();
    this.#target = this.group;
    this.#screen = null;
    this.#cloths.length = 0;
    this.#batches.length = 0;
  }

  /**
   * Gives the texture of an image.
   *
   * @param id The image id.
   * @param aspect The height over the width of the cloth, for a built-in flag.
   * @param upright True for a banner, which turns a built-in flag upright.
   * @param used The keys of the textures of the build.
   * @returns The texture and the part that covers the cloth, or `null` for an image that is not
   *   there.
   */
  #texture(id: string, aspect: number, upright: boolean, used: Set<string>): ClothTexture | null {
    const flag = /^flag:([a-z]{2,5})$/u.exec(id)?.[1];
    if (flag) {
      const height = upright ? 1024 : Math.round(768 * aspect);
      const width = upright ? Math.round(1024 / aspect) : 768;
      // A flag drawn before its artwork loaded gets a new texture once the artwork is there.
      const key = `${id}@${width}x${height}${flagArtReady(flag) ? '' : ':field'}`;
      used.add(key);
      let texture = this.#textures.get(key);
      if (!texture) {
        texture = canvasTexture(drawFlag(flag, width, height, upright));
        this.#textures.set(key, texture);
      }
      return { texture, box: FULL_BOX };
    }
    if (isVideoId(id)) {
      const video = this.#images.videoOf(id);
      if (!video) {
        return null;
      }
      used.add(id);
      let texture = this.#textures.get(id);
      if (!texture) {
        texture = new VideoTexture(video);
        texture.colorSpace = SRGBColorSpace;
        texture.premultiplyAlpha = true;
        this.#textures.set(id, texture);
      }
      const ratio = video.videoWidth > 0 ? video.videoHeight / video.videoWidth : 9 / 16;
      return { texture, box: coverBox(ratio, aspect) };
    }
    const canvas = this.#images.canvasOf(id);
    if (!canvas) {
      return null;
    }
    used.add(id);
    let texture = this.#textures.get(id);
    if (!texture) {
      texture = canvasTexture(canvas);
      this.#textures.set(id, texture);
    }
    return { texture, box: coverBox(canvas.height / canvas.width, aspect) };
  }

  /**
   * Gives the height over the width of a cloth.
   *
   * @param id The image id.
   * @param set The aspect of the setting, or 0 to follow the image.
   * @param flagAspect The aspect of a built-in flag that follows the image.
   * @returns The aspect.
   */
  #aspectOf(id: string | null, set: number, flagAspect: number): number {
    if (set > 0) {
      return set;
    }
    const canvas = id && !id.startsWith('flag:') ? this.#images.canvasOf(id) : null;
    return canvas ? Math.min(6, Math.max(0.5, canvas.height / canvas.width)) : flagAspect;
  }

  /**
   * Gives the height over the width of the screen: the aspect of the setting, or the aspect of
   * the first image of the list. A built-in flag draws at each aspect, so it keeps 16:9. A video
   * gives the aspect of its first frame.
   *
   * @returns The aspect.
   */
  #screenAspect(): number {
    const { aspect, images } = this.#settings.screen;
    if (aspect > 0) {
      return aspect;
    }
    const first = images[0];
    const canvas = first && !first.startsWith('flag:') ? this.#images.canvasOf(first) : null;
    const [low, high] = BACKDROP.screen.follow;
    return canvas && canvas.width > 0
      ? Math.min(high, Math.max(low, canvas.height / canvas.width))
      : 9 / 16;
  }

  /**
   * Creates the material of a cloth or of a solid part.
   *
   * @param planeZ The cutaway plane: a camera with a smaller z sees nothing.
   * @param map The texture, or `null` for a solid part.
   * @param box The part of the texture.
   * @param tint The color of a solid part, in sRGB.
   * @param sheen The strength of the sheen.
   * @returns The material.
   */
  #material(
    planeZ: number,
    map: Texture | null,
    box: UvBox,
    tint: string,
    sheen: number,
  ): ShaderMaterial {
    const light = this.#anchors.light;
    const material = new ShaderMaterial({
      vertexShader: CLOTH_VERTEX,
      fragmentShader: CLOTH_FRAGMENT,
      side: DoubleSide,
      uniforms: {
        uMap: { value: map ?? this.#white },
        uUvBox: { value: [...box] },
        uBase: { value: new Color(BACKDROP.colors.cloth) },
        uTint: { value: new Color(tint) },
        uUnit: { value: light.unit },
        uLevel: { value: this.#style.level },
        uSheen: { value: sheen },
        uSheenLight: { value: new Vector3(...light.sheen) },
        uSheenColor: { value: new Vector3(...this.#style.sheenColor) },
        uAmbient: { value: light.ambient },
        uGlow: { value: light.glow },
        uReach: { value: light.reach },
        uTop: { value: light.top },
        uWallHeight: { value: light.wallHeight },
        uFloorY: { value: this.#anchors.floorY },
        uPlaneZ: { value: planeZ },
      },
    });
    // The depth draw of the hall for the depth of field keeps this material, so that it also
    // drops the dressing for a camera behind it.
    material.allowOverride = false;
    return material;
  }

  /**
   * Adds a mesh of triangles.
   *
   * @param list The triangles.
   * @param material The material.
   * @param name The name of the mesh.
   */
  #add(list: Triangles, material: ShaderMaterial, name: string): void {
    if (list.empty) {
      material.dispose();
      return;
    }
    const mesh = new Mesh(list.build(), material);
    mesh.name = name;
    this.#target.add(mesh);
  }

  /**
   * Builds an item in the axes of its spot, with no parent.
   *
   * @param spot The spot.
   * @param name The name of the group.
   * @param build Adds the parts of the item to the group.
   * @returns The group.
   */
  #item(spot: DressingSpot, name: string, build: () => void): Group {
    const group = new Group();
    group.name = name;
    group.position.set(spot.x, spot.y, spot.z);
    group.rotation.y = spot.yaw;
    const outer = this.#target;
    this.#target = group;
    build();
    this.#target = outer;
    group.updateMatrixWorld(true);
    return group;
  }

  /**
   * Adds an item at its spot (design 4.5, dressing places). In a venue where the items stand on
   * open ground (`DressingAnchors.moves`), an item that meets a part of the venue or an item
   * before it moves to the nearest free spot (`freeSpot()`). With no free spot in reach, the item
   * gets smaller in steps and looks again (`BACKDROP.flags.place.fits`). In a venue where each
   * item keeps its place, an item that crosses a part of the venue moves a little
   * (`Backdrop.#hallFit()`), and then gets smaller in steps. An item with no free place at all
   * does not show. Each item keeps the next items clear of it.
   *
   * @param spot The spot of the venue.
   * @param name The name of the group.
   * @param build Adds the parts of the item to the group, at its fit.
   * @param moves The number of heights (`lifts`) and of places along the wall (`slides`) to try
   *   in a venue where the item keeps its place.
   * @returns The fit of the item, or `null` for an item that does not show.
   */
  #place(
    spot: DressingSpot,
    name: string,
    build: (fit: ItemFit) => void,
    moves: ItemMoves = { lifts: 1, slides: 1, fixed: false },
  ): ItemFit | null {
    const room = this.#room;
    const place = BACKDROP.flags.place;
    const open = room !== null && this.#anchors.moves;
    const triangles = room !== null && !open ? (this.#clearance?.triangles ?? null) : null;
    for (let k = 0; k < (open || triangles ? place.fits : 1); k++) {
      const scale = 1 - k * place.fitStep;
      const first: ItemFit = { scale, out: 0, lift: 0, slide: 0, mounts: true };
      let fit: ItemFit | null = first;
      let at: DressingSpot | null = spot;
      let group: Group | null = null;
      if (room) {
        const cloths = this.#cloths.length;
        const batches = this.#batches.length;
        // The test in a hall leaves out the cables and the brackets, which meet the venue on
        // purpose.
        const test = this.#item(spot, name, () => {
          build(triangles ? { ...first, mounts: false } : first);
        });
        if (triangles) {
          fit = this.#hallFit(test, scale, triangles, moves);
        } else {
          const reach = itemReach(room, test, spot, this.#anchors.ground);
          at = freeSpot(
            room,
            () => reach,
            spot,
            (free) => free,
            null,
            [0],
          );
        }
        if (at === spot && !triangles) {
          group = test;
        } else {
          this.#cloths.length = cloths;
          this.#batches.length = batches;
          this.#drop(test);
        }
      }
      if (!at || !fit) {
        continue;
      }
      if (!group) {
        const placed = fit;
        group = this.#item(slideSpot(at, fit.slide), name, () => {
          build(placed);
        });
      }
      this.#target.add(group);
      if (room) {
        const items = emptyLike(room);
        addToClearance(items, group, this.#anchors.ground);
        // The banners of a row swing in the wind past their settled form.
        const sway = name.endsWith('-row') ? clothPad(this.#wind, moves.fixed).side : 0;
        addWidened(room, items, place.itemGap + sway);
        if (this.#others) {
          addWidened(this.#others, items, place.itemGap + sway);
        }
      }
      return fit;
    }
    return null;
  }

  /**
   * Finds the smallest move of an item in a venue where each item keeps its place, so that the
   * item does not cross a part of the venue (`shiftedCrossesVenue()`): out from its wall in steps
   * (`BACKDROP.flags.place.outs`), down and up in steps (`lifts`), and along its wall away from
   * the middle in steps (`slides`). An item that moves keeps out of the stage and the room of
   * the players above it. Each move is a shift of one test build, so the search is quick.
   *
   * @param test The test build of the item at its spot, without its cables and its brackets.
   * @param scale The scale of the item.
   * @param triangles The triangles of the venue.
   * @param moves The number of heights and of places along the wall to try.
   * @returns The fit, or `null` when no move is free.
   */
  #hallFit(
    test: Group,
    scale: number,
    triangles: VenueTriangles,
    moves: ItemMoves,
  ): ItemFit | null {
    const place = BACKDROP.flags.place;
    // A cloth that moves out from its wall can swing back toward the wall, so the box of each
    // cloth also reaches back by the distance out.
    const pad = clothPad(this.#wind, moves.fixed);
    const hulls = Array.from({ length: place.outs }, (_, j) =>
      itemTriangles(test, itemTest, { ...pad, back: pad.back + j * place.outStep }),
    );
    const across = new Vector3().setFromMatrixColumn(test.matrixWorld, 0).normalize();
    const forward = new Vector3().setFromMatrixColumn(test.matrixWorld, 2).normalize();
    const away = across.x * test.position.x + across.z * test.position.z < 0 ? -1 : 1;
    // Each fit with its number of steps from the spot, and its number of steps out.
    const fits: [ItemFit, number, number][] = [];
    for (let s = 0; s < moves.slides; s++) {
      for (let l = 0; l < moves.lifts; l++) {
        for (let j = 0; j < place.outs; j++) {
          const fit: ItemFit = {
            scale,
            out: j * place.outStep,
            // 0, down one step, up one step, down two steps, and so on.
            lift: (l % 2 === 1 ? -1 : 1) * Math.ceil(l / 2) * place.liftStep,
            slide: away * s * place.slideStep,
            mounts: true,
          };
          fits.push([fit, s + Math.ceil(l / 2) + j, j]);
        }
      }
    }
    const shift = new Vector3();
    const placed = this.#placed;
    for (const [fit, , j] of fits.toSorted((a, b) => a[1] - b[1])) {
      const hull = hulls[j]!;
      shift.copy(forward).multiplyScalar(fit.out).addScaledVector(across, fit.slide);
      shift.y += fit.lift;
      const moved = fit.out > 0 || fit.lift < 0 || fit.slide !== 0;
      if (
        !shiftedCrossesVenue(triangles, hull, shift) &&
        !(placed && shiftedCrossesVenue(placed, hull, shift)) &&
        !(moved && this.#inStage(hull.corners, shift))
      ) {
        if (placed) {
          addPlaced(placed, hull.corners, shift);
        }
        return fit;
      }
    }
    return null;
  }

  /**
   * Tells if an item meets the stage or the room of the players above it. Each corner of the
   * triangles of the item counts by itself: the box of a row along a slanted wall covers a corner
   * of the stage that the row does not reach.
   *
   * @param corners The corners of the triangles of the item (`itemTriangles()`).
   * @param shift The shift of the item.
   * @returns True for an item in the stage.
   */
  #inStage(corners: Float32Array, shift: Vector3): boolean {
    const place = BACKDROP.flags.place;
    const half = this.#stageSide / 2 + place.stageGap;
    for (let at = 0; at + 2 < corners.length; at += 3) {
      if (
        Math.abs(corners[at]! + shift.x) < half &&
        Math.abs(corners[at + 2]! + shift.z) < half &&
        corners[at + 1]! + shift.y < place.headroom
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Frees an item that does not show: its meshes and its materials, except the shared material
   * of the screen.
   *
   * @param group The group of the item.
   */
  #drop(group: Group): void {
    group.traverse((child) => {
      if (child instanceof Mesh) {
        this.#clothMeshes.delete(child);
        child.geometry.dispose();
        if (child.material instanceof ShaderMaterial && child.material !== this.#screen) {
          child.material.dispose();
        }
      }
    });
  }

  /**
   * Adds cloths, one mesh for each image (design 4.5, cloth). Each cloth settles in the wind of
   * the time 0 before its first frame, so a new build shows the cloth at its hang.
   *
   * @param planeZ The cutaway plane.
   * @param cloths The cloths: the image, and the plan of the cloth in the axes of the item.
   * @param name The name of the meshes.
   * @param fixed True to fix the position of each cloth: a second edge is pinned, and the cloth
   *   hangs in still air ({@link fixedPlan}).
   */
  #addCloths(planeZ: number, cloths: readonly PlannedCloth[], name: string, fixed: boolean): void {
    const item = this.#target;
    const cos = Math.cos(item.rotation.y);
    const sin = Math.sin(item.rotation.y);
    const groups = new Map<Texture, { box: UvBox; cloths: Cloth[] }>();
    for (const { texture, plan } of cloths) {
      let entry = groups.get(texture.texture);
      if (!entry) {
        entry = { box: texture.box, cloths: [] };
        groups.set(texture.texture, entry);
      }
      const cloth = new Cloth(fixed ? fixedPlan(plan, BACKDROP.fixedSlack) : plan);
      const lx = cloth.positions[3 * cloth.middle] ?? 0;
      const lz = cloth.positions[3 * cloth.middle + 2] ?? 0;
      const moving: MovingCloth = {
        cloth,
        fixed,
        cos,
        sin,
        x: item.position.x + lx * cos + lz * sin,
        z: item.position.z - lx * sin + lz * cos,
      };
      for (let t = 0; t < CLOTH.settleSec; t += CLOTH.step) {
        cloth.step(CLOTH.step, this.#airOf(moving, t), CLOTH.settleDamping);
      }
      this.#cloths.push(moving);
      entry.cloths.push(cloth);
    }
    for (const [texture, { box, cloths: list }] of groups) {
      const batch = new ClothBatch(list);
      const material = this.#material(planeZ, texture, box, '#ffffff', this.#style.sheen.cloth);
      const mesh = new Mesh(batch.geometry, material);
      mesh.name = name;
      item.add(mesh);
      this.#batches.push(batch);
      if (!fixed) {
        this.#clothMeshes.add(mesh);
      }
    }
  }

  /**
   * Gives the half width of the free middle of a row with the screen, or `null` with no gap. Only
   * a single screen in the middle needs a gap.
   *
   * @param row The row.
   * @param screen The width and the height of the screen, or `null` with no screen.
   * @param screenGap The gap between the screen and the nearest banner.
   * @param width The width of a banner.
   * @returns The x of the innermost slot of each side, or `null`.
   */
  #rowInner(
    row: BannerRow,
    screen: ScreenSize | null,
    screenGap: number,
    width: number,
  ): number | null {
    const single = this.#anchors.screen.spots.length === 1;
    return row.screenGap && screen && single ? screen[0] / 2 + screenGap + width / 2 : null;
  }

  /**
   * Builds the standing banners: rows of chrome poles on round bases, each with a cross bar and a
   * banner, as the first reference image of the dressing. A row in front of the screen leaves a
   * gap for it. Two rows share the banners ({@link rowShares}).
   *
   * @param set The settings.
   * @param screen The width and the height of the screen, or `null` with no screen.
   * @param used The keys of the textures.
   */
  #buildStanding(set: BannerSettings, screen: ScreenSize | null, used: Set<string>): void {
    const rows = this.#anchors.standing;
    const images = slotImages(set.count, set.images, set.arrangement);
    for (const [r, share] of rowShares(set.count, rows.length).entries()) {
      const row = rows[r];
      if (row) {
        const rowImages = share.map((i) => images[i] ?? null);
        this.#place(
          row.spot,
          'standing-row',
          (fit) => {
            const width = BACKDROP.standing.width * fit.scale;
            const fitted = fitRow(row, fit.scale, rowImages.length, width);
            this.#standingRow(fitted, rowImages, set, screen, used, fit);
          },
          { lifts: 1, slides: 1, fixed: set.fixed },
        );
      }
    }
  }

  /**
   * Adds one row of standing banners in the axes of its spot.
   *
   * @param row The row.
   * @param images The image of each banner, from the left.
   * @param set The settings.
   * @param screen The width and the height of the screen, or `null` with no screen.
   * @param used The keys of the textures.
   * @param fit The fit of the row (`Backdrop.#place()`): a row that gets smaller has smaller and
   *   lower banners, so it fits under a low part of the venue.
   */
  #standingRow(
    row: BannerRow,
    images: readonly (string | null)[],
    set: BannerSettings,
    screen: ScreenSize | null,
    used: Set<string>,
    fit: ItemFit,
  ): void {
    const place = BACKDROP.standing;
    const z = fit.out;
    const floor = 0;
    const width = place.width * fit.scale;
    const inner = this.#rowInner(row, screen, place.screenGap, width);
    const metal = new Triangles();
    const cloths: PlannedCloth[] = [];
    const slots = rowSlots(images.length, inner, Math.max(row.halfSpan, (inner ?? 0) + width));
    const reach = Math.max(...slots.map((x) => Math.abs(x)), 0) + width;
    const middle = middlePlane(this.#target, reach);
    for (const [i, x] of slots.entries()) {
      const id = images[i] ?? null;
      const aspect = this.#aspectOf(id, set.aspect, place.flagAspect);
      const height = width * aspect;
      const top = floor + place.clearance + height;
      const poleTop = top + place.poleTop;
      addBase(metal, new Vector3(x, floor, z), place.baseRadius);
      addRod(metal, new Vector3(x, floor, z), new Vector3(x, poleTop, z), place.poleRadius);
      addKnob(metal, new Vector3(x, poleTop + 0.03, z), 0.045);
      const half = width / 2 + 0.05;
      const barY = top + 0.02;
      addRod(
        metal,
        new Vector3(x - half, barY, z + 0.04),
        new Vector3(x + half, barY, z + 0.04),
        0.014,
      );
      addKnob(metal, new Vector3(x - half - 0.02, barY, z + 0.04), 0.03);
      addKnob(metal, new Vector3(x + half + 0.02, barY, z + 0.04), 0.03);
      addRod(metal, new Vector3(x, poleTop, z), new Vector3(x - half, barY, z + 0.04), 0.004);
      addRod(metal, new Vector3(x, poleTop, z), new Vector3(x + half, barY, z + 0.04), 0.004);
      const texture = id ? this.#texture(id, aspect, true, used) : null;
      if (texture) {
        // A plane in front of the pole keeps the banner off it when the wind blows from the front.
        const front: ClothPlane = {
          point: new Vector3(0, 0, z + place.poleRadius + POLE_GAP),
          normal: new Vector3(0, 0, 1),
        };
        const plan = bannerPlan(
          new Vector3(x, top, z + 0.06),
          width,
          height,
          set.cut,
          BACKDROP.bannerCloth.standing,
          [...middle, ...slotPlanes(slots, i), front],
        );
        cloths.push({ texture, plan });
      }
    }
    const planeZ = cutawayZ(row.spot, row.halfSpan);
    this.#add(
      metal,
      this.#material(planeZ, null, FULL_BOX, this.#style.metal, this.#style.sheen.metal),
      'standing-poles',
    );
    this.#addCloths(planeZ, cloths, 'standing-banners', set.fixed);
  }

  /**
   * Builds the hanging banners: rows of banners on wooden rods below a dark batten, as the second
   * reference image of the dressing. A row behind the screen leaves a gap for it. Two rows share
   * the banners ({@link rowShares}).
   *
   * @param set The settings.
   * @param screen The width and the height of the screen, or `null` with no screen.
   * @param used The keys of the textures.
   */
  #buildHanging(set: BannerSettings, screen: ScreenSize | null, used: Set<string>): void {
    const { rows } = this.#anchors.hanging;
    const images = slotImages(set.count, set.images, set.arrangement);
    for (const [r, share] of rowShares(set.count, rows.length).entries()) {
      const row = rows[r];
      if (row) {
        const rowImages = share.map((i) => images[i] ?? null);
        this.#place(
          row.spot,
          'hanging-row',
          (fit) => {
            const width = BACKDROP.hanging.width;
            const fitted = fitRow(row, fit.scale, rowImages.length, width);
            this.#hangingRow(fitted, rowImages, set, screen, used, fit);
          },
          {
            lifts: this.#anchors.hanging.mount === 'posts' ? 1 : BACKDROP.flags.place.lifts,
            slides: BACKDROP.flags.place.slides,
            fixed: set.fixed,
          },
        );
      }
    }
  }

  /**
   * Adds one row of hanging banners in the axes of its spot, with its support: cables to the
   * ceiling, brackets on a wall, or a truss on two posts (`DressingAnchors.hanging.mount`).
   *
   * @param row The row.
   * @param images The image of each banner, from the left.
   * @param set The settings.
   * @param screen The width and the height of the screen, or `null` with no screen.
   * @param used The keys of the textures.
   * @param fit The fit of the row (`Backdrop.#place()`): the distance in front of its spot, and
   *   true to build the cables or the brackets.
   */
  #hangingRow(
    row: BannerRow,
    images: readonly (string | null)[],
    set: BannerSettings,
    screen: ScreenSize | null,
    used: Set<string>,
    fit: ItemFit,
  ): void {
    const place = BACKDROP.hanging;
    const z = fit.out;
    const battenY = fit.lift;
    const inner = this.#rowInner(row, screen, place.screenGap, place.width);
    const slots = rowSlots(
      images.length,
      inner,
      Math.max(row.halfSpan, (inner ?? 0) + place.width),
    );
    const dark = new Triangles();
    const rods = new Triangles();
    const span = Math.max(...slots.map((x) => Math.abs(x)), 0) + place.width;
    const mount = this.#anchors.hanging.mount;
    if (mount === 'posts') {
      const truss = BACKDROP.hanging.truss;
      const ground = this.#anchors.floorY - row.spot.y;
      const end = span + truss.side;
      addBox(dark, new Vector3(0, battenY, z), new Vector3(2 * end, truss.side, truss.side));
      for (const x of [-end, end]) {
        const height = truss.above + battenY - ground;
        addBox(
          dark,
          new Vector3(x, ground + height / 2, z),
          new Vector3(truss.side, height, truss.side),
        );
        addBox(dark, new Vector3(x, ground + 0.02, z), new Vector3(truss.foot, 0.04, truss.foot));
      }
    } else {
      addRod(dark, new Vector3(-span, battenY, z), new Vector3(span, battenY, z), 0.03);
      for (const x of fit.mounts ? [-span * 0.8, span * 0.8] : []) {
        if (mount === 'cables') {
          addRod(dark, new Vector3(x, battenY, z), new Vector3(x, battenY + 12, z), 0.006);
        } else {
          // A bracket: an arm from the wall up to the batten, and a plate on the wall.
          const wall = -place.wallGap;
          addRod(dark, new Vector3(x, battenY - 0.25, wall), new Vector3(x, battenY, z), 0.02);
          addBox(dark, new Vector3(x, battenY - 0.1, wall), new Vector3(0.12, 0.4, 0.02));
        }
      }
    }
    const cloths: PlannedCloth[] = [];
    // A row on wall brackets hangs in front of the wall.
    const planes: ClothPlane[] =
      mount === 'wall'
        ? [{ point: new Vector3(0, 0, -place.wallGap), normal: new Vector3(0, 0, 1) }]
        : [];
    planes.push(...middlePlane(this.#target, span));
    for (const [i, x] of slots.entries()) {
      const id = images[i] ?? null;
      const aspect = this.#aspectOf(id, set.aspect, place.flagAspect);
      const height = place.width * aspect;
      const top = battenY - place.drop;
      const half = place.width / 2 + 0.07;
      addRod(rods, new Vector3(x - half, top, z), new Vector3(x + half, top, z), 0.022);
      addKnob(rods, new Vector3(x - half - 0.03, top, z), 0.045);
      addKnob(rods, new Vector3(x + half + 0.03, top, z), 0.045);
      addRod(dark, new Vector3(x - half + 0.05, top, z), new Vector3(x, battenY, z), 0.005);
      addRod(dark, new Vector3(x + half - 0.05, top, z), new Vector3(x, battenY, z), 0.005);
      const texture = id ? this.#texture(id, aspect, true, used) : null;
      if (texture) {
        const plan = bannerPlan(
          new Vector3(x, top - 0.03, z + 0.03),
          place.width,
          height,
          set.cut,
          BACKDROP.bannerCloth.hanging,
          [...planes, ...slotPlanes(slots, i)],
        );
        cloths.push({ texture, plan });
      }
    }
    const planeZ = cutawayZ(row.spot, span);
    this.#add(dark, this.#material(planeZ, null, FULL_BOX, this.#style.dark, 0.1), 'batten');
    this.#add(rods, this.#material(planeZ, null, FULL_BOX, this.#style.rod, 0.2), 'banner-rods');
    this.#addCloths(planeZ, cloths, 'hanging-banners', set.fixed);
  }

  /**
   * Builds the flags in their groups (design 4.5, backdrop). Each venue gives the spots of the
   * groups (`DressingAnchors.flags`). In a symmetrical order, the right side mirrors the left
   * side. The stand of the settings sets the form of each group:
   *
   * - `group`: a tall pole with staffs in pairs that lean out to each side, as the third reference
   *   image of the dressing.
   * - `floor`: a row of upright wooden poles, each on its own plinth on the floor, as the indoor
   *   flags of the reference images.
   * - `fan`: wooden poles that fan out from one base on the floor, as the indoor flag stand of the
   *   reference images.
   * - `wall`: short poles that rise out of the wall behind the group, each flag hanging down along
   *   its pole, as the flags on the front of a building. Where the venue has no wall at the group,
   *   each pole stands on its own mast.
   *
   * Each flag is a cloth in the wind (design 4.5, cloth). The limpness sets the stiffness of its
   * bend springs.
   *
   * @param set The settings of the flags.
   * @param screen The screen as it shows, or `null` with no screen.
   * @param used The keys of the textures.
   */
  #buildFlags(set: FlagSettings, screen: ScreenFit | null, used: Set<string>): void {
    const place = BACKDROP.flags;
    const bend = flagBend(set.limpness);
    const anchors = this.#anchors;
    const places: FlagPlace[] = [];
    const wall = anchors.flags.wall;
    const pilasters = set.stand === 'wall' ? anchors.flags.pilasters : null;
    // The wall poles of a venue with pilasters fan out from the pilasters, at the wall.
    const sides = pilasters ? pilasters.spots : anchors.flags.side;
    const sideWall = pilasters ? 0 : wall.side;
    const face = pilasters ? pilasters.depth : null;
    for (let j = 0; j < Math.floor(set.groups / 2); j++) {
      const spot = sides[Math.min(j, sides.length - 1)];
      if (spot) {
        const left = { ...spot, x: -spot.x, yaw: -spot.yaw };
        for (const at of [left, spot]) {
          places.push({ spot: at, foot: 0, height: place.poleHeight, wall: sideWall, face });
        }
      }
    }
    const middleScreen = anchors.screen.spots.length === 1 ? anchors.screen.spots[0] : undefined;
    if (set.groups % 2 === 1) {
      if (screen && middleScreen) {
        if (set.stand === 'group') {
          places.push({
            spot: {
              ...middleScreen,
              x: middleScreen.x + (screen.out - 0.08) * Math.sin(middleScreen.yaw),
              z: middleScreen.z + (screen.out - 0.08) * Math.cos(middleScreen.yaw),
            },
            foot: screen.bottom + screen.size[1] + BACKDROP.screen.bezel + MOUNT_GAP,
            height: place.middlePole,
            wall: null,
            face: null,
          });
        }
      } else if (anchors.flags.middle) {
        // A floor stand in the middle would hide a middle screen, so it stands only without one.
        places.push({
          spot: anchors.flags.middle,
          foot: 0,
          height: place.poleHeight,
          wall: wall.middle,
          face: null,
        });
      }
    }
    const count = Math.max(1, set.images.length);
    const order = places.map(({ spot }) => spot.x).toSorted((a, b) => a - b);
    const room = this.#room ?? this.#newRoom(true);
    const others = this.#others ?? this.#newRoom(false);
    const ground = this.#anchors.ground;
    for (const { spot: given, foot, height, wall: back, face: front } of places) {
      // In a symmetrical order, the right group mirrors the left group, so the flag order runs
      // from the outside in.
      const mirrorGroup = set.arrangement === 'mirror' && given.x > 0;
      const groupFlags = flagsOfGroup(
        set.images,
        set.arrangement,
        order.indexOf(given.x),
        places.length,
      );
      // The plan of the group for each turn. The plan does not change with the place.
      const plans = new Map<number, FlagGroupPlan>();
      const planFor = (yaw: number): FlagGroupPlan => {
        let plan = plans.get(yaw);
        if (!plan) {
          plan = this.#flagGroup(
            set,
            bend,
            { ...given, yaw },
            [foot, height],
            [back, front],
            groupFlags,
            mirrorGroup,
            used,
          );
          plans.set(yaw, plan);
        }
        return plan;
      };
      // A group on the floor moves to the nearest free place (`freeSpot()`), and it stands on the
      // lowest ground under it, so no foot floats over a slope of the sand. Each base stands on
      // level ground (`FOOT_RISE`). A group with no free place in reach does not show. The wall
      // poles on a wall keep their places. The pole on the screen keeps its place, and it shows
      // only where the venue leaves its flags free.
      const free = foot === 0 && (set.stand !== 'wall' || (back === null && front === null));
      const onScreen = foot > 0 && set.stand !== 'wall';
      const onWall = set.stand === 'wall' && !free;
      const cloths = this.#cloths.length;
      const batches = this.#batches.length;
      const settle = (at: DressingSpot): DressingSpot => this.#onGround(at, count);
      const venue = this.#clearance;
      const triangles = venue?.triangles ?? null;
      const onScreenHits = (): boolean => {
        const reach = planFor(given.yaw).reach;
        // The cables of the screen rise at its sides (`SCREEN_CABLE`) in the plane of the pole.
        const cables =
          screen && anchors.screen.mount === 'cables'
            ? [-1, 1].map((sign) => sign * SCREEN_CABLE * screen.size[0])
            : [];
        const onCable = reach.some(
          (column) =>
            column.grid && cables.some((x) => Math.hypot(column.x - x, column.z) < column.radius),
        );
        return onCable || (venue !== null && reachHits(venue, reach, given, true, null) > 0);
      };
      if (onScreen && onScreenHits()) {
        continue;
      }
      // In a hall, the exact test of the venue (`crossesVenue()`) checks each free place that the
      // grid gives. A place that fails is full for the next search.
      for (let attempt = 0; attempt < (free && triangles ? FREE_TRIES : 1); attempt++) {
        const spot = free
          ? freeSpot(
              room,
              (yaw) => planFor(yaw).reach,
              settle(given),
              settle,
              ground,
              groupTurns(given.yaw),
            )
          : given;
        if (!spot) {
          break;
        }
        const group = planFor(spot.yaw);
        // Each flag keeps above the highest ground under the group.
        const rise = free ? groundRise(group.reach, spot, ground) : 0;
        for (const floor of group.floors) {
          floor.point.y = foot + FLAG_FOOT + Math.max(0, rise + GROUND_GAP - FLAG_FOOT);
        }
        const built = this.#item(spot, 'flag-group', () => {
          this.#addFlagGroup(spot, group, set.fixed);
        });
        // Wall poles keep their places on the wall: a group whose flags meet the venue, the
        // stage, or an item does not show.
        const crossed = onWall
          ? reachHits(others, group.reach, spot, true, null) > 0 ||
            (triangles !== null &&
              crossesVenue(
                triangles,
                built,
                wallTest,
                clothPad(this.#wind, set.fixed).side,
                WALL_PUSH,
              ))
          : free &&
            triangles !== null &&
            crossesVenue(triangles, built, standTest, clothPad(this.#wind, set.fixed).side);
        if (crossed) {
          this.#cloths.length = cloths;
          this.#batches.length = batches;
          this.#drop(built);
          if (free) {
            markColumn(room, spot.x, spot.z, BACKDROP.flags.place.step, [-Infinity, Infinity]);
          }
          continue;
        }
        markReach(room, group.reach, spot);
        markReach(others, group.reach, spot);
        this.#target.add(built);
        break;
      }
    }
  }

  /**
   * Gives the space where the items of the dressing can stand (design 4.5, dressing places): the
   * grid of the venue ({@link Clearance}), the stage with the room of the players above it, and
   * the space between the stage and the audience.
   *
   * @returns The grid.
   */
  #newRoom(venue: boolean): Clearance {
    const place = BACKDROP.flags.place;
    const half = this.#stageSide / 2;
    const room =
      this.#clearance && venue
        ? copyClearance(this.#clearance)
        : emptyClearance(clearanceBounds(this.#stageSide));
    const stage = half + place.stageGap;
    markBox(room, [-stage, stage], [-stage, stage], [this.#anchors.floorY - 1, place.headroom]);
    // No item stands between the stage and the audience.
    markBox(room, [-stage, stage], [stage, Infinity], [-Infinity, Infinity]);
    return room;
  }

  /**
   * Gives the spot of a flag group on the ground of the venue (`DressingAnchors.ground`): the
   * lowest ground under the row of the stands, so no foot floats.
   *
   * @param spot The spot of the group.
   * @param count The most flags in the group.
   * @returns The spot at the height of the ground.
   */
  #onGround(spot: DressingSpot, count: number): DressingSpot {
    const reach = ((count - 1) / 2) * BACKDROP.flags.floor.spacing + BACKDROP.flags.fan.baseRadius;
    const cos = Math.cos(spot.yaw);
    const sin = Math.sin(spot.yaw);
    let y = Infinity;
    for (const along of [-1, -0.5, 0, 0.5, 1]) {
      for (const out of [-0.3, 0, 0.3]) {
        const lx = along * reach;
        y = Math.min(
          y,
          this.#anchors.ground(spot.x + lx * cos + out * sin, spot.z - lx * sin + out * cos),
        );
      }
    }
    return { ...spot, y };
  }

  /**
   * Plans one flag group in the axes of its spot: its stand, its flags, and the space that they
   * can fill.
   *
   * @param set The settings of the flags.
   * @param bend The stiffness of the bend springs of the cloth ({@link flagBend}).
   * @param spot The spot of the group.
   * @param pole The height of the foot of the pole, and the pole height, for a tall pole.
   * @param wall The distance back to the wall behind the group, for the wall poles, or `null`,
   *   and the depth of the pilaster that carries the wall poles, or `null` for a flat wall.
   * @param flags The flag of each staff.
   * @param mirrorGroup True to swap the sides, for the right group of a symmetrical order.
   * @param used The keys of the textures.
   * @returns The plan of the group.
   */
  #flagGroup(
    set: FlagSettings,
    bend: number,
    spot: DressingSpot,
    pole: readonly [foot: number, height: number],
    mount: readonly [wall: number | null, face: number | null],
    flags: readonly (string | null)[],
    mirrorGroup: boolean,
    used: Set<string>,
  ): FlagGroupPlan {
    const place = BACKDROP.flags;
    const [wall, face] = mount;
    const metal = new Triangles();
    const wood = new Triangles();
    const cloths: PlannedCloth[] = [];
    const rods: StandRod[] = [];
    // The planes of each flag. The planes of the rods join them when the stand is complete.
    const cells: FlagCell[] = [];
    // A flag stays above the foot of its stand and clear of the base.
    const floors: ClothPlane[] = [];
    const floorPlanes = (): ClothPlane[] => {
      const floor = { point: new Vector3(0, pole[0] + FLAG_FOOT, 0), normal: new Vector3(0, 1, 0) };
      floors.push(floor);
      return [floor];
    };
    const hangFlag: HangFlag = (id, tip, along, out, carrier, side = 0) => {
      const aspect = this.#aspectOf(id, 0, FLAG_ASPECT);
      const width = place.flagWidth;
      const height = width * aspect;
      const texture = this.#texture(id, aspect, false, used);
      if (!texture) {
        return;
      }
      const start = tip.clone().addScaledVector(along, 0.06);
      // A flag with its fly to the left shows its back, mirrored, as in the reference image.
      const mirror = out.x < 0;
      const planes = floorPlanes();
      const hoist = start
        .clone()
        .addScaledVector(along, height / 2)
        .addScaledVector(out, FLAG_CORE);
      const fly = new Vector3(out.x, 0, out.z);
      cells.push({
        planes,
        carrier,
        side,
        hoist,
        reach: Math.hypot(width, height / 2),
        fly: fly.lengthSq() > 1e-6 ? fly.normalize() : null,
        pole: null,
      });
      const plan = flagPlan(start, along, out, width, height, mirror, bend, planes);
      cloths.push({ texture, plan });
    };
    // A fan hangs its flags toward the middle of the stage: the side of the stage center in the
    // axes of the group. A floor stand hangs its flags on the side to which the wind blows, so
    // the wind does not push a flag back across its pole. In a wind from the back or the front,
    // its flags also hang toward the middle.
    const across = -spot.x * Math.cos(spot.yaw) + spot.z * Math.sin(spot.yaw);
    const inward = Math.abs(across) > 0.5 ? Math.sign(across) : spot.x > 0 ? -1 : 1;
    if (set.stand === 'floor' || set.stand === 'round') {
      const parts = set.stand === 'round' ? metal : wood;
      const downwind = this.#wind.dx * Math.cos(spot.yaw) - this.#wind.dz * Math.sin(spot.yaw);
      const out = Math.abs(downwind) > FLOOR_SIDE_WIND ? Math.sign(downwind) : inward;
      this.#floorStands(parts, metal, rods, flags, mirrorGroup, out, hangFlag);
    } else if (set.stand === 'fan') {
      this.#fanStand(wood, metal, rods, flags, mirrorGroup, inward, hangFlag);
    } else if (set.stand === 'wall') {
      const hangWall = (id: string, root: Vector3, along: Vector3, carrier: number): void => {
        const cloth = this.#wallFlag(id, root, along, bend, face ?? wall, used);
        if (cloth) {
          const [length, drop] = this.#wallSize(id);
          const hoist = root.clone().addScaledVector(along, length / 2);
          hoist.y -= FLAG_CORE;
          const planes = [...cloth.plan.planes];
          const reach = Math.hypot(drop, length / 2);
          const end = root.clone().addScaledVector(along, length);
          cells.push({ planes, carrier, side: 0, hoist, reach, fly: null, pole: [root, end] });
          cloths.push({ texture: cloth.texture, plan: { ...cloth.plan, planes } });
        }
      };
      this.#wallPoles(metal, rods, flags, mirrorGroup, inward, [wall, face], hangWall);
    } else {
      this.#poleGroup(metal, rods, flags, mirrorGroup, pole, hangFlag);
    }
    for (const cell of cells) {
      cell.planes.push(...rodPlanes(rods, cell.carrier, cell.side, cell.hoist));
      // A flag on a staff of a tall pole stays on its side of the pole.
      if (cell.side !== 0) {
        const normal = new Vector3(cell.side, 0, 0);
        const point = normal.clone().multiplyScalar(place.poleRadius + ROD_GAP);
        cell.planes.push({ point, normal });
      }
      // On a tall pole, a lower pair leans toward the audience (`pairLean`): a plane across the
      // depth, halfway between the hoists of two flags on one side, keeps them apart.
      if (set.stand === 'group') {
        for (const other of cells) {
          const depth = cell.hoist.z - other.hoist.z;
          const near = cell.side === other.side || cell.side === 0 || other.side === 0;
          if (other !== cell && near && Math.abs(depth) > ROD_GAP) {
            const normal = new Vector3(0, 0, Math.sign(depth));
            const point = new Vector3(0, 0, (cell.hoist.z + other.hoist.z) / 2);
            cell.planes.push({ point: point.addScaledVector(normal, ROD_GAP / 2), normal });
          }
        }
      }
      // The flags of wall poles hang side by side: a plane halfway between the hoists of two
      // flags keeps them apart.
      if (set.stand === 'wall') {
        for (const other of cells) {
          if (other !== cell) {
            const normal = cell.hoist.clone().sub(other.hoist).normalize();
            const point = cell.hoist.clone().add(other.hoist).multiplyScalar(0.5);
            cell.planes.push({ point: point.addScaledVector(normal, ROD_GAP / 2), normal });
          }
        }
      }
    }
    const cos = Math.cos(spot.yaw);
    const sin = Math.sin(spot.yaw);
    const downwind =
      this.#wind.speed > 0
        ? new Vector3(
            this.#wind.dx * cos - this.#wind.dz * sin,
            0,
            this.#wind.dx * sin + this.#wind.dz * cos,
          )
        : null;
    const air = { downwind, fixed: set.fixed, spread: flagSpread(this.#wind) };
    const reach = flagReach(cells, rods, pole[0], air);
    return { metal, wood, cloths, reach, floors };
  }

  /**
   * Adds a planned flag group in the axes of its spot.
   *
   * @param spot The spot of the group.
   * @param plan The plan of the group.
   * @param fixed True to fix the position of each flag.
   */
  #addFlagGroup(spot: DressingSpot, plan: FlagGroupPlan, fixed: boolean): void {
    const planeZ = cutawayZ(spot, BACKDROP.flags.flagWidth + 1);
    this.#add(
      plan.metal,
      this.#material(planeZ, null, FULL_BOX, this.#style.metal, this.#style.sheen.metal),
      'flag-poles',
    );
    this.#add(
      plan.wood,
      this.#material(planeZ, null, FULL_BOX, this.#style.rod, 0.25),
      'flag-stands',
    );
    this.#addCloths(planeZ, plan.cloths, 'flags', fixed);
  }

  /**
   * Gives the cloth of a flag on a wall pole. A built-in flag hangs with its long side down, so
   * the texture turns it upright. An image of the user keeps its own aspect, and its top is at
   * the pole.
   *
   * @param id The image id.
   * @param root The point of the pole where the hoist starts.
   * @param along The unit direction of the pole, out from its root.
   * @param bend The stiffness of the bend springs of the cloth.
   * @param wall The distance back to the wall, or `null` for a pole on a mast.
   * @param used The keys of the textures.
   * @returns The cloth, or `null` for an image that is not there.
   */
  #wallFlag(
    id: string,
    root: Vector3,
    along: Vector3,
    bend: number,
    wall: number | null,
    used: Set<string>,
  ): PlannedCloth | null {
    const [hoist, drop] = this.#wallSize(id);
    const texture = this.#texture(id, drop / hoist, true, used);
    if (!texture) {
      return null;
    }
    const planes: ClothPlane[] =
      wall === null ? [] : [{ point: new Vector3(0, 0, -wall), normal: new Vector3(0, 0, 1) }];
    return { texture, plan: wallFlagPlan(root, along, hoist, drop, bend, planes) };
  }

  /**
   * Gives the size of a flag on a wall pole.
   *
   * @param id The image id.
   * @returns The length of the hoist along the pole, and the length of the cloth down from it.
   */
  #wallSize(id: string): readonly [hoist: number, drop: number] {
    const width = BACKDROP.flags.flagWidth;
    const aspect = this.#aspectOf(id, 0, FLAG_ASPECT);
    if (id.startsWith('flag:')) {
      return [width * aspect, width];
    }
    const hoist = width * FLAG_ASPECT;
    return [hoist, hoist * aspect];
  }

  /**
   * Adds the wall poles of a group (design 4.5, backdrop), as the flags on the front of a
   * building. Each pole rises at the angle `BACKDROP.flags.wall.rise` from a plate.
   *
   * - On a pilaster, the poles of the group fan out from the face of the pilaster, as the flag
   *   brackets on the pillars of a hall: the middle pole points straight out, and the others turn
   *   to each side by `BACKDROP.flags.wall.fan`, so the flags hang apart.
   * - On a flat wall (at `-wall` on z), the poles stand in a row along the wall.
   * - With no wall, each pole sits on top of its own mast on a round base, and it points to the
   *   audience and toward the middle of the stage, so the audience sees the face of the flag.
   *
   * @param metal The triangles of the metal parts.
   * @param flags The flags of the row.
   * @param mirrorGroup True to run the flags from the right, for the right group of a
   *   symmetrical order.
   * @param inward The side of the stage center: 1 for +x, -1 for -x.
   * @param mount The distance back to the wall, or `null` for no wall, and the depth of the
   *   pilaster at the origin, or `null` for no pilaster.
   * @param rods Gets the rods of the stand ({@link StandRod}).
   * @param hangFlag Adds a flag: its image, the root of the hoist on the pole, the direction of
   *   the pole, and the index of the flag.
   */
  #wallPoles(
    metal: Triangles,
    rods: StandRod[],
    flags: readonly (string | null)[],
    mirrorGroup: boolean,
    inward: number,
    mount: readonly [wall: number | null, face: number | null],
    hangFlag: (id: string, root: Vector3, along: Vector3, carrier: number) => void,
  ): void {
    const poles = BACKDROP.flags.wall;
    const [wall, face] = mount;
    const count = flags.length;
    const step = count > 1 ? Math.min(poles.fan, (2 * poles.fanMax) / (count - 1)) : 0;
    for (const [k, id] of flags.entries()) {
      if (!id) {
        continue;
      }
      const slot = mirrorGroup ? count - 1 - k : k;
      const rank = slot - (count - 1) / 2;
      let flat: Vector3;
      let root: Vector3;
      if (face !== null) {
        const angle = rank * step;
        flat = new Vector3(Math.sin(angle), 0, Math.cos(angle));
        root = new Vector3(0, poles.root, face);
        if (k === 0 || (mirrorGroup && slot === 0)) {
          addBox(metal, root.clone(), new Vector3(poles.plate * 1.6, poles.plate * 1.6, 0.03));
        }
      } else if (wall === null) {
        flat = new Vector3(inward * Math.SQRT1_2, 0, Math.SQRT1_2);
        // The masts stand in a row at a right angle to the poles.
        const x = rank * poles.mastSpacing * Math.SQRT1_2;
        const z = -rank * poles.mastSpacing * Math.SQRT1_2 * inward;
        root = new Vector3(x, poles.root, z);
        const foot = new Vector3(x, 0.05, z);
        addRoundBase(metal, foot.clone().setY(0));
        addRod(metal, foot, root, poles.mastRadius);
        rods.push({ from: foot, to: root, radius: poles.mastRadius, carrier: -1, side: 0 });
        addKnob(metal, root, poles.mastRadius * 1.6);
      } else {
        flat = new Vector3(0, 0, 1);
        const x = rank * poles.spacing;
        root = new Vector3(x, poles.root, -wall);
        addBox(
          metal,
          root.clone().setZ(root.z + 0.01),
          new Vector3(poles.plate, poles.plate * 1.4, 0.02),
        );
      }
      const along = flat.multiplyScalar(Math.cos(poles.rise)).setY(Math.sin(poles.rise));
      const start = face === null ? 0.08 : poles.fanStart;
      const length = this.#wallSize(id)[0] + poles.beyond + start;
      const tip = root.clone().addScaledVector(along, length);
      addRod(metal, root, tip, poles.poleRadius);
      rods.push({ from: root, to: tip, radius: poles.poleRadius, carrier: k, side: 0 });
      addKnob(metal, tip.clone().addScaledVector(along, 0.03), poles.poleRadius * 1.8);
      hangFlag(id, root.clone().addScaledVector(along, start), along, k);
    }
  }

  /**
   * Adds a flagpole group at the origin: a pole with staffs in pairs that lean out to each side.
   * An odd flag flies from the top of the pole.
   *
   * @param metal The triangles of the metal parts.
   * @param flags The flags of the group.
   * @param mirrorGroup True to swap the sides, for the right group of a symmetrical order.
   * @param pole The height of the foot (0 on the floor), and the height of the pole.
   * @param rods Gets the rods of the stand ({@link StandRod}).
   * @param hangFlag Adds a flag ({@link HangFlag}).
   */
  #poleGroup(
    metal: Triangles,
    rods: StandRod[],
    flags: readonly (string | null)[],
    mirrorGroup: boolean,
    pole: readonly [foot: number, height: number],
    hangFlag: HangFlag,
  ): void {
    const place = BACKDROP.flags;
    const [foot, poleHeight] = pole;
    const base = new Vector3(0, foot, 0);
    const poleTop = foot + poleHeight;
    if (foot === 0) {
      addBase(metal, base, 0.3);
    }
    const poleEnd = new Vector3(0, poleTop, 0);
    addRod(metal, base, poleEnd, place.poleRadius);
    rods.push({ from: base, to: poleEnd, radius: place.poleRadius, carrier: -1, side: 0 });
    addKnob(metal, new Vector3(0, poleTop + 0.06, 0), 0.07);
    const count = flags.length;
    const pairs = Math.floor(count / 2);
    for (const [k, id] of flags.entries()) {
      if (!id) {
        continue;
      }
      const top = count % 2 === 1 && k === count - 1;
      const pair = Math.floor(k / 2);
      const leftSide = k % 2 === 0 ? !mirrorGroup : mirrorGroup;
      const height = place.flagWidth * this.#aspectOf(id, 0, FLAG_ASPECT);
      const length = height + 0.45;
      const tilt = top ? 0 : place.staffTilt;
      const sign = top ? 1 : leftSide ? -1 : 1;
      const rootY = top
        ? poleTop
        : Math.max(foot + 0.3, poleTop - 0.35 - (pairs - 1 - pair) * place.pairStep);
      const root = new Vector3(0, rootY, 0.06);
      // A lower pair leans toward the audience, and the flag on top of the pole leans back, so
      // the flags that hang one above the other do not cross.
      const lean = place.pairLean * (top ? -1 : pairs - 1 - pair);
      const up = new Vector3(
        sign * Math.sin(tilt) * Math.cos(lean),
        Math.cos(tilt) * Math.cos(lean),
        Math.sin(lean),
      );
      const tip = root.clone().addScaledVector(up, length);
      addRod(metal, root, tip, 0.02);
      const side = top ? 0 : sign;
      rods.push({ from: root, to: tip, radius: 0.02, carrier: k, side });
      addKnob(metal, tip.clone().addScaledVector(up, 0.04), 0.035);
      const out = top
        ? new Vector3(1, 0, 0)
        : new Vector3(sign * Math.cos(tilt), -Math.sin(tilt), 0);
      hangFlag(id, tip, up.clone().negate(), out, k, side);
    }
  }

  /**
   * Adds a row of floor stands around the origin: an upright pole on a foot for each flag, with a
   * finial, side by side, as the indoor flags of the reference images. A wooden pole stands on a
   * square plinth, and a metal pole on a round base.
   *
   * @param wood The triangles of the poles and the feet: wooden or metal parts.
   * @param metal The triangles of the finials.
   * @param flags The flags of the row.
   * @param mirrorGroup True to run the flags from the right, for the right group of a
   *   symmetrical order.
   * @param inward The side of the fly of each flag: 1 for +x, -1 for -x.
   * @param rods Gets the rods of the stand ({@link StandRod}).
   * @param hangFlag Adds a flag ({@link HangFlag}).
   */
  #floorStands(
    wood: Triangles,
    metal: Triangles,
    rods: StandRod[],
    flags: readonly (string | null)[],
    mirrorGroup: boolean,
    inward: number,
    hangFlag: HangFlag,
  ): void {
    const stand = BACKDROP.flags.floor;
    const count = flags.length;
    for (const [k, id] of flags.entries()) {
      if (!id) {
        continue;
      }
      const slot = mirrorGroup ? count - 1 - k : k;
      const x = (slot - (count - 1) / 2) * stand.spacing;
      if (wood === metal) {
        addRoundBase(metal, new Vector3(x, 0, 0));
      } else {
        addPlinth(wood, new Vector3(x, 0, 0));
      }
      const top = new Vector3(x, stand.height, 0);
      const bottom = new Vector3(x, 0.12, 0);
      addRod(wood, bottom, top, stand.poleRadius);
      rods.push({ from: bottom, to: top, radius: stand.poleRadius, carrier: k, side: 0 });
      addFinial(metal, top);
      hangFlag(
        id,
        top.clone().setY(top.y - 0.04),
        new Vector3(0, -1, 0),
        new Vector3(inward, 0, 0),
        k,
      );
    }
  }

  /**
   * Adds a fan stand at the origin: wooden poles that fan out from one base on the floor, the
   * middle pole upright, as the indoor flag stand of the reference images. The outer poles stand
   * a little farther back, so the flags do not cross.
   *
   * @param wood The triangles of the wooden parts.
   * @param metal The triangles of the base and the finials.
   * @param flags The flags of the fan.
   * @param mirrorGroup True to run the flags from the right, for the right group of a
   *   symmetrical order.
   * @param inward The side of the fly of the flag on an upright pole: 1 for +x, -1 for -x.
   * @param rods Gets the rods of the stand ({@link StandRod}).
   * @param hangFlag Adds a flag ({@link HangFlag}).
   */
  #fanStand(
    wood: Triangles,
    metal: Triangles,
    rods: StandRod[],
    flags: readonly (string | null)[],
    mirrorGroup: boolean,
    inward: number,
    hangFlag: HangFlag,
  ): void {
    const fan = BACKDROP.flags.fan;
    const count = flags.length;
    addBase(metal, new Vector3(0, 0, 0), fan.baseRadius);
    const pivot = new Vector3(0, 0.1, 0);
    const step = count > 1 ? Math.min(fan.step, (2 * fan.maxAngle) / (count - 1)) : 0;
    for (const [k, id] of flags.entries()) {
      if (!id) {
        continue;
      }
      const slot = mirrorGroup ? count - 1 - k : k;
      const rank = slot - (count - 1) / 2;
      const angle = rank * step;
      const up = new Vector3(Math.sin(angle), Math.cos(angle), -fan.backLean * Math.abs(rank));
      up.normalize();
      const tip = pivot.clone().addScaledVector(up, fan.length);
      addRod(wood, pivot, tip, fan.poleRadius);
      rods.push({ from: pivot, to: tip, radius: fan.poleRadius, carrier: k, side: 0 });
      addFinial(metal, tip);
      const sign = Math.abs(angle) < 1e-6 ? inward : Math.sign(angle);
      const out = new Vector3(sign * Math.cos(angle), -sign * Math.sin(angle), 0);
      hangFlag(id, tip.clone().addScaledVector(up, -0.04), up.clone().negate(), out, k);
    }
  }

  /**
   * Builds the screen: an LED wall in a dark frame, or a projection cloth with a black border, a
   * roller on top, and a weight bar at the bottom. Two cables hold it from above, or two legs
   * hold it on the floor (`DressingAnchors.screen.mount`). A venue with two spots gets a pair of
   * side screens that share one material, so they show the same image.
   *
   * @param size The width and the height of the screen (`screenSize()`).
   * @param material The material of the screen.
   * @param used The keys of the textures.
   * @returns The screen as it shows, or `null` for a screen with no free place.
   */
  #buildScreen(size: ScreenSize, material: ScreenMaterial, used: Set<string>): ScreenFit | null {
    const place = BACKDROP.screen;
    const [width, height] = size;
    const aspect = height / width;
    this.#screenAspectBuilt = aspect;
    const { spots, bottom, mount } = this.#anchors.screen;
    const led = material === 'led';
    const light = this.#anchors.light;
    this.#screenLevel = (led ? place.level.led : place.level.cloth) * this.#style.screenLevel;
    const planeZ = Math.min(...spots.map((spot) => cutawayZ(spot, width / 2)));
    const screen = new ShaderMaterial({
      vertexShader: SCREEN_VERTEX,
      fragmentShader: SCREEN_FRAGMENT,
      uniforms: {
        uFrom: { value: this.#black },
        uTo: { value: this.#black },
        uFromFit: { value: new Vector2(1, 1) },
        uToFit: { value: new Vector2(1, 1) },
        uMix: { value: 1 },
        uLed: { value: led ? 1 : 0 },
        uLevel: { value: this.#screenLevel * this.#settings.light.screen },
        uTint: { value: new Vector3(...this.#style.screenTint) },
        uGrid: {
          value: new Vector2(place.ledColumns, Math.max(1, Math.round(place.ledColumns * aspect))),
        },
        uUnit: { value: light.unit },
        uGlow: { value: light.glow },
        uReach: { value: light.reach },
        uPlaneZ: { value: planeZ },
      },
    });
    screen.allowOverride = false;
    this.#screen = screen;
    // A screen that gets smaller (`Backdrop.#place()`) keeps the middle of its height.
    const fitOf = ({ scale, out, lift }: ItemFit): ScreenFit => ({
      size: [width * scale, height * scale],
      bottom: bottom + (height * (1 - scale)) / 2 + lift,
      out,
    });
    let fit: ScreenFit | null = null;
    for (const spot of spots) {
      const placed = this.#place(
        spot,
        'screen',
        (at) => {
          const { size: atSize, bottom: atBottom } = fitOf(at);
          const cut = cutawayZ(spot, width / 2);
          this.#screenAt(atSize, led, [mount, at], atBottom, cut, screen);
        },
        // A screen on legs stays on the floor.
        { lifts: mount === 'cables' ? BACKDROP.flags.place.lifts : 1, slides: 1, fixed: false },
      );
      if (placed && !fit) {
        fit = fitOf(placed);
      }
    }
    // The textures of all the images of the screen stay while it shows, so a cue does not wait
    // for an upload.
    for (const id of this.#settings.screen.images) {
      this.#texture(id, aspect, false, used);
    }
    for (const cue of this.#screenCues) {
      this.#texture(cue.image, aspect, false, used);
    }
    return fit;
  }

  /**
   * Adds one screen in the axes of its spot: the frame, the support, and the surface.
   *
   * @param size The width and the height of the screen.
   * @param led True for an LED wall, false for a projection cloth.
   * @param support The support of the screen, and the fit of the screen (`Backdrop.#place()`):
   *   the distance in front of its spot, and true to build the cables.
   * @param bottom The height of the bottom edge above the foot.
   * @param planeZ The cutaway plane.
   * @param screen The material of the surface.
   */
  #screenAt(
    size: ScreenSize,
    led: boolean,
    support: readonly [mount: ScreenMount, fit: ItemFit],
    bottom: number,
    planeZ: number,
    screen: ShaderMaterial,
  ): void {
    const place = BACKDROP.screen;
    const [width, height] = size;
    const [mount, fit] = support;
    const z = fit.out;
    const center = new Vector3(0, bottom + height / 2, z);
    const frame = new Triangles();
    const border = led ? place.bezel : 0.16;
    if (led) {
      addBox(
        frame,
        center.clone().setZ(z - 0.08),
        new Vector3(width + 2 * place.bezel, height + 2 * place.bezel, 0.14),
      );
    } else {
      addBox(
        frame,
        center.clone().setZ(z - 0.02),
        new Vector3(width + 2 * border, height + 2 * border, 0.02),
      );
      addRod(
        frame,
        new Vector3(-width / 2 - 0.35, bottom + height + border + 0.08, z),
        new Vector3(width / 2 + 0.35, bottom + height + border + 0.08, z),
        0.08,
      );
      addRod(
        frame,
        new Vector3(-width / 2 - border, bottom - border - 0.03, z),
        new Vector3(width / 2 + border, bottom - border - 0.03, z),
        0.03,
      );
    }
    for (const x of [-width * SCREEN_CABLE, width * SCREEN_CABLE]) {
      if (mount === 'cables') {
        if (fit.mounts) {
          addRod(
            frame,
            new Vector3(x, bottom + height, z - 0.08),
            new Vector3(x, bottom + 30, z),
            0.006,
          );
        }
      } else {
        // A leg from the floor to the top of the frame behind the screen, on a long foot.
        const legs = place.legs;
        const top = bottom + height;
        addBox(frame, new Vector3(x, top / 2, z - 0.2), new Vector3(legs.side, top, legs.side));
        addBox(frame, new Vector3(x, 0.03, z - 0.2), new Vector3(legs.side * 1.6, 0.06, legs.foot));
      }
    }
    this.#add(
      frame,
      this.#material(planeZ, null, FULL_BOX, this.#style.dark, 0.12),
      'screen-frame',
    );
    const surface = new Triangles();
    const quad = [
      [-width / 2, bottom, 0, 0],
      [width / 2, bottom, 1, 0],
      [width / 2, bottom + height, 1, 1],
      [-width / 2, bottom, 0, 0],
      [width / 2, bottom + height, 1, 1],
      [-width / 2, bottom + height, 0, 1],
    ] as const;
    for (const [x, y, u, v] of quad) {
      surface.positions.push(x, y, z + 0.005);
      surface.uvs.push(u, v);
    }
    const mesh = new Mesh(surface.build(), screen);
    mesh.name = 'screen';
    this.#target.add(mesh);
  }

  /**
   * Sets one image of the screen.
   *
   * @param screen The material of the screen.
   * @param name The uniform of the texture.
   * @param fitName The uniform of the fit.
   * @param id The image id, or `null` for a dark screen.
   */
  #setScreenImage(screen: ShaderMaterial, name: string, fitName: string, id: string | null): void {
    const map = screen.uniforms[name];
    const fit = screen.uniforms[fitName]?.value;
    if (!map || !(fit instanceof Vector2)) {
      return;
    }
    const screenAspect = this.#screenAspectBuilt;
    const texture = id ? this.#texture(id, screenAspect, false, this.#used) : null;
    if (!texture) {
      map.value = this.#black;
      fit.set(1, 1);
      return;
    }
    map.value = texture.texture;
    const image = textureAspect(texture.texture);
    // The image fits inside the screen: a wider image fills the width.
    if (image < screenAspect) {
      fit.set(1, image / screenAspect);
    } else {
      fit.set(screenAspect / image, 1);
    }
  }
}

/** The width and the height of the screen, in meters. */
export type ScreenSize = readonly [number, number];

/**
 * The size of a screen as it shows (`Backdrop.#place()`), the height of its bottom edge, and its
 * distance in front of its spot.
 */
interface ScreenFit {
  readonly size: ScreenSize;
  readonly bottom: number;
  readonly out: number;
}

/**
 * Gives the size of the screen of a stage at an aspect (design 4.5, backdrop). The screen keeps
 * the area of the 16:9 screen, in the limits `BACKDROP.screen.maxWide` and `maxTall`.
 *
 * @param side The stage side.
 * @param aspect The height over the width.
 * @returns The width and the height, in meters.
 */
export function screenSize(side: number, aspect: number): ScreenSize {
  const place = BACKDROP.screen;
  const base = Math.min(place.maxWidth, place.width * side);
  const area = (base * base * 9) / 16;
  const width = Math.min(
    base * place.maxWide,
    (base * place.maxTall) / aspect,
    Math.sqrt(area / aspect),
  );
  return [width, width * aspect];
}

/**
 * Gives the height over the width of the image of a texture.
 *
 * @param texture The texture of a canvas or of a video.
 * @returns The aspect, or 9/16 for an image of unknown size.
 */
function textureAspect(texture: Texture): number {
  const image = texture.image;
  if (image instanceof HTMLVideoElement) {
    return image.videoWidth > 0 ? image.videoHeight / image.videoWidth : 9 / 16;
  }
  return image instanceof HTMLCanvasElement && image.width > 0
    ? image.height / image.width
    : 9 / 16;
}

/**
 * Makes the texture of a canvas, with mipmaps, so a far banner does not shimmer.
 *
 * @param canvas The canvas.
 * @returns The texture.
 */
function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  // The cloth and the screen shaders read premultiplied colors.
  texture.premultiplyAlpha = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return texture;
}
