import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import type { DataTexture } from 'three';

import type { Vec3 } from '../models/tuples.ts';
import { srgb } from '../models/mesh.ts';
import type { Rgb } from '../models/mesh.ts';
import { rimLightPlace } from '../models/beam.ts';
import { STAGE_THICKNESS } from '../models/stage.ts';
import { RIM_LIGHT } from './lights.ts';
import { TriangleList, addQuad } from './hall-mesh.ts';
import { ORGAN, addOrgan } from './hall-organ.ts';
import { createShafts, planShafts } from './hall-shafts.ts';
import type { HallMesh } from './hall-mesh.ts';
import { HALL_KIND, SHELL_FRAGMENT, SHELL_VERTEX } from './hall-shader.ts';
import {
  SEE_FRAGMENT_HEAD,
  SEE_KEY,
  SEE_VERTEX_BODY,
  SEE_VERTEX_HEAD,
  SeeThrough,
  seeParts,
} from './see-through.ts';

/**
 * The concert hall around the stage (design 4.5, hall). The values are parts of the hall unit
 * `h`, the stage side with a minimum (see {@link hallUnit}). The hall is a ring of walls with
 * terraces of seats at its foot, two balcony tiers, and rows of small warm lamps, as in
 * `scene.png`. All its faces point into the hall, so a camera outside the ring sees through the
 * near side to the far side.
 */
export const HALL = {
  /** The smallest hall unit, in meters, so that a small stage still stands in a large hall. */
  minUnit: 9,
  /** The radius of the wall ring. */
  wallRadius: 1.45,
  /**
   * The center of the ring is this far in front of the stage center (+z), so that the back wall
   * stands closer behind the stage than the side walls.
   */
  centerZ: 0.25,
  /** The height of the walls above the floor. */
  wallHeight: 1.5,
  /** The number of flat faces of the ring. One face is one bay of the wall. */
  segments: 36,
  /**
   * The terraces at the foot of the wall: the number of rows, the radius of the first riser, the
   * rise of a row, the height of a seat back, and the place of the seat back on its tread, as a
   * part of the tread depth. The default view sees the wall behind the stage only up to about
   * 2.5 m above the floor, so the terraces fill the view behind the orchestra with rows of seats.
   */
  terrace: { rows: 6, inner: 0.97, rise: 0.045, seat: 0.085, setback: 0.3 },
  /** The balcony tiers: the height of the balcony floor, and its depth from the wall. */
  tiers: [
    { height: 0.42, depth: 0.12 },
    { height: 0.64, depth: 0.1 },
  ],
  /** The height of the bottom and of the top of the tall windows above the balconies. */
  window: { bottom: 0.76, top: 1.3 },
  /** The height of the rail at the front of a balcony. */
  railHeight: 0.05,
  /** The size of a lamp, in meters. */
  lampSize: 0.14,
  /**
   * The lamps on the wall above the last row of seats: their height above the top tread, in hall
   * units, their size, in meters, and the part of the back that has no lamp, as an angle seen from
   * the ring center. The wall behind the stage is 6 m from the back of the stage, so a lamp there
   * floated above the orchestra in the default view before the terraces gave it a place.
   */
  wallLamps: {
    height: 0.03,
    size: 0.12,
    backGap: (60 * Math.PI) / 180,
  },
  /**
   * The radius of the soft glow around a lamp, in meters: on a rail and on the wall. The glow is a
   * disc that faces the camera, as the soft lamps of `mockup.png` and the out of focus lamps of
   * `scene.png`. The bloom alone gave a lamp of 0.14 m a halo of 1 to 2 pixels in the wide views.
   */
  glow: { rail: 0.45, wall: 0.7 },
  /**
   * The size of a cell of the solid parts of a bay for the see-through test, in meters. A bay
   * becomes see-through only where a seat row, a tread, a balcony, or an organ pipe of the bay
   * hides a player ({@link SeeThrough}).
   */
  seeCell: 0.5,
  /**
   * The least and the largest opacity of a bay that hides a player. A ghost of the dark seats and
   * balconies showed as blocks over the reflections of the polished floor, so the bay fades out
   * fully.
   */
  seeOpacity: [0, 0],
} as const;

/** The colors of the hall, as sRGB (design 4.5, scene colors). */
export const HALL_COLORS = {
  /** The dark wood of the walls and the pilasters. */
  wood: '#4a3526',
  /** The gilded edge of a rail, the frames of the panels, and the pipes. */
  gold: '#b08a52',
  /** The cloth of the seats. */
  fabric: '#4c2224',
  underside: '#120d0a',
  /** The light of a lamp, in linear values above 1, so that the bloom takes it. */
  lamp: [9, 5.2, 2.4],
} as const;

/**
 * The light of the hall shell, in the fragment shader: the light everywhere, the light from the
 * stage at the stage, the distance at which it halves (in hall units), and the light at the top of
 * the walls as a part of the light at the floor.
 */
export const HALL_LIGHT = {
  ambient: 0.22,
  glow: 2.2,
  glowReach: 0.7,
  top: 0.35,
  /** The warm color of the light of the stage and of the lamps, and the cool color of the room above. */
  warm: [1, 0.66, 0.4],
  cool: [0.34, 0.44, 0.62],
  /** The color and the strength of the pool of light around a lamp. */
  pool: [1.5, 0.85, 0.4],
  /** The cool light that comes through the tall windows. */
  moon: [0.1, 0.17, 0.3],
} as const;

/** One lamp of the hall: its center and the radius of its glow, in meters. */
interface HallLamp {
  /** The center of the lamp. */
  readonly center: Vec3;
  /** The radius of the soft glow around the lamp. */
  readonly glow: number;
}

/** The hall: the shell, and the lamps. */
interface HallData {
  /** The walls, the terraces, and the balconies. */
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

/** The heights of the lamp rows, in meters: the two rails and the wall above the terraces. */
function lampRows(unit: number): [number, number, number] {
  const floorY = -STAGE_THICKNESS;
  const [low, high] = HALL.tiers;
  const rail = (tier: { readonly height: number } | undefined): number =>
    floorY + ((tier?.height ?? 0) + HALL.railHeight) * unit + HALL.lampSize;
  const top = floorY + HALL.terrace.rows * HALL.terrace.rise * unit + HALL.wallLamps.height * unit;
  return [top, rail(low), rail(high)];
}

/**
 * Builds the hall around a stage (design 4.5, hall): the wall ring, the terraces of seats at its
 * foot, two balcony tiers with a rail and a gilded edge, the lamps on the rails, and a row of lamps
 * on the wall above the terraces. The floor is a separate mesh.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The shell and the lamps.
 */
export function buildHall(stageSide: number): HallData {
  const unit = hallUnit(stageSide);
  const shell = new TriangleList();
  const floorY = -STAGE_THICKNESS;
  const centerZ = HALL.centerZ * unit;
  const segments = HALL.segments;
  const ring = (radius: number, i: number, y: number): Vec3 => {
    const angle = (i / segments) * Math.PI * 2;
    return [radius * Math.sin(angle), y, centerZ + radius * Math.cos(angle)];
  };
  const wallRadius = HALL.wallRadius * unit;
  const top = floorY + HALL.wallHeight * unit;
  const wood = srgb(HALL_COLORS.wood);
  const gold = srgb(HALL_COLORS.gold);
  const fabric = srgb(HALL_COLORS.fabric);
  const dark = srgb(HALL_COLORS.underside);
  const kind = HALL_KIND;
  for (let i = 0; i < segments; i++) {
    // The face points to the ring center: counterclockwise seen from inside.
    addQuad(
      shell,
      [
        ring(wallRadius, i + 1, floorY),
        ring(wallRadius, i, floorY),
        ring(wallRadius, i, top),
        ring(wallRadius, i + 1, top),
      ],
      wood,
      kind.wall,
    );
  }

  // The terraces: a riser, a tread, and a row of seat backs for each row.
  const terrace = HALL.terrace;
  const inner0 = terrace.inner * unit;
  const depth = (wallRadius - inner0) / terrace.rows;
  for (let k = 0; k < terrace.rows; k++) {
    const r0 = inner0 + k * depth;
    const r1 = r0 + depth;
    const y0 = floorY + k * terrace.rise * unit;
    const y1 = y0 + terrace.rise * unit;
    const rs = r0 + terrace.setback * depth;
    for (let i = 0; i < segments; i++) {
      addQuad(
        shell,
        [ring(r0, i + 1, y0), ring(r0, i, y0), ring(r0, i, y1), ring(r0, i + 1, y1)],
        wood,
        kind.riser,
      );
      addQuad(
        shell,
        [ring(r0, i, y1), ring(r1, i, y1), ring(r1, i + 1, y1), ring(r0, i + 1, y1)],
        fabric,
        kind.tread,
      );
      const seatTop = y1 + terrace.seat * unit;
      addQuad(
        shell,
        [ring(rs, i + 1, y1), ring(rs, i, y1), ring(rs, i, seatTop), ring(rs, i + 1, seatTop)],
        fabric,
        kind.seat,
      );
    }
  }

  const lamps = new TriangleList();
  const lampList: HallLamp[] = [];
  const lampColor: Rgb = [...HALL_COLORS.lamp];
  const rows = lampRows(unit);
  for (const tier of HALL.tiers) {
    const y = floorY + tier.height * unit;
    const railTop = y + HALL.railHeight * unit;
    const inner = wallRadius - tier.depth * unit;
    for (let i = 0; i < segments; i++) {
      // The balcony floor, seen from above.
      addQuad(
        shell,
        [
          ring(inner, i, railTop),
          ring(wallRadius, i, railTop),
          ring(wallRadius, i + 1, railTop),
          ring(inner, i + 1, railTop),
        ],
        wood,
        kind.balconyFloor,
      );
      // The underside, seen from below.
      addQuad(
        shell,
        [
          ring(inner, i, y),
          ring(inner, i + 1, y),
          ring(wallRadius, i + 1, y),
          ring(wallRadius, i, y),
        ],
        dark,
        kind.underside,
      );
      // The rail front, which points to the ring center, and the gilded edge on its top.
      const trimY = railTop - 0.2 * (railTop - y);
      addQuad(
        shell,
        [
          ring(inner, i + 1, y),
          ring(inner, i, y),
          ring(inner, i, trimY),
          ring(inner, i + 1, trimY),
        ],
        wood,
        kind.rail,
      );
      addQuad(
        shell,
        [
          ring(inner, i + 1, trimY),
          ring(inner, i, trimY),
          ring(inner, i, railTop),
          ring(inner, i + 1, railTop),
        ],
        gold,
        kind.trim,
      );
    }
    for (let j = 0; j < segments; j++) {
      const angle = ((j + 0.5) / segments) * Math.PI * 2;
      // The lamp stands a little in front of the rail, at its gilded edge.
      const radius = inner - HALL.lampSize;
      const center: Vec3 = [
        radius * Math.sin(angle),
        railTop + HALL.lampSize,
        centerZ + radius * Math.cos(angle),
      ];
      lampList.push({ center, glow: HALL.glow.rail });
      addLamp(lamps, center, HALL.lampSize / 2, lampColor);
    }
  }

  const organ = addOrgan(
    shell,
    unit,
    (radius, angle, y) => [radius * Math.sin(angle), y, centerZ + radius * Math.cos(angle)],
    wallRadius,
    floorY,
    { wood, gold },
  );
  for (const center of organ.centers) {
    lampList.push({ center, glow: HALL.glow.rail });
    addLamp(lamps, center, HALL.lampSize / 2, lampColor);
  }

  const low = HALL.wallLamps;
  const lowRadius = wallRadius - low.size;
  for (let j = 0; j < segments; j++) {
    const angle = ((j + 0.5) / segments) * Math.PI * 2;
    // The angle π points to the back of the hall, behind the stage.
    if (Math.abs(angle - Math.PI) < low.backGap) {
      continue;
    }
    const center: Vec3 = [
      lowRadius * Math.sin(angle),
      rows[0],
      centerZ + lowRadius * Math.cos(angle),
    ];
    lampList.push({ center, glow: HALL.glow.wall });
    addLamp(lamps, center, low.size / 2, lampColor);
  }
  return { shell: shell.build(), lamps: lamps.build(), lampList, rows };
}

/**
 * Adds a lamp: an octahedron, so that it shows from each side.
 *
 * @param list The triangles of the lamps.
 * @param center The center.
 * @param radius The radius.
 * @param color The linear color.
 */
function addLamp(list: TriangleList, center: Vec3, radius: number, color: Rgb): void {
  const [x, y, z] = center;
  const top: Vec3 = [x, y + radius, z];
  const bottom: Vec3 = [x, y - radius, z];
  const ring: Vec3[] = [
    [x + radius, y, z],
    [x, y, z + radius],
    [x - radius, y, z],
    [x, y, z - radius],
  ];
  for (let i = 0; i < 4; i++) {
    const a = ring[i] ?? top;
    const b = ring[(i + 1) % 4] ?? top;
    list.add([a, top, b], color, [x, z], 0, [0, 0, 0]);
    list.add([a, b, bottom], color, [x, z], 0, [0, 0, 0]);
  }
}

/**
 * The floor of the hall (design 4.5, hall): dark wood with the baked spill of the stage light. It
 * takes no light, because the lights cost 0.7 ms on the large floor at 2880 × 1800 on the
 * development Mac. The spill fades with the distance from the stage edge.
 */
export const HALL_FLOOR = {
  /** The floor far from the stage, in sRGB. In `mockup.png`, the dark floor has a value of 17. */
  far: '#100b08',
  /** The floor at the stage edge, in sRGB. In `mockup.png`, the floor below the lip has 36. */
  edge: '#3a2416',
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

const FLOOR_VERTEX = /* glsl */ `
varying vec2 vFloor;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFloor = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FLOOR_FRAGMENT = /* glsl */ `
uniform vec3 uFar;
uniform vec3 uEdge;
uniform float uHalfSide;
uniform float uReach;
uniform vec3 uGlossLight;
uniform vec3 uGlossColor;
uniform float uShine;
uniform float uFloorY;
uniform vec3 uWall;
uniform vec3 uRows;
uniform float uUnit;
uniform float uBays;
uniform vec3 uWarm;
varying vec2 vFloor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 outside = max(abs(vFloor) - uHalfSide, 0.0);
  float d = length(outside) / uReach;
  // The boards of the floor run from the back to the front, with a small change of value.
  vec2 board = vec2(vFloor.x / 0.8, vFloor.y / 3.2);
  float grain = 0.9 + 0.2 * hash21(floor(board + vec2(0.0, 7.0 * floor(board.x))));
  float seam = 1.0 - 0.35 * smoothstep(0.03, 0.0, abs(fract(board.x) - 0.5) - 0.47);
  vec3 color = mix(uFar, uEdge, 1.0 / (1.0 + d * d)) * grain * seam;
  // The polished floor reflects the lamps and the gilded rails of the hall wall as soft streaks.
  vec3 pos = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 view = normalize(cameraPosition - pos);
  vec3 ray = vec3(-view.x, view.y, -view.z);
  vec2 origin = pos.xz - uWall.xy;
  float a = dot(ray.xz, ray.xz);
  float b = dot(origin, ray.xz);
  float k = dot(origin, origin) - uWall.z * uWall.z;
  float root = b * b - a * k;
  if (a > 1e-6 && root > 0.0) {
    float t = (-b + sqrt(root)) / a;
    vec2 hit = origin + ray.xz * t;
    float height = ray.y * t;
    float cell = fract(atan(hit.x, hit.y) / 6.2831853 * uBays) - 0.5;
    float dx = cell * 6.2831853 * uWall.z / uBays;
    float sigma = 0.035 * uUnit;
    float light = 0.0;
    for (int i = 0; i < 3; i++) {
      float dy = height + uFloorY - uRows[i];
      light += exp(-(dx * dx * 0.7 + dy * dy * 0.09) / (sigma * sigma));
    }
    float fresnel = 0.04 + 0.96 * pow(1.0 - max(view.y, 0.0), 5.0);
    float onFloor = step(0.0, max(outside.x, outside.y) - 1e-3);
    color += uWarm * light * fresnel * 0.14 * onFloor;
  }
  // The gloss: the reflection of the rim light on the polished floor, outside the stage.
  vec3 p = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 h = normalize(normalize(uGlossLight - p) + normalize(cameraPosition - p));
  float onFloor = step(0.0, max(outside.x, outside.y) - 1e-3);
  color += uGlossColor * pow(max(h.y, 0.0), uShine) * onFloor;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// A lamp hangs on the inner face of its rail, so a camera outside the ring on the side of the lamp
// does not see it, as the culled face of the rail. The view fades in over two meters. A see-through
// lamp also takes the opacity of its bay. The multisample target turns the alpha into a cover of
// the samples, so a lamp needs no discard, which cost the hidden surface removal of the tile GPUs
// of Apple.
const LAMP_VIEW = /* glsl */ `
attribute vec2 anchor;
uniform vec2 uCenter;
float lampView() {
  vec2 radial = anchor - uCenter;
  float radius = length(radial);
  return 1.0 - smoothstep(-1.0, 1.0, dot(cameraPosition.xz - uCenter, radial / radius) - radius);
}
`;

const LAMP_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
${LAMP_VIEW}
varying vec3 vColor;
void main() {
  vColor = color;
  ${SEE_VERTEX_BODY}
  vSee *= lampView();
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}
`;

const LAMP_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor * vSee * vSee, vSee);
  #include <colorspace_fragment>
}
`;

// The glow of a lamp: a disc that faces the camera, with the opacity of its bay as its light. Its
// size is in meters, so a near lamp is a large soft disc.
const GLOW_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
${LAMP_VIEW}
attribute float glow;
uniform float uPixels;
void main() {
  ${SEE_VERTEX_BODY}
  vSee *= lampView();
  vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(2.0 * glow * projectionMatrix[1][1] * uPixels * 0.5 / -view.z, 1.0, 256.0);
  // The disc moves toward the camera by its radius along the view ray, so the wall behind the lamp
  // does not cut it, and the disc keeps its place in the image.
  float distance = length(view.xyz);
  view.xyz *= 1.0 - min(glow, distance - 0.2) / distance;
  gl_Position = projectionMatrix * view;
}
`;

const GLOW_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float light = exp(-6.0 * d * d) * (1.0 - smoothstep(0.8, 1.0, d));
  gl_FragColor = vec4(uColor * light * vSee, 1.0);
  #include <colorspace_fragment>
}
`;

/** The light of the middle of a lamp glow, in linear values. */
export const GLOW_LIGHT: Rgb = [0.45, 0.2, 0.075];

/**
 * Creates the glows of the lamps: points that face the camera, with additive light. They write
 * no depth, so the depth passes of the beam and of the depth of field hide them as light effects.
 *
 * @param lamps The lamps.
 * @param unit The hall unit.
 * @param uSee The uniform of the opacities of the bays.
 * @param bayOf Gives the bay of a point on the floor: its x and its z.
 * @returns The points.
 */
function createGlows(
  lamps: readonly HallLamp[],
  unit: number,
  uSee: { value: DataTexture },
  bayOf: (x: number, z: number) => number,
): Points {
  const positions = new Float32Array(lamps.length * 3);
  const bays = new Float32Array(lamps.length);
  const anchors = new Float32Array(lamps.length * 2);
  const glows = new Float32Array(lamps.length);
  for (const [i, lamp] of lamps.entries()) {
    positions.set(lamp.center, i * 3);
    anchors.set([lamp.center[0], lamp.center[2]], i * 2);
    bays[i] = bayOf(lamp.center[0], lamp.center[2]);
    glows[i] = lamp.glow;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('see', new BufferAttribute(bays, 1));
  geometry.setAttribute('anchor', new BufferAttribute(anchors, 2));
  geometry.setAttribute('glow', new BufferAttribute(glows, 1));
  const material = new ShaderMaterial({
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    uniforms: {
      uSee,
      uCenter: { value: new Vector2(0, HALL.centerZ * unit) },
      uPixels: { value: 900 },
      uColor: { value: new Vector3(...GLOW_LIGHT) },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = 'lamp-glows';
  return points;
}

/**
 * Gives the bay of the hall that holds a point on the floor.
 *
 * @param unit The hall unit.
 * @param x The x of the point.
 * @param z The z of the point.
 * @returns The index of the bay, from 0 to {@link HALL}.segments - 1. The bays count from +z toward
 *   +x, as `ring()` of {@link buildHall}.
 */
export function hallBay(unit: number, x: number, z: number): number {
  const turn = Math.atan2(x, z - HALL.centerZ * unit) / (Math.PI * 2);
  const bay = Math.floor((turn < 0 ? turn + 1 : turn) * HALL.segments);
  return Math.min(HALL.segments - 1, Math.max(0, bay));
}

/**
 * Creates the material of the lamps: the baked colors, with the opacity of the bay.
 *
 * @param unit The hall unit.
 * @param uSee The uniform of the opacities of the bays.
 * @returns The material. It takes no light.
 */
function lampMaterial(unit: number, uSee: { value: DataTexture }): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: LAMP_VERTEX,
    fragmentShader: LAMP_FRAGMENT,
    vertexColors: true,
    uniforms: { uSee, uCenter: { value: new Vector2(0, HALL.centerZ * unit) } },
  });
  // The depth pass of the post effects keeps this material, so that it also shows the opacity of
  // the bay. The override material of the pass has no such opacity. The color that this material
  // writes into the depth target is not read.
  material.allowOverride = false;
  // The multisample target turns the opacity into the cover of the samples.
  material.alphaToCoverage = true;
  return material;
}

/**
 * Creates the material of the shell: the panels, the seats, and the light of each pixel
 * ({@link SHELL_FRAGMENT}), with the opacity of the bay.
 *
 * @param unit The hall unit.
 * @param rows The heights of the three rows of lamps.
 * @param uSee The uniform of the opacities of the bays.
 * @returns The material. It takes no light of the scene.
 */
function shellMaterial(
  unit: number,
  rows: readonly [number, number, number],
  uSee: { value: DataTexture },
): ShaderMaterial {
  const light = HALL_LIGHT;
  const floorY = -STAGE_THICKNESS;
  const rail = (tier: number): number => floorY + (HALL.tiers[tier]?.height ?? 0) * unit;
  const railTop = (tier: number): number => rail(tier) + HALL.railHeight * unit;
  const terraceTop = floorY + HALL.terrace.rows * HALL.terrace.rise * unit;
  const [upperRail, upperFloor] = [railTop(0), rail(1)];
  const material = new ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: SHELL_FRAGMENT,
    vertexColors: true,
    uniforms: {
      uSee,
      uCenter: { value: new Vector2(0, HALL.centerZ * unit) },
      uWallRadius: { value: HALL.wallRadius * unit * Math.cos(Math.PI / HALL.segments) },
      uRing: { value: new Vector2(0, HALL.centerZ * unit) },
      uUnit: { value: unit },
      uFloorY: { value: floorY },
      uBays: { value: HALL.segments },
      uWallHeight: { value: HALL.wallHeight },
      uGlow: { value: new Vector3(light.glow, light.glowReach, light.ambient) },
      uTop: { value: light.top },
      uRows: { value: new Vector3(...rows) },
      uOrgan: {
        value: new Vector2(-STAGE_THICKNESS + ORGAN.base * unit, (ORGAN.halfSpan * Math.PI) / 180),
      },
      uWindow: {
        value: new Vector2(HALL.window.bottom * unit, HALL.window.top * unit),
      },
      uMoon: { value: new Vector3(...HALL_LIGHT.moon) },
      uSpans: {
        value: [
          new Vector2(terraceTop - floorY, rail(0) - floorY),
          new Vector2(upperRail - floorY, upperFloor - floorY),
          new Vector2(railTop(1) - floorY, HALL.wallHeight * unit),
        ],
      },
      uWarm: { value: new Vector3(...light.warm) },
      uCool: { value: new Vector3(...light.cool) },
      uGold: { value: new Vector3(...srgb(HALL_COLORS.gold)) },
      uWood: { value: new Vector3(...srgb(HALL_COLORS.wood)) },
      uFabric: { value: new Vector3(...srgb(HALL_COLORS.fabric)) },
      uPoolColor: { value: new Vector3(...light.pool) },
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
 * Gives the round wall of the hall for the room haze: the x and z of the ring center, the radius
 * of the wall, and the height of its top, in meters.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The wall.
 */
export function hallShell(stageSide: number): [number, number, number, number] {
  const unit = hallUnit(stageSide);
  return [0, HALL.centerZ * unit, HALL.wallRadius * unit, HALL.wallHeight * unit - STAGE_THICKNESS];
}

/**
 * Creates the hall around a stage (design 4.5, hall): the floor, the shell with its baked light,
 * the lamps, and their glows. They take no light and cast no shadow, so they cost one draw call each and no
 * light math.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns A group with the floor, the shell, and the lamps.
 */
export function createHall(stageSide: number): Group {
  const data = buildHall(stageSide);
  const unit = hallUnit(stageSide);
  const bayOf = (x: number, z: number): number => hallBay(unit, x, z);
  const baysOf = (mesh: HallMesh): Float32Array =>
    Float32Array.from({ length: mesh.anchors.length / 2 }, (_, k) =>
      bayOf(mesh.anchors[k * 2] ?? 0, mesh.anchors[k * 2 + 1] ?? 0),
    );
  // A bay hides a player where its terraces, balconies, or organ stand. The wall faces into the
  // hall, so a camera outside never sees it, and it takes no part.
  const shellBays = baysOf(data.shell);
  const see = new SeeThrough(
    seeParts(
      data.shell.positions,
      shellBays,
      HALL.segments,
      HALL.seeCell,
      (corner) => data.shell.kinds[corner] !== HALL_KIND.wall,
    ),
    HALL.seeOpacity,
  );
  const shell = new Mesh(
    hallGeometry(data.shell, shellBays),
    shellMaterial(unit, data.rows, see.uniform),
  );
  const lamps = new Mesh(
    hallGeometry(data.lamps, baysOf(data.lamps)),
    lampMaterial(unit, see.uniform),
  );
  const floor = new Mesh(
    new CircleGeometry(HALL.wallRadius * unit, HALL.segments),
    new ShaderMaterial({
      vertexShader: FLOOR_VERTEX,
      fragmentShader: FLOOR_FRAGMENT,
      uniforms: {
        uFar: { value: new Color(HALL_FLOOR.far) },
        uEdge: { value: new Color(HALL_FLOOR.edge) },
        uHalfSide: { value: stageSide / 2 },
        uReach: { value: HALL_FLOOR.reach * stageSide },
        uGlossLight: { value: new Vector3(...rimLightPlace(stageSide)) },
        uGlossColor: {
          value: new Color(RIM_LIGHT.color).multiplyScalar(HALL_FLOOR.gloss),
        },
        uShine: { value: HALL_FLOOR.shine },
        uFloorY: { value: -STAGE_THICKNESS },
        uWall: { value: new Vector3(0, HALL.centerZ * unit, HALL.wallRadius * unit) },
        uRows: { value: new Vector3(...data.rows) },
        uUnit: { value: unit },
        uBays: { value: HALL.segments },
        uWarm: { value: new Vector3(...HALL_LIGHT.pool) },
      },
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -STAGE_THICKNESS, HALL.centerZ * unit);
  const centerZ = HALL.centerZ * unit;
  const shafts = planShafts(
    unit,
    (radius, angle, y) => [radius * Math.sin(angle), y, centerZ + radius * Math.cos(angle)],
    HALL.wallRadius * unit,
    -STAGE_THICKNESS + ((HALL.window.bottom + HALL.window.top) / 2) * unit,
    HALL.segments,
    (ORGAN.halfSpan * Math.PI) / 180 + 0.2,
  );
  const hall = new Group().add(
    floor,
    shell,
    lamps,
    createGlows(data.lampList, unit, see.uniform, bayOf),
    createShafts(shafts, unit, see.uniform, bayOf),
  );
  hall.userData[SEE_KEY] = see;
  return hall;
}
