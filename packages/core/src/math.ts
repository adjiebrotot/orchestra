export const DEG = Math.PI / 180;

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function smoothstep(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

export function smoothstepBetween(edge0: number, edge1: number, x: number): number {
  return smoothstep((x - edge0) / (edge1 - edge0));
}
