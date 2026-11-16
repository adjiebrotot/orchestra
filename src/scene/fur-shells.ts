import {
  BufferAttribute,
  DataTexture,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGFormat,
  Frustum,
  Matrix4,
  RepeatWrapping,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three';
import type {
  BufferGeometry,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  WebGLProgramParametersWithUniforms,
} from 'three';

import { smoothstep } from '../math.ts';
import { BODY_BONES } from '../models/body-format.ts';
import { FINISH_ORDER } from '../models/mesh.ts';
import type { SpeciesId } from '../models/species.ts';
import { mulberry32 } from '../pose/random.ts';
import { POSE_CULL } from './pose-cull.ts';
import type { PoseCull } from './pose-cull.ts';

/**
 * The shell fur of the close shots (design 4.5, "Shell fur"). A shell is a copy of the fur faces,
 * pushed out along the normal, that draws only the strand tips at its height. All shells of one
 * body draw in one instanced call.
 */
export const FUR_SHELLS = {
  /** The full number of shells of a body. */
  count: 16,
  /** The fur length at the full length factor, in meters. */
  length: 0.02,
  /** The drop of the shell tips under gravity, as a part of the length at the outer shell. */
  droop: 0.25,
  /** The bend of the strands toward down along the surface, at the outer shell. */
  lean: 0.9,
  /** The tone of the strand roots, as a factor of the fur color. The tips keep the color. */
  rootTone: 0.55,
  /** The exponent of the ramp of the tone from the root to the tip. */
  rootGamma: 1.2,
  /** The change of the tone between strands: 0 gives one tone to all strands. */
  variation: 0.3,
  /** The side of one tile of the strand map on the fur, in meters. */
  tile: 0.09,
  /** The side of the strand map, in texels. */
  mapSize: 512,
  /** The number of strands in one tile of the strand map. */
  strands: 5200,
  /** The radius of one strand in the strand map, in texels. */
  radius: 4.2,
  /** The sharpness of a strand tip: a larger value gives a flatter top and a sharper edge. */
  sharp: 1.6,
  /** The seed of the strand map. */
  seed: 7,
  /** The mip bias of the strand map: a negative value keeps the strands sharp at a distance. */
  lodBias: -0.25,
  /**
   * The number of edges over which the fur grows from no length to its full length, from the
   * faces with no fur: the eyes, the nose, the lids, and the skin.
   */
  ramp: 3,
  /**
   * The length factor of the fur on the head, the ears, and the jaw. A real animal has short fur
   * on its head. The skin weights blend the factor into the neck.
   */
  head: 0.3,
  /**
   * The projected height of a body, as a part of the image height, at which its shells start to
   * grow and at which they have their full length. The fade grows the fur in, so the free camera
   * shows no pop.
   */
  fade: [0.4, 0.6],
  /** The largest number of bodies with shells in one frame. The cost grows with each body. */
  maxPlayers: 3,
  /** The length factor of each species with little or no fur. Each other species gets 1. */
  species: {
    elephant: 0,
    hippo: 0,
    pig: 0,
    rhino: 0,
    penguin: 0,
    mannequin: 0,
  } satisfies Partial<Record<SpeciesId, number>>,
} as const;

/** The shell mesh of each body mesh, and its own uniforms. */
interface BodyShells {
  /** The shell mesh, a child of the body mesh. */
  readonly mesh: SkinnedMesh;
  /** The uniforms of the shell material of the body. */
  readonly uniforms: ShellUniforms;
}

/** The uniforms of the shell material of one body. */
interface ShellUniforms {
  /** The fur growth of the body in this frame: 0 shows no fur, 1 the full length. */
  readonly uShellFade: { value: number };
  /** The number of shells. */
  readonly uShellCount: { value: number };
  /** The fur length of the body, in meters. */
  readonly uShellLength: { value: number };
  /** The tiles of the strand map for each unit of the texture points of the body. */
  readonly uShellTiling: { value: number };
  /** The strand map ({@link strandMap}). */
  readonly uStrandMap: { value: DataTexture };
  /** The droop of the tips ({@link FUR_SHELLS}). */
  readonly uShellDroop: { value: number };
  /** The lean of the strands ({@link FUR_SHELLS}). */
  readonly uShellLean: { value: number };
  /** The tone of the roots ({@link FUR_SHELLS}). */
  readonly uShellRoot: { value: number };
  /** The exponent of the root tone ({@link FUR_SHELLS}). */
  readonly uShellGamma: { value: number };
  /** The tone change between strands ({@link FUR_SHELLS}). */
  readonly uShellVariation: { value: number };
  /** The mip bias of the strand map ({@link FUR_SHELLS}). */
  readonly uShellLodBias: { value: number };
}

/** The shell geometry of each body geometry, or `null` for a geometry with no fur faces. */
const shellGeometries = new WeakMap<BufferGeometry, InstancedBufferGeometry | null>();

/** The shells of each body mesh. */
const bodyShells = new WeakMap<SkinnedMesh, BodyShells>();

/** The shell meshes, so that the depth passes can skip them. */
const shellMeshes = new WeakSet<Object3D>();

/** The strand map, made on its first use. */
let strands: DataTexture | null = null;

/**
 * Gives the strand map of the shells, made on its first use from {@link FUR_SHELLS}: the red
 * channel holds the height of the strand at each texel, and the green channel a seeded value of
 * the strand for its tone. The map tiles.
 *
 * @returns The map.
 */
function strandMap(): DataTexture {
  if (strands) {
    return strands;
  }

  const { mapSize: size, strands: count, radius, sharp, seed } = FUR_SHELLS;
  const random = mulberry32(seed);
  const heights = new Float32Array(size * size);
  const tones = new Float32Array(size * size);
  const reach = Math.ceil(radius);
  for (let s = 0; s < count; s++) {
    const cx = random() * size;
    const cy = random() * size;
    const length = 0.45 + 0.55 * random();
    const tone = random();
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const px = Math.floor(cx) + dx;
        const py = Math.floor(cy) + dy;
        const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy) / radius;
        if (d >= 1) {
          continue;
        }
        const height = length * (1 - d ** sharp);
        const texel = (((py % size) + size) % size) * size + (((px % size) + size) % size);
        if (height > (heights[texel] ?? 0)) {
          heights[texel] = height;
          tones[texel] = tone;
        }
      }
    }
  }

  const data = new Uint8Array(size * size * 2);
  for (let i = 0; i < size * size; i++) {
    data[i * 2] = Math.round((heights[i] ?? 0) * 255);
    data[i * 2 + 1] = Math.round((tones[i] ?? 0) * 255);
  }
  const texture = new DataTexture(data, size, size, RGFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  strands = texture;
  return texture;
}

/** The index of the finish `matte` of the fur in the finish table. */
const MATTE_FINISH = FINISH_ORDER.indexOf('matte');

/** The indices of the eye bones in the joints of a body. The lids follow them. */
const EYE_JOINTS = new Set([BODY_BONES.indexOf('eye_L'), BODY_BONES.indexOf('eye_R')]);

/** The indices of the bones of the head in the joints of a body, for {@link FUR_SHELLS}.head. */
const HEAD_JOINTS = new Set(
  (['head', 'ear_L', 'ear_R', 'jaw'] as const).map((bone) => BODY_BONES.indexOf(bone)),
);

/**
 * Gives the length factor of a corner from its weight on the bones of the head.
 *
 * @param geometry The body geometry.
 * @param corner The index of the corner.
 * @returns 1 for a corner with no weight on the head, down to {@link FUR_SHELLS}.head.
 */
function headFactor(geometry: BufferGeometry, corner: number): number {
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  let head = 0;
  for (let k = 0; k < 4; k++) {
    if (HEAD_JOINTS.has(joints.getComponent(corner, k))) {
      head += weights.getComponent(corner, k);
    }
  }
  return 1 - Math.min(1, head) * (1 - FUR_SHELLS.head);
}

/**
 * Tells if a corner of a body geometry is a fur corner: it has a texture point, the finish
 * `matte`, and no weight on an eye bone (the eyes and the lids).
 *
 * @param geometry The body geometry.
 * @param corner The index of the corner.
 * @returns True for a fur corner.
 */
function isFurCorner(geometry: BufferGeometry, corner: number): boolean {
  const points = geometry.getAttribute('uv1');
  const finishes = geometry.getAttribute('uv');
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  if (points.getX(corner) < 0) {
    return false;
  }
  if (Math.floor(finishes.getX(corner) * FINISH_ORDER.length) !== MATTE_FINISH) {
    return false;
  }
  for (let k = 0; k < 4; k++) {
    if (EYE_JOINTS.has(joints.getComponent(corner, k)) && weights.getComponent(corner, k) > 0.01) {
      return false;
    }
  }
  return true;
}

/**
 * Makes the shell geometry of a body geometry: an instanced geometry that shares each attribute
 * and each morph attribute of the body, with an index of the fur triangles only and the
 * attribute `furOffset`. Its xyz is the smooth normal of the place of the corner, so that the
 * shells do not open at a crease. Its w is the length factor: 0 at each place of a face with no
 * fur, a ramp to 1 over {@link FUR_SHELLS}.ramp edges, and a shorter length on the head
 * ({@link headFactor}). The geometry also keeps the tiles of the strand map for each unit of the
 * texture points, in `userData.tiling`.
 *
 * @param geometry The body geometry, with the texture points `uv1`.
 * @returns The shell geometry, or `null` for a geometry with no fur triangles.
 */
function createShellGeometry(geometry: BufferGeometry): InstancedBufferGeometry | null {
  const position = geometry.getAttribute('position');
  const points = geometry.getAttribute('uv1');
  const index = geometry.getIndex();
  const cornerCount = index ? index.count : position.count;
  const cornerOf = (i: number): number => (index ? index.getX(i) : i);

  // Each place of the mesh gets one number, because the corners of a crease have their own normals.
  const places = new Int32Array(position.count);
  const placeIds = new Map<string, number>();
  for (let v = 0; v < position.count; v++) {
    const key = `${Math.round(position.getX(v) * 1e5)},${Math.round(position.getY(v) * 1e5)},${Math.round(position.getZ(v) * 1e5)}`;
    let id = placeIds.get(key);
    if (id === undefined) {
      id = placeIds.size;
      placeIds.set(key, id);
    }
    places[v] = id;
  }

  const fur: number[] = [];
  const bare = new Uint8Array(placeIds.size);
  const normals = new Float32Array(placeIds.size * 3);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let area3d = 0;
  let areaUv = 0;
  for (let t = 0; t + 2 < cornerCount; t += 3) {
    const corners = [cornerOf(t), cornerOf(t + 1), cornerOf(t + 2)] as const;
    if (!corners.every((corner) => isFurCorner(geometry, corner))) {
      for (const corner of corners) {
        bare[places[corner] ?? 0] = 1;
      }
      continue;
    }
    fur.push(...corners);
    a.fromBufferAttribute(position, corners[0]);
    b.fromBufferAttribute(position, corners[1]).sub(a);
    c.fromBufferAttribute(position, corners[2]).sub(a);
    const cross = b.cross(c);
    area3d += cross.length() / 2;
    for (const corner of corners) {
      const place = (places[corner] ?? 0) * 3;
      normals[place] = (normals[place] ?? 0) + cross.x;
      normals[place + 1] = (normals[place + 1] ?? 0) + cross.y;
      normals[place + 2] = (normals[place + 2] ?? 0) + cross.z;
    }
    const [u0, v0] = [points.getX(corners[0]), points.getY(corners[0])];
    areaUv +=
      Math.abs(
        (points.getX(corners[1]) - u0) * (points.getY(corners[2]) - v0) -
          (points.getX(corners[2]) - u0) * (points.getY(corners[1]) - v0),
      ) / 2;
  }
  if (fur.length === 0 || areaUv <= 0) {
    return null;
  }

  // The edge steps from the nearest bare place, over the edges of the fur triangles.
  const steps = new Float32Array(placeIds.size).fill(Number.POSITIVE_INFINITY);
  for (let p = 0; p < bare.length; p++) {
    if (bare[p]) {
      steps[p] = 0;
    }
  }
  for (let pass = 0; pass <= FUR_SHELLS.ramp; pass++) {
    for (let i = 0; i < fur.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const p = places[fur[i + e] ?? 0] ?? 0;
        const q = places[fur[i + ((e + 1) % 3)] ?? 0] ?? 0;
        const sp = steps[p] ?? 0;
        const sq = steps[q] ?? 0;
        if (sp + 1 < sq) {
          steps[q] = sp + 1;
        } else if (sq + 1 < sp) {
          steps[p] = sq + 1;
        }
      }
    }
  }

  const offsets = new Float32Array(position.count * 4);
  const n = new Vector3();
  for (let v = 0; v < position.count; v++) {
    const place = places[v] ?? 0;
    n.fromArray(normals, place * 3);
    if (n.lengthSq() > 0) {
      n.normalize();
    }
    const ramp = Math.min(1, (steps[place] ?? 0) / FUR_SHELLS.ramp);
    offsets.set([n.x, n.y, n.z, ramp * headFactor(geometry, v)], v * 4);
  }

  const shells = new InstancedBufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    shells.setAttribute(name, attribute);
  }
  shells.setAttribute('furOffset', new BufferAttribute(offsets, 4));
  shells.morphAttributes = { ...geometry.morphAttributes };
  shells.morphTargetsRelative = geometry.morphTargetsRelative;
  const triangles = position.count > 65_535 ? new Uint32Array(fur) : new Uint16Array(fur);
  shells.setIndex(new BufferAttribute(triangles, 1));
  shells.instanceCount = FUR_SHELLS.count;
  shells.userData['tiling'] = Math.sqrt(area3d / areaUv) / FUR_SHELLS.tile;
  return shells;
}

/**
 * Gives the shell geometry of a body geometry, made one time for each geometry.
 *
 * @param geometry The body geometry.
 * @returns The shell geometry, or `null` for a geometry with no fur triangles.
 */
function shellGeometryOf(geometry: BufferGeometry): InstancedBufferGeometry | null {
  let shells = shellGeometries.get(geometry);
  if (shells === undefined) {
    shells = geometry.getAttribute('uv1') ? createShellGeometry(geometry) : null;
    shellGeometries.set(geometry, shells);
  }
  return shells;
}

/** The GLSL of the vertex shader of a shell: the move out along the strand, and the droop. */
const SHELL_VERTEX = /* glsl */ `
float shellHeight = ( float( gl_InstanceID ) + 1.0 ) / uShellCount;
vShellHeight = shellHeight;
vShellLength = furOffset.w * uShellFade;
vec3 shellComb = vec3( 0.0, -1.0, 0.0 ) + furOffset.xyz * furOffset.y;
vec3 shellStrand = normalize( furOffset.xyz + shellComb * ( uShellLean * shellHeight ) );
transformed += shellStrand * ( uShellLength * shellHeight * vShellLength );
#include <skinning_vertex>
`;

/** The GLSL of the droop of a shell, after the projection: toward down of the world. */
const SHELL_DROOP = /* glsl */ `
#include <project_vertex>
mvPosition.xyz += ( viewMatrix * vec4( 0.0, -1.0, 0.0, 0.0 ) ).xyz * ( uShellDroop * uShellLength * shellHeight * shellHeight * vShellLength );
gl_Position = projectionMatrix * mvPosition;
`;

/**
 * The GLSL of the fragment shader of a shell, before the alpha test: the strand test and the
 * tone from the root to the tip. A pixel above the strand at its texel has an alpha below 0.5.
 */
const SHELL_FRAGMENT = /* glsl */ `
if ( vShellLength < 0.02 ) discard;
vec2 shellTexel = texture( uStrandMap, vMapUv * uShellTiling, uShellLodBias ).rg;
diffuseColor.a = shellTexel.r - vShellHeight + 0.5;
diffuseColor.rgb *= mix( uShellRoot, 1.0, pow( vShellHeight, uShellGamma ) ) * ( 1.0 + ( shellTexel.g - 0.5 ) * uShellVariation );
#include <alphatest_fragment>
`;

/**
 * Adds the shells to the shader of a fur material: the move out along the strand before the
 * skinning, the droop, the strand test, and the root tone. Call it in `onBeforeCompile`, after
 * the patches of the fur material.
 *
 * @param shader The shader of the material.
 * @param uniforms The uniforms of the shells.
 * @throws Error if the shader has no chunk of three.js that the patch knows.
 */
function addShells(shader: WebGLProgramParametersWithUniforms, uniforms: ShellUniforms): void {
  if (
    !shader.vertexShader.includes('#include <skinning_vertex>') ||
    !shader.vertexShader.includes('#include <project_vertex>') ||
    !shader.fragmentShader.includes('#include <alphatest_fragment>') ||
    !shader.fragmentShader.includes('vMapUv')
  ) {
    throw new Error('The shader has no skin, map, or alpha chunk of three.js. Update addShells().');
  }
  Object.assign(shader.uniforms, uniforms);
  const declarations = [
    'uniform float uShellFade;',
    'uniform float uShellCount;',
    'uniform float uShellLength;',
    'uniform float uShellTiling;',
    'uniform float uShellDroop;',
    'uniform float uShellLean;',
    'uniform float uShellRoot;',
    'uniform float uShellGamma;',
    'uniform float uShellVariation;',
    'uniform float uShellLodBias;',
    'uniform sampler2D uStrandMap;',
    'varying float vShellHeight;',
    'varying float vShellLength;',
  ].join('\n');
  shader.vertexShader = `attribute vec4 furOffset;\n${declarations}\n${shader.vertexShader}`
    .replace('#include <skinning_vertex>', SHELL_VERTEX)
    .replace('#include <project_vertex>', SHELL_DROOP);
  shader.fragmentShader = `${declarations}\n${shader.fragmentShader}`.replace(
    '#include <alphatest_fragment>',
    SHELL_FRAGMENT,
  );
}

/**
 * Makes the shell material of one body: a copy of its fur material with the shells, alpha to
 * coverage, and its own uniforms. All shell materials of one fur material share one program.
 *
 * @param fur The fur material of the body (`bodyMapMaterial()`).
 * @param uniforms The uniforms of the shells of the body.
 * @returns The material.
 */
function createShellMaterial(
  fur: MeshStandardMaterial,
  uniforms: ShellUniforms,
): MeshStandardMaterial {
  const shells = fur.clone();
  shells.alphaTest = 0.5;
  shells.alphaToCoverage = true;
  shells.onBeforeCompile = (shader, renderer) => {
    fur.onBeforeCompile(shader, renderer);
    addShells(shader, uniforms);
  };
  shells.customProgramCacheKey = () => `${fur.customProgramCacheKey()} shells`;
  // oxlint-disable-next-line typescript/unbound-method -- the hook of a fur material reads no `this`.
  shells.onBeforeRender = fur.onBeforeRender;
  return shells;
}

/**
 * Adds the shell mesh to a body mesh with a color map (design 4.5, "Shell fur"). The shell mesh
 * is a child of the body mesh, shares its skeleton and its weights of the corrective shapes, and
 * hides until {@link markShells} shows it. A body with no fur faces, or of a species with no fur
 * ({@link FUR_SHELLS}), gets no shells.
 *
 * @param body The body mesh of a player (`createPlayerMesh()`).
 * @param species The species of the player.
 */
export function addFurShells(body: SkinnedMesh, species: SpeciesId): void {
  const factors: Partial<Record<SpeciesId, number>> = FUR_SHELLS.species;
  const factor = factors[species] ?? 1;
  const fur = Array.isArray(body.material) ? body.material[0] : body.material;
  if (factor <= 0 || !fur || !('map' in fur) || !fur.map) {
    return;
  }
  const geometry = shellGeometryOf(body.geometry);
  if (!geometry) {
    return;
  }

  const uniforms: ShellUniforms = {
    uShellFade: { value: 0 },
    uShellCount: { value: FUR_SHELLS.count },
    uShellLength: { value: FUR_SHELLS.length * factor },
    uShellTiling: { value: Number(geometry.userData['tiling']) },
    uStrandMap: { value: strandMap() },
    uShellDroop: { value: FUR_SHELLS.droop },
    uShellLean: { value: FUR_SHELLS.lean },
    uShellRoot: { value: FUR_SHELLS.rootTone },
    uShellGamma: { value: FUR_SHELLS.rootGamma },
    uShellVariation: { value: FUR_SHELLS.variation },
    uShellLodBias: { value: FUR_SHELLS.lodBias },
  };
  // SAFETY: a body mesh with a color map has the standard fur material of `bodyMapMaterial()`.
  const mesh = new SkinnedMesh(
    geometry,
    createShellMaterial(fur as MeshStandardMaterial, uniforms),
  );
  mesh.name = 'fur shells';
  mesh.bind(body.skeleton, body.bindMatrix);
  if (body.morphTargetInfluences) {
    mesh.morphTargetInfluences = body.morphTargetInfluences;
  }
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  body.add(mesh);
  bodyShells.set(body, { mesh, uniforms });
  shellMeshes.add(mesh);
}

/**
 * Tells if an object is a shell mesh of {@link addFurShells}. The depth passes and the shadow
 * maps skip the shells, because their depth is the depth of the inflated fur faces.
 *
 * @param object The object.
 * @returns True for a shell mesh.
 */
export function isShellMesh(object: Object3D): boolean {
  return shellMeshes.has(object);
}

/**
 * Gives the shell mesh of a body mesh, so that the build can compile its program before the first
 * frame.
 *
 * @param body A body mesh.
 * @returns The shell mesh of the body, or `null` for a body with no shells.
 */
export function shellsOf(body: SkinnedMesh): SkinnedMesh | null {
  return bodyShells.get(body)?.mesh ?? null;
}

/** A place in world axes for {@link markShells}. */
const cameraPlace = new Vector3();

/** The view of the camera for {@link markShells}. */
const cameraView = new Frustum();

/** The view and projection matrix of the camera for {@link markShells}. */
const viewProjection = new Matrix4();

/** The sphere of a body with no margin, for {@link markShells}. */
const bodySphere = new Sphere();

/**
 * Shows the shells of the largest bodies of a frame, and sets their fade (design 4.5, "Shell
 * fur"). The projected height of a body comes from its cull sphere with no margin, at its
 * distance from the camera. Only a body whose sphere meets the view of the camera counts: the key
 * shadow also poses bodies outside the view, near the camera. At most
 * {@link FUR_SHELLS}.maxPlayers bodies show shells, so the cost has a cap. It reads only the
 * camera and the cull spheres, so a seek or a pause gives the same shells.
 *
 * @param players The player meshes of the layout.
 * @param cull The cull of the poses, with the sphere of each player.
 * @param camera The camera of the frame.
 * @param count The number of shells: 0 hides all shells.
 */
export function markShells(
  players: readonly SkinnedMesh[],
  cull: PoseCull,
  camera: PerspectiveCamera,
  count: number,
): void {
  const heights: number[] = [];
  const large: number[] = [];
  camera.updateMatrixWorld();
  cameraPlace.setFromMatrixPosition(camera.matrixWorld);
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  cameraView.setFromProjectionMatrix(viewProjection, camera.coordinateSystem, camera.reversedDepth);
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const shells = player ? bodyShells.get(player) : undefined;
    const sphere = cull.spheres[i];
    let height = 0;
    if (shells && sphere && count > 0) {
      bodySphere.set(sphere.center, Math.max(0, sphere.radius - POSE_CULL.margin));
      if (cameraView.intersectsSphere(bodySphere)) {
        const distance = Math.max(bodySphere.center.distanceTo(cameraPlace), 0.01);
        height = bodySphere.radius / (distance * tan);
      }
      if (height >= FUR_SHELLS.fade[0]) {
        large.push(i);
      }
    }
    heights.push(height);
  }
  const shown = new Set(
    large.toSorted((x, y) => (heights[y] ?? 0) - (heights[x] ?? 0)).slice(0, FUR_SHELLS.maxPlayers),
  );

  const [from, to] = FUR_SHELLS.fade;
  for (let i = 0; i < players.length; i++) {
    const player = players[i];
    const shells = player ? bodyShells.get(player) : undefined;
    if (!shells) {
      continue;
    }
    const on = shown.has(i);
    shells.mesh.visible = on;
    shells.uniforms.uShellFade.value = on
      ? smoothstep(((heights[i] ?? 0) - from) / (to - from))
      : 0;
    shells.uniforms.uShellCount.value = count;
    if (shells.mesh.geometry instanceof InstancedBufferGeometry) {
      shells.mesh.geometry.instanceCount = count;
    }
  }
}
