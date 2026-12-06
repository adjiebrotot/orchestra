import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4 } from 'three';

import { rimLightPlace } from '@pawchestra/core/models/beam.ts';
import { HASH_GLSL } from './hash-glsl.ts';
import { RIM_LIGHT } from './lights.ts';
import type { HALL_FLOOR } from './hall.ts';
import { frontCenter } from './hall-front.ts';
import { roomCenter } from './hall-room.ts';
import type { HallRoom } from './hall-room.ts';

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
uniform vec2 uFront;
uniform float uReach;
uniform vec3 uGlossLight;
uniform vec3 uGlossColor;
uniform float uShine;
uniform float uFloorY;
uniform vec4 uRoom;
uniform vec2 uBay;
uniform vec3 uRows;
uniform float uUnit;
uniform vec3 uWarm;
uniform vec2 uHouse;
varying vec2 vFloor;

${HASH_GLSL}
void main() {
  // The distance in front of the curved stage edge: from the circle of its arc (the z of the
  // center, then the radius). The floor under the stage never shows.
  float outside = max(length(vec2(vFloor.x, vFloor.y - uFront.x)) - uFront.y, 0.0);
  float d = outside / uReach;
  // The boards of the floor run from the back to the front, with a small change of value.
  vec2 board = vec2(vFloor.x / 0.8, vFloor.y / 3.2);
  float grain = 0.9 + 0.2 * hash2(floor(board + vec2(0.0, 7.0 * floor(board.x))));
  float seam = 1.0 - 0.35 * smoothstep(0.03, 0.0, abs(fract(board.x) - 0.5) - 0.47);
  vec3 color = mix(uFar, uEdge, 1.0 / (1.0 + d * d)) * grain * seam;
  // The house light: the floor near a wall takes the warm light of the sconces and the plaster.
  vec2 fromMiddle = abs(vFloor - uRoom.xy);
  float nearWall = min(uRoom.z - fromMiddle.x, uRoom.w - fromMiddle.y);
  color *= 1.0 + uHouse.x * exp(-nearWall / (uHouse.y * uUnit));
  // The polished floor reflects the lamps and the gilded rails of the hall wall as soft streaks.
  vec3 pos = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 view = normalize(cameraPosition - pos);
  vec3 ray = vec3(-view.x, view.y, -view.z);
  vec2 origin = pos.xz - uRoom.xy;
  vec2 dir = ray.xz;
  if (dot(dir, dir) > 1e-6) {
    // The ray hits a wall of the room: the nearer of the side wall and the wall at an end.
    vec2 safe = max(abs(dir), vec2(1e-5)) * vec2(dir.x < 0.0 ? -1.0 : 1.0, dir.y < 0.0 ? -1.0 : 1.0);
    vec2 reach = (sign(safe) * uRoom.zw - origin) / safe;
    bool side = reach.x < reach.y;
    float t = min(reach.x, reach.y);
    vec2 hit = origin + dir * t;
    float height = ray.y * t;
    // The distance along the wall from the middle of the nearest bay.
    float arc = side ? uBay.x : uBay.y;
    float along = side ? hit.y + uRoom.w : hit.x + uRoom.z;
    float dx = (fract(along / arc) - 0.5) * arc;
    float sigma = 0.035 * uUnit;
    float light = 0.0;
    for (int i = 0; i < 3; i++) {
      float dy = height + uFloorY - uRows[i];
      light += exp(-(dx * dx * 0.7 + dy * dy * 0.09) / (sigma * sigma));
    }
    float fresnel = 0.04 + 0.96 * pow(1.0 - max(view.y, 0.0), 5.0);
    float onFloor = step(1e-3, outside);
    // The wall itself shows in the polish: dark wood at its foot, and cream plaster above.
    float tone = mix(0.3, 0.9, smoothstep(0.09 * uUnit, 0.12 * uUnit, height));
    color += uWarm * (light * 0.14 + tone * 0.06) * fresnel * onFloor;
  }
  // The gloss: the reflection of the rim light on the polished floor, outside the stage.
  vec3 p = vec3(vFloor.x, uFloorY, vFloor.y);
  vec3 h = normalize(normalize(uGlossLight - p) + normalize(cameraPosition - p));
  float onFloor = step(1e-3, outside);
  color += uGlossColor * pow(max(h.y, 0.0), uShine) * onFloor;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

/**
 * Creates the floor of the hall (design 4.5, hall): a mesh with the shader of the baked stage
 * spill, the boards, the gloss of the rim light, and the streaks of the lamps in the polish.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param values The colors and the gloss of the floor ({@link HALL_FLOOR}).
 * @param room The plan of the room, which the floor fills and reflects.
 * @param rows The heights of the three rows of lamps, in meters.
 * @param warm The warm light of the lamp pools, in linear values.
 * @returns The mesh, with its center at the middle of the room.
 */
export function createFloor(
  stageSide: number,
  values: typeof HALL_FLOOR,
  room: HallRoom,
  rows: readonly [number, number, number],
  warm: readonly [number, number, number],
): Mesh {
  const [centerX, centerZ] = roomCenter(room);
  const halfX = (room.x1 - room.x0) / 2;
  const halfZ = (room.z1 - room.z0) / 2;
  const floor = new Mesh(
    new PlaneGeometry(2 * halfX, 2 * halfZ),
    new ShaderMaterial({
      vertexShader: FLOOR_VERTEX,
      fragmentShader: FLOOR_FRAGMENT,
      uniforms: {
        uFar: { value: new Color(values.far) },
        uEdge: { value: new Color(values.edge) },
        uFront: { value: new Vector2(frontCenter(room.front), room.front.radius) },
        uReach: { value: values.reach * stageSide },
        uGlossLight: { value: new Vector3(...rimLightPlace(stageSide)) },
        uGlossColor: {
          value: new Color(RIM_LIGHT.color).multiplyScalar(values.gloss),
        },
        uShine: { value: values.shine },
        uFloorY: { value: room.floorY },
        uRoom: { value: new Vector4(centerX, centerZ, halfX, halfZ) },
        uBay: { value: new Vector2(...room.bayWidth) },
        uRows: { value: new Vector3(...rows) },
        uUnit: { value: room.unit },
        uWarm: { value: new Vector3(...warm) },
        uHouse: { value: new Vector2(...values.house) },
      },
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, room.floorY, centerZ);
  return floor;
}
