/**
 * The GLSL of the weathered wood of the sunny island (design 4.5, venues): the tone of a plank
 * from its grain, and the tone of a post from its fibers. The near parts (`NEAR_FRAGMENT` of
 * `scene/island-shaders.ts`) and the deck of the stage (`scene/island-stage.ts`) share it, so the
 * pier and the deck have one wood. It needs `noise()` of `NOISE_GLSL`. Far from the camera, each
 * pattern fades to 1, so it does not shimmer.
 */
export const ISLAND_WOOD_GLSL = /* glsl */ `
// The tone of a plank at a place along it (x) and across it (y), in meters: streaks of grain.
float plankTone(vec2 at) {
  float px = max(fwidth(at.x), fwidth(at.y)) + 1e-5;
  float fade = 1.0 - smoothstep(0.01, 0.05, px);
  float grain = noise(vec2(at.x * 3.0, at.y * 90.0)) * 0.6 + noise(vec2(at.x * 9.0, at.y * 220.0)) * 0.4;
  return mix(1.0, 0.8 + 0.36 * grain, fade);
}

// The tone of a post at a place across it (x) and along its height (y), in meters: fibers.
float postTone(vec2 at) {
  float px = max(fwidth(at.x), fwidth(at.y)) + 1e-5;
  float fade = 1.0 - smoothstep(0.01, 0.06, px);
  float fiber = noise(vec2(at.x * 45.0, at.y * 3.0)) * 0.6 + noise(vec2(at.x * 110.0, at.y * 7.0)) * 0.4;
  return mix(1.0, 0.8 + 0.4 * fiber, fade);
}
`;
