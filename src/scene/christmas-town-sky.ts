import { BufferAttribute, BufferGeometry } from 'three';

/**
 * The sky of the Christmas town (design 4.5, venues): the dome of directions and its shaders.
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

export const SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vDirection;
varying vec3 vColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 d = normalize(vDirection);
  float h = d.y;
  vec3 zenith = vec3(0.003, 0.0045, 0.016);
  vec3 upper = vec3(0.008, 0.012, 0.045);
  vec3 horizon = vec3(0.04, 0.042, 0.11);
  vec3 color = mix(horizon, upper, smoothstep(0.0, 0.3, h));
  color = mix(color, zenith, smoothstep(0.3, 0.95, h));
  // The last glow of the sunset, low behind the great tree and to its left.
  vec2 across = normalize(d.xz + vec2(1e-5));
  float toward = max(0.0, dot(across, normalize(vec2(-0.5, -1.0))));
  float low = exp(-max(h, 0.0) * 7.0);
  color += vec3(0.16, 0.055, 0.04) * pow(toward, 4.0) * low;
  color += vec3(0.05, 0.03, 0.06) * pow(toward, 1.5) * exp(-max(h, 0.0) * 3.0);
  if (h < 0.0) {
    color = mix(horizon, vec3(0.01, 0.012, 0.03), smoothstep(0.0, -0.25, h));
  }
  // The stars: one in some cells of a grid of directions, each with its own slow twinkle.
  vec3 grid = d * 140.0;
  vec3 cell = floor(grid);
  float seed = hash(cell);
  if (seed > 0.993) {
    vec3 spot = cell + 0.5 + (vec3(hash(cell + 1.7), hash(cell + 3.1), hash(cell + 5.3)) - 0.5) * 0.5;
    float dist = length(grid - spot);
    float twinkle = 0.6 + 0.4 * sin(uTime * (0.7 + seed * 3.0) + seed * 917.0);
    float bright = (seed - 0.993) / 0.007;
    float star = smoothstep(0.16, 0.0, dist) * (0.25 + 2.6 * bright * bright) * twinkle;
    color += vec3(0.9, 0.95, 1.1) * star * smoothstep(0.05, 0.35, h);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Makes the sky dome: a sphere of directions, finer near the horizon.
 *
 * @returns The geometry, with an index.
 */
export function skyGeometry(): BufferGeometry {
  const rows = 24;
  const columns = 48;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const elevation = Math.sign(v - 0.5) * Math.abs(v * 2 - 1) ** 1.6 * (Math.PI / 2);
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
