import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { SURFACES, lightAt } from './christmas-town-mesh.ts';
import type { Bake, Triangles } from './christmas-town-mesh.ts';

/**
 * The snow caps of the Christmas town (design 4.5, venues): soft pillows of snow that lie on the
 * flat tops of small parts, such as the lamp heads, the hats of the snowmen, the counters of the
 * stalls, the crates, the barrels, and the fences. Each cap has the kind `SURFACES.snow`, so the
 * shader gives it the snow grain, the sheen, and the glints. The values are in meters.
 */

/** The cross-section of a cap: its sides, and its rings from the top to the foot. */
const CAP = { sides: 14, rings: 3 } as const;

/**
 * Adds a cap of snow: a soft dome over a flat top with a rounded rectangular outline. Each corner
 * takes the light of the round dome, so the cap shows no flat faces.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of the flat top that the cap covers.
 * @param half The half of the width and of the depth of the cap.
 * @param height The height of the cap above the top.
 * @param turn The turn about the up axis, in radians.
 * @param seed The seed of the outline.
 * @param snow The linear color of the snow.
 * @param square The roundness of the outline, from 2 for an ellipse to 4 for a rounded rectangle.
 */
export function addCap(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  half: readonly [number, number],
  height: number,
  turn: number,
  seed: number,
  snow: Rgb,
  square = 3,
): void {
  const random = mulberry32(seed);
  const { sides, rings } = CAP;
  const reach = Array.from({ length: sides }, () => 0.88 + 0.24 * random());
  const lift = Array.from({ length: sides }, () => 0.85 + 0.3 * random());
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const point = (step: number, k: number): Vec3 => {
    const lean = (step / rings) * (Math.PI / 2);
    const a = ((k + (step % 2) * 0.5) / sides) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // A rounded rectangle: the points of a superellipse.
    const e = 2 / square;
    const x = Math.sign(c) * Math.abs(c) ** e * half[0] * reach[k]! * Math.sin(lean);
    const z = Math.sign(s) * Math.abs(s) ** e * half[1] * reach[k]! * Math.sin(lean);
    const y = step === rings ? -0.012 : height * lift[k]! * Math.cos(lean);
    return [at[0] + x * cos - z * sin, at[1] + y, at[2] + x * sin + z * cos];
  };
  const top: Vec3 = [at[0], at[1] + height, at[2]];
  const colorAt = (p: Vec3): Rgb => {
    const dx = p[0] - at[0];
    const dz = p[2] - at[2];
    const reachNow = Math.max(half[0], half[1]);
    const up = Math.max(0.3, ((p[1] - at[1]) / height) * 0.9);
    const l = Math.hypot(dx / reachNow, up, dz / reachNow);
    const light = lightAt(bake, p, [dx / reachNow / l, up / l, dz / reachNow / l]);
    return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
  };
  list.withSurface(SURFACES.snow, () => {
    const face = (a: Vec3, b: Vec3, c: Vec3): void => {
      list.addColors(a, b, c, colorAt(a), colorAt(b), colorAt(c));
    };
    let inner = Array.from({ length: sides }, (_, k) => point(1, k));
    for (let k = 0; k < sides; k++) {
      face(top, inner[(k + 1) % sides]!, inner[k]!);
    }
    for (let step = 2; step <= rings; step++) {
      const outer = Array.from({ length: sides }, (_, k) => point(step, k));
      const shift = step % 2 === 0 ? 1 : 0;
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const o = (k + shift) % sides;
        const o1 = (o + sides - 1) % sides;
        face(inner[k]!, inner[j]!, outer[o]!);
        face(inner[k]!, outer[o]!, outer[o1]!);
      }
      inner = outer;
    }
  });
}

/** The cross-section of a run of snow, from its left foot over its round top to its right foot. */
const RUN: readonly (readonly [number, number])[] = [
  [-1, -0.02],
  [-0.88, 0.45],
  [-0.5, 0.88],
  [-0.12, 1],
  [0.3, 0.92],
  [0.72, 0.62],
  [1, -0.02],
];

/** The distance between two cuts of a run of snow, in meters. */
const RUN_STEP = 0.1;

/**
 * Adds a run of snow along a straight top, such as a rail of a fence or the front edge of a
 * counter: a soft ridge with an uneven height and width, small gaps, and tapered ends.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param from The start, at the middle of the top.
 * @param to The end, at the middle of the top.
 * @param half The half of the width of the run.
 * @param height The largest height of the run above the top.
 * @param seed The seed of its shape.
 * @param snow The linear color of the snow.
 * @param gaps The share of the length that has only a dust of snow, from 0 to 0.5.
 */
export function addSnowRun(
  list: Triangles,
  bake: Bake,
  from: Vec3,
  to: Vec3,
  half: number,
  height: number,
  seed: number,
  snow: Rgb,
  gaps = 0.12,
): void {
  const random = mulberry32(seed);
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const cuts = Math.max(3, Math.round(length / RUN_STEP) + 1);
  const dx = (to[0] - from[0]) / length;
  const dz = (to[2] - from[2]) / length;
  // Two layers of smooth noise: a wide change, and short lumps.
  const knots = (n: number): number[] => Array.from({ length: n + 2 }, () => random());
  const wide = knots(Math.ceil(length / 0.7));
  const lumps = knots(Math.ceil(length / 0.22));
  const sample = (values: readonly number[], t: number): number => {
    const x = t * (values.length - 1);
    const i = Math.min(values.length - 2, Math.floor(x));
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return values[i]! + (values[i + 1]! - values[i]!) * u;
  };
  const sections = Array.from({ length: cuts }, (_cut, i) => {
    const t = i / (cuts - 1);
    const end = Math.min(t, 1 - t) * length;
    const taper = Math.min(1, end / 0.18);
    const dust = sample(wide, t) < gaps ? 0.18 : 1;
    const size = (0.55 + 0.7 * sample(lumps, t)) * (0.7 + 0.5 * sample(wide, t)) * dust;
    const h = height * Math.min(1.25, size) * (0.2 + 0.8 * taper);
    const w =
      half *
      (0.7 + 0.45 * sample(lumps, t * 0.9 + 0.05)) *
      (0.4 + 0.6 * taper) *
      (0.5 + 0.5 * dust);
    const middle: Vec3 = [from[0] + dx * length * t, from[1], from[2] + dz * length * t];
    const points = RUN.map(([across, up]): Vec3 => [
      middle[0] - dz * across * w,
      middle[1] + Math.max(-0.005, up * h),
      middle[2] + dx * across * w,
    ]);
    const colors = RUN.map((_, k): Rgb => {
      const [a0, u0] = RUN[Math.max(0, k - 1)]!;
      const [a1, u1] = RUN[Math.min(RUN.length - 1, k + 1)]!;
      // The normal of the cross-section points up and away from the middle of the run.
      const side = -(u1 - u0) * h;
      const upward = (a1 - a0) * w;
      const l = Math.hypot(side, upward) || 1;
      const light = lightAt(bake, points[k]!, [
        (-dz * side) / l,
        Math.max(0.3, upward / l),
        (dx * side) / l,
      ]);
      return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
    });
    return { points, colors };
  });
  list.withSurface(SURFACES.snow, () => {
    for (let i = 0; i + 1 < sections.length; i++) {
      const p = sections[i]!;
      const q = sections[i + 1]!;
      for (let k = 0; k + 1 < RUN.length; k++) {
        list.addColors(
          p.points[k]!,
          p.points[k + 1]!,
          q.points[k + 1]!,
          p.colors[k]!,
          p.colors[k + 1]!,
          q.colors[k + 1]!,
        );
        list.addColors(
          p.points[k]!,
          q.points[k + 1]!,
          q.points[k]!,
          p.colors[k]!,
          q.colors[k + 1]!,
          q.colors[k]!,
        );
      }
    }
  });
}
