import { GRADE_LUT_SIZE } from './grade.ts';

/**
 * The vertex shader of each full-screen pass: one triangle that covers the view (design 4.5,
 * post effects).
 */
export const FULL_SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * The GLSL clamp of a sample to the part of its source that the frame wrote: `uClamp` holds the
 * lowest and the highest texture coordinates (design 2.5, 4.5). In Cinematic mode, each pass
 * writes only the letterbox, so a sample outside it would read an old frame.
 */
const SOURCE_CLAMP = /* glsl */ `
uniform vec4 uClamp;

vec2 inSource(vec2 uv) {
  return clamp(uv, uClamp.xy, uClamp.zw);
}
`;

/**
 * The downsample of the bloom: 13 samples in five boxes, as in the bloom of "Next generation post
 * processing in Call of Duty: Advanced Warfare" (Jimenez, 2014). With `PREFILTER`, the first pass
 * also keeps the bright parts, with a soft knee, and weights each box by its brightness, so that
 * a single bright pixel does not flicker. It adds a part of all the light (`uDiffusion`), so the
 * bloom also gives the soft glow of a diffusion filter around each light part of the image.
 */
export const BLOOM_DOWN_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
uniform float uDiffusion;
${SOURCE_CLAMP}
varying vec2 vUv;

vec3 tap(float x, float y) {
  return texture(uSource, inSource(vUv + uTexel * vec2(x, y))).rgb;
}

float brightness(vec3 c) {
  return max(c.r, max(c.g, c.b));
}

void main() {
  vec3 a = tap(-2.0, 2.0);
  vec3 b = tap(0.0, 2.0);
  vec3 c = tap(2.0, 2.0);
  vec3 d = tap(-2.0, 0.0);
  vec3 e = tap(0.0, 0.0);
  vec3 f = tap(2.0, 0.0);
  vec3 g = tap(-2.0, -2.0);
  vec3 h = tap(0.0, -2.0);
  vec3 i = tap(2.0, -2.0);
  vec3 j = tap(-1.0, 1.0);
  vec3 k = tap(1.0, 1.0);
  vec3 l = tap(-1.0, -1.0);
  vec3 m = tap(1.0, -1.0);
  vec3 inner = (j + k + l + m) * 0.25;
  vec3 topLeft = (a + b + d + e) * 0.25;
  vec3 topRight = (b + c + e + f) * 0.25;
  vec3 bottomLeft = (d + e + g + h) * 0.25;
  vec3 bottomRight = (e + f + h + i) * 0.25;
#ifdef PREFILTER
  // Each box gets the weight 1 / (1 + brightness), so that a single bright pixel does not flicker.
  float w0 = 0.5 / (1.0 + brightness(inner));
  float w1 = 0.125 / (1.0 + brightness(topLeft));
  float w2 = 0.125 / (1.0 + brightness(topRight));
  float w3 = 0.125 / (1.0 + brightness(bottomLeft));
  float w4 = 0.125 / (1.0 + brightness(bottomRight));
  vec3 sum = inner * w0 + topLeft * w1 + topRight * w2 + bottomLeft * w3 + bottomRight * w4;
  sum /= w0 + w1 + w2 + w3 + w4;
  // Keep the light above the threshold, with a soft knee.
  float bright = brightness(sum);
  float soft = clamp(bright - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-5);
  sum *= max(soft, bright - uThreshold) / max(bright, 1e-5) + uDiffusion;
#else
  vec3 sum = inner * 0.5 + (topLeft + topRight + bottomLeft + bottomRight) * 0.125;
#endif
  gl_FragColor = vec4(sum, 1.0);
}
`;

/**
 * The upsample of the bloom: a 3 × 3 tent filter of the smaller level, plus the downsample of this
 * level. Each level of the upsample has its own target, so that no pass writes a target that the
 * frame already wrote. A second write cost 0.4 ms for each level on the development Mac.
 */
export const BLOOM_UP_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform sampler2D uBase;
uniform vec2 uTexel;
${SOURCE_CLAMP}
varying vec2 vUv;

vec3 tap(float x, float y) {
  return texture(uSource, inSource(vUv + uTexel * vec2(x, y))).rgb;
}

void main() {
  vec3 sum = tap(0.0, 0.0) * 4.0;
  sum += (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0;
  sum += tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(texture(uBase, vUv).rgb + sum / 16.0, 1.0);
}
`;

/** The GLSL function that converts a value of the depth texture to the view depth. */
const VIEW_DEPTH = /* glsl */ `
#include <packing>
uniform sampler2D uDepth;
uniform float uNear;
uniform float uFar;
uniform float uFocus;
uniform float uBlurScale;
uniform float uMaxBlur;
uniform float uMaxNearBlur;
// The focus band (scene/focus.ts): the nearest (x) and the farthest (y) view depth with no blur,
// and the lengths of the ramps in front of it (z) and behind it (w), in meters.
uniform vec4 uBand;
// The full blur in front of the band (x) and behind it (y), and the share of the band (z).
uniform vec3 uBandBlur;

float viewDepth(vec2 uv) {
  return -perspectiveDepthToViewZ(texture(uDepth, uv).x, uNear, uFar);
}

// The signed diameter of the blur disc of a view depth, as a part of the image height
// (scene/focus.ts): the thin lens mixed with the focus band by the share of the band.
float blurOfDepth(float depth) {
  float lens = clamp(uBlurScale * (1.0 - uFocus / depth), -uMaxNearBlur, uMaxBlur);
  float before = 1.0 - smoothstep(uBand.x - uBand.z, uBand.x, depth);
  float behind = smoothstep(uBand.y, uBand.y + uBand.w, depth);
  return mix(lens, uBandBlur.y * behind - uBandBlur.x * before, uBandBlur.z);
}

float blurAt(vec2 uv) {
  return blurOfDepth(viewDepth(uv));
}
`;

/**
 * The copy of the depth of the beam pass (full size) into the depth of the depth of field (half
 * size), as the first step of its depth (design 4.5, post effects). Each pixel at half size lies
 * between four pixels at full size. On one flat face, the depth on the screen is linear, so the
 * linear mix of the four depths gives the depth that a draw at half size gives. At an outline,
 * three of the four depths are often on one face, and the middle of the two diagonal depths of
 * that face gives the depth of the face at the pixel. Else the pixel takes the nearest of the
 * four. Against a draw at half size, this rule changed about half as many pixels by more than 16
 * of 255 as a rule that always took the nearest depth.
 */
export const DEPTH_COPY_FRAGMENT = /* glsl */ `
uniform highp sampler2D uSceneDepth;
// The size of the depth at full size divided by the size of this pass.
uniform vec2 uScale;

// The largest difference of the two diagonal sums of four depths on one plane: two steps of a
// depth buffer of 24 bits.
const float PLANE_LIMIT = 2.0 / 16777216.0;

void main() {
  vec2 at = gl_FragCoord.xy * uScale - 0.5;
  ivec2 last = textureSize(uSceneDepth, 0) - 2;
  ivec2 corner = clamp(ivec2(floor(at)), ivec2(0), last);
  vec2 part = clamp(at - vec2(corner), 0.0, 1.0);
  float a = texelFetch(uSceneDepth, corner, 0).x;
  float b = texelFetch(uSceneDepth, corner + ivec2(1, 0), 0).x;
  float c = texelFetch(uSceneDepth, corner + ivec2(0, 1), 0).x;
  float d = texelFetch(uSceneDepth, corner + ivec2(1, 1), 0).x;
  // Three depths on one face: the fourth depth is far from the other depth of its diagonal.
  float ad = abs(a - d);
  float bc = abs(b - c);
  if (abs(a + d - b - c) <= PLANE_LIMIT) {
    gl_FragDepth = mix(mix(a, b, part.x), mix(c, d, part.x), part.y);
  } else if (bc * 4.0 < ad) {
    gl_FragDepth = 0.5 * (b + c);
  } else if (ad * 4.0 < bc) {
    gl_FragDepth = 0.5 * (a + d);
  } else {
    gl_FragDepth = min(min(a, b), min(c, d));
  }
}
`;

/**
 * The first pass of the depth of field, at half size: the color of the scene, and the signed blur
 * of each pixel in the alpha channel (scene/focus.ts).
 */
export const BLUR_PREPARE_FRAGMENT = /* glsl */ `
uniform sampler2D uColor;
${VIEW_DEPTH}
${SOURCE_CLAMP}
varying vec2 vUv;

void main() {
  // The half-size pixel center lies between four pixels of the scene, so the linear filter
  // gives their mean. A limit keeps a single bright pixel from a large bright disc.
  vec3 color = min(texture(uColor, inSource(vUv)).rgb, vec3(32.0));
  gl_FragColor = vec4(color, blurAt(vUv));
}
`;

/**
 * The second pass of the depth of field, at half size: a gather of `SAMPLES` samples on a golden
 * angle spiral over the blur disc of the pixel. A sample counts when its own disc covers the
 * pixel. A sample behind the pixel blurs at most as much as the pixel, so a sharp subject keeps
 * its outline in front of a soft background. The equal weights inside the disc make the warm
 * lamps of the hall into round discs (bokeh).
 */
export const BLUR_GATHER_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
// The pixels of this pass for a blur of 1 (the full image height), times one half (a radius).
uniform float uPixelsPerBlur;
${SOURCE_CLAMP}
varying vec2 vUv;

const float GOLDEN_ANGLE = 2.39996323;

void main() {
  vec4 center = texture(uSource, vUv);
  float radius = abs(center.a) * uPixelsPerBlur;
  vec3 sum = center.rgb;
  float total = 1.0;
  for (int i = 0; i < SAMPLES; i++) {
    float r = sqrt((float(i) + 0.5) / float(SAMPLES)) * radius;
    float angle = float(i) * GOLDEN_ANGLE;
    vec4 tap = texture(uSource, inSource(vUv + vec2(cos(angle), sin(angle)) * r * uTexel));
    float reach = abs(tap.a) * uPixelsPerBlur;
    if (tap.a > center.a) {
      reach = min(reach, radius);
    }
    float weight = clamp(reach - r + 1.0, 0.0, 1.0);
    sum += tap.rgb * weight;
    total += weight;
  }
  gl_FragColor = vec4(sum / total, center.a);
}
`;

/**
 * The color grade of the final pass on the display values (design 4.5, post effects): a lookup in
 * the 3D table of `scene/grade.ts`. The views page adds the same grade after the tone mapping of
 * its materials, so that its colors read as on the stage (design 7.1).
 */
export const GRADE_FUNCTION = /* glsl */ `
uniform sampler3D uGradeLut;

vec3 grade(vec3 color) {
  // The middle of the first entry and of the last entry hold the grade of 0 and of 1.
  vec3 c = clamp(color, 0.0, 1.0) * ${((GRADE_LUT_SIZE - 1) / GRADE_LUT_SIZE).toFixed(8)} + ${(0.5 / GRADE_LUT_SIZE).toFixed(8)};
  return texture(uGradeLut, c).rgb;
}
`;

/**
 * The final pass to the canvas (design 4.5, post effects): the lens fringe, the depth of field, the
 * contact shade, the room haze, the bloom, the tone mapping of the renderer, the color grade, the vignette, and the
 * film grain. One pass does all of them, so each pixel of the canvas reads the scene one time,
 * and two more times for the lens fringe. Outside the frame `uFrame` (left, bottom, right, top),
 * the pass writes the black of the letterbox bars of Cinematic mode (design 2.5), and reads no
 * texture.
 */
export const FINAL_FRAGMENT = /* glsl */ `
uniform vec4 uFrame;
// The part of the half-size bloom and blur that the frame wrote.
uniform vec4 uHalfClamp;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uBlur;
uniform float uBlurOn;
// The blurred surface pass at half or quarter size (scene/surface.ts): the reflection of the floor gloss in
// the color, and the factor of the contact shade in the alpha channel.
uniform sampler2D uSurface;
uniform float uSurfaceOn;
// The part of the surface pass that the frame wrote. It has half or a quarter of the size.
uniform vec4 uSurfaceClamp;
uniform float uBloomStrength;
uniform vec3 uHalation;
uniform vec3 uShadowTint;
uniform float uToe;
uniform vec3 uBlack;
uniform sampler2D uSceneDepth;
uniform float uHazeOn;
uniform mat4 uHazeInverse;
uniform vec3 uHazeCamera;
uniform vec3 uHazeLight;
uniform vec3 uHazeColor;
uniform vec4 uHaze;
// The share of the haze that clears on upward sky rays (0 in the concert hall).
uniform float uHazeSkyFade;
// The box of the room of the venue: its low corner and its high corner. A box with no size is
// no box.
uniform vec3 uHazeShellLow;
uniform vec3 uHazeShellHigh;
// The heights of the fade of the haze, in meters: no haze below x, the full density above y.
// With y <= x, the density is even.
uniform vec2 uHazeHeight;
// The longest path of the haze, in meters.
uniform float uHazeReach;
uniform float uPixelsPerBlur;
${GRADE_FUNCTION}
uniform float uVignette;
uniform float uAspect;
// The share of the vignette of the letterbox, from 0 (Free mode) to 1 (Cinematic mode).
uniform float uCinema;
// The vignette of the letterbox: the start and the end of its fall, in the distance from the
// middle of the frame, with 1 at the middle of each edge.
uniform vec2 uFrameVignette;
uniform float uGrain;
uniform float uSeed;
// The lateral color of the lens: the shift of the red and the blue at a corner of the frame, as a
// part of the distance from the middle.
uniform float uFringe;
#ifdef DEPTH_OF_FIELD
${VIEW_DEPTH}
#endif
varying vec2 vUv;

// The integral of the height fade of the haze from the height uHazeHeight.x to the height y, in
// units of the height of the fade. The fade is a smoothstep, and its integral is u^3 - u^4 / 2.
float fadeIntegral(float y) {
  float u = (y - uHazeHeight.x) / (uHazeHeight.y - uHazeHeight.x);
  float c = clamp(u, 0.0, 1.0);
  return c * c * c - 0.5 * c * c * c * c + max(u - 1.0, 0.0);
}

// The mean density factor of the height fade on a straight path from the height a to the
// height b, from 0 to 1.
float meanFade(float a, float b) {
  float span = uHazeHeight.y - uHazeHeight.x;
  if (span <= 0.0) {
    return 1.0;
  }
  if (abs(b - a) < 1e-3) {
    float u = clamp((0.5 * (a + b) - uHazeHeight.x) / span, 0.0, 1.0);
    return u * u * (3.0 - 2.0 * u);
  }
  return (fadeIntegral(b) - fadeIntegral(a)) * span / (b - a);
}

// The room haze (design 4.5): the light of the air between the camera and the point of the
// pixel. It starts behind the subject of the camera (uHaze.x, in meters) and grows with the
// distance (uHaze.y, the density for each meter) up to the longest path (uHazeReach). The density
// can fade in with the height (uHazeHeight), so the air near the floor stays clear. Its light
// grows toward the rim light, by the Henyey-Greenstein phase with g = uHaze.z. The depth pass has
// no hall, so a pixel of the hall gets the distance to the hall floor (y = uHaze.w) or, above
// the floor, the far plane. A venue with a box (uHazeShellLow, uHazeShellHigh) gets the distance
// to the wall of the box.
vec3 hazed(vec3 color) {
  float depth = texture(uSceneDepth, vUv).x;
  vec4 world = uHazeInverse * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 ray = world.xyz / world.w - uHazeCamera;
  float distance = length(ray);
  vec3 direction = ray / max(distance, 1e-4);
  if (depth >= 0.99999 && direction.y < -1e-4) {
    distance = min(distance, (uHaze.w - uHazeCamera.y) / direction.y);
  }
  if (depth >= 0.99999 && uHazeShellHigh.x > uHazeShellLow.x) {
    // The far point of the ray on the box: the nearest of its three far slabs. The camera can be
    // inside the box or outside it.
    vec3 safe = max(abs(direction), vec3(1e-5)) * vec3(
      direction.x < 0.0 ? -1.0 : 1.0,
      direction.y < 0.0 ? -1.0 : 1.0,
      direction.z < 0.0 ? -1.0 : 1.0
    );
    vec3 lowT = (uHazeShellLow - uHazeCamera) / safe;
    vec3 highT = (uHazeShellHigh - uHazeCamera) / safe;
    vec3 exitT = max(lowT, highT);
    distance = min(distance, min(exitT.x, min(exitT.y, exitT.z)));
  }
  float path = clamp(distance - uHaze.x, 0.0, uHazeReach);
  float start = uHazeCamera.y + direction.y * uHaze.x;
  float fade = meanFade(start, start + direction.y * path);
  float amount = 1.0 - exp(-uHaze.y * path * fade);
  float skyFade = 1.0 - uHazeSkyFade * smoothstep(0.02, 0.28, direction.y) * step(0.99999, depth);
  float g = uHaze.z;
  float c = dot(direction, uHazeLight);
  float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
  return mix(color, uHazeColor * phase, amount * skyFade * uHazeOn);
}

#ifdef DEPTH_OF_FIELD
// The share of the soft image at one pixel of the full size. The depth of the beam pass has no
// hall, so a pixel of the hall, and a frame with no such depth (uHazeOn), read the depth at half
// size.
float softShare(ivec2 pixel) {
  ivec2 size = textureSize(uScene, 0);
  pixel = clamp(pixel, ivec2(0), size - 1);
  float depth = uHazeOn > 0.5 ? texelFetch(uSceneDepth, pixel, 0).x : 1.0;
  float blur = depth < 0.99999
    ? blurOfDepth(-perspectiveDepthToViewZ(depth, uNear, uFar))
    : blurAt((vec2(pixel) + 0.5) / vec2(size));
  return smoothstep(0.5, 2.0, abs(blur) * uPixelsPerBlur);
}

// The share of the soft image of this pixel: a tent over the pixel and its four neighbors at full
// size, so the outline of a sharp subject keeps the anti-alias of the MSAA.
float softShareAt() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  float share = 4.0 * softShare(pixel);
  share += softShare(pixel + ivec2(1, 0)) + softShare(pixel - ivec2(1, 0));
  share += softShare(pixel + ivec2(0, 1)) + softShare(pixel - ivec2(0, 1));
  return share / 8.0;
}
#endif

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  if (vUv.x < uFrame.x || vUv.y < uFrame.y || vUv.x > uFrame.z || vUv.y > uFrame.w) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 halfUv = clamp(vUv, uHalfClamp.xy, uHalfClamp.zw);
  vec3 color = texture(uScene, vUv).rgb;
#ifdef LENS_FRINGE
  // The lateral color of a real lens: the red image is a little larger and the blue image a
  // little smaller, with the square of the distance from the middle of the frame. The middle stays
  // sharp.
  vec2 middle = (uFrame.xy + uFrame.zw) * 0.5;
  vec2 inFrame = (vUv - middle) / max((uFrame.zw - uFrame.xy) * 0.5, vec2(1e-5));
  vec2 shift = (vUv - middle) * uFringe * 0.5 * dot(inFrame, inFrame);
  color.r = texture(uScene, clamp(vUv - shift, uFrame.xy, uFrame.zw)).r;
  color.b = texture(uScene, clamp(vUv + shift, uFrame.xy, uFrame.zw)).b;
#endif
#ifdef DEPTH_OF_FIELD
  // The blur at full size decides how much of the soft image the pixel takes, so the outline of a
  // sharp subject stays sharp.
  if (uBlurOn > 0.5) {
    color = mix(color, texture(uBlur, halfUv).rgb, softShareAt());
  }
#endif
#ifdef SURFACE
  if (uSurfaceOn > 0.5) {
    vec4 surface = texture(uSurface, clamp(vUv, uSurfaceClamp.xy, uSurfaceClamp.zw));
#ifdef FLOOR_GLOSS
    // The reflection comes from a smaller pass, so it covers only the pixels of the floor at full
    // size, and not the edge of a foot or a chair leg on the floor. The depth of the haze comes
    // with each frame of the surface pass.
    vec4 world = uHazeInverse * vec4(vUv * 2.0 - 1.0, texture(uSceneDepth, vUv).x * 2.0 - 1.0, 1.0);
    surface.rgb *= step(abs(world.y / world.w), 0.01);
#endif
    color = color * surface.a + surface.rgb;
  }
#endif
  color = hazed(color);
#ifdef BLOOM
  // The halation: the glow is warmer than the light, as the red glow around a light on film.
  color += texture(uBloom, halfUv).rgb * uBloomStrength * uHalation;
#endif
#ifdef TONE_MAPPING
  color = toneMapping(color);
#endif
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // The grade works on the display values (sRGB).
  vec3 c = grade(gl_FragColor.rgb);
  // The toe of the hall: a power above 1 that fades to 1 toward white, so that the deep shadows go
  // deeper and the lights and the fur keep their values. 0 gives no change.
  if (uToe > 0.0) {
    c = pow(max(c, vec3(0.0)), vec3(1.0 + uToe * (1.0 - c.r) * (1.0 - c.r)));
  }
  // The cold tint of the shadows of a night venue: it fades toward the lit parts with the square
  // of their distance from white, so that the lights keep their colors.
  c += uShadowTint * (1.0 - c) * (1.0 - c);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // The vignette of Free mode darkens the corners. The distance keeps the aspect, so the shape is
  // round.
  vec2 fromCenter = (vUv - 0.5) * vec2(uAspect, 1.0);
  float edge = length(fromCenter) / length(vec2(uAspect, 1.0) * 0.5);
  float shade = smoothstep(0.3, 1.0, edge);
  // The vignette of the letterbox is an oval with the shape of the frame, so the top and the
  // bottom edges darken as much as the sides.
  if (uCinema > 0.0) {
    vec2 inFrame = (vUv - uFrame.xy) / (uFrame.zw - uFrame.xy) * 2.0 - 1.0;
    shade = mix(shade, smoothstep(uFrameVignette.x, uFrameVignette.y, length(inFrame)), uCinema);
  }
  c *= 1.0 - uVignette * shade;
  // The grain changes in each frame. It is strongest in the middle tones, as on film, and it also
  // breaks the bands of the dark gradients.
  float grain = hash(gl_FragCoord.xy + uSeed) - 0.5;
  c += grain * uGrain * (0.5 + 2.0 * luma * (1.0 - luma));
  // The floor of the picture of the hall: a soft maximum with a deep warm brown lifts each channel
  // that falls below it, so that no part of the picture is black. The knee is 0.02, and the lit
  // parts keep their values. The letterbox bars have returned before this line.
  if (uBlack.r + uBlack.g + uBlack.b > 0.0) {
    vec3 gap = c - uBlack;
    c = 0.5 * (c + uBlack + sqrt(gap * gap + vec3(0.0004)));
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

/**
 * The direct blit of the multisampled scene target to the canvas, with letterbox bars outside
 * `uFrame` and no color grade, bloom, or blur (design 2.8, 4.5). Wireframe mode uses it so
 * wireframe edges and armature outlines keep MSAA and exact viewport colors.
 */
export const RAW_FRAGMENT = /* glsl */ `
uniform sampler2D uScene;
uniform vec4 uFrame;
varying vec2 vUv;

void main() {
  if (vUv.x < uFrame.x || vUv.y < uFrame.y || vUv.x > uFrame.z || vUv.y > uFrame.w) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  gl_FragColor = vec4(texture(uScene, vUv).rgb, 1.0);
  #include <colorspace_fragment>
}
`;
