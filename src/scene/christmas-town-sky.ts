import { BufferAttribute, BufferGeometry } from 'three';

/**
 * The sky of the Christmas town (design 4.5, venues): the dome of directions and its shaders,
 * with the stars, the moon, thin clouds, and a faint aurora.
 */

// The sky and the far land stand at the far plane: the view turns the direction, with no move,
// and the depth of each point is 1. They draw first, with no depth test and no depth write.
export const FAR_VERTEX = /* glsl */ `
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vDirection = position;
  #ifdef USE_COLOR
  vColor = color;
  #else
  vColor = vec3(0.0);
  #endif
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
  gl_Position = clip.xyww;
}
`;

// The sky of a clear winter dusk: a deep blue violet that is lighter at the horizon, the last glow
// of the sunset, a warm haze low over the horizon, stars in two sizes with a denser band of small stars across the sky, the moon with its
// seas and a halo, thin clouds low over the far land, and a faint aurora over the back of the town.
export const SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uMoon;
varying vec3 vDirection;
varying vec3 vColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

// The stars of one grid of directions: a share of its cells holds a star, each with its own
// brightness, tint, and slow twinkle.
vec3 stars(vec3 d, float cells, float share, float size) {
  vec3 grid = d * cells;
  vec3 cell = floor(grid);
  float seed = hash(cell);
  if (seed < 1.0 - share) {
    return vec3(0.0);
  }
  vec3 spot = cell + 0.5 + (vec3(hash(cell + 1.7), hash(cell + 3.1), hash(cell + 5.3)) - 0.5) * 0.6;
  float bright = (seed - (1.0 - share)) / share;
  float twinkle = 0.7 + 0.3 * sin(uTime * (0.7 + bright * 3.0) + seed * 917.0);
  float star = smoothstep(size, 0.0, length(grid - spot)) * (0.12 + bright * bright) * twinkle;
  vec3 tint = mix(vec3(1.0, 0.82, 0.62), vec3(0.72, 0.86, 1.2), hash(cell + 8.9));
  return tint * star;
}

void main() {
  vec3 d = normalize(vDirection);
  float h = d.y;
  vec3 zenith = vec3(0.004, 0.004, 0.018);
  vec3 upper = vec3(0.012, 0.012, 0.05);
  vec3 horizon = vec3(0.05, 0.042, 0.115);
  vec3 color = mix(horizon, upper, smoothstep(0.0, 0.3, h));
  color = mix(color, zenith, smoothstep(0.3, 0.95, h));
  // The last glow of the sunset, low behind the great tree and to its left.
  vec2 across = normalize(d.xz + vec2(1e-5));
  float toward = max(0.0, dot(across, normalize(vec2(-0.5, -1.0))));
  float low = exp(-max(h, 0.0) * 7.0);
  color += vec3(0.16, 0.055, 0.04) * pow(toward, 4.0) * low;
  color += vec3(0.05, 0.03, 0.06) * pow(toward, 1.5) * exp(-max(h, 0.0) * 3.0);
  // The warm haze of the lights of the town, low over the horizon on all sides.
  color += vec3(0.06, 0.028, 0.03) * exp(-max(h, 0.0) * 6.0);
  if (h < 0.0) {
    color = mix(horizon, vec3(0.01, 0.012, 0.03), smoothstep(0.0, -0.25, h));
  }
  float angle = acos(clamp(dot(d, uMoon), -1.0, 1.0));
  // Thin clouds low over the far land: long streaks, lighter near the moon.
  float turn = atan(d.x, -d.z);
  float streak = noise(vec2(turn * 2.2 + uTime * 0.004, h * 26.0)) * 0.6 + noise(vec2(turn * 6.5 - uTime * 0.006, h * 60.0 + 9.0)) * 0.4;
  float cloud = smoothstep(0.5, 0.82, streak) * smoothstep(0.02, 0.1, h) * smoothstep(0.42, 0.14, h);
  // The aurora: a curtain with a sharp lower edge over the back of the town, which fades up, with
  // upright rays that drift.
  float back = smoothstep(1.7, 0.5, abs(turn + 0.25));
  float edge = 0.3 + 0.07 * sin(turn * 1.9 + uTime * 0.03) + 0.035 * sin(turn * 5.3 - uTime * 0.05);
  float above = h - edge;
  float curtain = smoothstep(-0.05, 0.0, above) * exp(-max(above, 0.0) * 6.5);
  float rays = 0.45 + 0.55 * noise(vec2(turn * 26.0 + uTime * 0.07, 1.0));
  rays *= 0.55 + 0.45 * noise(vec2(turn * 6.0 - uTime * 0.03, 4.0));
  vec3 aurora = mix(vec3(0.05, 0.36, 0.2), vec3(0.16, 0.08, 0.34), smoothstep(0.0, 0.3, above));
  // The stars, with more small stars in a band across the sky. The clouds and the light of the
  // moon hide the faint stars.
  float band = exp(-pow(dot(d, normalize(vec3(0.55, 0.45, 0.7))) * 3.2, 2.0));
  vec3 night = stars(d, 210.0, 0.05 + 0.09 * band, 0.26) * 1.3 + stars(d, 75.0, 0.022, 0.11) * 5.0;
  color += vec3(0.012, 0.014, 0.03) * band * smoothstep(0.0, 0.3, h);
  color += night * smoothstep(0.03, 0.3, h) * (1.0 - 0.8 * cloud) * smoothstep(0.03, 0.14, angle);
  color += aurora * curtain * rays * back * 0.36;
  // A second, higher and fainter curtain with its own drift, in a greener tone, so that the
  // aurora has depth and does not read as one flat band.
  float edge2 = 0.5 + 0.09 * sin(turn * 1.3 - uTime * 0.025 + 2.0) + 0.04 * sin(turn * 4.1 + uTime * 0.04);
  float above2 = h - edge2;
  float curtain2 = smoothstep(-0.08, 0.0, above2) * exp(-max(above2, 0.0) * 5.0);
  float rays2 = 0.4 + 0.6 * noise(vec2(turn * 18.0 - uTime * 0.05, 7.0));
  float back2 = smoothstep(2.1, 0.7, abs(turn - 0.55));
  color += mix(vec3(0.03, 0.26, 0.17), vec3(0.1, 0.1, 0.3), smoothstep(0.0, 0.25, above2)) * curtain2 * rays2 * back2 * 0.2;
  color = mix(color, vec3(0.05, 0.06, 0.12) + vec3(0.1, 0.11, 0.15) * exp(-angle * 3.0), cloud * 0.55);
  // The moon: a disc with a darker limb and gray seas, and a halo in the cold air.
  float radius = 0.034;
  vec3 right = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
  vec2 m = vec2(dot(d, right), dot(d, cross(right, uMoon))) / radius;
  float disc = smoothstep(1.0, 0.94, length(m)) * step(0.0, dot(d, uMoon));
  float seas = smoothstep(0.42, 0.62, noise(m * 1.7 + 5.0) * 0.65 + noise(m * 4.3 + 1.0) * 0.35);
  vec3 moon = vec3(2.3, 2.2, 1.95) * (0.62 + 0.38 * sqrt(max(0.0, 1.0 - dot(m, m)))) * (1.0 - 0.3 * seas);
  color += vec3(0.2, 0.26, 0.4) * (exp(-angle * 16.0) * 0.6 + exp(-angle * 4.5) * 0.12 + exp(-angle * 1.6) * 0.025);
  color = mix(color, moon, disc);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Makes the sky dome: a coarse sphere of directions. The shader reads the direction of each
 * pixel, so a few faces give the same sky as many.
 *
 * @returns The geometry, with an index.
 */
export function skyGeometry(): BufferGeometry {
  const rows = 6;
  const columns = 8;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const elevation = (v - 0.5) * Math.PI;
    for (let k = 0; k <= columns; k++) {
      const a = (k / columns) * Math.PI * 2;
      positions.push(
        Math.cos(elevation) * Math.sin(a),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(a),
      );
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < columns; k++) {
      const a = i * (columns + 1) + k;
      const b = a + columns + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  return geometry;
}
