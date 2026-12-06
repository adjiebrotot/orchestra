import { describe, expect, it } from 'vitest';

import { FIELD_OF_VIEW } from '../shots/view.ts';
import { LENS, apertureAt, blurAt, blurScale, focusOf } from '@pawchestra/core/lens/focus.ts';

describe('blurScale', () => {
  it('follows the thin lens: the scale halves when the focus distance doubles', () => {
    const near = blurScale(4, 30, 0.07);
    expect(blurScale(8, 30, 0.07)).toBeCloseTo(near / 2, 12);
    // A = 0.07 m, s = 4 m, and tan(15°) = 0.268: 0.07 / (2 × 4 × 0.268) = 0.0327.
    expect(near).toBeCloseTo(0.07 / (8 * Math.tan(Math.PI / 12)), 12);
  });

  it('gives a narrow field of view more blur', () => {
    expect(blurScale(4, 20, 0.07)).toBeGreaterThan(blurScale(4, 30, 0.07));
  });
});

describe('blurAt', () => {
  it('is 0 at the focus, negative in front of it, and positive behind it', () => {
    const scale = blurScale(4, 30, LENS.aperture);
    expect(blurAt(4, 4, scale)).toBe(0);
    expect(blurAt(3, 4, scale)).toBeLessThan(0);
    expect(blurAt(12, 4, scale)).toBeGreaterThan(0);
  });

  it('limits the disc to the largest blur, and a near point to a smaller blur', () => {
    const scale = blurScale(4, 30, LENS.aperture);
    expect(blurAt(0.2, 4, scale)).toBe(-LENS.maxNearBlur);
    expect(LENS.maxNearBlur).toBeLessThan(LENS.maxBlur / 4);
    // The over-the-shoulder shot: the bear 2 m in front of the camera, the focus at 6 m.
    expect(blurAt(2, 6, blurScale(6, 30, LENS.aperture))).toBe(-LENS.maxNearBlur);
    expect(blurAt(1e6, 0.5, blurScale(0.5, 30, LENS.aperture))).toBe(LENS.maxBlur);
  });
});

describe('apertureAt', () => {
  it('opens fully for a close camera, and closes for a far camera, with no jump', () => {
    const side = 11.19;
    expect(apertureAt(4, side)).toBe(LENS.aperture);
    expect(apertureAt(1.5 * side, side)).toBe(0);
    const steps = [1.0, 1.1, 1.2, 1.3, 1.4, 1.5].map((k) => apertureAt(k * side, side));
    expect(steps).toEqual(steps.toSorted((a, b) => b - a));
  });
});

describe('focusOf (design 4.5, post effects)', () => {
  // The stage of the default demo.
  const side = 11.19;

  it('gives a close shot a shallow depth of field: the back of the hall is a large disc', () => {
    const focus = focusOf([0, 1.5, 4], [0, 1, 0], FIELD_OF_VIEW, 40, side, []);
    expect(focus.active).toBe(true);
    // The hall wall stands about 15 m behind the subject of the shot. With the aperture of
    // 0.025 m, its disc is about 0.9%.
    expect(blurAt(19, focus.distance, focus.scale)).toBeGreaterThan(0.008);
    // A player 1 m behind the subject is a little soft, as in the close shots of scene.png.
    expect(blurAt(5, focus.distance, focus.scale)).toBeGreaterThan(LENS.sharpBlur);
  });

  it('skips the blur when even the far plane is sharp', () => {
    const focus = focusOf([0, 0, 200], [0, 0, 0], FIELD_OF_VIEW, 230, 200, []);
    expect(focus.active).toBe(false);
  });
});
