import { Color, ShaderChunk, Vector3 } from 'three';
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';

import { FINISH_ORDER } from '@pawchestra/core/models/mesh.ts';
import type { Body, BodyMesh } from '@pawchestra/core/models/body-format.ts';

/**
 * The eye light of the players (design 4.5): a lamp beside the camera that only the `eye` finish
 * sees. The stage lamps give the eyes no clear highlight from the front or from the app camera.
 */
export const EYE_LIGHT_LOOK = {
  /**
   * The direction from the eye to the lamp, in the axes of the camera: x to the right, y up, z
   * toward the camera. The highlight sits a little up and to the left of the open middle of each
   * eye, as on the bead eyes.
   */
  direction: [-0.6, 0.7, 1],
  /** In sRGB. */
  color: '#fff4e6',
  /** In linear values, before the pool of the stage lights. */
  strength: 2.5,
  /** With the GGX alpha of three.js (the square of the roughness). */
  roughness: 0.25,
  /**
   * The share by which the middle of the highlight turns from the mirror direction to the axis of
   * the eye. The eyes of a rabbit face about 50° to the side, so in a front view the mirror point
   * of a lamp at the camera lies behind the rim of the socket.
   */
  pull: 0.5,
  /**
   * The angles in degrees between the normal of a pixel and the axis of its eye: the highlight has
   * its full light up to the first angle and no light from the second angle. The socket hides the
   * ball from about 40° to 60° from the axis, so the highlight fades before the rim cuts it.
   */
  fade: [35, 60],
} as const;

const EYE_FINISH = FINISH_ORDER.indexOf('eye');

interface EyeUniforms {
  /**
   * The unit axis of each eye in the bind of the body: the eye on the +x side, then the eye on
   * the -x side. A flat array lets three.js upload it with no copy.
   */
  readonly uEyeAxis: { value: Float32Array };
  /** The middle of the sphere of each eye in the bind of the body, in the same order. */
  readonly uEyeMiddle: { value: Float32Array };
}

interface EyeBalls {
  /** The unit axis of the eye on the +x side, then of the eye on the -x side. */
  readonly axes: Float32Array;
  /** The middle of the sphere of each eye, in meters, in the same order. */
  readonly middles: Float32Array;
}

/**
 * Solves a linear system of 4 equations by Gauss elimination with the largest pivot. The call
 * changes `m` and `v`.
 */
function solve4(m: number[], v: number[]): number[] {
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let row = col + 1; row < 4; row++) {
      if (Math.abs(m[row * 4 + col] ?? 0) > Math.abs(m[pivot * 4 + col] ?? 0)) {
        pivot = row;
      }
    }
    const top = m[pivot * 4 + col] ?? 0;
    if (Math.abs(top) < 1e-12) {
      throw new Error('The eyeball vertices do not fit one sphere.');
    }
    for (let k = 0; k < 4; k++) {
      [m[col * 4 + k], m[pivot * 4 + k]] = [m[pivot * 4 + k] ?? 0, m[col * 4 + k] ?? 0];
    }
    [v[col], v[pivot]] = [v[pivot] ?? 0, v[col] ?? 0];
    for (let row = 0; row < 4; row++) {
      const factor = row === col ? 0 : (m[row * 4 + col] ?? 0) / top;
      for (let k = 0; k < 4; k++) {
        m[row * 4 + k] = (m[row * 4 + k] ?? 0) - factor * (m[col * 4 + k] ?? 0);
      }
      v[row] = (v[row] ?? 0) - factor * (v[col] ?? 0);
    }
  }
  return v.map((value, i) => value / (m[i * 4 + i] ?? 1));
}

/**
 * Calculates the axis (vector area) and the sphere middle (least squares) of each eyeball in the
 * bind of a body, as `own_eyes_of()` of `tools/rig/blender/export_rig.py` fits the eye bone.
 */
function eyeBallsOf(body: Body, mesh: BodyMesh): EyeBalls {
  const { positions, corners } = mesh;
  const sums = [new Vector3(), new Vector3()];
  const vertices = [new Set<number>(), new Set<number>()];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (const t of body.eyeballs ?? []) {
    const ids = [corners[t * 3] ?? 0, corners[t * 3 + 1] ?? 0, corners[t * 3 + 2] ?? 0] as const;
    a.fromArray(positions, ids[0] * 3);
    b.fromArray(positions, ids[1] * 3);
    c.fromArray(positions, ids[2] * 3);
    const side = a.x + b.x + c.x >= 0 ? 0 : 1;
    b.sub(a);
    c.sub(a);
    sums[side]?.add(b.cross(c));
    for (const id of ids) {
      vertices[side]?.add(id);
    }
  }
  if (vertices.some((list) => list.size === 0)) {
    throw new Error('The body has no eyeball triangles on one side.');
  }

  const axes = new Float32Array(6);
  const middles = new Float32Array(6);
  for (const [i, sum] of sums.entries()) {
    sum.normalize().toArray(axes, i * 3);
    // The sphere |p - m|^2 = r^2 is linear in m and d = r^2 - |m|^2: 2 p.m + d = |p|^2.
    const m = Array.from({ length: 16 }, () => 0);
    const v = [0, 0, 0, 0];
    for (const id of vertices[i] ?? []) {
      const p = [positions[id * 3] ?? 0, positions[id * 3 + 1] ?? 0, positions[id * 3 + 2] ?? 0];
      const row = [2 * (p[0] ?? 0), 2 * (p[1] ?? 0), 2 * (p[2] ?? 0), 1];
      const right = p.reduce((total, x) => total + x * x, 0);
      for (let j = 0; j < 4; j++) {
        for (let k = 0; k < 4; k++) {
          m[j * 4 + k] = (m[j * 4 + k] ?? 0) + (row[j] ?? 0) * (row[k] ?? 0);
        }
        v[j] = (v[j] ?? 0) + (row[j] ?? 0) * right;
      }
    }
    middles.set(solve4(m, v).slice(0, 3), i * 3);
  }
  return { axes, middles };
}

/**
 * Gives the fragment GLSL of the eye light, reading {@link EYE_LIGHT_LOOK} at each compile so the
 * look override reaches it. It uses the normal of the true sphere of the eye so the highlight
 * stays round on the few faces of the ball. `pool` is the pool factor or `'1.0'`.
 */
function eyeFragment(pool: string): string {
  const { direction, color, strength, roughness, pull, fade } = EYE_LIGHT_LOOK;
  const [x, y, z] = direction.map((value) => value.toFixed(4));
  const { r, g, b } = new Color(color);
  const alpha2 = roughness ** 4;
  const cosine = (deg: number): string => Math.cos((deg * Math.PI) / 180).toFixed(4);
  const count = FINISH_ORDER.length.toFixed(1);
  return /* glsl */ `
if (abs(vRoughnessMapUv.x * ${count} - ${(EYE_FINISH + 0.5).toFixed(1)}) < 0.25) {
  vec3 eyeAxis = normalize(vEyeAxis);
  vec3 eyeNormal = normalize(-vViewPosition - vEyeMiddle);
  vec3 eyeMirror = normalize(normalize(vec3(${x}, ${y}, ${z})) + geometryViewDir);
  vec3 eyeHalf = normalize(mix(eyeMirror, eyeAxis, ${pull.toFixed(4)}));
  float eyeTurn = saturate(dot(eyeNormal, eyeHalf));
  float eyeLobe = ${alpha2.toFixed(6)} / (eyeTurn * eyeTurn * (${alpha2.toFixed(6)} - 1.0) + 1.0);
  float eyeFade = smoothstep(${cosine(fade[1])}, ${cosine(fade[0])}, dot(eyeNormal, eyeAxis));
  float eyeLight = ${strength.toFixed(4)} * eyeLobe * eyeLobe * eyeFade * ${pool};
  reflectedLight.directSpecular += vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)}) * eyeLight;
}
`;
}

/**
 * The vertex GLSL of the eye light, in view space. Each eyeball vertex follows the head alone, so
 * the skin moves the axis and the middle with the head.
 */
const EYE_VERTEX = /* glsl */ `
vec3 eyeAxisObject = position.x >= 0.0 ? uEyeAxis[0] : uEyeAxis[1];
vec3 eyeMiddleObject = position.x >= 0.0 ? uEyeMiddle[0] : uEyeMiddle[1];
#ifdef USE_SKINNING
  eyeAxisObject = (skinMatrix * vec4(eyeAxisObject, 0.0)).xyz;
  eyeMiddleObject = (skinMatrix * vec4(eyeMiddleObject, 1.0)).xyz;
#endif
vEyeAxis = normalMatrix * eyeAxisObject;
vEyeMiddle = (modelViewMatrix * vec4(eyeMiddleObject, 1.0)).xyz;
`;

const EYE_VARYINGS = 'varying vec3 vEyeAxis;\nvarying vec3 vEyeMiddle;';

/**
 * Adds the eye light to a standard material shader in `onBeforeCompile`, after the patch of the
 * shared material and `addLightPool()`.
 */
function addEyeLight(shader: WebGLProgramParametersWithUniforms, uniforms: EyeUniforms): void {
  if (
    !shader.fragmentShader.includes('#include <lights_fragment_end>') ||
    !shader.vertexShader.includes('#include <skinnormal_vertex>') ||
    !ShaderChunk.lights_fragment_begin.includes('vec3 geometryViewDir') ||
    !ShaderChunk.lights_fragment_begin.includes('vec3 geometryNormal')
  ) {
    throw new Error('The shader has no light or skin chunk of three.js. Update addEyeLight().');
  }
  shader.uniforms['uEyeAxis'] = uniforms.uEyeAxis;
  shader.uniforms['uEyeMiddle'] = uniforms.uEyeMiddle;
  const pool = shader.fragmentShader.includes('float lightPool ') ? 'lightPool' : '1.0';
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform vec3 uEyeAxis[2];\nuniform vec3 uEyeMiddle[2];\n' + EYE_VARYINGS,
    )
    .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>\n${EYE_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${EYE_VARYINGS}`)
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>\n${eyeFragment(pool)}`,
    );
}

const materials = new WeakMap<MeshStandardMaterial, WeakMap<Body, MeshStandardMaterial>>();

/**
 * Gives a cached copy of `base` with {@link addEyeLight} for a body with `Body.eyeballs` (design
 * 4.5).
 */
export function eyeLightMaterial(
  base: MeshStandardMaterial,
  body: Body,
  mesh: BodyMesh,
): MeshStandardMaterial {
  let byBody = materials.get(base);
  if (!byBody) {
    byBody = new WeakMap();
    materials.set(base, byBody);
  }
  let material = byBody.get(body);
  if (!material) {
    const { axes, middles } = eyeBallsOf(body, mesh);
    const uniforms: EyeUniforms = { uEyeAxis: { value: axes }, uEyeMiddle: { value: middles } };
    const copy = base.clone();
    copy.onBeforeCompile = (shader, renderer) => {
      base.onBeforeCompile(shader, renderer);
      addEyeLight(shader, uniforms);
    };
    copy.customProgramCacheKey = () => `${base.customProgramCacheKey()} eyeLight`;
    // oxlint-disable-next-line typescript/unbound-method -- the hook of a map copy reads no `this`.
    copy.onBeforeRender = base.onBeforeRender;
    byBody.set(body, copy);
    material = copy;
  }
  return material;
}
