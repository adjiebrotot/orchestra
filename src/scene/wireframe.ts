import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  Scene,
  ShaderMaterial,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { Group, Material, Object3D, PerspectiveCamera, WebGLRenderer } from 'three';

import type { BodyBone, BodyMesh } from '@pawchestra/core/models/body-format.ts';
import type { InstrumentBone } from '@pawchestra/core/models/instruments/types.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { PlayerArmature } from './player.ts';

/**
 * The runtime helpers of the first download that the lazy wireframe chunk receives from
 * `StageScene` (design 7.2), so the lazy chunk splits no common chunk out of `index.js`.
 */
export interface WireframeTools {
  /** The ordered body bone names (`BODY_BONES`). */
  readonly bodyBones: readonly BodyBone[];
  /** The digit bone names of a hand rig (`DIGIT_BONES`). */
  readonly digitBones: readonly BodyBone[];
  /** Gives the index of a player bone in `BONE_NAMES`. */
  readonly boneIndex: (name: BoneName) => number;
  /** Gives the model and the current bone matrices of a player skinned mesh. */
  readonly armatureOf: (mesh: SkinnedMesh) => PlayerArmature | null;
}

/**
 * The colors and proportions of the wireframe viewport and its octahedral armature (design 2.8,
 * 4.5).
 */
export const WIREFRAME_LOOK = {
  /** The viewport background, in sRGB. */
  background: '#1e2127',
  /** The dark surface backing behind player wireframes, in sRGB. */
  playerFill: '#1a1e25',
  /** The dark surface backing behind stage and prop wireframes, in sRGB. */
  propFill: '#171a20',
  /** The wireframe edge color of the animal bodies, in sRGB. */
  bodyWire: '#7c92ad',
  /** The wireframe edge color of the instruments, in sRGB. */
  instrumentWire: '#cdb379',
  /** The wireframe edge color of the props and sheets, in sRGB. */
  propWire: '#6a798d',
  /** The wireframe edge color of the stage and podium, in sRGB. */
  stageWire: '#5b6b80',
  /** The translucent wireframe edge color of the venue around the stage, in sRGB. */
  venueWire: '#55647a',
  /** The opacity of the venue wireframe, so orbiting behind a wall or tree keeps the stage clear. */
  venueOpacity: 0.28,
  /** The opacity of the shaded octahedral bone faces. */
  boneOpacity: 0.86,
  /** The opacity of the crisp bone edge outlines. */
  boneEdgeOpacity: 0.98,
  /** The color of the center trunk, head, tail, and root bones, in sRGB. */
  centerBone: '#f0b84a',
  /** The color of the left-side bones, in sRGB. */
  leftBone: '#4eaaff',
  /** The color of the right-side bones, in sRGB. */
  rightBone: '#f26d5b',
  /** The color of the instrument, bow, mallet, baton, and slide bones, in sRGB. */
  instrumentBone: '#4bd989',
  /** The color of the dashed relationship lines between unconnected bones, in sRGB. */
  linkColor: '#dce5f2',
  /** The opacity of the dashed relationship lines. */
  linkOpacity: 0.85,
  /** The length of one dash cycle of a relationship line, in meters. */
  dashPeriod: 0.055,
  /** The position of the widest waist of an octahedral bone along its length, from 0 to 1. */
  waistAt: 0.12,
  /** The half-width of an octahedral bone as a share of its length. */
  waistRatio: 0.09,
  /** The smallest half-width of an octahedral bone, in meters. */
  minRadius: 0.003,
  /** The largest half-width of an octahedral bone, in meters. */
  maxRadius: 0.02,
  /** The radius of a joint sphere as a share of the half-width of its bone. */
  jointRatio: 0.85,
  /** The smallest radius of a joint sphere, in meters. */
  minJointRadius: 0.005,
  /** The largest radius of a joint sphere, in meters. */
  maxJointRadius: 0.018,
} as const;

/** The color group of one armature bone. */
type BoneGroup = 'center' | 'left' | 'right' | 'instrument';

/** The bind geometry and hierarchy links of one bone in a player armature. */
interface BoneSpec {
  /** The index of the bone matrix in `BodyPose.matrices`. */
  readonly matrixIndex: number;
  /** The bind head in model axes. */
  readonly head: Vec3;
  /** The bind tail in model axes. */
  readonly tail: Vec3;
  /**
   * The index in `BodyPose.matrices` of the connected child bone whose posed head gives the posed
   * tail of this bone, or -1 for a leaf bone whose tail moves with {@link BoneSpec.matrixIndex}.
   */
  readonly tailMatrix: number;
  /** The bind point that moves to the posed tail: the child head when connected, else `tail`. */
  readonly tailPoint: Vec3;
  /** A unit vector normal to the bind bone axis, which tracks the roll of the bone in each pose. */
  readonly ref: Vec3;
  /** The color group of the bone. */
  readonly group: BoneGroup;
  /**
   * The index in the player bone list of the parent bone for a dashed relationship line, or -1
   * when the bone starts at the tail of its parent or has no parent.
   */
  readonly linkParent: number;
  /** True when the relationship line starts at the tail of the parent bone, false at its head. */
  readonly linkFromTail: boolean;
  /** True when the bone draws a joint sphere at its tail. */
  readonly showTip: boolean;
}

/** The active scene objects that {@link WireframeRenderer.render} draws. */
export interface WireframeView {
  /** The 3D scene of the layout. */
  readonly scene: Scene;
  /** The venue group around the stage (`hall`, `christmas-town`, or `sunny-island`). */
  readonly hall: Group;
  /** The stage group, which holds the stage and podium mesh. */
  readonly stageGroup: Object3D;
  /** The merged props mesh and its child music sheets mesh. */
  readonly props: Object3D;
  /** The player skinned meshes, in the order of the scene. */
  readonly players: readonly SkinnedMesh[];
  /** The light effects and sky domes that write no depth. */
  readonly effects: readonly Object3D[];
}

/** The primary connected child of each body bone that continues a chain. */
const CONNECTED_CHILD: Readonly<Partial<Record<BodyBone, BodyBone>>> = {
  hips: 'spine',
  spine: 'spine1',
  spine1: 'chest',
  chest: 'neck',
  neck: 'head',
  clavicle_L: 'upper_arm_L',
  upper_arm_L: 'forearm_L',
  forearm_L: 'forearm_twist_L',
  forearm_twist_L: 'hand_L',
  hand_L: 'fingers_L',
  clavicle_R: 'upper_arm_R',
  upper_arm_R: 'forearm_R',
  forearm_R: 'forearm_twist_R',
  forearm_twist_R: 'hand_R',
  hand_R: 'fingers_R',
  thigh_L: 'shin_L',
  shin_L: 'foot_L',
  foot_L: 'toes_L',
  thigh_R: 'shin_R',
  shin_R: 'foot_R',
  foot_R: 'toes_R',
};

/** The core body bones shown in the armature before optional digit bones. */
const CORE_BODY_BONES: readonly BodyBone[] = [
  'root',
  'hips',
  'spine',
  'spine1',
  'chest',
  'neck',
  'head',
  'ear_L',
  'ear_R',
  'eye_L',
  'eye_R',
  'jaw',
  'clavicle_L',
  'upper_arm_L',
  'forearm_L',
  'forearm_twist_L',
  'hand_L',
  'fingers_L',
  'clavicle_R',
  'upper_arm_R',
  'forearm_R',
  'forearm_twist_R',
  'hand_R',
  'fingers_R',
  'thigh_L',
  'shin_L',
  'foot_L',
  'toes_L',
  'thigh_R',
  'shin_R',
  'foot_R',
  'toes_R',
  'tail',
  'tail_tip',
];

/** The instrument bones that can carry a piece in `PlayerModel.mesh`. */
const INSTRUMENT_BONES: readonly InstrumentBone[] = [
  'instrument',
  'bow',
  'malletL',
  'malletR',
  'baton',
  'slide',
];

/** The unconnected core body-bone links: `[child, parent, fromTail]`. */
const CORE_BODY_LINKS: readonly (readonly [BodyBone, BodyBone, boolean])[] = [
  ['hips', 'root', false],
  ['clavicle_L', 'chest', true],
  ['clavicle_R', 'chest', true],
  ['thigh_L', 'hips', false],
  ['thigh_R', 'hips', false],
  ['tail', 'hips', false],
  ['ear_L', 'head', false],
  ['ear_R', 'head', false],
  ['eye_L', 'head', false],
  ['eye_R', 'head', false],
  ['jaw', 'head', false],
];

/** The cached bone specifications for each player model. */
const specsByModel = new WeakMap<PlayerModel, readonly BoneSpec[]>();

/**
 * Gives the color group of a body bone.
 *
 * @param bone The bone name.
 * @returns `left`, `right`, or `center`.
 */
function bodyBoneGroup(bone: BodyBone): BoneGroup {
  if (bone.endsWith('_L')) {
    return 'left';
  }
  if (bone.endsWith('_R')) {
    return 'right';
  }
  return 'center';
}

/**
 * Computes a unit vector perpendicular to the axis from `head` to `tail`.
 *
 * @param head The bone head.
 * @param tail The bone tail.
 * @returns A unit reference axis normal to the bone axis.
 */
function bindReferenceAxis(head: Vec3, tail: Vec3): Vec3 {
  const dx = tail[0] - head[0];
  const dy = tail[1] - head[1];
  const dz = tail[2] - head[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) {
    return [1, 0, 0];
  }
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  // Pick the world axis farthest from the bone direction so the cross product stays stable.
  const ax = Math.abs(ux) < 0.8 ? 1 : 0;
  const ay = Math.abs(ux) < 0.8 ? 0 : 1;
  const cx = -uz * ay;
  const cy = uz * ax;
  const cz = ux * ay - uy * ax;
  const clen = Math.hypot(cx, cy, cz);
  return clen > 1e-6 ? [cx / clen, cy / clen, cz / clen] : [0, 0, 1];
}

/**
 * Estimates the bind tail of a leaf body bone from the vertices of the body mesh weighted to it.
 *
 * @param mesh The unpacked body mesh.
 * @param boneIdx The index of the bone in `BODY_BONES`.
 * @param head The bind head of the bone.
 * @param fallbackDir The fallback unit direction if no vertices are weighted to the bone.
 * @param fallbackLen The fallback bone length, in meters.
 * @param minLen The smallest permitted length, in meters.
 * @param maxLen The largest permitted length, in meters.
 * @returns The bind tail point.
 */
function bodyLeafTail(
  mesh: BodyMesh,
  boneIdx: number,
  head: Vec3,
  fallbackDir: Vec3,
  fallbackLen: number,
  minLen: number,
  maxLen: number,
): Vec3 {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let totalWeight = 0;
  const count = mesh.positions.length / 3;
  for (let v = 0; v < count; v++) {
    let w = 0;
    for (let k = 0; k < 4; k++) {
      if (mesh.joints[v * 4 + k] === boneIdx) {
        w += mesh.weights[v * 4 + k] ?? 0;
      }
    }
    if (w < 0.25) {
      continue;
    }
    sx += ((mesh.positions[v * 3] ?? 0) - head[0]) * w;
    sy += ((mesh.positions[v * 3 + 1] ?? 0) - head[1]) * w;
    sz += ((mesh.positions[v * 3 + 2] ?? 0) - head[2]) * w;
    totalWeight += w;
  }

  let ux = fallbackDir[0];
  let uy = fallbackDir[1];
  let uz = fallbackDir[2];
  let length = fallbackLen;
  const dirLen = Math.hypot(sx, sy, sz);
  if (totalWeight > 0 && dirLen > 1e-4) {
    ux = sx / dirLen;
    uy = sy / dirLen;
    uz = sz / dirLen;
    let maxProj = 0;
    for (let v = 0; v < count; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        if (mesh.joints[v * 4 + k] === boneIdx) {
          w += mesh.weights[v * 4 + k] ?? 0;
        }
      }
      if (w < 0.25) {
        continue;
      }
      const proj =
        ((mesh.positions[v * 3] ?? 0) - head[0]) * ux +
        ((mesh.positions[v * 3 + 1] ?? 0) - head[1]) * uy +
        ((mesh.positions[v * 3 + 2] ?? 0) - head[2]) * uz;
      if (proj > maxProj) {
        maxProj = proj;
      }
    }
    length = Math.min(maxLen, Math.max(minLen, maxProj * 0.9));
  }
  return [head[0] + ux * length, head[1] + uy * length, head[2] + uz * length];
}

/**
 * Estimates the bind tail of an active instrument bone from the corners of `PlayerModel.mesh`
 * skinned to it.
 *
 * @param model The player model.
 * @param bone The instrument bone name.
 * @returns The bind tail point, or `null` when the player model has no corner on this bone.
 */
function instrumentBoneTail(
  model: PlayerModel,
  bone: InstrumentBone,
  tools: WireframeTools,
): Vec3 | null {
  const idx = tools.boneIndex(bone);
  const head = model.skeleton.positions[idx];
  if (!head) {
    return null;
  }

  const bones = model.mesh.bones;
  const positions = model.mesh.positions;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let hits = 0;
  let farDistSq = 0;
  let fx = 0;
  let fy = 1;
  let fz = 0;
  for (let c = 0; c < bones.length; c++) {
    if (bones[c] !== idx) {
      continue;
    }
    const dx = (positions[c * 3] ?? 0) - head[0];
    const dy = (positions[c * 3 + 1] ?? 0) - head[1];
    const dz = (positions[c * 3 + 2] ?? 0) - head[2];
    sx += dx;
    sy += dy;
    sz += dz;
    hits += 1;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > farDistSq) {
      farDistSq = d2;
      fx = dx;
      fy = dy;
      fz = dz;
    }
  }
  if (hits === 0) {
    return null;
  }

  const meanX = sx / hits;
  const meanY = sy / hits;
  const meanZ = sz / hits;
  const meanLen = Math.hypot(meanX, meanY, meanZ);
  let ux = 0;
  let uy = 1;
  let uz = 0;
  if (meanLen > 0.02) {
    ux = meanX / meanLen;
    uy = meanY / meanLen;
    uz = meanZ / meanLen;
  } else if (farDistSq > 1e-6) {
    const farLen = Math.sqrt(farDistSq);
    ux = fx / farLen;
    uy = fy / farLen;
    uz = fz / farLen;
  }

  let maxProj = 0;
  for (let c = 0; c < bones.length; c++) {
    if (bones[c] !== idx) {
      continue;
    }
    const proj =
      ((positions[c * 3] ?? 0) - head[0]) * ux +
      ((positions[c * 3 + 1] ?? 0) - head[1]) * uy +
      ((positions[c * 3 + 2] ?? 0) - head[2]) * uz;
    if (proj > maxProj) {
      maxProj = proj;
    }
  }
  const maxLen = bone === 'instrument' ? 0.38 : 0.85;
  const length = Math.min(maxLen, Math.max(0.06, maxProj * 0.92));
  return [head[0] + ux * length, head[1] + uy * length, head[2] + uz * length];
}

/**
 * Computes the armature bone specifications for a player model once and caches them.
 *
 * @param model The player model.
 * @returns The ordered list of bones for the armature overlay.
 */
function armatureBonesOf(model: PlayerModel, tools: WireframeTools): readonly BoneSpec[] {
  const cached = specsByModel.get(model);
  if (cached) {
    return cached;
  }

  const { body, mesh } = model.bodyRig;
  const heads = body.heads;
  const shownBones: readonly BodyBone[] = [...CORE_BODY_BONES, ...tools.digitBones];
  const bodyLinks: readonly (readonly [BodyBone, BodyBone, boolean])[] = [
    ...CORE_BODY_LINKS,
    ...tools.digitBones.map(
      (digit) =>
        [
          digit,
          digit.endsWith('_L') ? ('fingers_L' as const) : ('fingers_R' as const),
          false,
        ] as const,
    ),
  ];
  const linkLookup = new Map<BodyBone, readonly [BodyBone, boolean]>(
    bodyLinks.map(([child, parent, fromTail]) => [child, [parent, fromTail]] as const),
  );
  const specIndexByBody = new Map<BodyBone, number>();
  const specs: BoneSpec[] = [];

  for (const name of shownBones) {
    const head = heads[name];
    if (!head) {
      continue;
    }
    const matrixIndex = tools.bodyBones.indexOf(name);
    let childName: BodyBone | undefined = CONNECTED_CHILD[name];
    if (name === 'tail' && heads.tail_tip) {
      childName = 'tail_tip';
    }
    const childHead = childName ? heads[childName] : undefined;
    let tail: Vec3;
    let tailMatrix = -1;
    let tailPoint: Vec3;
    let showTip = false;
    if (childName && childHead) {
      tail = childHead;
      tailMatrix = tools.bodyBones.indexOf(childName);
      tailPoint = childHead;
    } else if (name === 'root') {
      const len = Math.max(0.1, body.scale * 0.12);
      tail = [head[0], head[1], head[2] - len];
      tailPoint = tail;
      showTip = true;
    } else if (name === 'head') {
      const dx = body.headCenter[0] - head[0];
      const dy = body.headCenter[1] - head[1];
      const dz = body.headCenter[2] - head[2];
      const d = Math.hypot(dx, dy, dz);
      const len = body.headHeight * 0.85;
      tail =
        d > 1e-4
          ? [head[0] + (dx / d) * len, head[1] + (dy / d) * len, head[2] + (dz / d) * len]
          : [head[0], head[1] + len, head[2]];
      tailPoint = tail;
      showTip = true;
    } else if (name === 'fingers_L' || name === 'fingers_R') {
      tail = name === 'fingers_L' ? body.fingerTips.L : body.fingerTips.R;
      tailPoint = tail;
      showTip = true;
    } else if (name === 'eye_L' || name === 'eye_R') {
      const dir: Vec3 =
        name === 'eye_L'
          ? (body.eyes?.directions.L ?? [0, 0, -1])
          : (body.eyes?.directions.R ?? [0, 0, -1]);
      const len = Math.max(0.025, body.headHeight * 0.16);
      tail = [head[0] + dir[0] * len, head[1] + dir[1] * len, head[2] + dir[2] * len];
      tailPoint = tail;
      showTip = false;
    } else {
      const isDigit = name.startsWith('digit');
      const fallbackDir: Vec3 = name.startsWith('toes')
        ? [0, 0, -1]
        : name.startsWith('ear')
          ? [0, 1, 0]
          : name === 'jaw'
            ? [0, -0.3, -0.95]
            : [0, -0.4, 0.9];
      tail = bodyLeafTail(
        mesh,
        matrixIndex,
        head,
        fallbackDir,
        isDigit ? 0.04 : body.headHeight * 0.35,
        isDigit ? 0.02 : 0.03,
        isDigit ? 0.12 : body.scale * 0.45,
      );
      tailPoint = tail;
      showTip = true;
    }

    const link = linkLookup.get(name);
    const linkParent = link ? (specIndexByBody.get(link[0]) ?? -1) : -1;
    const linkFromTail = link ? link[1] : false;
    specIndexByBody.set(name, specs.length);
    specs.push({
      matrixIndex,
      head,
      tail,
      tailMatrix,
      tailPoint,
      ref: bindReferenceAxis(head, tail),
      group: bodyBoneGroup(name),
      linkParent,
      linkFromTail,
      showTip,
    });
  }

  let instrumentSpecIndex = -1;
  for (const name of INSTRUMENT_BONES) {
    const tail = instrumentBoneTail(model, name, tools);
    const idx = tools.boneIndex(name);
    const head = model.skeleton.positions[idx];
    if (!tail || !head) {
      continue;
    }
    let linkParent = -1;
    let linkFromTail = false;
    if (name === 'instrument') {
      const parentIsChest = model.skeleton.parents[idx] === tools.boneIndex('chest');
      linkParent = specIndexByBody.get(parentIsChest ? 'chest' : 'root') ?? -1;
    } else if (name === 'slide') {
      linkParent = instrumentSpecIndex;
    } else if (name === 'malletL') {
      linkParent = specIndexByBody.get('hand_L') ?? -1;
      linkFromTail = true;
    } else {
      linkParent = specIndexByBody.get('hand_R') ?? -1;
      linkFromTail = true;
    }
    if (name === 'instrument') {
      instrumentSpecIndex = specs.length;
    }
    specs.push({
      matrixIndex: tools.bodyBones.length + idx,
      head,
      tail,
      tailMatrix: -1,
      tailPoint: tail,
      ref: bindReferenceAxis(head, tail),
      group: 'instrument',
      linkParent,
      linkFromTail,
      showTip: true,
    });
  }

  specsByModel.set(model, specs);
  return specs;
}

/**
 * Builds the canonical Blender-style octahedral bone geometry from `(0, 0, 0)` to `(0, 1, 0)` with
 * flat face normals and a waist of unit half-width at `WIREFRAME_LOOK.waistAt`.
 *
 * @returns The non-indexed geometry of 8 triangular faces.
 */
function createOctahedronGeometry(): BufferGeometry {
  const w = WIREFRAME_LOOK.waistAt;
  const h: Vec3 = [0, 0, 0];
  const t: Vec3 = [0, 1, 0];
  const c0: Vec3 = [-1, w, -1];
  const c1: Vec3 = [1, w, -1];
  const c2: Vec3 = [1, w, 1];
  const c3: Vec3 = [-1, w, 1];
  const faces: readonly (readonly [Vec3, Vec3, Vec3])[] = [
    [h, c0, c1],
    [h, c1, c2],
    [h, c2, c3],
    [h, c3, c0],
    [t, c1, c0],
    [t, c2, c1],
    [t, c3, c2],
    [t, c0, c3],
  ];
  const positions = new Float32Array(faces.length * 9);
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    if (!face) {
      continue;
    }
    positions.set(face[0], f * 9);
    positions.set(face[1], f * 9 + 3);
    positions.set(face[2], f * 9 + 6);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The vertex shader for instanced studio-lit octahedral bones and joint spheres. */
const BONE_VERTEX = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vColor;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    local = instanceMatrix * local;
    mat3 im = mat3(instanceMatrix);
    n /= vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
    n = im * n;
  #endif
  vNormalView = normalize(normalMatrix * n);
  vColor = vec3(1.0);
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * local;
}
`;

/** The fragment shader for studio-lit octahedral bone faces and joint spheres. */
const BONE_FILL_FRAGMENT = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vColor;
uniform float uOpacity;
uniform float uLift;
void main() {
  vec3 n = normalize(vNormalView);
  float key = max(dot(n, normalize(vec3(0.35, 0.72, 0.60))), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.55, -0.15, 0.50))), 0.0);
  float rim = pow(1.0 - max(dot(n, vec3(0.0, 0.0, 1.0)), 0.0), 2.0) * 0.16;
  float shade = 0.36 + 0.52 * key + 0.16 * fill + rim;
  vec3 tint = mix(vColor, vec3(1.0), uLift);
  gl_FragColor = vec4(tint * shade, uOpacity);
  #include <colorspace_fragment>
}
`;

/** The fragment shader for animated venue meshes (such as flying gulls) in wireframe mode. */
const VENUE_ANIMATED_WIRE_FRAGMENT = /* glsl */ `
uniform vec3 uWireColor;
uniform float uWireOpacity;
void main() {
  gl_FragColor = vec4(uWireColor, uWireOpacity);
  #include <colorspace_fragment>
}
`;

/** The fragment shader for crisp bright octahedral bone edge outlines. */
const BONE_EDGE_FRAGMENT = /* glsl */ `
varying vec3 vColor;
uniform float uOpacity;
void main() {
  vec3 edge = mix(vColor, vec3(1.0), 0.32);
  gl_FragColor = vec4(edge, uOpacity);
  #include <colorspace_fragment>
}
`;

/** The vertex shader for dashed parent-child relationship lines. */
const LINK_VERTEX = /* glsl */ `
attribute float aDash;
varying float vDash;
void main() {
  vDash = aDash;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The fragment shader for dashed parent-child relationship lines. */
const LINK_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uPeriod;
varying float vDash;
void main() {
  if (fract(vDash / uPeriod) > 0.52) {
    discard;
  }
  gl_FragColor = vec4(uColor, uOpacity);
  #include <colorspace_fragment>
}
`;

/**
 * Gives the program-variant key of a player skinned mesh so each morph-target count gets its own
 * wireframe material pair without shader-program thrashing.
 *
 * @param mesh The player skinned mesh.
 * @returns The variant key.
 */
function playerVariantKey(mesh: SkinnedMesh): string {
  const morphs = mesh.geometry.morphAttributes['position']?.length ?? 0;
  return `skin:${morphs}`;
}

/** One fill and wireframe material pair for a player morph variant. */
interface PlayerWireMaterials {
  /** The dark surface backing material with polygon offset. */
  readonly fill: MeshBasicMaterial;
  /** The wireframe material that tints body and instrument edges apart. */
  readonly wire: MeshBasicMaterial;
}

/**
 * Creates a fill and wireframe material pair for one player skinned-mesh variant.
 *
 * @param bodyBoneCount The number of body bones before the player instrument bones.
 * @returns The material pair.
 */
function createPlayerWireMaterials(bodyBoneCount: number): PlayerWireMaterials {
  const fill = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.playerFill,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const wire = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.bodyWire,
    wireframe: true,
    depthWrite: false,
  });
  const instColor = new Color(WIREFRAME_LOOK.instrumentWire);
  const cutoff = (bodyBoneCount - 0.5).toFixed(1);
  wire.onBeforeCompile = (shader) => {
    shader.uniforms['uInstColor'] = { value: instColor };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vInstWire;')
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          '#ifdef USE_SKINNING',
          `\tvInstWire = step(${cutoff}, skinIndex.x);`,
          '#else',
          '\tvInstWire = 0.0;',
          '#endif',
        ].join('\n'),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uInstColor;\nvarying float vInstWire;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uInstColor, vInstWire);',
      );
  };
  wire.customProgramCacheKey = () => 'pawchestra-player-wire';
  return { fill, wire };
}

/** One vertex-animated venue mesh paired with its translucent wireframe shader material. */
interface AnimatedVenueMesh {
  /** The animated venue mesh, such as the circling gulls of the island. */
  readonly mesh: Mesh;
  /** The wireframe material that shares the mesh vertex shader and uniforms. */
  readonly wire: ShaderMaterial;
}

/** The classified opaque meshes of one layout scene, cached by scene. */
interface SceneWireMeshes {
  /** The stage and podium meshes. */
  readonly stage: readonly Mesh[];
  /** The props and sheet music meshes. */
  readonly props: readonly Mesh[];
  /** The venue meshes that receive the translucent venue wireframe material. */
  readonly venue: readonly Mesh[];
  /** The vertex-animated venue meshes (such as gulls) with their matching wireframe shaders. */
  readonly venueAnimated: readonly AnimatedVenueMesh[];
}

/**
 * Collects the opaque meshes of a subtree, skipping light effects and sky domes.
 *
 * @param root The subtree root.
 * @param effects The light effects to skip.
 * @returns The meshes.
 */
function collectMeshes(root: Object3D, effects: ReadonlySet<Object3D>): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh && !effects.has(object)) {
      out.push(object);
    }
  });
  return out;
}

/** Cached single-element material arrays for meshes whose `material` property is a 1-item list. */
const singleMaterialList = new WeakMap<Material, Material[]>();

/**
 * Assigns a replacement material to a mesh, keeping a material list for multi-group meshes.
 *
 * @param mesh The mesh.
 * @param replacement The replacement material.
 * @param own The original material of the mesh.
 */
function assignMaterial(mesh: Mesh, replacement: Material, own: Material | Material[]): void {
  if (!Array.isArray(own)) {
    mesh.material = replacement;
    return;
  }
  if (own.length === 1) {
    let list = singleMaterialList.get(replacement);
    if (!list) {
      list = [replacement];
      singleMaterialList.set(replacement, list);
    }
    mesh.material = list;
    return;
  }
  mesh.material = own.map(() => replacement);
}

/**
 * Renders the 3D scene in a Blender-style wireframe viewport with an octahedral bone armature
 * overlay drawn in front of the meshes (design 2.8, 4.5). All GPU resources are created only when
 * this renderer is instantiated, so normal shaded rendering pays zero cost.
 */
export class WireframeRenderer {
  /** The runtime helpers of the first download. */
  readonly #tools: WireframeTools;
  /** The separate scene that holds the instanced armature bones, joints, and relationship lines. */
  readonly #armatureScene = new Scene();
  /** The canonical octahedral bone geometry shared by bone faces and bone edges. */
  readonly #octahedron = createOctahedronGeometry();
  /** The joint sphere geometry. */
  readonly #jointGeometry = new IcosahedronGeometry(1, 1);
  /** The studio-lit material of the octahedral bone faces. */
  readonly #boneFillMaterial = new ShaderMaterial({
    vertexShader: BONE_VERTEX,
    fragmentShader: BONE_FILL_FRAGMENT,
    uniforms: { uOpacity: { value: WIREFRAME_LOOK.boneOpacity }, uLift: { value: 0 } },
    transparent: true,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  /** The bright edge-outline material of the octahedral bones. */
  readonly #boneEdgeMaterial = new ShaderMaterial({
    vertexShader: BONE_VERTEX,
    fragmentShader: BONE_EDGE_FRAGMENT,
    uniforms: { uOpacity: { value: WIREFRAME_LOOK.boneEdgeOpacity } },
    wireframe: true,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  /** The studio-lit material of the joint spheres. */
  readonly #jointMaterial = new ShaderMaterial({
    vertexShader: BONE_VERTEX,
    fragmentShader: BONE_FILL_FRAGMENT,
    uniforms: { uOpacity: { value: WIREFRAME_LOOK.boneEdgeOpacity }, uLift: { value: 0.24 } },
    transparent: true,
    depthTest: true,
    depthWrite: true,
  });
  /** The dashed-line material of the parent-child relationship lines. */
  readonly #linkMaterial = new ShaderMaterial({
    vertexShader: LINK_VERTEX,
    fragmentShader: LINK_FRAGMENT,
    uniforms: {
      uColor: { value: new Color(WIREFRAME_LOOK.linkColor) },
      uOpacity: { value: WIREFRAME_LOOK.linkOpacity },
      uPeriod: { value: WIREFRAME_LOOK.dashPeriod },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  /** The dark surface backing material of the stage and props. */
  readonly #propFill = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.propFill,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  /** The wireframe material of the stage and podium. */
  readonly #stageWire = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.stageWire,
    wireframe: true,
    depthWrite: false,
  });
  /** The wireframe material of the props and sheets. */
  readonly #propWire = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.propWire,
    wireframe: true,
    depthWrite: false,
  });
  /** The translucent wireframe material of the venue around the stage. */
  readonly #venueWire = new MeshBasicMaterial({
    color: WIREFRAME_LOOK.venueWire,
    wireframe: true,
    transparent: true,
    opacity: WIREFRAME_LOOK.venueOpacity,
    depthTest: true,
    depthWrite: false,
  });
  /** The fill and wireframe materials of the player skinned meshes, keyed by morph variant. */
  readonly #playerMaterials = new Map<string, PlayerWireMaterials>();
  /** The classified opaque meshes of each layout scene. */
  readonly #sceneCache = new WeakMap<Scene, SceneWireMeshes>();
  /** The animated venue wireframe materials created across layouts, for disposal. */
  readonly #animatedVenueMaterials: ShaderMaterial[] = [];
  /** The cached palette colors for the four bone groups. */
  readonly #groupColors: Readonly<Record<BoneGroup, Color>> = {
    center: new Color(WIREFRAME_LOOK.centerBone),
    left: new Color(WIREFRAME_LOOK.leftBone),
    right: new Color(WIREFRAME_LOOK.rightBone),
    instrument: new Color(WIREFRAME_LOOK.instrumentBone),
  };
  /** The instanced octahedral bone faces, resized when a scene has more bones. */
  #boneFill: InstancedMesh | null = null;
  /** The instanced octahedral bone edge outlines sharing `#boneFill`'s instance buffers. */
  #boneEdge: InstancedMesh | null = null;
  /** The instanced joint spheres. */
  #joints: InstancedMesh | null = null;
  /** The batched dashed relationship lines. */
  #links: LineSegments | null = null;
  /** The allocated capacity of `#boneFill` and `#boneEdge`. */
  #boneCapacity = 0;
  /** The allocated capacity of `#joints`. */
  #jointCapacity = 0;
  /** The allocated segment capacity of `#links`. */
  #linkCapacity = 0;
  /** The saved clear color of the renderer before a wireframe frame. */
  readonly #savedClearColor = new Color();
  /** The viewport clear color. */
  readonly #clearColor = new Color(WIREFRAME_LOOK.background);
  /** Scratch pose matrix for one bone in model axes. */
  readonly #boneMatrix = new Matrix4();
  /** Scratch pose matrix for a connected child bone in model axes. */
  readonly #childMatrix = new Matrix4();
  /** Scratch world-space matrix of one bone. */
  readonly #worldBone = new Matrix4();
  /** Scratch instance transform matrix. */
  readonly #instanceMatrix = new Matrix4();
  /** Scratch head point. */
  readonly #head = new Vector3();
  /** Scratch tail point. */
  readonly #tail = new Vector3();
  /** Scratch bone direction vector. */
  readonly #yAxis = new Vector3();
  /** Scratch bone perpendicular X axis. */
  readonly #xAxis = new Vector3();
  /** Scratch bone perpendicular Z axis. */
  readonly #zAxis = new Vector3();
  /** Scratch posed reference vector. */
  readonly #ref = new Vector3();
  /** Scratch posed bone heads of one player, for parent relationship lines. */
  #playerHeads: Float32Array = new Float32Array(0);
  /** Scratch posed bone tails of one player, for parent relationship lines. */
  #playerTails: Float32Array = new Float32Array(0);

  /**
   * Creates the wireframe and armature renderer.
   *
   * @param tools The runtime helpers of the first download (`WireframeTools`).
   */
  constructor(tools: WireframeTools) {
    this.#tools = tools;
  }

  /**
   * Renders one frame in wireframe mode with the octahedral bone armature overlay.
   *
   * @param renderer The WebGL2 renderer, with its render target already bound.
   * @param camera The camera of the frame.
   * @param view The scene objects of the layout.
   */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera, view: WireframeView): void {
    const meshes = this.#meshesOf(view);
    const savedClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.#savedClearColor);
    const savedShadows = renderer.shadowMap.autoUpdate;
    const savedTone = renderer.toneMapping;
    const savedAutoClear = renderer.autoClear;
    const savedEffectVis = view.effects.map((effect) => effect.visible);
    const savedHallVis = view.hall.visible;
    const savedStageMats = meshes.stage.map((mesh) => mesh.material);
    const savedPropMats = meshes.props.map((mesh) => mesh.material);
    const savedPlayerMats = view.players.map((mesh) => mesh.material);
    const savedVenueMats = meshes.venue.map((mesh) => mesh.material);
    const savedAnimatedMats = meshes.venueAnimated.map((entry) => entry.mesh.material);

    this.#updateArmature(view.players);

    try {
      renderer.setClearColor(this.#clearColor, 1);
      renderer.shadowMap.autoUpdate = false;
      renderer.toneMapping = NoToneMapping;
      for (const effect of view.effects) {
        effect.visible = false;
      }

      // Pass 1: dark viewport backing with polygon offset so front wireframes stay crisp.
      view.hall.visible = false;
      for (let i = 0; i < meshes.stage.length; i++) {
        const mesh = meshes.stage[i];
        const own = savedStageMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#propFill, own);
        }
      }
      for (let i = 0; i < meshes.props.length; i++) {
        const mesh = meshes.props[i];
        const own = savedPropMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#propFill, own);
        }
      }
      for (let i = 0; i < view.players.length; i++) {
        const mesh = view.players[i];
        const own = savedPlayerMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#playerMaterialsOf(mesh).fill, own);
        }
      }
      renderer.autoClear = true;
      renderer.render(view.scene, camera);

      // Pass 2: crisp front wireframes for stage, props, and players, plus translucent venue wire.
      view.hall.visible = savedHallVis;
      for (let i = 0; i < meshes.stage.length; i++) {
        const mesh = meshes.stage[i];
        const own = savedStageMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#stageWire, own);
        }
      }
      for (let i = 0; i < meshes.props.length; i++) {
        const mesh = meshes.props[i];
        const own = savedPropMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#propWire, own);
        }
      }
      for (let i = 0; i < view.players.length; i++) {
        const mesh = view.players[i];
        const own = savedPlayerMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#playerMaterialsOf(mesh).wire, own);
        }
      }
      for (let i = 0; i < meshes.venue.length; i++) {
        const mesh = meshes.venue[i];
        const own = savedVenueMats[i];
        if (mesh && own) {
          assignMaterial(mesh, this.#venueWire, own);
        }
      }
      for (const entry of meshes.venueAnimated) {
        entry.mesh.material = entry.wire;
      }
      renderer.autoClear = false;
      renderer.render(view.scene, camera);

      // Pass 3: octahedral bone armature rendered in front of meshes, depth-sorted against itself.
      if (this.#boneFill && this.#boneFill.count > 0) {
        renderer.clearDepth();
        renderer.render(this.#armatureScene, camera);
      }
    } finally {
      for (let i = 0; i < meshes.stage.length; i++) {
        const mesh = meshes.stage[i];
        const own = savedStageMats[i];
        if (mesh && own) {
          mesh.material = own;
        }
      }
      for (let i = 0; i < meshes.props.length; i++) {
        const mesh = meshes.props[i];
        const own = savedPropMats[i];
        if (mesh && own) {
          mesh.material = own;
        }
      }
      for (let i = 0; i < view.players.length; i++) {
        const mesh = view.players[i];
        const own = savedPlayerMats[i];
        if (mesh && own) {
          mesh.material = own;
        }
      }
      for (let i = 0; i < meshes.venue.length; i++) {
        const mesh = meshes.venue[i];
        const own = savedVenueMats[i];
        if (mesh && own) {
          mesh.material = own;
        }
      }
      for (let i = 0; i < meshes.venueAnimated.length; i++) {
        const entry = meshes.venueAnimated[i];
        const own = savedAnimatedMats[i];
        if (entry && own) {
          entry.mesh.material = own;
        }
      }
      view.hall.visible = savedHallVis;
      for (let i = 0; i < view.effects.length; i++) {
        const effect = view.effects[i];
        if (effect) {
          effect.visible = savedEffectVis[i] ?? true;
        }
      }
      renderer.setClearColor(this.#savedClearColor, savedClearAlpha);
      renderer.shadowMap.autoUpdate = savedShadows;
      renderer.toneMapping = savedTone;
      renderer.autoClear = savedAutoClear;
    }
  }

  /** Frees all GPU geometries and materials owned by the wireframe renderer. */
  dispose(): void {
    this.#octahedron.dispose();
    this.#jointGeometry.dispose();
    this.#boneFillMaterial.dispose();
    this.#boneEdgeMaterial.dispose();
    this.#jointMaterial.dispose();
    this.#linkMaterial.dispose();
    this.#propFill.dispose();
    this.#stageWire.dispose();
    this.#propWire.dispose();
    this.#venueWire.dispose();
    for (const pair of this.#playerMaterials.values()) {
      pair.fill.dispose();
      pair.wire.dispose();
    }
    this.#playerMaterials.clear();
    for (const material of this.#animatedVenueMaterials) {
      material.dispose();
    }
    this.#animatedVenueMaterials.length = 0;
    this.#disposeArmatureBuffers();
  }

  /**
   * Returns the classified opaque meshes of a layout scene, computing them once per scene.
   *
   * @param view The scene objects of the layout.
   * @returns The classified meshes.
   */
  #meshesOf(view: WireframeView): SceneWireMeshes {
    const cached = this.#sceneCache.get(view.scene);
    if (cached) {
      return cached;
    }

    const effects = new Set<Object3D>(view.effects);
    const allVenue = collectMeshes(view.hall, effects);
    const venue: Mesh[] = [];
    const venueAnimated: AnimatedVenueMesh[] = [];
    for (const mesh of allVenue) {
      if (mesh.name === 'gulls' && mesh.material instanceof ShaderMaterial) {
        const wire = new ShaderMaterial({
          vertexShader: mesh.material.vertexShader,
          fragmentShader: VENUE_ANIMATED_WIRE_FRAGMENT,
          uniforms: {
            ...mesh.material.uniforms,
            uWireColor: { value: new Color(WIREFRAME_LOOK.venueWire) },
            uWireOpacity: { value: WIREFRAME_LOOK.venueOpacity },
          },
          wireframe: true,
          transparent: true,
          depthTest: true,
          depthWrite: false,
          side: mesh.material.side,
          vertexColors: mesh.material.vertexColors,
        });
        this.#animatedVenueMaterials.push(wire);
        venueAnimated.push({ mesh, wire });
      } else {
        venue.push(mesh);
      }
    }
    const entry: SceneWireMeshes = {
      stage: collectMeshes(view.stageGroup, effects),
      props: collectMeshes(view.props, effects),
      venue,
      venueAnimated,
    };
    this.#sceneCache.set(view.scene, entry);
    return entry;
  }

  /**
   * Returns the fill and wireframe material pair for one player mesh morph variant.
   *
   * @param mesh The player skinned mesh.
   * @returns The material pair.
   */
  #playerMaterialsOf(mesh: SkinnedMesh): PlayerWireMaterials {
    const key = playerVariantKey(mesh);
    let pair = this.#playerMaterials.get(key);
    if (!pair) {
      pair = createPlayerWireMaterials(this.#tools.bodyBones.length);
      this.#playerMaterials.set(key, pair);
    }
    return pair;
  }

  /**
   * Ensures the instanced armature buffers have enough capacity for the visible players.
   *
   * @param bones The required bone instance count.
   * @param joints The required joint sphere count.
   * @param links The required relationship line segment count.
   */
  #ensureCapacity(bones: number, joints: number, links: number): void {
    if (bones > this.#boneCapacity) {
      if (this.#boneFill) {
        this.#armatureScene.remove(this.#boneFill);
        this.#boneFill.dispose();
      }
      if (this.#boneEdge) {
        this.#armatureScene.remove(this.#boneEdge);
        this.#boneEdge.dispose();
      }
      const cap = Math.max(bones, 128);
      const fill = new InstancedMesh(this.#octahedron, this.#boneFillMaterial, cap);
      fill.frustumCulled = false;
      fill.renderOrder = 1;
      fill.instanceMatrix.setUsage(DynamicDrawUsage);
      // Allocate the instance color buffer upfront so both meshes share it.
      fill.setColorAt(0, this.#groupColors.center);
      if (fill.instanceColor) {
        fill.instanceColor.setUsage(DynamicDrawUsage);
      }
      const edge = new InstancedMesh(this.#octahedron, this.#boneEdgeMaterial, cap);
      edge.frustumCulled = false;
      edge.renderOrder = 2;
      edge.instanceMatrix = fill.instanceMatrix;
      edge.instanceColor = fill.instanceColor;
      this.#armatureScene.add(fill, edge);
      this.#boneFill = fill;
      this.#boneEdge = edge;
      this.#boneCapacity = cap;
    }

    if (joints > this.#jointCapacity) {
      if (this.#joints) {
        this.#armatureScene.remove(this.#joints);
        this.#joints.dispose();
      }
      const cap = Math.max(joints, 192);
      const sphere = new InstancedMesh(this.#jointGeometry, this.#jointMaterial, cap);
      sphere.frustumCulled = false;
      sphere.renderOrder = 3;
      sphere.instanceMatrix.setUsage(DynamicDrawUsage);
      sphere.setColorAt(0, this.#groupColors.center);
      if (sphere.instanceColor) {
        sphere.instanceColor.setUsage(DynamicDrawUsage);
      }
      this.#armatureScene.add(sphere);
      this.#joints = sphere;
      this.#jointCapacity = cap;
    }

    if (links > this.#linkCapacity) {
      if (this.#links) {
        this.#armatureScene.remove(this.#links);
        this.#links.geometry.dispose();
      }
      const cap = Math.max(links, 128);
      const geometry = new BufferGeometry();
      const pos = new BufferAttribute(new Float32Array(cap * 6), 3);
      pos.setUsage(DynamicDrawUsage);
      const dash = new BufferAttribute(new Float32Array(cap * 2), 1);
      dash.setUsage(DynamicDrawUsage);
      geometry.setAttribute('position', pos);
      geometry.setAttribute('aDash', dash);
      const segments = new LineSegments(geometry, this.#linkMaterial);
      segments.frustumCulled = false;
      segments.renderOrder = 0;
      this.#armatureScene.add(segments);
      this.#links = segments;
      this.#linkCapacity = cap;
    }
  }

  /**
   * Updates the instanced bone, joint, and relationship-line buffers from the posed visible
   * players of the current frame.
   *
   * @param players The player skinned meshes of the scene.
   */
  #updateArmature(players: readonly SkinnedMesh[]): void {
    let needBones = 0;
    let needJoints = 0;
    let needLinks = 0;
    let maxPlayerBones = 0;
    for (const mesh of players) {
      if (!mesh.visible) {
        continue;
      }
      const source = this.#tools.armatureOf(mesh);
      if (!source) {
        continue;
      }
      const specs = armatureBonesOf(source.model, this.#tools);
      maxPlayerBones = Math.max(maxPlayerBones, specs.length);
      for (const spec of specs) {
        needBones += 1;
        needJoints += spec.showTip ? 2 : 1;
        if (spec.linkParent >= 0) {
          needLinks += 1;
        }
      }
    }

    if (needBones === 0) {
      if (this.#boneFill) {
        this.#boneFill.count = 0;
      }
      if (this.#boneEdge) {
        this.#boneEdge.count = 0;
      }
      if (this.#joints) {
        this.#joints.count = 0;
      }
      if (this.#links) {
        this.#links.geometry.setDrawRange(0, 0);
      }
      return;
    }

    this.#ensureCapacity(needBones, needJoints, needLinks);
    if (this.#playerHeads.length < maxPlayerBones * 3) {
      this.#playerHeads = new Float32Array(maxPlayerBones * 3);
      this.#playerTails = new Float32Array(maxPlayerBones * 3);
    }

    const boneFill = this.#boneFill;
    const boneEdge = this.#boneEdge;
    const joints = this.#joints;
    const links = this.#links;
    if (!boneFill || !boneEdge || !joints || !links) {
      return;
    }

    const linkPosAttr = links.geometry.getAttribute('position');
    const linkDashAttr = links.geometry.getAttribute('aDash');
    if (
      !(linkPosAttr instanceof BufferAttribute) ||
      !(linkDashAttr instanceof BufferAttribute) ||
      !(linkPosAttr.array instanceof Float32Array) ||
      !(linkDashAttr.array instanceof Float32Array)
    ) {
      return;
    }
    const linkPos = linkPosAttr.array;
    const linkDash = linkDashAttr.array;

    let boneCount = 0;
    let jointCount = 0;
    let linkCount = 0;

    for (const mesh of players) {
      if (!mesh.visible) {
        continue;
      }
      const source = this.#tools.armatureOf(mesh);
      if (!source) {
        continue;
      }
      const specs = armatureBonesOf(source.model, this.#tools);
      const matrices = source.matrices;
      const world = mesh.matrixWorld;

      for (let s = 0; s < specs.length; s++) {
        const spec = specs[s];
        if (!spec) {
          continue;
        }
        this.#boneMatrix.fromArray(matrices, spec.matrixIndex * 16);
        this.#worldBone.multiplyMatrices(world, this.#boneMatrix);
        this.#head.set(spec.head[0], spec.head[1], spec.head[2]).applyMatrix4(this.#worldBone);
        if (spec.tailMatrix >= 0) {
          this.#childMatrix.fromArray(matrices, spec.tailMatrix * 16);
          this.#tail
            .set(spec.tailPoint[0], spec.tailPoint[1], spec.tailPoint[2])
            .applyMatrix4(this.#childMatrix)
            .applyMatrix4(world);
        } else {
          this.#tail
            .set(spec.tailPoint[0], spec.tailPoint[1], spec.tailPoint[2])
            .applyMatrix4(this.#worldBone);
        }
        this.#playerHeads[s * 3] = this.#head.x;
        this.#playerHeads[s * 3 + 1] = this.#head.y;
        this.#playerHeads[s * 3 + 2] = this.#head.z;
        this.#playerTails[s * 3] = this.#tail.x;
        this.#playerTails[s * 3 + 1] = this.#tail.y;
        this.#playerTails[s * 3 + 2] = this.#tail.z;

        this.#yAxis.subVectors(this.#tail, this.#head);
        const length = this.#yAxis.length();
        if (length < 1e-4) {
          continue;
        }
        const radius = Math.min(
          WIREFRAME_LOOK.maxRadius,
          Math.max(WIREFRAME_LOOK.minRadius, length * WIREFRAME_LOOK.waistRatio),
        );
        this.#yAxis.divideScalar(length);
        this.#ref.set(spec.ref[0], spec.ref[1], spec.ref[2]).transformDirection(this.#worldBone);
        this.#xAxis.crossVectors(this.#yAxis, this.#ref);
        if (this.#xAxis.lengthSq() < 1e-6) {
          this.#ref.set(
            Math.abs(this.#yAxis.x) < 0.8 ? 1 : 0,
            Math.abs(this.#yAxis.x) < 0.8 ? 0 : 1,
            0,
          );
          this.#xAxis.crossVectors(this.#yAxis, this.#ref);
        }
        this.#xAxis.normalize();
        this.#zAxis.crossVectors(this.#xAxis, this.#yAxis);

        const e = this.#instanceMatrix.elements;
        e[0] = this.#xAxis.x * radius;
        e[1] = this.#xAxis.y * radius;
        e[2] = this.#xAxis.z * radius;
        e[3] = 0;
        e[4] = this.#yAxis.x * length;
        e[5] = this.#yAxis.y * length;
        e[6] = this.#yAxis.z * length;
        e[7] = 0;
        e[8] = this.#zAxis.x * radius;
        e[9] = this.#zAxis.y * radius;
        e[10] = this.#zAxis.z * radius;
        e[11] = 0;
        e[12] = this.#head.x;
        e[13] = this.#head.y;
        e[14] = this.#head.z;
        e[15] = 1;

        const color = this.#groupColors[spec.group];
        boneFill.setMatrixAt(boneCount, this.#instanceMatrix);
        boneFill.setColorAt(boneCount, color);
        boneCount += 1;

        const jointRadius = Math.min(
          WIREFRAME_LOOK.maxJointRadius,
          Math.max(WIREFRAME_LOOK.minJointRadius, radius * WIREFRAME_LOOK.jointRatio),
        );
        this.#writeSphereInstance(joints, jointCount, this.#head, jointRadius, color);
        jointCount += 1;

        if (spec.showTip) {
          this.#writeSphereInstance(joints, jointCount, this.#tail, jointRadius * 0.78, color);
          jointCount += 1;
        }

        if (spec.linkParent >= 0) {
          const from = spec.linkFromTail ? this.#playerTails : this.#playerHeads;
          const p = spec.linkParent * 3;
          const px = from[p] ?? 0;
          const py = from[p + 1] ?? 0;
          const pz = from[p + 2] ?? 0;
          const dist = Math.hypot(this.#head.x - px, this.#head.y - py, this.#head.z - pz);
          if (dist > 1e-3) {
            const offset = linkCount * 6;
            linkPos[offset] = px;
            linkPos[offset + 1] = py;
            linkPos[offset + 2] = pz;
            linkPos[offset + 3] = this.#head.x;
            linkPos[offset + 4] = this.#head.y;
            linkPos[offset + 5] = this.#head.z;
            linkDash[linkCount * 2] = 0;
            linkDash[linkCount * 2 + 1] = dist;
            linkCount += 1;
          }
        }
      }
    }

    boneFill.count = boneCount;
    boneEdge.count = boneCount;
    boneFill.instanceMatrix.needsUpdate = true;
    if (boneFill.instanceColor) {
      boneFill.instanceColor.needsUpdate = true;
    }
    joints.count = jointCount;
    joints.instanceMatrix.needsUpdate = true;
    if (joints.instanceColor) {
      joints.instanceColor.needsUpdate = true;
    }
    linkPosAttr.needsUpdate = true;
    linkDashAttr.needsUpdate = true;
    links.geometry.setDrawRange(0, linkCount * 2);
  }

  /**
   * Writes one joint sphere instance into the instanced sphere mesh.
   *
   * @param mesh The instanced sphere mesh.
   * @param index The instance index.
   * @param center The sphere center in world axes.
   * @param radius The sphere radius, in meters.
   * @param color The color of the joint.
   */
  #writeSphereInstance(
    mesh: InstancedMesh,
    index: number,
    center: Vector3,
    radius: number,
    color: Color,
  ): void {
    const e = this.#instanceMatrix.elements;
    e[0] = radius;
    e[1] = 0;
    e[2] = 0;
    e[3] = 0;
    e[4] = 0;
    e[5] = radius;
    e[6] = 0;
    e[7] = 0;
    e[8] = 0;
    e[9] = 0;
    e[10] = radius;
    e[11] = 0;
    e[12] = center.x;
    e[13] = center.y;
    e[14] = center.z;
    e[15] = 1;
    mesh.setMatrixAt(index, this.#instanceMatrix);
    mesh.setColorAt(index, color);
  }

  /** Frees the instanced armature meshes and line geometry. */
  #disposeArmatureBuffers(): void {
    if (this.#boneFill) {
      this.#armatureScene.remove(this.#boneFill);
      this.#boneFill.dispose();
      this.#boneFill = null;
    }
    if (this.#boneEdge) {
      this.#armatureScene.remove(this.#boneEdge);
      this.#boneEdge.dispose();
      this.#boneEdge = null;
    }
    if (this.#joints) {
      this.#armatureScene.remove(this.#joints);
      this.#joints.dispose();
      this.#joints = null;
    }
    if (this.#links) {
      this.#armatureScene.remove(this.#links);
      this.#links.geometry.dispose();
      this.#links = null;
    }
    this.#boneCapacity = 0;
    this.#jointCapacity = 0;
    this.#linkCapacity = 0;
  }
}
