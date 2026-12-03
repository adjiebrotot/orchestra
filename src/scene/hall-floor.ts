import { CircleGeometry, Color, Mesh, ShaderMaterial, Vector3 } from 'three';

import { rimLightPlace } from '../models/beam.ts';
import { STAGE_THICKNESS } from '../models/stage.ts';
import { HASH_GLSL } from './hash-glsl.ts';
import { RIM_LIGHT } from './lights.ts';
import type { HALL_FLOOR } from './hall.ts';

const FLOOR_VERTEX = /* glsl */ `
varying vec2 vFloor;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFloor = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FLOOR_FRAGMENT = /* glsl */ `
uniform vec3 uFar;
uniform vec3 uEdge;
uniform float uHalfSide;
uniform float uReach;
uniform vec3 uGlossLight;
uniform vec3 uGlossColor;
uniform float uShine;
uniform float uFloorY;
uniform vec3 uWall;
uniform vec3 uRows;
uniform float uUnit;
uniform float uBays;
uniform vec3 uWarm;
varying vec2 vFloor;

${HASH_GLSL}
void main() {
  vec2 outside = max(abs(vFloor) - uHalfSide, 0.0);
  float d = length(outside) / uReach;
  // The boards of the floor run from the back to the front, with a small change of value.
  vec2 board = vec2(vFloor.x / 0.8, vFloor.y / 3.2);
  float grain = 0.9 + 0.2 * hash2(floor(board + vec2(0.0, 7.0 * floor(board.x))));
  float seam = 1.0 - 0.35 * smoothstep(0.03, 0.0, abs(fract(board.x) - 0.5) - 0.47);
  vec3 color = mix(uFar, uEdge, 1.0 / (1.0 + d * d)) * grain * seam;
  // The polished floor reflects the lamps and the gilded rails of the hall wall as soft streaks.
  vec3 pos = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 view = normalize(cameraPosition - pos);
  vec3 ray = vec3(-view.x, view.y, -view.z);
  vec2 origin = pos.xz - uWall.xy;
  float a = dot(ray.xz, ray.xz);
  float b = dot(origin, ray.xz);
  float k = dot(origin, origin) - uWall.z * uWall.z;
  float root = b * b - a * k;
  if (a > 1e-6 && root > 0.0) {
    float t = (-b + sqrt(root)) / a;
    vec2 hit = origin + ray.xz * t;
    float height = ray.y * t;
    float cell = fract(atan(hit.x, hit.y) / 6.2831853 * uBays) - 0.5;
    float dx = cell * 6.2831853 * uWall.z / uBays;
    float sigma = 0.035 * uUnit;
    float light = 0.0;
    for (int i = 0; i < 3; i++) {
      float dy = height + uFloorY - uRows[i];
      light += exp(-(dx * dx * 0.7 + dy * dy * 0.09) / (sigma * sigma));
    }
    float fresnel = 0.04 + 0.96 * pow(1.0 - max(view.y, 0.0), 5.0);
    float onFloor = step(0.0, max(outside.x, outside.y) - 1e-3);
    color += uWarm * light * fresnel * 0.14 * onFloor;
  }
  // The gloss: the reflection of the rim light on the polished floor, outside the stage.
  vec3 p = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 h = normalize(normalize(uGlossLight - p) + normalize(cameraPosition - p));
  float onFloor = step(0.0, max(outside.x, outside.y) - 1e-3);
  color += uGlossColor * pow(max(h.y, 0.0), uShine) * onFloor;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/** The plan of the ring wall that the floor reflects, with the lamp rows that shine in it. */
interface FloorWall {
  /** The x and z of the ring center, and the ring radius, in meters. */
  readonly ring: readonly [number, number, number];
  /** The number of bays of the ring. */
  readonly bays: number;
  /** The heights of the three rows of lamps, in meters. */
  readonly rows: readonly [number, number, number];
  /** The hall unit, in meters. */
  readonly unit: number;
  /** The warm light of the lamp pools, in linear values. */
  readonly warm: readonly [number, number, number];
}

/**
 * Creates the floor of the hall (design 4.5, hall): a mesh with the shader of the baked stage
 * spill, the boards, the gloss of the rim light, and the streaks of the lamps in the polish.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param values The colors and the gloss of the floor ({@link HALL_FLOOR}).
 * @param wall The wall that the floor reflects.
 * @returns The mesh, with its center at the center of the wall.
 */
export function createFloor(stageSide: number, values: typeof HALL_FLOOR, wall: FloorWall): Mesh {
  const [ringX, ringZ, radius] = wall.ring;
  const floor = new Mesh(
    new CircleGeometry(radius, wall.bays),
    new ShaderMaterial({
      vertexShader: FLOOR_VERTEX,
      fragmentShader: FLOOR_FRAGMENT,
      uniforms: {
        uFar: { value: new Color(values.far) },
        uEdge: { value: new Color(values.edge) },
        uHalfSide: { value: stageSide / 2 },
        uReach: { value: values.reach * stageSide },
        uGlossLight: { value: new Vector3(...rimLightPlace(stageSide)) },
        uGlossColor: {
          value: new Color(RIM_LIGHT.color).multiplyScalar(values.gloss),
        },
        uShine: { value: values.shine },
        uFloorY: { value: -STAGE_THICKNESS },
        uWall: { value: new Vector3(ringX, ringZ, radius) },
        uRows: { value: new Vector3(...wall.rows) },
        uUnit: { value: wall.unit },
        uBays: { value: wall.bays },
        uWarm: { value: new Vector3(...wall.warm) },
      },
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -STAGE_THICKNESS, ringZ);
  return floor;
}
