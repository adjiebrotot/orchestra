import { describe, expect, it } from 'vitest';

import { LAMP_RIG, insideBeam, lampBeam, lampFootprint, lampPlace, lampXs } from './beam.ts';

describe('lampBeam (design 4.5)', () => {
  const S = 10;

  it('puts the lamps in mirror pairs above the front of the stage', () => {
    for (let i = 0; i < LAMP_RIG.count; i++) {
      const [x, y, z] = lampPlace(S, i);
      const [mx, my, mz] = lampPlace(S, LAMP_RIG.count - 1 - i);
      expect(y).toBeCloseTo(LAMP_RIG.height * S, 9);
      expect(x).toBeCloseTo(lampXs(S)[i] ?? 0, 9);
      expect(z).toBeGreaterThan(LAMP_RIG.footZ * S);
      expect(mx).toBeCloseTo(-x, 9);
      expect(my).toBeCloseTo(y, 9);
      expect(mz).toBeCloseTo(z, 9);
    }
  });

  it('aims each lamp at its foot on the stage top', () => {
    const foot = [1.5, -0.5] as const;
    const { apex, axis, length } = lampBeam(S, 1, foot);
    expect(Math.hypot(...axis)).toBeCloseTo(1, 9);
    expect(apex[0] + axis[0] * length).toBeCloseTo(foot[0], 9);
    expect(apex[1] + axis[1] * length).toBeCloseTo(0, 9);
    expect(apex[2] + axis[2] * length).toBeCloseTo(foot[1], 9);
  });

  it('gives each beam a pool that follows the slant of the beam', () => {
    const { along, across, direction } = lampFootprint(S, 0);
    expect(along).toBeGreaterThan(across);
    expect(Math.hypot(...direction)).toBeCloseTo(1, 9);
  });
});

describe('insideBeam (design 4.5)', () => {
  it('holds the points of the cone from the light circle of 0.75 S to the light at 1.2 S', () => {
    const S = 10;
    expect(insideBeam(S, [0, 0.1, 0])).toBe(true);
    expect(insideBeam(S, [7.4, 0.01, 0])).toBe(true);
    expect(insideBeam(S, [7.6, 0.01, 0])).toBe(false);
    // Half way up, the radius is (7.5 + 0.2) / 2 = 3.85 m.
    expect(insideBeam(S, [0, 6, 3.8])).toBe(true);
    expect(insideBeam(S, [0, 6, 3.9])).toBe(false);
    expect(insideBeam(S, [0, 12.5, 0])).toBe(false);
    expect(insideBeam(S, [0, -0.1, 0])).toBe(false);
  });

  it('makes the cone narrower with a margin, and wider with a negative margin', () => {
    expect(insideBeam(10, [7, 0.01, 0], 0.5)).toBe(false);
    expect(insideBeam(10, [7.8, 0.01, 0], -0.5)).toBe(true);
    expect(insideBeam(10, [0, 12.2, 0], -0.5)).toBe(true);
  });
});
