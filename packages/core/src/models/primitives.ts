import type { Vec3 } from './tuples.ts';

// Simple solids as flat corner lists: 9 numbers per triangle, counterclockwise from outside (design
// 4.5).

export type ProfilePoint = readonly [radius: number, y: number];

export type OutlinePoint = readonly [x: number, z: number];

/** Corners go counterclockwise when seen from the front. */
export function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3): number[] {
  return [...a, ...b, ...c, ...a, ...c, ...d];
}

function pushQuad(out: number[], a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  out.push(...quad(a, b, c, d));
}

export function box(width: number, height: number, depth: number): number[] {
  const x = width / 2;
  const y = height / 2;
  const z = depth / 2;
  const out: number[] = [];
  // Face order (+x, -x, +y, -y, +z, -z) is relied on by callers that slice out faces.
  pushQuad(out, [x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]);
  pushQuad(out, [-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]);
  pushQuad(out, [-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]);
  pushQuad(out, [-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]);
  pushQuad(out, [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]);
  pushQuad(out, [x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]);
  return out;
}

/**
 * A box with a bevel of `bevel` meters on each edge. The face-weighted normals of
 * {@link shadeMesh} shade the bevel as a round edge, and they keep the six sides flat.
 */
export function bevelBox(width: number, height: number, depth: number, bevel: number): number[] {
  const half: Vec3 = [width / 2, height / 2, depth / 2];
  const r = Math.min(bevel, half[0] * 0.98, half[1] * 0.98, half[2] * 0.98);
  /** The point at a corner of the box on the side of `axis`. */
  const at = (signs: Vec3, axis: number): Vec3 => {
    const on = (k: 0 | 1 | 2): number => signs[k] * (half[k] - (k === axis ? 0 : r));
    return [on(0), on(1), on(2)];
  };
  const out: number[] = [];
  const signed = (axis: number, s: number, u: number, v: number): Vec3 => {
    const signs: [number, number, number] = [0, 0, 0];
    signs[axis] = s;
    signs[(axis + 1) % 3] = u;
    signs[(axis + 2) % 3] = v;
    return signs;
  };
  for (const axis of [0, 1, 2]) {
    const next = (axis + 1) % 3;
    for (const s of [1, -1]) {
      const side = ([u, v]: readonly [number, number]): Vec3 => at(signed(axis, s, u, v), axis);
      const loop = [[-1, -1] as const, [1, -1] as const, [1, 1] as const, [-1, 1] as const];
      const [a, b, c, d] = (s > 0 ? loop : loop.toReversed()).map(side);
      if (a && b && c && d) {
        pushQuad(out, a, b, c, d);
      }
      // The edge between this side and the side of the next axis.
      for (const u of [1, -1]) {
        const low = signed(axis, s, u, -1);
        const high = signed(axis, s, u, 1);
        const strip: [Vec3, Vec3, Vec3, Vec3] = [
          at(low, axis),
          at(low, next),
          at(high, next),
          at(high, axis),
        ];
        const [e, f, g, h] = s * u > 0 ? strip : [strip[3], strip[2], strip[1], strip[0]];
        pushQuad(out, e, f, g, h);
      }
    }
  }
  for (const x of [1, -1]) {
    for (const y of [1, -1]) {
      for (const z of [1, -1]) {
        const tip = [0, 1, 2].map((axis) => at([x, y, z], axis));
        out.push(...(x * y * z > 0 ? tip : tip.toReversed()).flat());
      }
    }
  }
  return out;
}

/** Points on a rectangle with round corners in the (x, z) plane, counterclockwise from +y. */
export function roundedRect(
  width: number,
  depth: number,
  radius: number,
  steps: number,
): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  const x = width / 2 - radius;
  const z = depth / 2 - radius;
  for (const [cx, cz, start] of [
    [x, z, 0],
    [x, -z, 1],
    [-x, -z, 2],
    [-x, z, 3],
  ] as const) {
    for (let i = 0; i <= steps; i++) {
      const angle = ((start + i / steps) * Math.PI) / 2;
      out.push([cx + radius * Math.sin(angle), cz + radius * Math.cos(angle)]);
    }
  }
  return out;
}

/**
 * Revolves `profile` (from bottom to top) around the y axis, capping any end ring with radius > 0.
 */
export function lathe(profile: readonly ProfilePoint[], segments: number): number[] {
  // A half-segment turn puts a face at the front (-z) and at the sides.
  const ring = (r: number, y: number, i: number): number[] => {
    const angle = ((i + 0.5) / segments) * 2 * Math.PI;
    return [r * Math.sin(angle), y, r * Math.cos(angle)];
  };
  const out: number[] = [];
  for (let j = 0; j + 1 < profile.length; j++) {
    const [r0, y0] = profile[j] ?? [0, 0];
    const [r1, y1] = profile[j + 1] ?? [0, 0];
    for (let i = 0; i < segments; i++) {
      const a = ring(r0, y0, i);
      const b = ring(r0, y0, i + 1);
      const c = ring(r1, y1, i + 1);
      const d = ring(r1, y1, i);
      if (r0 > 0) {
        out.push(...a, ...b, ...c);
      }
      if (r1 > 0) {
        out.push(...a, ...c, ...d);
      }
    }
  }
  const [bottomR, bottomY] = profile[0] ?? [0, 0];
  const [topR, topY] = profile.at(-1) ?? [0, 0];
  for (let i = 0; i < segments; i++) {
    if (bottomR > 0) {
      out.push(0, bottomY, 0, ...ring(bottomR, bottomY, i + 1), ...ring(bottomR, bottomY, i));
    }
    if (topR > 0) {
      out.push(0, topY, 0, ...ring(topR, topY, i), ...ring(topR, topY, i + 1));
    }
  }
  return out;
}

/** Like {@link lathe} with no end caps, so bands that share end rings form one closed solid. */
export function latheBand(profile: readonly ProfilePoint[], segments: number): number[] {
  const corners = lathe(profile, segments);
  const caps = [profile[0], profile.at(-1)].filter((p) => (p?.[0] ?? 0) > 0).length;
  return corners.slice(0, corners.length - caps * segments * 9);
}

/** Closed cylinder or cone along y from 0 to `height`. */
export function cylinder(
  bottomRadius: number,
  topRadius: number,
  height: number,
  segments: number,
): number[] {
  return lathe(
    [
      [bottomRadius, 0],
      [topRadius, height],
    ],
    segments,
  );
}

/** Centered sphere on the y axis. `rings` must be at least 2. */
export function ball(radius: number, segments: number, rings: number): number[] {
  const profile: ProfilePoint[] = [];
  for (let k = 0; k <= rings; k++) {
    const angle = (k / rings) * Math.PI;
    profile.push([
      k === 0 || k === rings ? 0 : radius * Math.sin(angle),
      -radius * Math.cos(angle),
    ]);
  }
  return lathe(profile, segments);
}

const PHI = (1 + Math.sqrt(5)) / 2;

const ICOSAHEDRON_CORNERS: readonly (readonly [number, number, number])[] = [
  [-1, PHI, 0],
  [1, PHI, 0],
  [-1, -PHI, 0],
  [1, -PHI, 0],
  [0, -1, PHI],
  [0, 1, PHI],
  [0, -1, -PHI],
  [0, 1, -PHI],
  [PHI, 0, -1],
  [PHI, 0, 1],
  [-PHI, 0, -1],
  [-PHI, 0, 1],
];

const ICOSAHEDRON_FACES: readonly (readonly [number, number, number])[] = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];

type Corner = readonly [number, number, number];

function onSphere(p: Corner, radius: number): Corner {
  const n = radius / Math.hypot(p[0], p[1], p[2]);
  return [p[0] * n, p[1] * n, p[2] * n];
}

export function icosphere(radius: number): number[] {
  return ICOSAHEDRON_FACES.flatMap((face) =>
    face.flatMap((i) => onSphere(ICOSAHEDRON_CORNERS[i] ?? [0, 0, 0], radius)),
  );
}

/** `outline` must be counterclockwise when seen from +y and star-shaped around the origin. */
export function prism(outline: readonly OutlinePoint[], bottom: number, top: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i] ?? [0, 0];
    const [x1, z1] = outline[(i + 1) % outline.length] ?? [0, 0];
    pushQuad(out, [x0, bottom, z0], [x1, bottom, z1], [x1, top, z1], [x0, top, z0]);
    out.push(0, top, 0, x0, top, z0, x1, top, z1);
    out.push(0, bottom, 0, x1, bottom, z1, x0, bottom, z0);
  }
  return out;
}

export type PlateLevel = readonly [scale: number, y: number];

/**
 * Extrudes `outline` (counterclockwise from +y, star-shaped around the origin) through `levels`
 * from bottom to top (at least 2).
 */
export function plate(outline: readonly OutlinePoint[], levels: readonly PlateLevel[]): number[] {
  const out: number[] = [];
  const at = ([scale, y]: PlateLevel, i: number): Vec3 => {
    const [x, z] = outline[i % outline.length] ?? [0, 0];
    return [x * scale, y, z * scale];
  };
  for (let j = 0; j + 1 < levels.length; j++) {
    const lower = levels[j];
    const upper = levels[j + 1];
    if (!lower || !upper) {
      continue;
    }
    for (let i = 0; i < outline.length; i++) {
      pushQuad(out, at(lower, i), at(lower, i + 1), at(upper, i + 1), at(upper, i));
    }
  }
  const bottom = levels[0];
  const top = levels.at(-1);
  for (let i = 0; i < outline.length; i++) {
    if (bottom) {
      out.push(0, bottom[1], 0, ...at(bottom, i + 1), ...at(bottom, i));
    }
    if (top) {
      out.push(0, top[1], 0, ...at(top, i), ...at(top, i + 1));
    }
  }
  return out;
}

/**
 * Lofts through `rings` of equal corner count, counterclockwise seen from the last ring. If
 * `caps` is true, the end rings must be star-shaped around the mean of their corners.
 */
export function sweep(rings: readonly (readonly Vec3[])[], caps = true): number[] {
  const out: number[] = [];
  for (let j = 0; j + 1 < rings.length; j++) {
    const lower = rings[j] ?? [];
    const upper = rings[j + 1] ?? [];
    for (let i = 0; i < lower.length; i++) {
      const k = (i + 1) % lower.length;
      pushQuad(
        out,
        lower[i] ?? [0, 0, 0],
        lower[k] ?? [0, 0, 0],
        upper[k] ?? [0, 0, 0],
        upper[i] ?? [0, 0, 0],
      );
    }
  }
  if (!caps) {
    return out;
  }
  const center = (ring: readonly Vec3[]): Vec3 => {
    const sum = ring.reduce<Vec3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
    return [sum[0] / ring.length, sum[1] / ring.length, sum[2] / ring.length];
  };
  const first = rings[0] ?? [];
  const last = rings.at(-1) ?? [];
  const firstCenter = center(first);
  const lastCenter = center(last);
  for (let i = 0; i < first.length; i++) {
    const k = (i + 1) % first.length;
    out.push(...firstCenter, ...(first[k] ?? [0, 0, 0]), ...(first[i] ?? [0, 0, 0]));
  }
  for (let i = 0; i < last.length; i++) {
    const k = (i + 1) % last.length;
    out.push(...lastCenter, ...(last[i] ?? [0, 0, 0]), ...(last[k] ?? [0, 0, 0]));
  }
  return out;
}

/** Gives a point of a centripetal Catmull-Rom curve between `b` and `c`, with `t` from 0 to 1. */
export function catmullRom(
  a: OutlinePoint,
  b: OutlinePoint,
  c: OutlinePoint,
  d: OutlinePoint,
  t: number,
): OutlinePoint {
  const knot = (p: OutlinePoint, q: OutlinePoint): number =>
    Math.max(1e-9, Math.hypot(q[0] - p[0], q[1] - p[1]) ** 0.5);
  const t1 = knot(a, b);
  const t2 = t1 + knot(b, c);
  const t3 = t2 + knot(c, d);
  const u = t1 + t * (t2 - t1);
  const mix = (p: OutlinePoint, q: OutlinePoint, from: number, to: number): OutlinePoint => {
    const w = (u - from) / (to - from);
    return [p[0] + w * (q[0] - p[0]), p[1] + w * (q[1] - p[1])];
  };
  const a1 = mix(a, b, 0, t1);
  const a2 = mix(b, c, t1, t2);
  const a3 = mix(c, d, t2, t3);
  const b1 = mix(a1, a2, 0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

/**
 * Adds `parts - 1` points on a centripetal Catmull-Rom curve between each two points of a profile,
 * so that a flare reads as one curve. Each point of `profile` stays in its place.
 */
export function flowing(profile: readonly ProfilePoint[], parts: number): ProfilePoint[] {
  const point = (i: number): ProfilePoint => {
    const inside = profile[i];
    if (inside) {
      return inside;
    }
    // The curve goes on straight past each end.
    const [end, next] = i < 0 ? [profile[0], profile[1]] : [profile.at(-1), profile.at(-2)];
    const [r, y] = end ?? [0, 0];
    const [nr, ny] = next ?? [0, 0];
    return [2 * r - nr, 2 * y - ny];
  };
  return profile.flatMap((start, i) => {
    if (i + 1 >= profile.length) {
      return [start];
    }
    return Array.from({ length: parts }, (_, s): ProfilePoint =>
      s === 0 ? start : catmullRom(point(i - 1), start, point(i + 1), point(i + 2), s / parts),
    );
  });
}
