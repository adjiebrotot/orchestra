/**
 * The values of the painted look of the query `paint` (design 4.5, painted look): the image of a
 * hand-painted animation film. A brush filter makes flat areas of gouache with strokes along the
 * edges. The players and the props get the tone steps and the ink lines of a cel, and the hall
 * and the stage floor stay a painted background. The final pass lifts the shadows to a colored
 * dark, limits the white to a cream, and adds the tooth of the paper.
 */
export const PAINT_LOOK = {
  /** The largest radius of the brush, as a part of the height of the canvas. */
  brush: 0.0052,
  /**
   * The radius of the brush on a player or a prop, in meters on its surface, to the limit
   * `brush`. A far player thus gets a smaller brush, and its face keeps its eyes.
   */
  brushSize: 0.009,
  /**
   * The factor of the brush radius on the hall and the stage floor. The painted background has
   * larger strokes than the cel of a player.
   */
  backBrush: 1.6,
  /**
   * The number of brush samples from the middle of the brush to its edge. The filter reads about
   * 3.1 times the square of this number of samples for each pixel. 4 gave the same image as 3,
   * and the look then cost 8.9 ms of GPU time in place of 4.6 ms at 2160 × 1350 pixels on the
   * development Mac.
   */
  taps: 3,
  /**
   * The hardness of the brush. A larger value keeps only the calmest sector of the brush, so the
   * edges of the color areas are sharper.
   */
  hardness: 8,
  /** The exponent of the weight of a sector. A larger value makes the areas flatter. */
  sharpness: 12,
  /**
   * The length of a stroke along a strong edge, as a factor of the brush radius. Across the edge,
   * the brush gets narrower by the same factor.
   */
  stroke: 2,
  /** The step of the cel tones of the players and the props, in stops of light. */
  celStep: 1.15,
  /** The share of the tone steps, from 0 (the smooth shade of the render) to 1 (flat tones). */
  cel: 0.85,
  /** The soft part of the border between two tones, as a part of the step. */
  celSoft: 0.07,
  /** The move of the borders of the tones, as a part of the step. */
  celPhase: 0.35,
  /** The width of an ink line, in pixels of a canvas with a height of 1080 pixels. */
  line: 1.1,
  /**
   * The start of the ink and the width of its rise, in the change of the slope of the surface
   * between a pixel and its neighbors. An outline gives about 2, and a flat face gives 0.
   */
  inkEdge: [0.3, 0.55],
  /**
   * The curve of a surface that starts the ink, in units for each meter. A far surface has a
   * larger change of its slope from pixel to pixel, so the start of the ink grows with the size
   * of a pixel on the surface, to the limit `inkEdgeFar`. Thus a far player keeps its outline
   * and loses the lines of its small folds.
   */
  inkCurve: 110,
  /** The largest start of the ink. It stays below the value of an outline. */
  inkEdgeFar: 0.8,
  /** The part of the color that an ink line takes away. */
  ink: 0.9,
  /** The color of the ink as a factor of the color below it: a dark warm brown. */
  inkColor: [0.2, 0.13, 0.12],
  /**
   * The size of a pixel on a surface, in meters, below which a line has its full strength. A far
   * player has larger pixels, so its lines are lighter.
   */
  inkNear: 0.005,
  /** The smallest strength of the line of a far surface. */
  inkFar: 0.7,
  /** The factor of the blur of the depth of field. A painted background stays almost sharp. */
  focus: 0.4,
  /**
   * The lift of the dark parts before the tone mapping, as a factor above 1. The dark of the hall
   * becomes a painted dark with its balconies, in place of a black.
   */
  lift: 1.2,
  /** The linear brightness at which the lift is half. */
  liftPivot: 0.06,
  /**
   * The factor of each channel of the display colors. The film look has the warm light of a
   * lamp on each color. A painted cel shows more of the own color of each fur, so the balance
   * moves toward a neutral white.
   */
  balance: [0.97, 1.0, 1.07],
  /** The saturation of the display colors, as a factor. */
  saturation: 1.18,
  /** The exponent of the display values. A value below 1 makes the middle tones lighter. */
  gamma: 0.9,
  /** The display color of black: a deep blue, as the shadows of a painted night. */
  shadow: [0.045, 0.068, 0.135],
  /** The display color of white: a cream, because a painted light is not a pure white. */
  light: [1.0, 0.965, 0.89],
  /** The tint of the dark tones, added to each channel: a blue green. */
  coolTint: [-0.035, 0.0, 0.045],
  /** The size of the fine tooth of the paper, in display values. */
  paper: 0.045,
  /** The size of the uneven wash of the paint, in display values. */
  wash: 0.04,
  /** The factor of the vignette of the film look. */
  vignette: 0.45,
  /** The factor of the bloom of the film look: the soft glow of the painted lights. */
  glow: 1.5,
} as const;

/** The painted look of one pipeline: the shaders and the factors of the film effects. */
export interface PaintShaders {
  /** The fragment shader of the structure tensor of the scene, at half size. */
  readonly tensor: string;
  /** The fragment shader of the blur of the structure tensor, at half size. */
  readonly tensorBlur: string;
  /** The fragment shader of the brush filter, the cel tones, and the ink, at full size. */
  readonly brush: string;
  /** The GLSL of the final pass: the lift, the ink, the colors, and the paper. */
  readonly final: string;
  /** The defines of the brush shader. */
  readonly defines: Readonly<Record<string, number>>;
  /** The radius of the brush, as a part of the height of the canvas. */
  readonly radius: number;
  /** The width of an ink line, in pixels of a canvas with a height of 1080 pixels. */
  readonly line: number;
  /** The factor of the vignette of the film look. */
  readonly vignette: number;
  /** The factor of the bloom of the film look. */
  readonly glow: number;
  /** The factor of the blur of the depth of field. */
  readonly focus: number;
}

/**
 * Writes a number as a GLSL float.
 *
 * @param value The number.
 * @returns The text, with a decimal point.
 */
function glslFloat(value: number): string {
  return value.toFixed(6);
}

/**
 * Writes three numbers as a GLSL `vec3`.
 *
 * @param values The numbers.
 * @returns The text.
 */
function glslVec3(values: readonly [number, number, number]): string {
  return `vec3(${values.map((value) => glslFloat(value)).join(', ')})`;
}

/** The GLSL clamp of a sample to the written part of its source (`SOURCE_CLAMP` of `post-shaders.ts`). */
const CLAMP = /* glsl */ `
uniform vec4 uClamp;

vec2 inSource(vec2 uv) {
  return clamp(uv, uClamp.xy, uClamp.zw);
}
`;

/**
 * The GLSL of the brush space: the linear light of the scene as values from 0 to 1 with the
 * spacing of the eye, and back. The brush filter compares and mixes the colors in this space, so
 * that a bright lamp does not take a whole stroke.
 */
const BRUSH_SPACE = /* glsl */ `
vec3 toBrush(vec3 color) {
  color = max(color, vec3(0.0));
  return sqrt(color / (1.0 + color));
}

vec3 fromBrush(vec3 value) {
  vec3 p = min(value * value, vec3(0.985));
  return p / (1.0 - p);
}
`;

/**
 * The structure tensor of the scene at half size: the products of the Sobel gradients of the
 * color along the two axes. Its blur gives the direction and the strength of the edges around
 * each pixel, which turn and stretch the brush.
 */
const TENSOR_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
${CLAMP}
${BRUSH_SPACE}
varying vec2 vUv;

vec3 tap(float x, float y) {
  // One pixel of this pass is two pixels of the source.
  return toBrush(texture(uSource, inSource(vUv + uTexel * 2.0 * vec2(x, y))).rgb);
}

void main() {
  vec3 a = tap(-1.0, -1.0);
  vec3 b = tap(0.0, -1.0);
  vec3 c = tap(1.0, -1.0);
  vec3 d = tap(-1.0, 0.0);
  vec3 f = tap(1.0, 0.0);
  vec3 g = tap(-1.0, 1.0);
  vec3 h = tap(0.0, 1.0);
  vec3 i = tap(1.0, 1.0);
  vec3 sx = (c + 2.0 * f + i - a - 2.0 * d - g) * 0.25;
  vec3 sy = (g + 2.0 * h + i - a - 2.0 * b - c) * 0.25;
  gl_FragColor = vec4(dot(sx, sx), dot(sy, sy), dot(sx, sy), 1.0);
}
`;

/** The blur of the structure tensor: nine samples, each the mean of four pixels, as a small tent. */
const TENSOR_BLUR_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
${CLAMP}
varying vec2 vUv;

vec3 tap(float x, float y) {
  return texture(uSource, inSource(vUv + uTexel * 1.5 * vec2(x, y))).rgb;
}

void main() {
  vec3 sum = tap(0.0, 0.0) * 4.0;
  sum += (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0;
  sum += tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(sum / 16.0, 1.0);
}
`;

/**
 * Makes the fragment shader of the brush pass at full size. It does three things:
 *
 * - The brush: an anisotropic Kuwahara filter with polynomial weights (Kyprianidis, "Anisotropic
 *   Kuwahara Filtering with Polynomial Weighting Functions", 2010). The brush is an ellipse along
 *   the edge direction of the structure tensor. Each of its 8 sectors gives a mean color, and the
 *   sector with the smallest variance gets the largest weight. Thus the areas become flat and the
 *   edges stay sharp, as paint from a brush. A player or a prop gets a brush with a size on its
 *   surface (`PAINT_LOOK.brushSize`), and the background gets a larger brush.
 * - The cel tones: on the players and the props, the brightness moves to steps of
 *   `PAINT_LOOK.celStep`, as the light tone and the shade tone of a cel. The hall has no depth and
 *   the stage top is at the height 0, so they keep their smooth light, as a painted background.
 * - The ink: the second difference of the depth along each axis is 0 on a flat face, because
 *   the depth of a plane is linear on the screen. An outline and a crease give a large value.
 *   The alpha channel holds the ink of the pixel.
 *
 * @returns The shader. It needs the define `TAPS`.
 */
function brushFragment(): string {
  const look = PAINT_LOOK;
  // The weights of the sectors: `zeta` sets the overlap of the sectors at the middle of the
  // brush, and `eta` puts the zero of each weight at the angle of 0.58 radians, as in the paper.
  const zeta = 0.4;
  const zero = 0.58;
  const eta = (zeta + Math.cos(zero)) / Math.sin(zero) ** 2;
  return /* glsl */ `
#include <packing>
uniform sampler2D uSource;
uniform sampler2D uTensor;
uniform highp sampler2D uSceneDepth;
// 1 with the depth of the scene, which the cel tones and the ink read.
uniform float uDepthOn;
uniform vec2 uTexel;
uniform vec4 uTensorClamp;
// The radius of the brush, in pixels.
uniform float uRadius;
uniform float uNear;
uniform float uFar;
// The tangent of the angle of one pixel of the camera image.
uniform float uPixelAngle;
// The distance to the neighbors of the ink, in pixels.
uniform int uLine;
// The matrix from the clip space to the world.
uniform mat4 uInverse;
${CLAMP}
${BRUSH_SPACE}
varying vec2 vUv;

const float ZETA = ${glslFloat(zeta)};
const float ETA = ${glslFloat(eta)};

vec3 brushed(float radius) {
  vec3 t = texture(uTensor, clamp(vUv, uTensorClamp.xy, uTensorClamp.zw)).xyz;
  float root = sqrt(max((t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z, 0.0));
  float major = 0.5 * (t.x + t.y + root);
  float minor = 0.5 * (t.x + t.y - root);
  // The direction along the edge: the eigenvector of the smaller eigenvalue.
  vec2 along = vec2(major - t.x, -t.z);
  along = dot(along, along) > 1e-12 ? normalize(along) : vec2(0.0, 1.0);
  vec2 across = vec2(-along.y, along.x);
  float strength = major + minor > 1e-9 ? (major - minor) / (major + minor) : 0.0;
  float stretch = 1.0 + (${glslFloat(look.stroke)} - 1.0) * strength;
  // The half axes of the brush, times 2, because the sample grid goes from -0.5 to 0.5.
  vec2 axes = 2.0 * radius * vec2(stretch, 1.0 / stretch);

  // The sum of the colors, of the weights, and of the squares of the colors of each sector.
  vec4 mean[8];
  float square[8];
  for (int k = 0; k < 8; k++) {
    mean[k] = vec4(0.0);
    square[k] = 0.0;
  }
  // A small brush needs fewer samples.
  int taps = clamp(int(ceil(radius * 0.75)), 2, TAPS);
  for (int j = -taps; j <= taps; j++) {
    for (int i = -taps; i <= taps; i++) {
      vec2 v = vec2(float(i), float(j)) * (0.5 / float(taps));
      float far = dot(v, v);
      if (far > 0.25) {
        continue;
      }
      vec2 offset = along * (v.x * axes.x) + across * (v.y * axes.y);
      vec3 c = toBrush(texture(uSource, inSource(vUv + offset * uTexel)).rgb);
      // The weights of the four sectors along the axes, then of the four sectors between them.
      vec2 bow = ZETA - ETA * v * v;
      vec4 straight = max(vec4(v.y + bow.x, -v.x + bow.y, -v.y + bow.x, v.x + bow.y), 0.0);
      vec2 r = 0.70710678 * vec2(v.x - v.y, v.x + v.y);
      bow = ZETA - ETA * r * r;
      vec4 turned = max(vec4(r.y + bow.x, -r.x + bow.y, -r.y + bow.x, r.x + bow.y), 0.0);
      straight *= straight;
      turned *= turned;
      float sum = dot(straight + turned, vec4(1.0));
      float g = exp(-3.125 * far) / max(sum, 1e-6);
      straight *= g;
      turned *= g;
      vec4 cc = vec4(c, dot(c, c));
      for (int k = 0; k < 4; k++) {
        mean[2 * k] += vec4(cc.rgb, 1.0) * straight[k];
        square[2 * k] += cc.a * straight[k];
        mean[2 * k + 1] += vec4(cc.rgb, 1.0) * turned[k];
        square[2 * k + 1] += cc.a * turned[k];
      }
    }
  }

  // The variance of each sector, and the smallest variance.
  float variance[8];
  float calm = 1e9;
  for (int k = 0; k < 8; k++) {
    float total = max(mean[k].w, 1e-6);
    mean[k].rgb /= total;
    variance[k] = abs(square[k] / total - dot(mean[k].rgb, mean[k].rgb));
    calm = min(calm, variance[k]);
  }
  // The weight of a sector falls with its variance above the smallest variance. Thus the calmest
  // sector always has the weight 1, also on a far player where each sector has many colors.
  vec4 result = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    float above = ${glslFloat(look.hardness * 1000)} * (variance[k] - calm);
    float weight = 1.0 / (1.0 + pow(above, ${glslFloat(look.sharpness / 2)}));
    result += vec4(mean[k].rgb * weight, weight);
  }
  return fromBrush(result.rgb / max(result.a, 1e-6));
}

float depthAt(ivec2 pixel) {
  ivec2 last = textureSize(uSceneDepth, 0) - 1;
  return texelFetch(uSceneDepth, clamp(pixel, ivec2(0), last), 0).x;
}

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  float depth = uDepthOn > 0.5 ? depthAt(pixel) : 1.0;
  // The hall has no depth, and the stage top is at the height 0. They are the painted background,
  // with larger strokes and a smooth light.
  vec4 world = uInverse * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  float front = depth < 0.99999 ? step(0.012, abs(world.y / world.w)) : 0.0;
  // The size of one pixel on the surface, in meters.
  float pixelSize = -perspectiveDepthToViewZ(depth, uNear, uFar) * uPixelAngle;
  float radius = front > 0.5
    ? clamp(${glslFloat(look.brushSize)} / pixelSize, 1.0, uRadius)
    : uRadius * ${glslFloat(look.backBrush)};
  vec3 color = brushed(radius);
  float ink = 0.0;
  if (depth < 0.99999) {
    float cel = front * ${glslFloat(look.cel)};
    float luma = max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
    float band = log2(luma) / ${glslFloat(look.celStep)} - ${glslFloat(look.celPhase)};
    float soft = ${glslFloat(look.celSoft)};
    float tone = floor(band) + smoothstep(0.5 - soft, 0.5 + soft, fract(band));
    color *= exp2((tone - band) * ${glslFloat(look.celStep)} * cel);

    float left = depthAt(pixel - ivec2(uLine, 0));
    float right = depthAt(pixel + ivec2(uLine, 0));
    float below = depthAt(pixel - ivec2(0, uLine));
    float above = depthAt(pixel + ivec2(0, uLine));
    // The change of the view depth for a change of the depth value.
    float z = pixelSize / uPixelAngle;
    float perDepth = z * z * (uFar - uNear) / (uNear * uFar);
    float unit = perDepth / (pixelSize * float(uLine));
    float bend = (abs(left + right - 2.0 * depth) + abs(below + above - 2.0 * depth)) * unit;
    float slope = (abs(right - left) + abs(above - below)) * 0.5 * unit;
    // A steep face has a large change of its slope from one facet to the next, so the slope
    // divides the bend.
    float start = clamp(${glslFloat(look.inkCurve)} * pixelSize, ${glslFloat(look.inkEdge[0])}, ${glslFloat(look.inkEdgeFar)});
    ink = smoothstep(start, start + ${glslFloat(look.inkEdge[1])}, bend / (1.0 + slope));
    ink *= clamp(${glslFloat(look.inkNear)} / pixelSize, ${glslFloat(look.inkFar)}, 1.0);
  }
  gl_FragColor = vec4(color, ink);
}
`;
}

/**
 * Makes the GLSL of the painted look of the final pass (`finalFragment()` of `post-shaders.ts`).
 * `paintInk()` reads the ink of the brush pass with a small blur, so a line has a soft edge.
 * `paintLift()` lifts the dark parts of the linear light before the tone mapping. `paintFinish()`
 * works on the display values after the grade: the saturation, the colors of black and of white,
 * the cool tint of the dark tones, the ink, and the paper.
 *
 * @returns The GLSL. It reads `uScene`, `uFrame`, and `vUv` of the final pass.
 */
function finalGlsl(): string {
  const look = PAINT_LOOK;
  return /* glsl */ `
float paintInk() {
  vec2 texel = 0.5 / vec2(textureSize(uScene, 0));
  float ink = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 corner = vec2(float(k & 1), float(k >> 1)) * 2.0 - 1.0;
    ink += texture(uScene, clamp(vUv + corner * texel, uFrame.xy, uFrame.zw)).a;
  }
  // The pixel and the mean of its neighbors: a thin line keeps most of its strength.
  return 0.5 * texture(uScene, vUv).a + 0.125 * ink;
}

vec3 paintLift(vec3 color) {
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return color * (1.0 + ${glslFloat(look.lift)} / (1.0 + luma / ${glslFloat(look.liftPivot)}));
}

float paintHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// A smooth noise from 0 to 1: the mix of the hash of the four corners of a cell.
float paintNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = paintHash(cell);
  float b = paintHash(cell + vec2(1.0, 0.0));
  float c = paintHash(cell + vec2(0.0, 1.0));
  float d = paintHash(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 paintFinish(vec3 c, float ink) {
  c *= ${glslVec3(look.balance)};
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = luma + (c - luma) * ${glslFloat(look.saturation)};
  // The dark tones get a cool tint, and the light tones keep the warm light of the stage.
  c += ${glslVec3(look.coolTint)} * (1.0 - smoothstep(0.0, 0.5, luma));
  c = pow(clamp(c, 0.0, 1.0), vec3(${glslFloat(look.gamma)}));
  c = ${glslVec3(look.shadow)} + c * (${glslVec3(look.light)} - ${glslVec3(look.shadow)});
  c = mix(c, c * ${glslVec3(look.inkColor)}, ink * ${glslFloat(look.ink)});
  // The paper does not move with the camera. Its size follows the height of the canvas.
  vec2 at = gl_FragCoord.xy * (1080.0 / float(textureSize(uScene, 0).y));
  float tooth = paintNoise(at * 0.9) * 0.6 + paintNoise(at * 0.37) * 0.4;
  float wash = paintNoise(at * 0.021) * 0.65 + paintNoise(at * 0.058) * 0.35;
  c *= 1.0 + ${glslFloat(look.paper)} * (tooth - 0.5) * 2.0 + ${glslFloat(look.wash)} * (wash - 0.5) * 2.0;
  return c;
}
`;
}

/**
 * Makes the painted look of a pipeline from {@link PAINT_LOOK} (design 4.5, painted look). The
 * call reads the values, so the look override of the dev server reaches them.
 *
 * @returns The shaders and the factors.
 */
export function paintShaders(): PaintShaders {
  const look = PAINT_LOOK;
  return {
    tensor: TENSOR_FRAGMENT,
    tensorBlur: TENSOR_BLUR_FRAGMENT,
    brush: brushFragment(),
    final: finalGlsl(),
    defines: { TAPS: look.taps },
    radius: look.brush,
    line: look.line,
    vignette: look.vignette,
    glow: look.glow,
    focus: look.focus,
  };
}
