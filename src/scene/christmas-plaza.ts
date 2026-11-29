import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';

import { clamp01, smoothstep } from '../math.ts';
import { srgb } from '../models/mesh.ts';
import type { Rgb } from '../models/mesh.ts';
import { plankHash, stageOutline, STAGE_THICKNESS } from '../models/stage.ts';
import type { Vec3 } from '../models/tuples.ts';
import {
  createNightSky,
  createPlazaFloor,
  createSnow,
  MOON_DIRECTION,
  setSnowTier,
} from './christmas-effects.ts';
import { hallUnit } from './hall.ts';
import type { QualityTier } from './quality.ts';

/**
 * The Nordic Christmas plaza around the stage (design 4.5): a ring of steep-gabled Nordic town
 * houses with glowing warm windows, a stave-inspired clock tower, snow-laden spruce trees, a grand
 * decorated Christmas tree, wrought-iron lampposts, swooping festoon lights, and stage-edge pine
 * garlands with sculpted snowbanks.
 */
export const PLAZA = {
  /** The z offset of the plaza ring center, in hall units, so the back houses stand closer. */
  centerZ: 0.14,
  /** The inner facade radius of the town house ring, in hall units. */
  ringRadius: 1.12,
  /** The radius of the outer second-row silhouette gables behind the alleys, in hall units. */
  outerRadius: 1.44,
  /** The radius of the wrought-iron lampposts around the promenade, in hall units. */
  lampRadius: 0.89,
  /** The cutaway start radius, in hall units. Inside it, the full 360 degree plaza shows. */
  cutawayRadius: 1.06,
  /** The half-angle of the cutaway toward the camera when outside the plaza ring, in radians. */
  cutawayAngle: (72 * Math.PI) / 180,
} as const;

/** The heritage Nordic palette and light colors of the Christmas plaza (design 4.5). */
export const PLAZA_COLORS = {
  /** Traditional Falu red timber siding. */
  faluRed: '#6a1f1c',
  /** Deeper weathered red timber siding. */
  deepRed: '#521817',
  /** Warm Scandinavian ochre timber siding. */
  ochre: '#7e5621',
  /** Muted golden mustard timber siding. */
  mustard: '#6d4b1e',
  /** Deep Nordic pine green timber siding. */
  pineFacade: '#1c372d',
  /** Fjord slate blue timber siding. */
  fjordBlue: '#21364c',
  /** Soft coastal blue-gray timber siding. */
  slateBlue: '#2a4056',
  /** Warm parchment plaster facade. */
  cream: '#776c5d',
  /** Darker timber corner beams, window frames, doors, and roof bargeboards. */
  timberDark: '#201814',
  /** Crisp traditional Nordic cream-white painted corner boards and window casings (vita knutar). */
  nordicTrim: '#cbc4b8',
  /** Warm cedar trim for doors, stalls, and mullions. */
  timberWarm: '#472d1d',
  /** Cool granite stone foundation plinths and chimneys. */
  stone: '#303946',
  /** Deep slate roof tiles peeking below the snow cap. */
  roofSlate: '#172130',
  /** Oxidized dark copper for the clock tower spire. */
  copperSpire: '#1f4040',
  /** Fresh crisp snow on roofs, eaves, window sills, trees, and snowbanks. */
  snow: '#d2e1f5',
  /** Shaded snow tint for overhangs and roof fascia edges. */
  snowShade: '#8fa9cf',
  /** Deep moonlit cobalt snow tint where stage snowdrifts meet the plaza ground seamlessly. */
  snowDriftToe: '#3b588b',
  /** Deep evergreen needles of the Nordic spruces and garlands. */
  spruce: '#122f24',
  /** Rich lighter evergreen tips. */
  spruceLight: '#1c4434',
  /** Dark wrought iron for lampposts and lantern cages. */
  iron: '#161b23',
  /** Crimson holiday awning stripes, bows, and gift boxes. */
  festiveRed: '#8b1b20',
  /** Deep evergreen awning and gift trim. */
  festiveGreen: '#1a4531',
  /** Antique gold ornaments, star finial, and gift ribbons. */
  gold: '#d8a444',
  /** Warm HDR window glow colors, in linear RGB above 1 so the bloom takes them. */
  windowWarm: [
    [8.2, 4.3, 1.2],
    [9.0, 3.8, 0.92],
    [7.2, 4.5, 1.65],
    [6.4, 3.4, 1.0],
  ] as const satisfies readonly Rgb[],
  /** Warm HDR glass lantern color of the plaza lampposts, in linear RGB. */
  lantern: [9.8, 5.4, 1.8] as const satisfies Rgb,
  /** Warm HDR champagne-gold fairy light bulb color, in linear RGB. */
  fairyBulb: [10.8, 6.8, 2.3] as const satisfies Rgb,
  /** Radiant HDR golden Christmas tree and window star color, in linear RGB. */
  star: [12.0, 8.0, 2.6] as const satisfies Rgb,
  /** Warm HDR glowing antique clock face color, in linear RGB. */
  clockFace: [3.2, 2.3, 1.05] as const satisfies Rgb,
  /** Soft HDR ruby bauble glint on the grand Christmas tree, in linear RGB. */
  rubyLight: [3.8, 0.55, 0.32] as const satisfies Rgb,
} as const;

/** A single local warm light source used to bake warm window and lantern bounce onto the town. */
interface WarmSource {
  /** The world position of the light source, in meters. */
  readonly position: Vec3;
  /** The effective reach radius of the warm bounce, in meters. */
  readonly radius: number;
  /** The linear RGB radiance of the bounce. */
  readonly color: Rgb;
}

/** One soft additive light glow point in the plaza (lamppost, window halo, fairy bulb, or star). */
interface PlazaGlow {
  /** The world position of the glow center, in meters. */
  readonly center: Vec3;
  /** The cutaway anchor on the floor `(x, z)`, or `null` for stage-edge glows that never cut. */
  readonly anchor: readonly [number, number] | null;
  /** The radius of the soft halo disc, in meters. */
  readonly radius: number;
  /** The linear additive RGB color at the center of the glow. */
  readonly color: Rgb;
  /** The twinkle speed and phase seed, or 0 for steady lantern and window light. */
  readonly twinkle: number;
}

/** An unlit triangle stored before the baked night-lighting pass runs on the full town. */
interface RawTriangle {
  /** The three world corners, counterclockwise from the visible side. */
  readonly corners: readonly [Vec3, Vec3, Vec3];
  /** The unit face normal. */
  readonly normal: Vec3;
  /** The linear base albedo color of each corner (enables vertical gradients on windows and drifts). */
  readonly colors: readonly [Rgb, Rgb, Rgb];
  /** The cutaway anchor on the floor `(x, z)`. */
  readonly anchor: readonly [number, number];
  /** True for snow surfaces that catch extra moonlit bounce and warm window sheen. */
  readonly snow: boolean;
}

/** Built vertex attributes for one mesh of the plaza. */
interface PlazaMesh {
  /** Vertex positions `(x, y, z)`, in meters. */
  readonly positions: Float32Array;
  /** Linear vertex RGB colors. */
  readonly colors: Float32Array;
  /** Cutaway floor anchor `(x, z)` for each vertex. */
  readonly anchors: Float32Array;
}

/** The complete procedural geometry and light data of the Nordic Christmas plaza. */
interface PlazaData {
  /** The cutaway architectural shell: houses, roofs, snow, tower, trees, and lampposts. */
  readonly shell: PlazaMesh;
  /** The cutaway emissive bodies: glowing windows, lanterns, clock dial, festoon bulbs, and star. */
  readonly lights: PlazaMesh;
  /** The non-cutaway stage-edge winter dressing: sculpted snowbanks and evergreen pine garlands. */
  readonly stageTrim: PlazaMesh;
  /** The non-cutaway stage-edge warm fairy bulbs. */
  readonly stageLights: PlazaMesh;
  /** The soft additive glow halos with cutaway. */
  readonly glows: readonly PlazaGlow[];
  /** The soft additive glow halos around the stage edge with no cutaway. */
  readonly stageGlows: readonly PlazaGlow[];
  /** The lamppost floor light pools `(x, z, radius)` for the snowy cobblestone shader. */
  readonly lampPools: readonly Vec3[];
}

/** A local-space rigid transform on the horizontal ground plane: origin and Y rotation. */
interface Frame2D {
  /** The world origin `(x, y, z)` of the local frame. */
  readonly origin: Vec3;
  /** The sine of the yaw angle around +y. */
  readonly sinY: number;
  /** The cosine of the yaw angle around +y. */
  readonly cosY: number;
  /** The cutaway floor anchor `(x, z)` shared by every part in this frame. */
  readonly anchor: readonly [number, number];
}

/**
 * Creates a horizontal local frame at a world position and yaw angle.
 *
 * @param origin The world origin `(x, y, z)`.
 * @param yaw The rotation around +y, in radians. Local +z maps to `(sin yaw, 0, cos yaw)`.
 * @param anchor The cutaway floor anchor `(x, z)` for all parts built in this frame.
 * @returns The frame.
 */
function frameAt(origin: Vec3, yaw: number, anchor: readonly [number, number]): Frame2D {
  return { origin, sinY: Math.sin(yaw), cosY: Math.cos(yaw), anchor };
}

/**
 * Transforms a local point into world space through a {@link Frame2D}.
 *
 * @param frame The local frame.
 * @param x Local x.
 * @param y Local y.
 * @param z Local z.
 * @returns The world point.
 */
function toWorld(frame: Frame2D, x: number, y: number, z: number): Vec3 {
  return [
    frame.origin[0] + x * frame.cosY + z * frame.sinY,
    frame.origin[1] + y,
    frame.origin[2] - x * frame.sinY + z * frame.cosY,
  ];
}

/** Computes the unit face normal of a counterclockwise triangle. */
function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

/** Collects raw unlit shell triangles, emissive light triangles, warm bounce sources, and glows. */
class PlazaBuilder {
  /** The cutaway architectural shell triangles awaiting baked lighting. */
  readonly shell: RawTriangle[] = [];
  /** The non-cutaway stage-edge triangles awaiting baked lighting. */
  readonly stageTrim: RawTriangle[] = [];
  /** The cutaway emissive triangles. */
  readonly lights: RawTriangle[] = [];
  /** The non-cutaway stage-edge emissive triangles. */
  readonly stageLights: RawTriangle[] = [];
  /** The local warm light sources for baked facade and snow bounce. */
  readonly warmSources: WarmSource[] = [];
  /** The cutaway additive glow halos. */
  readonly glows: PlazaGlow[] = [];
  /** The non-cutaway stage-edge glow halos. */
  readonly stageGlows: PlazaGlow[] = [];

  /**
   * Adds one flat-colored triangle to a target list.
   *
   * @param list The target triangle list.
   * @param corners The three world corners, counterclockwise from outside.
   * @param base The linear color.
   * @param anchor The cutaway floor anchor.
   * @param snow True for snow surfaces.
   */
  addTri(
    list: RawTriangle[],
    corners: readonly [Vec3, Vec3, Vec3],
    base: Rgb,
    anchor: readonly [number, number],
    snow = false,
  ): void {
    list.push({
      corners,
      normal: faceNormal(corners[0], corners[1], corners[2]),
      colors: [base, base, base],
      anchor,
      snow,
    });
  }

  /**
   * Adds a quad split into two counterclockwise triangles with one uniform color.
   *
   * @param list The target triangle list.
   * @param corners Four corners in counterclockwise order.
   * @param base The linear color.
   * @param anchor The cutaway floor anchor.
   * @param snow True for snow surfaces.
   */
  addQuad(
    list: RawTriangle[],
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    base: Rgb,
    anchor: readonly [number, number],
    snow = false,
  ): void {
    const [a, b, c, d] = corners;
    this.addTri(list, [a, b, c], base, anchor, snow);
    this.addTri(list, [a, c, d], base, anchor, snow);
  }

  /**
   * Adds a gradient quad whose bottom corners `(a, b)` take `bottomColor` and top corners `(c, d)`
   * take `topColor`.
   *
   * @param list The target triangle list.
   * @param corners Four corners `[bottomLeft, bottomRight, topRight, topLeft]`.
   * @param bottomColor Linear color along the bottom edge.
   * @param topColor Linear color along the top edge.
   * @param anchor The cutaway floor anchor.
   * @param snow True for snow surfaces.
   */
  addGradientQuad(
    list: RawTriangle[],
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    bottomColor: Rgb,
    topColor: Rgb,
    anchor: readonly [number, number],
    snow = false,
  ): void {
    const [a, b, c, d] = corners;
    list.push({
      corners: [a, b, c],
      normal: faceNormal(a, b, c),
      colors: [bottomColor, bottomColor, topColor],
      anchor,
      snow,
    });
    list.push({
      corners: [a, c, d],
      normal: faceNormal(a, c, d),
      colors: [bottomColor, topColor, topColor],
      anchor,
      snow,
    });
  }

  /**
   * Adds an axis-aligned box in a local frame.
   *
   * @param list The target triangle list.
   * @param frame The local frame.
   * @param min The minimum local corner `(x0, y0, z0)`.
   * @param max The maximum local corner `(x1, y1, z1)`.
   * @param base The linear color.
   * @param snow True for snow surfaces.
   * @param omitBottom True to skip the bottom face when grounded.
   */
  addBox(
    list: RawTriangle[],
    frame: Frame2D,
    min: Vec3,
    max: Vec3,
    base: Rgb,
    snow = false,
    omitBottom = false,
  ): void {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
    const a = frame.anchor;
    this.addQuad(list, [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], base, a, snow);
    this.addQuad(list, [p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], base, a, snow);
    this.addQuad(list, [p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], base, a, snow);
    this.addQuad(list, [p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], base, a, snow);
    this.addQuad(list, [p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)], base, a, snow);
    if (!omitBottom) {
      this.addQuad(
        list,
        [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)],
        base,
        a,
        snow,
      );
    }
  }

  /**
   * Adds a faceted octahedron bulb, snowball, or ornament at a world position.
   *
   * @param list The target triangle list.
   * @param center The world center.
   * @param radius The radius, in meters.
   * @param color The linear color.
   * @param anchor The cutaway floor anchor.
   * @param snow True for snow surfaces.
   */
  addGem(
    list: RawTriangle[],
    center: Vec3,
    radius: number,
    color: Rgb,
    anchor: readonly [number, number],
    snow = false,
  ): void {
    const [x, y, z] = center;
    const top: Vec3 = [x, y + radius, z];
    const bottom: Vec3 = [x, y - radius, z];
    const ring: readonly Vec3[] = [
      [x + radius, y, z],
      [x, y, z + radius],
      [x - radius, y, z],
      [x, y, z - radius],
    ];
    for (let i = 0; i < 4; i++) {
      const a = ring[i] ?? top;
      const b = ring[(i + 1) % 4] ?? top;
      this.addTri(list, [a, top, b], color, anchor, snow);
      this.addTri(list, [a, b, bottom], color, anchor, snow);
    }
  }

  /**
   * Adds a tapered low-poly frustum or cone around the local Y axis.
   *
   * @param list The target triangle list.
   * @param frame The local frame.
   * @param y0 Bottom height.
   * @param y1 Top height.
   * @param r0 Bottom radius.
   * @param r1 Top radius (0 for a cone peak).
   * @param sides Number of radial facets.
   * @param base The linear color.
   * @param snow True for snow surfaces.
   * @param twist Optional starting angle offset, in radians.
   */
  addCone(
    list: RawTriangle[],
    frame: Frame2D,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    sides: number,
    base: Rgb,
    snow = false,
    twist = 0,
  ): void {
    const a = frame.anchor;
    const tip = toWorld(frame, 0, y1, 0);
    for (let i = 0; i < sides; i++) {
      const a0 = twist + (i / sides) * Math.PI * 2;
      const a1 = twist + ((i + 1) / sides) * Math.PI * 2;
      const b0 = toWorld(frame, Math.sin(a0) * r0, y0, Math.cos(a0) * r0);
      const b1 = toWorld(frame, Math.sin(a1) * r0, y0, Math.cos(a1) * r0);
      if (r1 <= 1e-4) {
        this.addTri(list, [b0, b1, tip], base, a, snow);
      } else {
        const t0 = toWorld(frame, Math.sin(a0) * r1, y1, Math.cos(a0) * r1);
        const t1 = toWorld(frame, Math.sin(a1) * r1, y1, Math.cos(a1) * r1);
        this.addQuad(list, [b0, b1, t1, t0], base, a, snow);
      }
    }
  }
}

/** The archetype of one Nordic building around the plaza. */
type HouseKind = 'gable' | 'eave' | 'cottage' | 'tower';

/** The blueprint of one Nordic building in the plaza ring. */
interface HouseSpec {
  /** The azimuth around the plaza ring center, in degrees (0 = front +z, 180 = back -z). */
  readonly angleDeg: number;
  /** The architectural style of the building. */
  readonly kind: HouseKind;
  /** The sRGB wall facade color. */
  readonly wall: string;
  /** The facade width multiplier relative to the slot width. */
  readonly widthScale: number;
  /** The wall eave height, in meters (before subtle unit scaling). */
  readonly wallHeight: number;
  /** The roof gable rise above the eave, in meters. */
  readonly roofHeight: number;
  /** The radial offset from the nominal plaza ring, in meters, for organic medieval charm. */
  readonly radialShift: number;
  /** Optional festive ground-floor market stall theme on this building. */
  readonly stall?: 'red' | 'green';
  /** True to dim upper windows softly where the top-left page title overlays the frame. */
  readonly titleQuiet?: boolean;
  /** True to drape warm golden fairy lights along the snowy front gable eaves. */
  readonly eaveLights?: boolean;
}

/**
 * The 16 Nordic town buildings encircling the Christmas plaza. Varied eave heights (2.1 to 2.95 m)
 * let steep snow-capped gables, golden finials, chimneys, the glowing town-hall clock medallion,
 * and glimpses of starry midnight sky frame the orchestra even in the elevated default view.
 */
const PLAZA_HOUSES: readonly HouseSpec[] = [
  {
    angleDeg: 0,
    kind: 'gable',
    wall: PLAZA_COLORS.faluRed,
    widthScale: 0.9,
    wallHeight: 2.75,
    roofHeight: 2.1,
    radialShift: 0.1,
    eaveLights: true,
  },
  {
    angleDeg: 23,
    kind: 'eave',
    wall: PLAZA_COLORS.ochre,
    widthScale: 0.95,
    wallHeight: 2.45,
    roofHeight: 1.7,
    radialShift: -0.1,
    stall: 'red',
  },
  {
    angleDeg: 46,
    kind: 'cottage',
    wall: PLAZA_COLORS.fjordBlue,
    widthScale: 0.86,
    wallHeight: 2.1,
    roofHeight: 1.65,
    radialShift: 0.22,
  },
  {
    angleDeg: 68,
    kind: 'gable',
    wall: PLAZA_COLORS.cream,
    widthScale: 0.88,
    wallHeight: 2.85,
    roofHeight: 2.15,
    radialShift: -0.15,
    eaveLights: true,
  },
  {
    angleDeg: 90,
    kind: 'eave',
    wall: PLAZA_COLORS.faluRed,
    widthScale: 0.96,
    wallHeight: 2.55,
    roofHeight: 1.8,
    radialShift: 0.0,
    stall: 'green',
    eaveLights: true,
  },
  {
    angleDeg: 112,
    kind: 'gable',
    wall: PLAZA_COLORS.ochre,
    widthScale: 0.9,
    wallHeight: 2.85,
    roofHeight: 2.15,
    radialShift: -0.2,
    eaveLights: true,
  },
  {
    angleDeg: 135,
    kind: 'cottage',
    wall: PLAZA_COLORS.pineFacade,
    widthScale: 0.84,
    wallHeight: 2.1,
    roofHeight: 1.65,
    radialShift: 0.45,
  },
  {
    angleDeg: 158,
    kind: 'gable',
    wall: PLAZA_COLORS.cream,
    widthScale: 0.88,
    wallHeight: 2.8,
    roofHeight: 2.1,
    radialShift: -0.15,
    stall: 'red',
    eaveLights: true,
  },
  {
    angleDeg: 180,
    kind: 'tower',
    wall: PLAZA_COLORS.faluRed,
    widthScale: 0.92,
    wallHeight: 2.85,
    roofHeight: 2.0,
    radialShift: -0.2,
  },
  {
    angleDeg: 202,
    kind: 'gable',
    wall: PLAZA_COLORS.deepRed,
    widthScale: 0.88,
    wallHeight: 2.75,
    roofHeight: 2.1,
    radialShift: -0.1,
    eaveLights: true,
  },
  {
    angleDeg: 225,
    kind: 'cottage',
    wall: PLAZA_COLORS.fjordBlue,
    widthScale: 0.88,
    wallHeight: 2.15,
    roofHeight: 1.65,
    radialShift: 0.18,
    stall: 'green',
    titleQuiet: true,
  },
  {
    angleDeg: 248,
    kind: 'gable',
    wall: PLAZA_COLORS.mustard,
    widthScale: 0.9,
    wallHeight: 2.7,
    roofHeight: 2.0,
    radialShift: -0.15,
    titleQuiet: true,
  },
  {
    angleDeg: 270,
    kind: 'eave',
    wall: PLAZA_COLORS.cream,
    widthScale: 0.94,
    wallHeight: 2.5,
    roofHeight: 1.75,
    radialShift: 0.05,
    stall: 'red',
    eaveLights: true,
  },
  {
    angleDeg: 292,
    kind: 'gable',
    wall: PLAZA_COLORS.faluRed,
    widthScale: 0.9,
    wallHeight: 2.8,
    roofHeight: 2.1,
    radialShift: -0.1,
    eaveLights: true,
  },
  {
    angleDeg: 314,
    kind: 'cottage',
    wall: PLAZA_COLORS.pineFacade,
    widthScale: 0.86,
    wallHeight: 2.15,
    roofHeight: 1.65,
    radialShift: 0.2,
  },
  {
    angleDeg: 337,
    kind: 'eave',
    wall: PLAZA_COLORS.slateBlue,
    widthScale: 0.92,
    wallHeight: 2.45,
    roofHeight: 1.7,
    radialShift: -0.05,
  },
] as const;

/**
 * Adds a warm multi-pane Nordic window on the front face (`+z`) of a house, with hearth-gradient
 * amber glass, wooden cross mullions, snow-dusted sill, optional decorative shutters and hanging
 * Scandinavian Advent star (Adventsstjärna), warm baked light source, and soft glow halo.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param cx Local x center.
 * @param cy Local y center.
 * @param z Local z of the front wall.
 * @param w Window width, in meters.
 * @param h Window height, in meters.
 * @param colorIndex Seed index into the warm window palette.
 * @param dim Factor to soften brightness on quiet or upper windows (0 to 1).
 * @param addHalo True to add a soft additive window glow disc.
 * @param star True to hang a glowing Nordic Advent star inside the window.
 * @param shutters Optional sRGB color for decorative wooden shutters flanking the window.
 * @param lightTrim True to paint the window casing in classic Nordic cream-white trim.
 */
function addWindow(
  b: PlazaBuilder,
  frame: Frame2D,
  cx: number,
  cy: number,
  z: number,
  w: number,
  h: number,
  colorIndex: number,
  dim = 1,
  addHalo = true,
  star = false,
  shutters: string | null = null,
  lightTrim = false,
): void {
  const hw = w / 2;
  const hh = h / 2;
  const trim = srgb(lightTrim ? PLAZA_COLORS.nordicTrim : PLAZA_COLORS.timberDark);
  const mullion = srgb(PLAZA_COLORS.timberDark);
  const snow = srgb(PLAZA_COLORS.snow);
  const rawWarm = PLAZA_COLORS.windowWarm[colorIndex % PLAZA_COLORS.windowWarm.length] ?? [
    8.2, 4.3, 1.2,
  ];
  // Brighter candlelit amber near the lower sill fading to deeper cozy honey near the top.
  const bottomLit: Rgb = [
    rawWarm[0] * dim * 1.12,
    rawWarm[1] * dim * 1.08,
    rawWarm[2] * dim * 1.05,
  ];
  const topLit: Rgb = [rawWarm[0] * dim * 0.72, rawWarm[1] * dim * 0.62, rawWarm[2] * dim * 0.52];
  const p = (x: number, y: number, zz: number): Vec3 => toWorld(frame, x, y, zz);

  // Outer timber frame and snow-topped sill.
  const f = 0.062;
  b.addBox(
    b.shell,
    frame,
    [cx - hw - f, cy - hh - f, z - 0.01],
    [cx + hw + f, cy - hh, z + 0.075],
    trim,
  );
  b.addBox(
    b.shell,
    frame,
    [cx - hw - f, cy + hh, z - 0.01],
    [cx + hw + f, cy + hh + f, z + 0.068],
    trim,
  );
  b.addBox(b.shell, frame, [cx - hw - f, cy - hh, z - 0.01], [cx - hw, cy + hh, z + 0.058], trim);
  b.addBox(b.shell, frame, [cx + hw, cy - hh, z - 0.01], [cx + hw + f, cy + hh, z + 0.058], trim);
  b.addBox(
    b.shell,
    frame,
    [cx - hw - 0.04, cy - hh - 0.01, z + 0.02],
    [cx + hw + 0.04, cy - hh + 0.05, z + 0.115],
    snow,
    true,
  );

  if (shutters) {
    const shCol = srgb(shutters);
    const sw = Math.min(0.22, w * 0.34);
    b.addBox(
      b.shell,
      frame,
      [cx - hw - f - sw, cy - hh, z],
      [cx - hw - f - 0.01, cy + hh, z + 0.045],
      shCol,
    );
    b.addBox(
      b.shell,
      frame,
      [cx + hw + f + 0.01, cy - hh, z],
      [cx + hw + f + sw, cy + hh, z + 0.045],
      shCol,
    );
  }

  // Glowing hearth-gradient amber glass pane recessed cleanly inside the timber frame.
  const gz = z + 0.018;
  b.addGradientQuad(
    b.lights,
    [
      p(cx - hw, cy - hh, gz),
      p(cx + hw, cy - hh, gz),
      p(cx + hw, cy + hh, gz),
      p(cx - hw, cy + hh, gz),
    ],
    bottomLit,
    topLit,
    frame.anchor,
  );

  // Dark wooden cross mullions carving cozy 4-pane Nordic divisions across the glow.
  const m = 0.022;
  b.addBox(b.shell, frame, [cx - m, cy - hh, gz], [cx + m, cy + hh, gz + 0.028], mullion);
  b.addBox(b.shell, frame, [cx - hw, cy - m, gz], [cx + hw, cy + m, gz + 0.028], mullion);

  // Iconic Scandinavian glowing Advent star (Adventsstjärna) suspended in the window center.
  if (star && dim > 0.45) {
    const starPos = p(cx, cy + hh * 0.08, gz + 0.036);
    b.addGem(b.lights, starPos, Math.min(w, h) * 0.17, PLAZA_COLORS.star, frame.anchor);
    b.glows.push({
      center: starPos,
      anchor: frame.anchor,
      radius: 0.36,
      color: [0.38 * dim, 0.24 * dim, 0.06 * dim],
      twinkle: 1.5 + (colorIndex % 5) * 0.35,
    });
  }

  const worldCenter = p(cx, cy, z + 0.2);
  b.warmSources.push({
    position: worldCenter,
    radius: 2.5,
    color: [0.82 * dim, 0.4 * dim, 0.1 * dim],
  });
  if (addHalo) {
    b.glows.push({
      center: p(cx, cy, z + 0.14),
      anchor: frame.anchor,
      radius: Math.max(w, h) * 1.15,
      color: [0.26 * dim, 0.125 * dim, 0.032 * dim],
      twinkle: 0,
    });
  }
}

/**
 * Adds a steep front-facing gable roof (ridge along z) with thick overhanging snow blankets,
 * decorative Nordic bargeboards, a golden roof-peak finial, and optional festive eave fairy lights.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param width Wall width along x.
 * @param depth Wall depth along z.
 * @param wallY Height of the eave line.
 * @param rise Vertical rise from eave to roof peak.
 * @param wallColor Linear wall color for the triangular gable end.
 * @param eaveLights True to outline the front snowy gable eaves with tiny warm fairy lights.
 * @param seed Deterministic twinkle seed.
 */
function addFrontGableRoof(
  b: PlazaBuilder,
  frame: Frame2D,
  width: number,
  depth: number,
  wallY: number,
  rise: number,
  wallColor: Rgb,
  eaveLights = false,
  seed = 0,
): void {
  const hw = width / 2;
  const hd = depth / 2;
  const overX = 0.24;
  const overZ = 0.3;
  const snowThick = 0.17;
  const eaveDrop = 0.16;
  const slate = srgb(PLAZA_COLORS.roofSlate);
  const snow = srgb(PLAZA_COLORS.snow);
  const snowShade = srgb(PLAZA_COLORS.snowShade);
  const trim = srgb(PLAZA_COLORS.timberDark);
  const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
  const a = frame.anchor;

  // Front and back triangular timber gable walls.
  b.addTri(b.shell, [p(-hw, wallY, hd), p(hw, wallY, hd), p(0, wallY + rise, hd)], wallColor, a);
  b.addTri(b.shell, [p(hw, wallY, -hd), p(-hw, wallY, -hd), p(0, wallY + rise, -hd)], wallColor, a);

  const rx = hw + overX;
  const zf = hd + overZ;
  const zb = -hd - overZ;
  const ey = wallY - eaveDrop;
  const py = wallY + rise;

  // Snow-blanketed steep roof slopes.
  b.addQuad(
    b.shell,
    [
      p(rx, ey + snowThick, zf),
      p(rx, ey + snowThick, zb),
      p(0, py + snowThick, zb),
      p(0, py + snowThick, zf),
    ],
    snow,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [
      p(-rx, ey + snowThick, zb),
      p(-rx, ey + snowThick, zf),
      p(0, py + snowThick, zf),
      p(0, py + snowThick, zb),
    ],
    snow,
    a,
    true,
  );

  // Thick snow eave fascia edges facing front, left, and right.
  b.addQuad(
    b.shell,
    [p(rx, ey, zf), p(rx, ey + snowThick, zf), p(0, py + snowThick, zf), p(0, py, zf)],
    snowShade,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [p(0, py, zf), p(0, py + snowThick, zf), p(-rx, ey + snowThick, zf), p(-rx, ey, zf)],
    snowShade,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [p(rx, ey, zb), p(rx, ey, zf), p(rx, ey + snowThick, zf), p(rx, ey + snowThick, zb)],
    snowShade,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [p(-rx, ey, zf), p(-rx, ey, zb), p(-rx, ey + snowThick, zb), p(-rx, ey + snowThick, zf)],
    snowShade,
    a,
    true,
  );

  // Dark roof undersides visible from low cinematic angles.
  b.addQuad(b.shell, [p(rx, ey, zb), p(rx, ey, zf), p(0, py, zf), p(0, py, zb)], slate, a);
  b.addQuad(b.shell, [p(-rx, ey, zf), p(-rx, ey, zb), p(0, py, zb), p(0, py, zf)], slate, a);

  // Decorative dark Nordic timber bargeboard trim under the front gable overhang.
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.04, wallY - 0.04, hd - 0.02],
    [hw + 0.04, wallY + 0.06, hd + 0.09],
    trim,
  );

  // Festive warm golden micro fairy lights outlining the steep Nordic gable eaves.
  if (eaveLights) {
    const perSide = 5;
    for (const side of [-1, 1]) {
      for (let k = 0; k < perSide; k++) {
        const t = (k + 0.5) / perSide;
        const bx = side * rx * (1 - t);
        const by = ey + (py - ey) * t - 0.02;
        const bulbPos = p(bx, by, zf + 0.02);
        b.addGem(b.lights, bulbPos, 0.032, PLAZA_COLORS.fairyBulb, a);
        if (k % 2 === 0) {
          b.glows.push({
            center: bulbPos,
            anchor: a,
            radius: 0.28,
            color: [0.34, 0.2, 0.055],
            twinkle: 1.7 + ((seed + k) % 5) * 0.4,
          });
        }
      }
    }
  }

  // Iconic Nordic timber spire finial crowning the front gable peak.
  b.addBox(
    b.shell,
    frame,
    [-0.04, py + snowThick - 0.05, zf - 0.14],
    [0.04, py + snowThick + 0.5, zf - 0.06],
    trim,
  );
  b.addGem(b.shell, p(0, py + snowThick + 0.54, zf - 0.1), 0.075, srgb(PLAZA_COLORS.gold), a);
}

/**
 * Adds a steep side-ridge roof (ridge along x, sloping toward the plaza) with thick overhanging
 * snow eaves, optional festive eave fairy lights, and a projecting snowy Nordic dormer window.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param width Wall width along x.
 * @param depth Wall depth along z.
 * @param wallY Height of the eave line.
 * @param rise Vertical rise from eave to roof ridge.
 * @param wallColor Linear wall color for the side gables and dormer.
 * @param seed Deterministic color seed for the dormer window.
 * @param quiet True to soften the dormer window light.
 * @param eaveLights True to drape warm golden micro-lights along the front snowy eave.
 */
function addSideEaveRoof(
  b: PlazaBuilder,
  frame: Frame2D,
  width: number,
  depth: number,
  wallY: number,
  rise: number,
  wallColor: Rgb,
  seed: number,
  quiet: boolean,
  eaveLights: boolean,
): void {
  const hw = width / 2;
  const hd = depth / 2;
  const overX = 0.22;
  const overZ = 0.28;
  const snowThick = 0.17;
  const eaveDrop = 0.16;
  const slate = srgb(PLAZA_COLORS.roofSlate);
  const snow = srgb(PLAZA_COLORS.snow);
  const snowShade = srgb(PLAZA_COLORS.snowShade);
  const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
  const a = frame.anchor;

  // Left and right triangular gable end walls.
  b.addTri(b.shell, [p(hw, wallY, hd), p(hw, wallY, -hd), p(hw, wallY + rise, 0)], wallColor, a);
  b.addTri(b.shell, [p(-hw, wallY, -hd), p(-hw, wallY, hd), p(-hw, wallY + rise, 0)], wallColor, a);

  const xf = hw + overX;
  const zf = hd + overZ;
  const zb = -hd - overZ;
  const ey = wallY - eaveDrop;
  const py = wallY + rise;

  // Front and back snow-blanketed roof slopes.
  b.addQuad(
    b.shell,
    [
      p(-xf, ey + snowThick, zf),
      p(xf, ey + snowThick, zf),
      p(xf, py + snowThick, 0),
      p(-xf, py + snowThick, 0),
    ],
    snow,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [
      p(xf, ey + snowThick, zb),
      p(-xf, ey + snowThick, zb),
      p(-xf, py + snowThick, 0),
      p(xf, py + snowThick, 0),
    ],
    snow,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [p(-xf, ey, zf), p(xf, ey, zf), p(xf, ey + snowThick, zf), p(-xf, ey + snowThick, zf)],
    snowShade,
    a,
    true,
  );
  b.addQuad(b.shell, [p(xf, ey, zf), p(-xf, ey, zf), p(-xf, py, 0), p(xf, py, 0)], slate, a);

  // Optional festive golden fairy lights strung along the snowy front roof eave.
  if (eaveLights) {
    const bulbs = 7;
    for (let k = 0; k < bulbs; k++) {
      const t = (k + 0.5) / bulbs;
      const bx = -xf + 2 * xf * t;
      const sag = 0.08 * Math.abs(Math.sin(t * Math.PI * 3));
      const bulbPos = p(bx, ey - 0.03 - sag, zf + 0.02);
      b.addGem(b.lights, bulbPos, 0.032, PLAZA_COLORS.fairyBulb, a);
      if (k % 2 === 0) {
        b.glows.push({
          center: bulbPos,
          anchor: a,
          radius: 0.28,
          color: [0.34, 0.2, 0.055],
          twinkle: 1.8 + ((seed + k) % 5) * 0.4,
        });
      }
    }
  }

  // Cozy projecting gabled dormer window nestled on the front roof slope.
  const dw = Math.min(1.05, width * 0.3);
  const dh = 0.8;
  const dy = wallY + rise * 0.18;
  const dzFront = hd * 0.86;
  b.addBox(b.shell, frame, [-dw / 2, dy, 0.1], [dw / 2, dy + dh, dzFront], wallColor);
  b.addTri(
    b.shell,
    [p(-dw / 2, dy + dh, dzFront), p(dw / 2, dy + dh, dzFront), p(0, dy + dh + 0.5, dzFront)],
    wallColor,
    a,
  );
  const drx = dw / 2 + 0.12;
  const dpy = dy + dh + 0.54;
  const dsf = dzFront + 0.14;
  b.addQuad(
    b.shell,
    [p(drx, dy + dh, dsf), p(drx, dy + dh, 0), p(0, dpy, 0), p(0, dpy, dsf)],
    snow,
    a,
    true,
  );
  b.addQuad(
    b.shell,
    [p(-drx, dy + dh, 0), p(-drx, dy + dh, dsf), p(0, dpy, dsf), p(0, dpy, 0)],
    snow,
    a,
    true,
  );
  addWindow(
    b,
    frame,
    0,
    dy + dh * 0.5,
    dzFront,
    dw * 0.62,
    dh * 0.64,
    seed + 5,
    quiet ? 0.5 : 0.92,
    !quiet,
    !quiet,
  );
}

/**
 * Adds a snow-capped stone chimney emerging from one slope of a house roof.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param x Local x center.
 * @param y0 Bottom height inside the roof.
 * @param y1 Top height above the roof.
 * @param z Local z center.
 */
function addChimney(
  b: PlazaBuilder,
  frame: Frame2D,
  x: number,
  y0: number,
  y1: number,
  z: number,
): void {
  const stone = srgb(PLAZA_COLORS.stone);
  const snow = srgb(PLAZA_COLORS.snow);
  b.addBox(b.shell, frame, [x - 0.22, y0, z - 0.22], [x + 0.22, y1, z + 0.22], stone);
  b.addBox(
    b.shell,
    frame,
    [x - 0.28, y1 - 0.04, z - 0.28],
    [x + 0.28, y1 + 0.09, z + 0.28],
    snow,
    true,
  );
}

/**
 * Adds a cozy wooden door with a festive wreath, snowy porch overhang, and warm wall lantern.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param cx Local x center of the doorway.
 * @param z Local z of the front facade.
 */
function addDoorway(b: PlazaBuilder, frame: Frame2D, cx: number, z: number): void {
  const doorWood = srgb(PLAZA_COLORS.timberWarm);
  const darkWood = srgb(PLAZA_COLORS.timberDark);
  const snow = srgb(PLAZA_COLORS.snow);
  const wreath = srgb(PLAZA_COLORS.spruceLight);
  const bow = srgb(PLAZA_COLORS.festiveRed);
  b.addBox(b.shell, frame, [cx - 0.42, 0.24, z - 0.01], [cx + 0.42, 1.72, z + 0.06], darkWood);
  b.addBox(b.shell, frame, [cx - 0.34, 0.28, z + 0.01], [cx + 0.34, 1.64, z + 0.08], doorWood);
  // Small festive evergreen wreath with red bow on the door.
  b.addBox(b.shell, frame, [cx - 0.14, 1.12, z + 0.08], [cx + 0.14, 1.4, z + 0.14], wreath);
  b.addBox(b.shell, frame, [cx - 0.06, 1.34, z + 0.11], [cx + 0.06, 1.44, z + 0.17], bow);
  // Snow-capped timber porch hood.
  b.addBox(b.shell, frame, [cx - 0.54, 1.74, z], [cx + 0.54, 1.82, z + 0.44], darkWood);
  b.addBox(b.shell, frame, [cx - 0.56, 1.82, z + 0.02], [cx + 0.56, 1.93, z + 0.46], snow, true);
  // Warm glowing wall sconce lantern beside the doorway.
  const lx = cx + 0.56;
  const ly = 1.54;
  const lz = z + 0.14;
  b.addBox(
    b.shell,
    frame,
    [lx - 0.03, ly + 0.08, z],
    [lx + 0.03, ly + 0.13, lz + 0.03],
    srgb(PLAZA_COLORS.iron),
  );
  const lanternPos = toWorld(frame, lx, ly, lz);
  b.addGem(b.lights, lanternPos, 0.085, PLAZA_COLORS.lantern, frame.anchor);
  b.warmSources.push({ position: lanternPos, radius: 2.8, color: [1.05, 0.5, 0.13] });
  b.glows.push({
    center: lanternPos,
    anchor: frame.anchor,
    radius: 0.72,
    color: [0.42, 0.21, 0.055],
    twinkle: 0,
  });
}

/**
 * Adds a cozy glowing Nordic Christmas market stall awning with striped canopy, warm interior
 * glow, festive pine valance with micro-lights, snow cap, hanging lantern, and wrapped gift boxes.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the house.
 * @param width Width of the stall, in meters.
 * @param z Front facade z coordinate.
 * @param theme Crimson or evergreen awning theme.
 */
function addMarketStall(
  b: PlazaBuilder,
  frame: Frame2D,
  width: number,
  z: number,
  theme: 'red' | 'green',
): void {
  const hw = Math.min(width * 0.42, 1.42);
  const depth = 0.84;
  const wood = srgb(PLAZA_COLORS.timberWarm);
  const darkWood = srgb(PLAZA_COLORS.timberDark);
  const snow = srgb(PLAZA_COLORS.snow);
  const spruce = srgb(PLAZA_COLORS.spruceLight);
  const mainColor = srgb(theme === 'red' ? PLAZA_COLORS.festiveRed : PLAZA_COLORS.festiveGreen);
  const stripeCream = srgb(PLAZA_COLORS.cream);
  const p = (x: number, y: number, zz: number): Vec3 => toWorld(frame, x, y, zz);
  const a = frame.anchor;

  // Timber counter, warm glowing interior alcove, and corner posts.
  b.addBox(b.shell, frame, [-hw, 0.0, z + 0.05], [hw, 0.78, z + depth * 0.78], wood, false, true);
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.04, 0.74, z + 0.04],
    [hw + 0.04, 0.83, z + depth * 0.84],
    darkWood,
  );
  b.addBox(
    b.shell,
    frame,
    [-hw, 0.82, z + depth * 0.66],
    [-hw + 0.08, 1.82, z + depth * 0.74],
    darkWood,
  );
  b.addBox(
    b.shell,
    frame,
    [hw - 0.08, 0.82, z + depth * 0.66],
    [hw, 1.82, z + depth * 0.74],
    darkWood,
  );

  // Sloped festive striped awning roof with snow dusted along its upper ridge.
  const stripes = 5;
  for (let i = 0; i < stripes; i++) {
    const x0 = -hw - 0.08 + ((2 * hw + 0.16) * i) / stripes;
    const x1 = -hw - 0.08 + ((2 * hw + 0.16) * (i + 1)) / stripes;
    const col = i % 2 === 0 ? mainColor : stripeCream;
    b.addQuad(
      b.shell,
      [
        p(x0, 1.78, z + depth + 0.08),
        p(x1, 1.78, z + depth + 0.08),
        p(x1, 2.12, z),
        p(x0, 2.12, z),
      ],
      col,
      a,
    );
    // Scalloped valance apron hanging along the front of the awning.
    b.addQuad(
      b.shell,
      [
        p(x0, 1.64, z + depth + 0.08),
        p(x1, 1.64, z + depth + 0.08),
        p(x1, 1.78, z + depth + 0.08),
        p(x0, 1.78, z + depth + 0.08),
      ],
      col,
      a,
    );
  }
  // Soft snow blanket resting on the upper two-thirds of the awning so the striped front stays clear.
  b.addQuad(
    b.shell,
    [
      p(-hw - 0.05, 1.9, z + depth * 0.62),
      p(hw + 0.05, 1.9, z + depth * 0.62),
      p(hw + 0.05, 2.19, z + 0.02),
      p(-hw - 0.05, 2.19, z + 0.02),
    ],
    snow,
    a,
    true,
  );
  // Evergreen garland strip and warm golden micro-bulbs tucked along the stall front edge.
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.04, 1.64, z + depth + 0.06],
    [hw + 0.04, 1.74, z + depth + 0.14],
    spruce,
  );
  for (let i = 0; i < 5; i++) {
    const bx = -hw * 0.8 + (1.6 * hw * i) / 4;
    const bulbPos = p(bx, 1.67, z + depth + 0.15);
    b.addGem(b.lights, bulbPos, 0.032, PLAZA_COLORS.fairyBulb, a);
    if (i % 2 === 0) {
      b.glows.push({
        center: bulbPos,
        anchor: a,
        radius: 0.28,
        color: [0.36, 0.21, 0.055],
        twinkle: 2.0 + i * 0.4,
      });
    }
  }

  // Wrapped holiday gift boxes displayed on the stall counter.
  b.addBox(
    b.shell,
    frame,
    [-hw + 0.18, 0.83, z + 0.22],
    [-hw + 0.46, 1.1, z + 0.5],
    srgb(PLAZA_COLORS.festiveRed),
  );
  b.addBox(
    b.shell,
    frame,
    [-hw + 0.54, 0.83, z + 0.25],
    [-hw + 0.78, 1.04, z + 0.48],
    srgb(PLAZA_COLORS.gold),
  );
  b.addBox(
    b.shell,
    frame,
    [hw - 0.52, 0.83, z + 0.22],
    [hw - 0.22, 1.09, z + 0.5],
    srgb(PLAZA_COLORS.festiveGreen),
  );

  // Hanging warm festive lantern illuminating the stall counter.
  const lampPos = p(0, 1.62, z + depth * 0.5);
  b.addGem(b.lights, lampPos, 0.09, PLAZA_COLORS.lantern, a);
  b.warmSources.push({ position: lampPos, radius: 3.4, color: [1.15, 0.58, 0.15] });
  b.glows.push({
    center: lampPos,
    anchor: a,
    radius: 0.9,
    color: [0.46, 0.23, 0.06],
    twinkle: 0,
  });
}

/**
 * Adds the hero Nordic Clock Tower / Town Hall landmark standing at the back of the plaza:
 * dressed-stone base, Falu-red timber hall with glowing antique clock medallion visible above the
 * choir even in the default view, snowy stave eaves, belfry, copper spire, and golden star finial.
 *
 * @param b The plaza builder.
 * @param frame The local frame of the tower.
 * @param width Base width, in meters.
 * @param depth Base depth, in meters.
 * @param scale Vertical scale factor.
 */
function addClockTower(
  b: PlazaBuilder,
  frame: Frame2D,
  width: number,
  depth: number,
  scale: number,
): void {
  const hw = width / 2;
  const hd = depth / 2;
  const wallColor = srgb(PLAZA_COLORS.faluRed);
  const stone = srgb(PLAZA_COLORS.stone);
  const darkWood = srgb(PLAZA_COLORS.timberDark);
  const snow = srgb(PLAZA_COLORS.snow);
  const copper = srgb(PLAZA_COLORS.copperSpire);
  const gold = srgb(PLAZA_COLORS.gold);
  const p = (x: number, y: number, z: number): Vec3 => toWorld(frame, x, y, z);
  const a = frame.anchor;

  // Lower Nordic town hall body with stone foundation, crisp white Nordic trim, and warm windows.
  const whiteTrim = srgb(PLAZA_COLORS.nordicTrim);
  const spruce = srgb(PLAZA_COLORS.spruceLight);
  const bowRed = srgb(PLAZA_COLORS.festiveRed);
  const lowerH = 2.24 * scale;
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.06, 0, -hd - 0.06],
    [hw + 0.06, 0.34 * scale, hd + 0.06],
    stone,
    false,
    true,
  );
  b.addBox(b.shell, frame, [-hw, 0.34 * scale, -hd], [hw, lowerH, hd], wallColor);
  for (const sx of [-1, 1]) {
    b.addBox(
      b.shell,
      frame,
      [sx * hw - 0.12, 0.32 * scale, hd - 0.04],
      [sx * hw + 0.12, lowerH, hd + 0.08],
      whiteTrim,
    );
  }
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.22, lowerH - 0.05, -hd - 0.22],
    [hw + 0.22, lowerH + 0.07, hd + 0.24],
    whiteTrim,
  );
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.24, lowerH + 0.07, -hd - 0.24],
    [hw + 0.24, lowerH + 0.2, hd + 0.26],
    snow,
    true,
  );

  // Festive evergreen balcony garland with warm golden bulbs and crimson bow across the town hall cornice.
  b.addBox(
    b.shell,
    frame,
    [-hw * 0.92, lowerH - 0.14, hd + 0.16],
    [hw * 0.92, lowerH - 0.02, hd + 0.28],
    spruce,
  );
  b.addGem(b.shell, p(0, lowerH - 0.08, hd + 0.3), 0.11, bowRed, a);
  for (let i = 0; i < 9; i++) {
    const gx = -hw * 0.84 + (1.68 * hw * i) / 8;
    const dip = 0.06 * Math.abs(Math.sin((i / 8) * Math.PI * 2));
    const bulb = p(gx, lowerH - 0.12 - dip, hd + 0.29);
    b.addGem(b.lights, bulb, 0.036, PLAZA_COLORS.fairyBulb, a);
    if (i % 2 === 0) {
      b.glows.push({
        center: bulb,
        anchor: a,
        radius: 0.34,
        color: [0.42, 0.24, 0.065],
        twinkle: 1.8 + i * 0.3,
      });
    }
  }

  // Grand entrance archway and flanking tall glowing town-hall windows with Nordic Advent stars.
  addDoorway(b, frame, 0, hd);
  addWindow(b, frame, -hw * 0.56, 1.15 * scale, hd, 0.64, 0.92, 0, 1.0, true, true, null, true);
  addWindow(b, frame, hw * 0.56, 1.15 * scale, hd, 0.64, 0.92, 2, 1.0, true, true, null, true);

  // Rising square Nordic clock belfry framed so the full antique clock face shows in default view.
  const tw = hw * 0.64;
  const td = hd * 0.68;
  const towerBottom = lowerH + 0.14;
  const towerTop = towerBottom + 1.72 * scale;
  b.addBox(b.shell, frame, [-tw, towerBottom, -td], [tw, towerTop, td], wallColor);
  for (const sx of [-1, 1]) {
    b.addBox(
      b.shell,
      frame,
      [sx * tw - 0.09, towerBottom, td - 0.04],
      [sx * tw + 0.09, towerTop, td + 0.065],
      whiteTrim,
    );
  }
  b.addBox(
    b.shell,
    frame,
    [-tw - 0.2, towerTop - 0.04, -td - 0.2],
    [tw + 0.2, towerTop + 0.08, td + 0.2],
    whiteTrim,
  );
  b.addBox(
    b.shell,
    frame,
    [-tw - 0.22, towerTop + 0.08, -td - 0.22],
    [tw + 0.22, towerTop + 0.22, td + 0.22],
    snow,
    true,
  );

  // Glowing antique 12-sided clock face with crisp hour markers and dark bronze hands.
  const clockY = towerBottom + 0.85 * scale;
  const clockR = tw * 0.54;
  const clockZ = td + 0.04;
  const bezelR = clockR + 0.1;
  const dialCenter = p(0, clockY, clockZ);
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = ((i + 1) / 12) * Math.PI * 2;
    b.addTri(
      b.lights,
      [
        dialCenter,
        p(Math.cos(a0) * clockR, clockY + Math.sin(a0) * clockR, clockZ),
        p(Math.cos(a1) * clockR, clockY + Math.sin(a1) * clockR, clockZ),
      ],
      PLAZA_COLORS.clockFace,
      a,
    );
    b.addQuad(
      b.shell,
      [
        p(Math.cos(a0) * clockR, clockY + Math.sin(a0) * clockR, clockZ - 0.01),
        p(Math.cos(a0) * bezelR, clockY + Math.sin(a0) * bezelR, clockZ - 0.01),
        p(Math.cos(a1) * bezelR, clockY + Math.sin(a1) * bezelR, clockZ - 0.01),
        p(Math.cos(a1) * clockR, clockY + Math.sin(a1) * clockR, clockZ - 0.01),
      ],
      darkWood,
      a,
    );
    // Crisp dark bronze radial hour marker at every hour around the glowing clock dial.
    const innerR = i % 3 === 0 ? clockR * 0.72 : clockR * 0.82;
    const outerR = clockR * 0.96;
    const ca = Math.cos(a0);
    const sa = Math.sin(a0);
    const tx = -sa * (i % 3 === 0 ? 0.028 : 0.018);
    const ty = ca * (i % 3 === 0 ? 0.028 : 0.018);
    b.addQuad(
      b.shell,
      [
        p(ca * innerR - tx, clockY + sa * innerR - ty, clockZ + 0.02),
        p(ca * outerR - tx, clockY + sa * outerR - ty, clockZ + 0.02),
        p(ca * outerR + tx, clockY + sa * outerR + ty, clockZ + 0.02),
        p(ca * innerR + tx, clockY + sa * innerR + ty, clockZ + 0.02),
      ],
      darkWood,
      a,
    );
  }
  b.addBox(
    b.shell,
    frame,
    [-0.036, clockY - 0.03, clockZ],
    [0.036, clockY + clockR * 0.7, clockZ + 0.055],
    darkWood,
  );
  b.addBox(
    b.shell,
    frame,
    [-clockR * 0.46, clockY - 0.036, clockZ],
    [0.03, clockY + 0.036, clockZ + 0.055],
    darkWood,
  );
  b.glows.push({
    center: p(0, clockY, clockZ + 0.15),
    anchor: a,
    radius: clockR * 2.2,
    color: [0.34, 0.2, 0.06],
    twinkle: 0,
  });
  b.warmSources.push({
    position: p(0, clockY, clockZ + 0.35),
    radius: 3.4,
    color: [0.82, 0.5, 0.15],
  });

  // Slender faceted oxidized-copper Nordic spire topped with a snow collar and golden star.
  const spireBase = towerTop + 0.16;
  const spireTip = spireBase + 2.55 * scale;
  b.addCone(b.shell, frame, spireBase, spireTip, tw * 0.92, 0, 8, copper, false, Math.PI / 8);
  b.addCone(
    b.shell,
    frame,
    spireBase - 0.02,
    spireBase + 0.7 * scale,
    tw * 1.02,
    tw * 0.66,
    8,
    snow,
    true,
    Math.PI / 8,
  );
  const finialPos = p(0, spireTip + 0.2, 0);
  b.addBox(b.shell, frame, [-0.03, spireTip - 0.06, -0.03], [0.03, spireTip + 0.18, 0.03], gold);
  b.addGem(b.lights, finialPos, 0.16, PLAZA_COLORS.star, a);
  b.glows.push({
    center: finialPos,
    anchor: a,
    radius: 1.05,
    color: [0.56, 0.35, 0.09],
    twinkle: 1.7,
  });
}

/**
 * Adds one Nordic town house of the plaza ring according to its {@link HouseSpec}.
 *
 * @param b The plaza builder.
 * @param spec The blueprint of the house.
 * @param index Slot index for deterministic variation.
 * @param unit The plaza hall unit `h`, in meters.
 * @param centerZ The z coordinate of the plaza ring center, in meters.
 */
function addHouse(
  b: PlazaBuilder,
  spec: HouseSpec,
  index: number,
  unit: number,
  centerZ: number,
): void {
  const angle = (spec.angleDeg * Math.PI) / 180;
  const radius = PLAZA.ringRadius * unit + spec.radialShift;
  const depth = 3.1 * (0.85 + 0.15 * (unit / 10));
  const slotArc = ((2 * Math.PI * (PLAZA.ringRadius * unit)) / PLAZA_HOUSES.length) * 0.92;
  const width = slotArc * spec.widthScale;
  const scale = 0.88 + 0.12 * (unit / 10);
  const floorY = -STAGE_THICKNESS;

  const centerRadius = radius + depth / 2;
  const origin: Vec3 = [
    Math.sin(angle) * centerRadius,
    floorY,
    centerZ + Math.cos(angle) * centerRadius,
  ];
  const anchor: readonly [number, number] = [origin[0], origin[2]];
  const frame = frameAt(origin, angle + Math.PI, anchor);

  if (spec.kind === 'tower') {
    addClockTower(b, frame, width, depth, scale);
    return;
  }

  const hw = width / 2;
  const hd = depth / 2;
  const wallY = spec.wallHeight * scale;
  const rise = spec.roofHeight * scale;
  const wallColor = srgb(spec.wall);
  const stone = srgb(PLAZA_COLORS.stone);
  const lightTrim =
    spec.wall === PLAZA_COLORS.faluRed ||
    spec.wall === PLAZA_COLORS.deepRed ||
    spec.wall === PLAZA_COLORS.fjordBlue ||
    spec.wall === PLAZA_COLORS.slateBlue ||
    spec.wall === PLAZA_COLORS.pineFacade;
  const cornerTrim = srgb(lightTrim ? PLAZA_COLORS.nordicTrim : PLAZA_COLORS.timberDark);
  const snow = srgb(PLAZA_COLORS.snow);
  const shutterColor =
    spec.wall === PLAZA_COLORS.cream || spec.wall === PLAZA_COLORS.ochre
      ? PLAZA_COLORS.pineFacade
      : spec.wall === PLAZA_COLORS.fjordBlue
        ? PLAZA_COLORS.deepRed
        : null;

  // Dressed granite foundation plinth and soft snowbank at the front street edge.
  const plinthH = 0.3 * scale;
  b.addBox(
    b.shell,
    frame,
    [-hw - 0.04, 0, -hd - 0.04],
    [hw + 0.04, plinthH, hd + 0.04],
    stone,
    false,
    true,
  );
  b.addBox(b.shell, frame, [-hw, plinthH, -hd], [hw, wallY, hd], wallColor);
  b.addBox(b.shell, frame, [-hw - 0.06, 0, hd], [hw + 0.06, 0.2, hd + 0.34], snow, true, true);

  // Classic Scandinavian corner boards (vita knutar on dark facades) and story stringcourse band.
  for (const sx of [-1, 1]) {
    b.addBox(
      b.shell,
      frame,
      [sx * hw - 0.1, plinthH, hd - 0.04],
      [sx * hw + 0.1, wallY, hd + 0.055],
      cornerTrim,
    );
  }
  if (wallY > 2.35) {
    const midY = 1.85 * scale;
    b.addBox(
      b.shell,
      frame,
      [-hw - 0.04, midY - 0.045, hd - 0.02],
      [hw + 0.04, midY + 0.045, hd + 0.075],
      cornerTrim,
    );
  }

  if (spec.kind === 'gable' || spec.kind === 'cottage') {
    addFrontGableRoof(
      b,
      frame,
      width,
      depth,
      wallY,
      rise,
      wallColor,
      spec.eaveLights ?? false,
      index,
    );
    const atticDim = spec.titleQuiet ? 0.45 : 0.94;
    addWindow(
      b,
      frame,
      0,
      wallY + rise * 0.38,
      hd,
      0.54,
      0.64,
      index + 3,
      atticDim,
      !spec.titleQuiet,
      !spec.titleQuiet,
      null,
      lightTrim,
    );
  } else {
    addSideEaveRoof(
      b,
      frame,
      width,
      depth,
      wallY,
      rise,
      wallColor,
      index,
      spec.titleQuiet ?? false,
      spec.eaveLights ?? false,
    );
  }

  // Stone chimney on alternating roofs.
  if (index % 2 === 0 || spec.kind === 'cottage') {
    const side = index % 4 === 0 ? 1 : -1;
    addChimney(b, frame, side * hw * 0.44, wallY + rise * 0.2, wallY + rise * 0.94, -hd * 0.14);
  }

  // Ground-floor market stall or doorway + glowing warm Nordic windows.
  if (spec.stall) {
    addMarketStall(b, frame, width, hd, spec.stall);
    addWindow(
      b,
      frame,
      -hw * 0.44,
      1.24 * scale,
      hd,
      0.64,
      0.78,
      index,
      0.95,
      true,
      false,
      null,
      lightTrim,
    );
    addWindow(
      b,
      frame,
      hw * 0.44,
      1.24 * scale,
      hd,
      0.64,
      0.78,
      index + 1,
      0.95,
      true,
      false,
      null,
      lightTrim,
    );
  } else {
    const doorSide = index % 2 === 0 ? -1 : 1;
    addDoorway(b, frame, doorSide * hw * 0.46, hd);
    addWindow(
      b,
      frame,
      -doorSide * hw * 0.12,
      1.12 * scale,
      hd,
      0.68,
      0.82,
      index,
      1.0,
      true,
      index % 2 === 1,
      shutterColor,
      lightTrim,
    );
    if (width > 3.5) {
      addWindow(
        b,
        frame,
        -doorSide * hw * 0.62,
        1.12 * scale,
        hd,
        0.58,
        0.76,
        index + 2,
        0.9,
        true,
        false,
        shutterColor,
        lightTrim,
      );
    }
  }

  // Second-floor warm glowing Nordic windows.
  if (wallY > 2.35) {
    const upperY = 2.34 * scale;
    const upperDim = spec.titleQuiet ? 0.52 : 0.96;
    const cols = width > 3.85 ? [-0.56, 0, 0.56] : [-0.4, 0.4];
    for (const [k, frac] of cols.entries()) {
      const livedIn = (index + k) % 7 === 0 ? 0.24 : upperDim;
      addWindow(
        b,
        frame,
        frac * hw,
        upperY,
        hd,
        0.54,
        0.64,
        index + k + 1,
        livedIn,
        livedIn > 0.4,
        k === 1 && !spec.titleQuiet,
        shutterColor,
        lightTrim,
      );
    }
  }
}

/**
 * Adds a darker second-row Nordic roof silhouette tucked behind the gaps between plaza houses, so
 * narrow alleys reveal real village depth instead of empty sky.
 *
 * @param b The plaza builder.
 * @param angleDeg Azimuth around the plaza ring, in degrees.
 * @param index Deterministic variation seed.
 * @param unit The plaza hall unit `h`, in meters.
 * @param centerZ The z coordinate of the plaza ring center, in meters.
 */
function addOuterRoof(
  b: PlazaBuilder,
  angleDeg: number,
  index: number,
  unit: number,
  centerZ: number,
): void {
  const angle = (angleDeg * Math.PI) / 180;
  const radius = PLAZA.outerRadius * unit + 1.8;
  const floorY = -STAGE_THICKNESS;
  const origin: Vec3 = [Math.sin(angle) * radius, floorY, centerZ + Math.cos(angle) * radius];
  const anchor: readonly [number, number] = [origin[0], origin[2]];
  const frame = frameAt(origin, angle + Math.PI, anchor);
  const w = 3.2 + (index % 3) * 0.5;
  const d = 3.0;
  const wallH = 2.8 + (index % 2) * 0.65;
  const rise = 2.1 + (index % 3) * 0.35;
  const palette = [
    PLAZA_COLORS.deepRed,
    PLAZA_COLORS.fjordBlue,
    PLAZA_COLORS.pineFacade,
    PLAZA_COLORS.timberWarm,
  ];
  const wallCol = srgb(palette[index % palette.length] ?? PLAZA_COLORS.deepRed);
  b.addBox(b.shell, frame, [-w / 2, 0, -d / 2], [w / 2, wallH, d / 2], wallCol, false, true);
  addFrontGableRoof(b, frame, w, d, wallH, rise, wallCol);
  addWindow(b, frame, 0, wallH + rise * 0.35, d / 2, 0.5, 0.58, index + 2, 0.62, false);
}

/**
 * Adds a low-poly snow-laden Nordic spruce tree. With `hero = true`, it adds a stone planter,
 * spiral warm golden fairy lights, faceted ruby and gold ornaments, and a radiant golden star.
 *
 * @param b The plaza builder.
 * @param position Base position `(x, y, z)` on the plaza floor.
 * @param height Total height of the spruce foliage, in meters.
 * @param baseRadius Radius of the widest lower pine tier, in meters.
 * @param hero True for the grand decorated Christmas tree of the plaza.
 * @param lights True to sprinkle subtle warm golden micro-lights on a secondary spruce.
 * @param seed Deterministic variation seed.
 */
function addSpruceTree(
  b: PlazaBuilder,
  position: Vec3,
  height: number,
  baseRadius: number,
  hero: boolean,
  lights: boolean,
  seed: number,
): void {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = frameAt(position, seed * 1.1, anchor);
  const trunk = srgb(PLAZA_COLORS.timberDark);
  const stone = srgb(PLAZA_COLORS.stone);
  const spruceDark = srgb(PLAZA_COLORS.spruce);
  const spruceLight = srgb(PLAZA_COLORS.spruceLight);
  const snow = srgb(PLAZA_COLORS.snow);
  const gold = srgb(PLAZA_COLORS.gold);
  const ruby = srgb(PLAZA_COLORS.festiveRed);

  const trunkTop = height * 0.24;
  b.addCone(b.shell, frame, 0, trunkTop, baseRadius * 0.18, baseRadius * 0.12, 6, trunk);
  if (hero) {
    b.addCone(b.shell, frame, 0, 0.36, baseRadius * 0.56, baseRadius * 0.6, 8, stone);
    b.addCone(b.shell, frame, 0.34, 0.46, baseRadius * 0.62, baseRadius * 0.5, 8, snow, true);
    // Colorful wrapped Christmas presents with golden ribbons nestled around the hero tree planter.
    const giftSpecs: readonly (readonly [
      angle: number,
      dist: number,
      w: number,
      h: number,
      color: string,
    ])[] = [
      [0.35, 0.8, 0.34, 0.28, PLAZA_COLORS.festiveRed],
      [1.1, 0.78, 0.28, 0.24, PLAZA_COLORS.gold],
      [2.1, 0.82, 0.32, 0.26, PLAZA_COLORS.festiveGreen],
      [3.2, 0.76, 0.3, 0.28, PLAZA_COLORS.fjordBlue],
      [4.3, 0.8, 0.34, 0.24, PLAZA_COLORS.festiveRed],
      [5.4, 0.78, 0.28, 0.26, PLAZA_COLORS.gold],
    ];
    for (const [ga, gd, gw, gh, gcol] of giftSpecs) {
      const gx = Math.sin(ga) * baseRadius * gd;
      const gz = Math.cos(ga) * baseRadius * gd;
      const gf = frameAt(toWorld(frame, gx, 0, gz), ga + 0.4, anchor);
      b.addBox(b.shell, gf, [-gw / 2, 0, -gw / 2], [gw / 2, gh, gw / 2], srgb(gcol), false, true);
      const ribbon = gcol === PLAZA_COLORS.gold ? ruby : gold;
      b.addBox(
        b.shell,
        gf,
        [-gw * 0.14, 0, -gw / 2 - 0.01],
        [gw * 0.14, gh + 0.015, gw / 2 + 0.01],
        ribbon,
      );
      b.addBox(
        b.shell,
        gf,
        [-gw / 2 - 0.01, 0, -gw * 0.14],
        [gw / 2 + 0.01, gh + 0.015, gw * 0.14],
        ribbon,
      );
    }
  } else {
    b.addCone(b.shell, frame, 0, 0.22, baseRadius * 0.7, baseRadius * 0.24, 7, snow, true);
  }

  const tiers = hero ? 6 : 4;
  const sides = hero ? 10 : 7;
  const startY = hero ? 0.48 : height * 0.16;
  const topY = height;
  for (let t = 0; t < tiers; t++) {
    const f0 = t / tiers;
    const f1 = (t + 1.28) / tiers;
    const y0 = startY + f0 * (topY - startY);
    const y1 = Math.min(topY + 0.08, startY + f1 * (topY - startY));
    const r = baseRadius * (1 - f0 * 0.78);
    const col = t % 2 === 0 ? spruceDark : spruceLight;
    const twist = t * 0.42;

    const tip = toWorld(frame, 0, y1, 0);
    const snowTip = toWorld(frame, 0, y1 + 0.06, 0);
    for (let i = 0; i < sides; i++) {
      const a0 = twist + (i / sides) * Math.PI * 2;
      const a1 = twist + ((i + 1) / sides) * Math.PI * 2;
      const mid = (a0 + a1) * 0.5;
      const rOut = r;
      const rIn = r * 0.72;
      const p0 = toWorld(frame, Math.sin(a0) * rOut, y0, Math.cos(a0) * rOut);
      const pm = toWorld(frame, Math.sin(mid) * rIn, y0 + 0.07, Math.cos(mid) * rIn);
      const p1 = toWorld(frame, Math.sin(a1) * rOut, y0, Math.cos(a1) * rOut);
      b.addTri(b.shell, [p0, pm, tip], col, anchor);
      b.addTri(b.shell, [pm, p1, tip], col, anchor);

      // Snow mantle resting over the upper slope of each bough.
      const snowY = y0 + (y1 - y0) * 0.36;
      const srOut = rOut * 0.7;
      const srIn = rIn * 0.7;
      const s0 = toWorld(frame, Math.sin(a0) * srOut, snowY, Math.cos(a0) * srOut);
      const sm = toWorld(frame, Math.sin(mid) * srIn, snowY + 0.04, Math.cos(mid) * srIn);
      const s1 = toWorld(frame, Math.sin(a1) * srOut, snowY, Math.cos(a1) * srOut);
      b.addTri(b.shell, [s0, sm, snowTip], snow, anchor, true);
      b.addTri(b.shell, [sm, s1, snowTip], snow, anchor, true);

      if (hero && i % 2 === 0 && t < tiers - 1) {
        const orbPos = toWorld(
          frame,
          Math.sin(a0) * (rOut * 0.94),
          y0 + 0.05,
          Math.cos(a0) * (rOut * 0.94),
        );
        const isGold = (t + i) % 4 === 0;
        b.addGem(b.shell, orbPos, 0.075, isGold ? gold : ruby, anchor);
        if (!isGold && (t + i) % 3 === 0) {
          b.glows.push({
            center: orbPos,
            anchor,
            radius: 0.28,
            color: [0.3, 0.05, 0.035],
            twinkle: 1.5 + t * 0.4,
          });
        }
      }
    }
  }

  if (hero) {
    const bulbCount = 64;
    for (let i = 0; i < bulbCount; i++) {
      const u = (i + 0.5) / bulbCount;
      const y = startY + 0.1 + u * (topY - startY - 0.28);
      const r = baseRadius * (1 - u * 0.8) * 0.96;
      const theta = u * Math.PI * 2 * 5.6;
      const pos = toWorld(frame, Math.sin(theta) * r, y, Math.cos(theta) * r);
      const isRuby = i % 9 === 0;
      b.addGem(
        b.lights,
        pos,
        isRuby ? 0.05 : 0.046,
        isRuby ? PLAZA_COLORS.rubyLight : PLAZA_COLORS.fairyBulb,
        anchor,
      );
      if (i % 2 === 0) {
        b.glows.push({
          center: pos,
          anchor,
          radius: isRuby ? 0.36 : 0.44,
          color: isRuby ? [0.3, 0.055, 0.03] : [0.5, 0.29, 0.08],
          twinkle: 2.0 + (i % 7) * 0.55,
        });
      }
    }
    b.warmSources.push({
      position: toWorld(frame, 0, height * 0.45, 0),
      radius: 4.8,
      color: [1.35, 0.75, 0.2],
    });
    // Sculpted 8-point 3D golden Bethlehem star crowning the hero Christmas tree.
    const starY = topY + 0.26;
    const starCenter = toWorld(frame, 0, starY, 0);
    b.addGem(b.lights, starCenter, 0.16, PLAZA_COLORS.star, anchor);
    const rays: readonly (readonly [number, number, number, number])[] = [
      [0, 0.22, 0, 0.085],
      [0, -0.2, 0, 0.075],
      [0.21, 0, 0, 0.08],
      [-0.21, 0, 0, 0.08],
      [0, 0, 0.21, 0.08],
      [0, 0, -0.21, 0.08],
      [0.14, 0.14, 0, 0.06],
      [-0.14, 0.14, 0, 0.06],
    ];
    for (const [rx, ry, rz, rr] of rays) {
      b.addGem(b.lights, toWorld(frame, rx, starY + ry, rz), rr, PLAZA_COLORS.star, anchor);
    }
    b.glows.push({
      center: starCenter,
      anchor,
      radius: 1.5,
      color: [0.8, 0.5, 0.13],
      twinkle: 1.3,
    });
    b.warmSources.push({
      position: starCenter,
      radius: 3.2,
      color: [1.05, 0.64, 0.18],
    });
  } else if (lights) {
    const micro = 18;
    for (let i = 0; i < micro; i++) {
      const u = (i + 0.5) / micro;
      const y = startY + 0.16 + u * (topY - startY - 0.3);
      const r = baseRadius * (1 - u * 0.78) * 0.94;
      const theta = seed + u * Math.PI * 2 * 3.4;
      const pos = toWorld(frame, Math.sin(theta) * r, y, Math.cos(theta) * r);
      b.addGem(b.lights, pos, 0.036, PLAZA_COLORS.fairyBulb, anchor);
      if (i % 2 === 0) {
        b.glows.push({
          center: pos,
          anchor,
          radius: 0.32,
          color: [0.36, 0.2, 0.055],
          twinkle: 1.8 + (i % 5) * 0.6,
        });
      }
    }
    b.warmSources.push({
      position: toWorld(frame, 0, height * 0.45, 0),
      radius: 3.0,
      color: [0.55, 0.3, 0.08],
    });
  }
}

/**
 * Adds an ornate dark wrought-iron Nordic plaza lamppost with snow-banked base, tapered fluted
 * post, warm glowing glass lantern cage, and snowy lantern cap.
 *
 * @param b The plaza builder.
 * @param position Base position `(x, y, z)` on the plaza floor.
 * @param height Height to the lantern center, in meters.
 * @returns The world position of the glowing lantern center, for stringing festoon lights.
 */
function addLamppost(b: PlazaBuilder, position: Vec3, height: number): Vec3 {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = frameAt(position, 0, anchor);
  const iron = srgb(PLAZA_COLORS.iron);
  const snow = srgb(PLAZA_COLORS.snow);

  b.addCone(b.shell, frame, 0, 0.15, 0.32, 0.18, 6, snow, true);
  b.addCone(b.shell, frame, 0, 0.52, 0.17, 0.085, 6, iron);
  b.addCone(b.shell, frame, 0.52, height - 0.22, 0.065, 0.042, 6, iron);
  b.addBox(b.shell, frame, [-0.28, height - 0.42, -0.025], [0.28, height - 0.36, 0.025], iron);
  // Festive evergreen collar wreath and crimson bow tied around the lamppost neck.
  b.addCone(
    b.shell,
    frame,
    height - 0.56,
    height - 0.42,
    0.13,
    0.13,
    6,
    srgb(PLAZA_COLORS.spruceLight),
  );
  b.addGem(
    b.shell,
    toWorld(frame, 0, height - 0.49, 0.13),
    0.06,
    srgb(PLAZA_COLORS.festiveRed),
    anchor,
  );
  b.addGem(
    b.shell,
    toWorld(frame, 0, height - 0.49, -0.13),
    0.06,
    srgb(PLAZA_COLORS.festiveRed),
    anchor,
  );
  b.addCone(b.shell, frame, height - 0.24, height - 0.14, 0.05, 0.15, 6, iron);
  const lanternCenter = toWorld(frame, 0, height, 0);
  b.addGem(b.lights, lanternCenter, 0.165, PLAZA_COLORS.lantern, anchor);
  b.addCone(b.shell, frame, height + 0.14, height + 0.36, 0.22, 0, 6, iron);
  b.addCone(b.shell, frame, height + 0.2, height + 0.4, 0.19, 0, 6, snow, true);

  b.warmSources.push({ position: lanternCenter, radius: 4.8, color: [1.55, 0.8, 0.22] });
  b.glows.push({
    center: lanternCenter,
    anchor,
    radius: 1.25,
    color: [0.64, 0.32, 0.09],
    twinkle: 0,
  });
  return lanternCenter;
}

/**
 * Adds a swooping catenary strand of warm golden festoon fairy lights between two world points.
 *
 * @param b The plaza builder.
 * @param from Start world position.
 * @param to End world position.
 * @param sag Maximum downward parabolic sag at the midpoint, in meters.
 * @param bulbs Number of warm glowing bulbs along the strand.
 * @param seed Deterministic twinkle seed.
 */
function addFestoonStrand(
  b: PlazaBuilder,
  from: Vec3,
  to: Vec3,
  sag: number,
  bulbs: number,
  seed: number,
): void {
  const anchor: readonly [number, number] = [(from[0] + to[0]) * 0.5, (from[2] + to[2]) * 0.5];
  const wire = srgb(PLAZA_COLORS.iron);
  const pointAt = (t: number): Vec3 => [
    from[0] + (to[0] - from[0]) * t,
    from[1] + (to[1] - from[1]) * t - 4 * sag * t * (1 - t),
    from[2] + (to[2] - from[2]) * t,
  ];
  const segs = bulbs + 1;
  for (let i = 0; i < segs; i++) {
    const p0 = pointAt(i / segs);
    const p1 = pointAt((i + 1) / segs);
    const w = 0.012;
    b.addQuad(
      b.shell,
      [
        [p0[0], p0[1] - w, p0[2]],
        [p1[0], p1[1] - w, p1[2]],
        [p1[0], p1[1] + w, p1[2]],
        [p0[0], p0[1] + w, p0[2]],
      ],
      wire,
      anchor,
    );
  }
  for (let i = 1; i <= bulbs; i++) {
    const pos = pointAt(i / (bulbs + 1));
    const bulbPos: Vec3 = [pos[0], pos[1] - 0.045, pos[2]];
    b.addGem(b.lights, bulbPos, 0.048, PLAZA_COLORS.fairyBulb, anchor);
    b.glows.push({
      center: bulbPos,
      anchor,
      radius: 0.46,
      color: [0.54, 0.31, 0.085],
      twinkle: 1.6 + ((seed + i * 3) % 7) * 0.45,
    });
  }
}

/**
 * Adds a traditional Scandinavian glowing snow lantern (snolykta): a faceted pyramid of snowballs
 * sheltering a warm flickering amber candle that spills cozy golden light across the snow.
 *
 * @param b The plaza builder.
 * @param position World floor position `(x, y, z)`, in meters.
 * @param scale Size factor.
 * @param seed Twinkle phase seed.
 * @param cutaway True for outer plaza lanterns; false for stage-edge lanterns.
 */
function addSnowLantern(
  b: PlazaBuilder,
  position: Vec3,
  scale: number,
  seed: number,
  cutaway: boolean,
): void {
  const anchor: readonly [number, number] = [position[0], position[2]];
  const frame = frameAt(position, seed * 0.7, anchor);
  const snow = srgb(PLAZA_COLORS.snow);
  const targetShell = cutaway ? b.shell : b.stageTrim;
  const targetLights = cutaway ? b.lights : b.stageLights;
  const targetGlows = cutaway ? b.glows : b.stageGlows;

  // Lower ring of 6 snowballs around the candle hearth.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pos = toWorld(
      frame,
      Math.sin(a) * 0.16 * scale,
      0.085 * scale,
      Math.cos(a) * 0.16 * scale,
    );
    b.addGem(targetShell, pos, 0.095 * scale, snow, anchor, true);
  }
  // Upper ring of 4 snowballs and crowning cap snowball leaving warm glowing candle gaps.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pos = toWorld(
      frame,
      Math.sin(a) * 0.095 * scale,
      0.21 * scale,
      Math.cos(a) * 0.095 * scale,
    );
    b.addGem(targetShell, pos, 0.075 * scale, snow, anchor, true);
  }
  b.addGem(targetShell, toWorld(frame, 0, 0.31 * scale, 0), 0.07 * scale, snow, anchor, true);

  // Warm flickering amber candle glowing inside the snowball dome.
  const candle = toWorld(frame, 0, 0.14 * scale, 0);
  b.addGem(targetLights, candle, 0.082 * scale, PLAZA_COLORS.lantern, anchor);
  b.warmSources.push({ position: candle, radius: 1.6 * scale, color: [1.1, 0.54, 0.14] });
  targetGlows.push({
    center: candle,
    anchor: cutaway ? anchor : null,
    radius: 0.75 * scale,
    color: [0.46, 0.23, 0.06],
    twinkle: 2.6 + (seed % 5) * 0.6,
  });
}

/**
 * Adds organic sculpted snowdrifts banked softly around the outer stage skirt (with smooth
 * vertical shading that blends into the twilight-cobalt plaza floor) and lush 3D faceted pine
 * garland swags with warm fairy lights, golden baubles, and crimson corner bows around the
 * octagonal stage. Every vertex stays strictly outside the stage outline and below y = -0.04 m.
 *
 * @param b The plaza builder.
 * @param stageSide The stage side `S`, in meters.
 */
function addStageWinterTrim(b: PlazaBuilder, stageSide: number): void {
  const outline = stageOutline(stageSide, 0);
  const floorY = -STAGE_THICKNESS;
  const snowTop = srgb(PLAZA_COLORS.snow);
  const snowToe = srgb(PLAZA_COLORS.snowDriftToe);
  const spruce = srgb(PLAZA_COLORS.spruce);
  const spruceLight = srgb(PLAZA_COLORS.spruceLight);
  const bowRed = srgb(PLAZA_COLORS.festiveRed);
  const gold = srgb(PLAZA_COLORS.gold);
  const anchor: readonly [number, number] = [0, 0];

  // Continuous closed outer contour of organic snowdrifts wrapping smoothly around all 8 edges.
  const driftPts: { readonly inner: Vec3; readonly crest: Vec3; readonly outer: Vec3 }[] = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] ?? [0, 0];
    const c = outline[(i + 1) % outline.length] ?? [0, 0];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const edgeLen = Math.hypot(dx, dz) || 1;
    const nx = -dz / edgeLen;
    const nz = dx / edgeLen;
    const steps = Math.max(2, Math.round(edgeLen / 1.1));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const wave = 0.5 + 0.5 * Math.sin((i * 2.1 + t * 2.6) * Math.PI);
      const jitter = plankHash(i * 31 + s, 701);
      const h = 0.11 + 0.065 * wave + 0.025 * jitter;
      const w = 0.36 + 0.24 * wave + 0.1 * jitter;
      const px = a[0] + dx * t;
      const pz = a[1] + dz * t;
      driftPts.push({
        inner: [px + nx * 0.015, floorY + h, pz + nz * 0.015],
        crest: [px + nx * (w * 0.42), floorY + h * 0.68, pz + nz * (w * 0.42)],
        outer: [px + nx * w, floorY + 0.005, pz + nz * w],
      });
    }
  }
  for (let k = 0; k < driftPts.length; k++) {
    const p0 = driftPts[k];
    const p1 = driftPts[(k + 1) % driftPts.length];
    if (!p0 || !p1) {
      continue;
    }
    b.addGradientQuad(
      b.stageTrim,
      [p0.crest, p1.crest, p1.inner, p0.inner],
      snowTop,
      snowTop,
      anchor,
      true,
    );
    b.addGradientQuad(
      b.stageTrim,
      [p0.outer, p1.outer, p1.crest, p0.crest],
      snowToe,
      snowTop,
      anchor,
      true,
    );
  }

  // Lush 3D evergreen pine garland swags, warm golden fairy bulbs, and crimson bows at the corners.
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] ?? [0, 0];
    const c = outline[(i + 1) % outline.length] ?? [0, 0];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const edgeLen = Math.hypot(dx, dz) || 1;
    const nx = -dz / edgeLen;
    const nz = dx / edgeLen;

    const swags = Math.max(1, Math.round(edgeLen / 2.2));
    for (let g = 0; g < swags; g++) {
      const u0 = g / swags;
      const u1 = (g + 1) / swags;
      const steps = 6;
      for (let k = 0; k < steps; k++) {
        const f0 = k / steps;
        const f1 = (k + 1) / steps;
        const t0 = u0 + (u1 - u0) * f0;
        const t1 = u0 + (u1 - u0) * f1;
        const dip0 = -0.105 - 0.135 * 4 * f0 * (1 - f0);
        const dip1 = -0.105 - 0.135 * 4 * f1 * (1 - f1);
        const thick = 0.055;
        const baseOut = 0.03;
        const crestOut = 0.095;
        const x0 = a[0] + dx * t0;
        const z0 = a[1] + dz * t0;
        const x1 = a[0] + dx * t1;
        const z1 = a[1] + dz * t1;
        // 3D triangular-ridge garland profile (upper snowy/lit facet + lower evergreen facet).
        const top0: Vec3 = [x0 + nx * baseOut, dip0 + thick, z0 + nz * baseOut];
        const top1: Vec3 = [x1 + nx * baseOut, dip1 + thick, z1 + nz * baseOut];
        const mid0: Vec3 = [x0 + nx * crestOut, dip0, z0 + nz * crestOut];
        const mid1: Vec3 = [x1 + nx * crestOut, dip1, z1 + nz * crestOut];
        const bot0: Vec3 = [x0 + nx * baseOut, dip0 - thick, z0 + nz * baseOut];
        const bot1: Vec3 = [x1 + nx * baseOut, dip1 - thick, z1 + nz * baseOut];
        b.addQuad(b.stageTrim, [mid0, mid1, top1, top0], spruceLight, anchor);
        b.addQuad(b.stageTrim, [bot0, bot1, mid1, mid0], spruce, anchor);

        if (k % 2 === 1) {
          const bulb: Vec3 = [
            (mid0[0] + mid1[0]) * 0.5 + nx * 0.018,
            (dip0 + dip1) * 0.5,
            (mid0[2] + mid1[2]) * 0.5 + nz * 0.018,
          ];
          b.addGem(b.stageLights, bulb, 0.028, PLAZA_COLORS.fairyBulb, anchor);
          b.stageGlows.push({
            center: bulb,
            anchor: null,
            radius: 0.28,
            color: [0.38, 0.22, 0.06],
            twinkle: 2.2 + ((i * 7 + k) % 5) * 0.5,
          });
        }
      }
    }

    // Festive crimson bow with ribbon knot at each octagonal stage corner.
    const cornerPos: Vec3 = [a[0] + nx * 0.07, -0.105, a[1] + nz * 0.07];
    b.addGem(b.stageTrim, cornerPos, 0.082, bowRed, anchor);
    b.addGem(b.stageTrim, [cornerPos[0], cornerPos[1] - 0.072, cornerPos[2]], 0.05, bowRed, anchor);
    b.addGem(
      b.stageTrim,
      [cornerPos[0] + nx * 0.025, cornerPos[1] + 0.01, cornerPos[2] + nz * 0.025],
      0.032,
      gold,
      anchor,
    );

    // Traditional glowing Nordic snow lantern nestled outside the four chamfer corners of the stage.
    if (i % 2 === 0) {
      const mx = (a[0] + c[0]) * 0.5 + nx * 0.62;
      const mz = (a[1] + c[1]) * 0.5 + nz * 0.62;
      if (edgeLen < stageSide * 0.35) {
        addSnowLantern(b, [mx, floorY, mz], 0.92, i + 1, false);
      }
    }
  }
}

/**
 * Evaluates baked Nordic night lighting at one world point: deep midnight sapphire sky ambient,
 * directional silvery moonlight across low-poly facets, warm amber glow from the lit stage, and
 * rich local warm light bounce from nearby windows, lampposts, and Christmas tree lights.
 *
 * @param point World vertex position.
 * @param normal Unit face normal.
 * @param snow True for snow surfaces.
 * @param unit Plaza hall unit `h`.
 * @param sources Local warm light sources.
 * @param moon Unit vector toward the winter moon.
 * @returns Linear RGB lighting multiplier.
 */
function bakeNightLight(
  point: Vec3,
  normal: Vec3,
  snow: boolean,
  unit: number,
  sources: readonly WarmSource[],
  moon: Vec3,
): Rgb {
  const [x, y, z] = point;
  const [nx, ny, nz] = normal;

  // Deep velvety Nordic midnight sky hemisphere ambient.
  const skyShare = 0.5 + 0.5 * ny;
  let lr = 0.013 + (snow ? 0.028 : 0.016) * skyShare;
  let lg = 0.026 + (snow ? 0.054 : 0.03) * skyShare;
  let lb = 0.064 + (snow ? 0.118 : 0.068) * skyShare;

  // Crisp silvery-blue directional moonlight sculpting roof peaks and pine boughs.
  const moonDot = Math.max(0, nx * moon[0] + ny * moon[1] + nz * moon[2]);
  const moonStrength = snow ? 0.155 : 0.085;
  lr += moonStrength * 0.58 * moonDot;
  lg += moonStrength * 0.8 * moonDot;
  lb += moonStrength * 1.24 * moonDot;

  // Warm golden glow radiating from the orchestra stage center onto inward facades and snowbanks.
  const sx = -x;
  const sy = 0.22 * unit - y;
  const sz = -z;
  const stageDist = Math.hypot(sx, sy, sz) || 1;
  const stageFace = Math.max(0, (nx * sx + ny * sy + nz * sz) / stageDist);
  const stageReach = 0.62 * unit;
  const stageGlow = 0.72 / (1 + (stageDist / stageReach) ** 2);
  const stageWrap = 0.2 + 0.8 * stageFace;
  lr += 0.92 * stageGlow * stageWrap;
  lg += 0.48 * stageGlow * stageWrap;
  lb += 0.16 * stageGlow * stageWrap;

  // Rich local honey-amber bounce from every nearby window, lantern, and Christmas tree light.
  for (const src of sources) {
    const dx = src.position[0] - x;
    const dy = src.position[1] - y;
    const dz = src.position[2] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const maxR = src.radius * 2.3;
    if (d2 > maxR * maxR) {
      continue;
    }
    const dist = Math.sqrt(d2) || 1e-3;
    const facing = clamp01(((nx * dx + ny * dy + nz * dz) / dist) * 0.74 + 0.34);
    const atten = 1 / (1 + d2 / (src.radius * src.radius * 0.28));
    const softCut = 1 - smoothstep((dist - src.radius * 1.35) / src.radius);
    const factor = atten * facing * softCut * (snow ? 1.05 : 1.0);
    lr += src.color[0] * factor;
    lg += src.color[1] * factor;
    lb += src.color[2] * factor;
  }

  return [lr, lg, lb];
}

/**
 * Packs unlit triangles into a {@link PlazaMesh}, either baking night light onto each vertex or
 * keeping full HDR emissive light.
 *
 * @param triangles The triangles to pack.
 * @param lit True to bake night lighting; false for self-lit emissive meshes.
 * @param unit Plaza hall unit `h`.
 * @param sources Local warm bounce sources.
 * @param moon Unit vector toward the moon.
 * @returns The packed mesh arrays.
 */
function packTriangles(
  triangles: readonly RawTriangle[],
  lit: boolean,
  unit: number,
  sources: readonly WarmSource[],
  moon: Vec3,
): PlazaMesh {
  const count = triangles.length * 3;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const anchors = new Float32Array(count * 2);

  let vi = 0;
  for (const tri of triangles) {
    for (let c = 0; c < 3; c++) {
      const corner = tri.corners[c] ?? tri.corners[0];
      const [br, bg, bb] = tri.colors[c] ?? tri.colors[0];
      positions[vi * 3] = corner[0];
      positions[vi * 3 + 1] = corner[1];
      positions[vi * 3 + 2] = corner[2];
      if (lit) {
        const [lr, lg, lb] = bakeNightLight(corner, tri.normal, tri.snow, unit, sources, moon);
        colors[vi * 3] = br * lr;
        colors[vi * 3 + 1] = bg * lg;
        colors[vi * 3 + 2] = bb * lb;
      } else {
        colors[vi * 3] = br;
        colors[vi * 3 + 1] = bg;
        colors[vi * 3 + 2] = bb;
      }
      anchors[vi * 2] = tri.anchor[0];
      anchors[vi * 2 + 1] = tri.anchor[1];
      vi++;
    }
  }
  return { positions, colors, anchors };
}

/**
 * Builds the procedural geometry, baked lighting, glow halos, and lamppost floor pools of the
 * Nordic Christmas plaza around a stage of side `stageSide` (design 4.5).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The plaza geometry and light data.
 */
export function buildChristmasPlaza(stageSide: number): PlazaData {
  const unit = hallUnit(stageSide);
  const centerZ = PLAZA.centerZ * unit;
  const floorY = -STAGE_THICKNESS;
  const b = new PlazaBuilder();

  for (const [index, spec] of PLAZA_HOUSES.entries()) {
    addHouse(b, spec, index, unit, centerZ);
  }

  for (let i = 0; i < 8; i++) {
    addOuterRoof(b, 78 + i * 28, i, unit, centerZ);
  }

  // Grand decorated Nordic Christmas tree proudly framing the back-right corner, with its shining
  // golden star fitting cleanly inside the default view.
  const heroAngle = (141 * Math.PI) / 180;
  const heroR = 0.94 * unit;
  const heroScale = 0.88 + 0.12 * (unit / 10);
  addSpruceTree(
    b,
    [Math.sin(heroAngle) * heroR, floorY, centerZ + Math.cos(heroAngle) * heroR],
    3.82 * heroScale,
    1.32 * heroScale,
    true,
    true,
    1,
  );

  // Secondary snow-laden Nordic spruces nestled around the plaza corners and between houses.
  const spruces: readonly (readonly [
    angleDeg: number,
    radiusFactor: number,
    h: number,
    r: number,
    lit: boolean,
  ])[] = [
    [216, 0.94, 3.25, 0.98, true],
    [168, 0.97, 2.95, 0.86, true],
    [192, 0.97, 2.85, 0.84, false],
    [122, 1.02, 3.35, 1.0, false],
    [238, 1.02, 3.05, 0.92, false],
    [78, 0.98, 3.0, 0.88, true],
    [282, 0.98, 2.95, 0.88, true],
    [18, 0.96, 3.2, 0.96, true],
    [342, 0.96, 3.1, 0.94, false],
  ];
  for (const [i, [deg, rf, h, r, lit]] of spruces.entries()) {
    const rad = (deg * Math.PI) / 180;
    addSpruceTree(
      b,
      [Math.sin(rad) * rf * unit, floorY, centerZ + Math.cos(rad) * rf * unit],
      h * heroScale,
      r * heroScale,
      false,
      lit,
      i + 3,
    );
  }

  // 8 ornate wrought-iron Nordic lampposts spaced around the snowy promenade.
  const lampAngles = [34, 80, 124, 158, 202, 236, 280, 326] as const;
  const lampTops: Vec3[] = [];
  const lampPools: Vec3[] = [];
  const lampR = PLAZA.lampRadius * unit;
  const lampH = 2.65 * heroScale;
  for (const deg of lampAngles) {
    const rad = (deg * Math.PI) / 180;
    const lx = Math.sin(rad) * lampR;
    const lz = centerZ + Math.cos(rad) * lampR;
    lampTops.push(addLamppost(b, [lx, floorY, lz], lampH));
    lampPools.push([lx, lz, 2.85]);
  }

  // Swooping catenary festoon fairy-light canopies linking lampposts and Nordic house eaves.
  for (let i = 0; i < lampTops.length; i++) {
    const from = lampTops[i];
    const to = lampTops[(i + 1) % lampTops.length];
    if (from && to) {
      addFestoonStrand(b, from, to, 0.45, 7, i + 1);
    }
    const deg = lampAngles[i] ?? 0;
    const rad = (deg * Math.PI) / 180;
    const eaveR = (PLAZA.ringRadius - 0.02) * unit;
    const eavePoint: Vec3 = [
      Math.sin(rad) * eaveR,
      floorY + 2.45 * heroScale,
      centerZ + Math.cos(rad) * eaveR,
    ];
    if (from) {
      addFestoonStrand(b, from, eavePoint, 0.24, 4, i + 11);
    }
  }

  // Traditional glowing Scandinavian snow lanterns (snolyktor) tucked along the snowy promenade.
  const lanternAngles = [148, 174, 186, 210] as const;
  for (const [i, deg] of lanternAngles.entries()) {
    const rad = (deg * Math.PI) / 180;
    const lr = 0.84 * unit;
    addSnowLantern(
      b,
      [Math.sin(rad) * lr, floorY, centerZ + Math.cos(rad) * lr],
      1.05,
      i + 7,
      true,
    );
  }

  addStageWinterTrim(b, stageSide);

  const moonLen = Math.hypot(...MOON_DIRECTION) || 1;
  const moon: Vec3 = [
    MOON_DIRECTION[0] / moonLen,
    MOON_DIRECTION[1] / moonLen,
    MOON_DIRECTION[2] / moonLen,
  ];
  return {
    shell: packTriangles(b.shell, true, unit, b.warmSources, moon),
    lights: packTriangles(b.lights, false, unit, b.warmSources, moon),
    stageTrim: packTriangles(b.stageTrim, true, unit, b.warmSources, moon),
    stageLights: packTriangles(b.stageLights, false, unit, b.warmSources, moon),
    glows: b.glows,
    stageGlows: b.stageGlows,
    lampPools,
  };
}

const CUTAWAY_VERTEX = /* glsl */ `
attribute vec2 anchor;
uniform vec2 uCenter;
uniform vec2 uCameraDirection;
uniform float uCutaway;
varying vec3 vColor;
void main() {
  vColor = color;
  if (dot(normalize(anchor - uCenter), uCameraDirection) > uCutaway) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const PLAIN_VERTEX = /* glsl */ `
varying vec3 vColor;
void main() {
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const COLOR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

const PLAZA_GLOW_VERTEX = /* glsl */ `
attribute vec2 anchor;
attribute float glow;
attribute vec3 glowColor;
attribute float twinkle;
uniform vec2 uCenter;
uniform vec2 uCameraDirection;
uniform float uCutaway;
uniform float uUseCutaway;
uniform float uPixels;
uniform float uTime;
varying vec3 vGlowColor;
void main() {
  if (uUseCutaway > 0.5 && dot(normalize(anchor - uCenter), uCameraDirection) > uCutaway) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(2.0 * glow * projectionMatrix[1][1] * uPixels * 0.5 / max(-view.z, 0.2), 1.0, 256.0);
  float dist = length(view.xyz);
  view.xyz *= 1.0 - min(glow * 0.55, max(dist - 0.2, 0.0)) / max(dist, 0.2);
  gl_Position = projectionMatrix * view;
  float shimmer = twinkle > 0.0 ? 0.78 + 0.22 * sin(uTime * twinkle + position.x * 3.7 + position.z * 5.1) : 1.0;
  vGlowColor = glowColor * shimmer;
}
`;

const PLAZA_GLOW_FRAGMENT = /* glsl */ `
varying vec3 vGlowColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float light = exp(-5.4 * d * d) * (1.0 - smoothstep(0.78, 1.0, d));
  gl_FragColor = vec4(vGlowColor * light, 1.0);
  #include <colorspace_fragment>
}
`;

/** Builds a BufferGeometry from a packed {@link PlazaMesh}. */
function plazaGeometry(mesh: PlazaMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('color', new BufferAttribute(mesh.colors, 3));
  geometry.setAttribute('anchor', new BufferAttribute(mesh.anchors, 2));
  return geometry;
}

/** Creates a vertex-color shader material with optional cutaway around the plaza center. */
function plazaMaterial(centerZ: number, cutaway: boolean): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: cutaway ? CUTAWAY_VERTEX : PLAIN_VERTEX,
    fragmentShader: COLOR_FRAGMENT,
    vertexColors: true,
    uniforms: cutaway
      ? {
          uCenter: { value: new Vector2(0, centerZ) },
          uCameraDirection: { value: new Vector2(0, 1) },
          uCutaway: { value: 2 },
        }
      : {},
  });
  material.allowOverride = false;
  return material;
}

/** Creates an additive glow halo points object for the plaza lamps, windows, and fairy lights. */
function createPlazaGlows(
  glows: readonly PlazaGlow[],
  centerZ: number,
  cutaway: boolean,
  name: string,
): Points {
  const positions = new Float32Array(glows.length * 3);
  const anchors = new Float32Array(glows.length * 2);
  const sizes = new Float32Array(glows.length);
  const colors = new Float32Array(glows.length * 3);
  const twinkles = new Float32Array(glows.length);

  for (const [i, item] of glows.entries()) {
    positions.set(item.center, i * 3);
    anchors.set(item.anchor ?? [0, 1], i * 2);
    sizes[i] = item.radius;
    colors.set(item.color, i * 3);
    twinkles[i] = item.twinkle;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('anchor', new BufferAttribute(anchors, 2));
  geometry.setAttribute('glow', new BufferAttribute(sizes, 1));
  geometry.setAttribute('glowColor', new BufferAttribute(colors, 3));
  geometry.setAttribute('twinkle', new BufferAttribute(twinkles, 1));

  const material = new ShaderMaterial({
    vertexShader: PLAZA_GLOW_VERTEX,
    fragmentShader: PLAZA_GLOW_FRAGMENT,
    uniforms: {
      uCenter: { value: new Vector2(0, centerZ) },
      uCameraDirection: { value: new Vector2(0, 1) },
      uCutaway: { value: 2 },
      uUseCutaway: { value: cutaway ? 1 : 0 },
      uPixels: { value: 900 },
      uTime: { value: 0 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = name;
  return points;
}

/** The cutaway direction and cosine limit of the Christmas plaza for one camera. */
interface PlazaCutaway {
  /** The unit horizontal direction from the plaza center to the camera `(x, z)`. */
  readonly direction: readonly [number, number];
  /** The cosine limit above which parts drop out; 2 cuts nothing. */
  readonly limit: number;
}

/**
 * Calculates the cutaway direction and cosine limit for the Nordic Christmas plaza (design 4.5).
 * Inside the plaza ring, all 360° of buildings stay visible. Outside it, buildings directly
 * between the camera and the orchestra step aside cleanly as whole structures.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param camera The camera position.
 * @returns The horizontal direction from plaza center to camera, and the cosine cutaway limit.
 */
function plazaCutaway(stageSide: number, camera: Vec3): PlazaCutaway {
  const unit = hallUnit(stageSide);
  const dx = camera[0];
  const dz = camera[2] - PLAZA.centerZ * unit;
  const distance = Math.hypot(dx, dz);
  const radius = PLAZA.cutawayRadius * unit;
  const open = smoothstep((distance / radius - 0.84) / 0.16);
  const limit = 2 + (Math.cos(PLAZA.cutawayAngle) - 2) * open;
  return { direction: distance > 0 ? [dx / distance, dz / distance] : [0, 1], limit };
}

/**
 * Creates the Nordic Christmas night plaza around a stage (design 4.5): infinite starry night sky
 * with northern lights, snowy cobblestone floor with lamppost light pools, low-poly Nordic town
 * houses with glowing warm windows, clock tower, decorated Christmas tree, festoon fairy lights,
 * stage-edge pine garlands with sculpted snowbanks, and volumetric falling snow.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier, which sets the snowfall particle count.
 * @returns A group holding every part of the Christmas plaza.
 */
export function createChristmasPlaza(stageSide: number, tier: QualityTier): Group {
  const unit = hallUnit(stageSide);
  const centerZ = PLAZA.centerZ * unit;
  const data = buildChristmasPlaza(stageSide);

  const sky = createNightSky();
  const floor = createPlazaFloor(stageSide, centerZ, data.lampPools);
  const shell = new Mesh(plazaGeometry(data.shell), plazaMaterial(centerZ, true));
  shell.name = 'plaza-shell';
  const lights = new Mesh(plazaGeometry(data.lights), plazaMaterial(centerZ, true));
  lights.name = 'plaza-lights';
  const stageTrim = new Mesh(plazaGeometry(data.stageTrim), plazaMaterial(centerZ, false));
  stageTrim.name = 'stage-winter-trim';
  const stageLights = new Mesh(plazaGeometry(data.stageLights), plazaMaterial(centerZ, false));
  stageLights.name = 'stage-winter-lights';
  const glows = createPlazaGlows(data.glows, centerZ, true, 'plaza-glows');
  const stageGlows = createPlazaGlows(data.stageGlows, centerZ, false, 'stage-winter-glows');
  const snow = createSnow(stageSide, centerZ, tier);

  return new Group().add(
    sky,
    floor,
    shell,
    lights,
    stageTrim,
    stageLights,
    glows,
    stageGlows,
    snow,
  );
}

/**
 * Updates the Christmas plaza for a frame: building cutaway, additive glow pixel size, fairy-light
 * twinkle, aurora shimmer, and falling snow.
 *
 * @param plaza The group of {@link createChristmasPlaza}.
 * @param stageSide The stage side `S`, in meters.
 * @param camera The camera position.
 * @param pixels The drawing buffer height, in pixels.
 * @param timeSec The effect time, in seconds (0 with reduced motion).
 * @param poolCenter The current aim center of the stage spotlight pool `(x, z)`, in meters.
 */
export function setChristmasPlazaFrame(
  plaza: Group,
  stageSide: number,
  camera: Vector3,
  pixels: number,
  timeSec: number,
  poolCenter: readonly [number, number] = [0, 0],
): void {
  const { direction, limit } = plazaCutaway(stageSide, [camera.x, camera.y, camera.z]);
  for (const child of plaza.children) {
    if (
      !(child instanceof Mesh || child instanceof Points) ||
      !(child.material instanceof ShaderMaterial)
    ) {
      continue;
    }
    const uniforms = child.material.uniforms;
    const camDir = uniforms['uCameraDirection']?.value;
    if (camDir instanceof Vector2) {
      camDir.set(...direction);
    }
    const cutaway = uniforms['uCutaway'];
    if (cutaway) {
      cutaway.value = limit;
    }
    const height = uniforms['uPixels'];
    if (height) {
      height.value = pixels;
    }
    const time = uniforms['uTime'];
    if (time) {
      time.value = timeSec;
    }
    const pool = uniforms['uPoolCenter']?.value;
    if (pool instanceof Vector2) {
      pool.set(poolCenter[0], poolCenter[1]);
    }
  }
}

/**
 * Updates the Christmas plaza snowfall density for a new quality tier (design 2.6).
 *
 * @param plaza The group of {@link createChristmasPlaza}.
 * @param tier The quality tier.
 */
export function setChristmasPlazaTier(plaza: Group, tier: QualityTier): void {
  for (const child of plaza.children) {
    if (child instanceof Points && child.name === 'snowfall') {
      setSnowTier(child, tier);
    }
  }
}
