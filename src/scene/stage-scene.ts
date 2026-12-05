import {
  BackSide,
  Frustum,
  Group,
  Light,
  Line,
  Matrix4,
  Mesh,
  PMREMGenerator,
  Points,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type {
  BufferGeometry,
  Camera,
  Material,
  Object3D,
  PerspectiveCamera,
  SkinnedMesh,
  WebGLRenderer,
  WebGLShadowMap,
} from 'three';

import { rimLightPlace } from '../models/beam.ts';
import type { LampSet } from '../models/beam.ts';
import { BODY_BONES, DIGIT_BONES } from '../models/body-format.ts';
import { CONDUCTOR } from '../models/cast.ts';
import type { PlacedBox } from '../models/footprint.ts';
import type { SceneLayout } from '../models/layout.ts';
import { layoutObstacles } from '../models/layout-scene.ts';
import { boneIndex } from '../models/rig.ts';
import type { Vec3 } from '../models/tuples.ts';
import { headOf } from '../pose/plan.ts';
import type { ScenePose } from '../pose/types.ts';
import { freeBeamOpacity } from '../shots/beam-opacity.ts';
import type { FrameCover, ScreenBox, ViewFrame } from '../shots/frame.ts';
import { CONDUCTOR_OWNER } from '../shots/clearance.ts';
import type { ShotRoom } from '../shots/room.ts';
import type { CameraPose } from '../shots/types.ts';
import { CINEMA_ASPECT } from '../shots/view.ts';
import type { ModelCache } from '../models/model-cache.ts';
import { buildSceneProps } from '../models/props.ts';
import { STAGE_THICKNESS, buildSheets } from '../models/stage.ts';
import type { Steps } from '../score/steps.ts';
import { StageCamera } from './camera.ts';
import { disposeTree } from './dispose.ts';
import {
  CAPTURE,
  ENVIRONMENT,
  captureEnvironmentSteps,
  createEnvironmentSteps,
} from './environment.ts';
import type { CaptureOptions } from './environment.ts';
import {
  FREE_LENS,
  backdropFocusOf,
  focusOf,
  freeFocusDistance,
  freeFocusOf,
  heroFocusDepth,
} from './focus.ts';
import type { Focus, FocusSpot, FocusView } from './focus.ts';
import { createMaterials } from './geometry.ts';
import { createHallSteps, hallShell, setHallCamera } from './hall.ts';
import { hallStage } from './hall-stage.ts';
import { updateSeeThrough } from './see-through.ts';
import type * as TownModule from './christmas-town.ts';
import type * as IslandModule from './island.ts';
import { DEFAULT_SCENE, cameraRoomOf, lampsOf, venueLookOf } from './venue.ts';
import type { SceneId, VenueLook } from './venue.ts';
import { BeamDepth, setBeamFrame } from './beam.ts';
import { setBodyMapScale } from './body-texture.ts';
import { letterbox, mixBox, uvRectOf } from './letterbox.ts';
import type { FrameBox, UvRect } from './letterbox.ts';
import { blendFocus, blendShare, mix, modeBlendWeight } from './mode-blend.ts';
import { boneSpheres, fitPoseSphere } from './bounds.ts';
import type { BoneSpheres } from './bounds.ts';
import {
  aimKeyLight,
  aimRimLights,
  fitKeyShadow,
  createLights,
  keyLightPosition,
  keyShadowView,
  setLightsTier,
} from './lights.ts';
import {
  createPoolUniforms,
  defaultAim,
  lampFeet,
  setLampPools,
  setPoolAim,
} from './light-pool.ts';
import type { LightAim, StagePair } from './light-pool.ts';
import { TIER_SETTINGS, tierPixelRatio } from './quality.ts';
import type { QualityTier } from './quality.ts';
import {
  applyScenePose,
  createPlayersSteps,
  createStaticMesh,
  holdSkeletons,
  playerArmatureOf,
  releaseSkeletons,
  sharedGeometryOf,
  writeHeadPoints,
} from './player.ts';
import type { HeadPoints, PlayerSpot } from './player.ts';
import { createPoseCull, markNeeded } from './pose-cull.ts';
import type { PoseCull } from './pose-cull.ts';
import { setBandViewHeight } from './harp-strings.ts';
import { createSheetMesh } from './sheets.ts';
import { PostPipeline, targetFormatOf } from './post.ts';
import type { HazeFrame, PostView, TargetFormat } from './post.ts';
import { FRAME_VIGNETTE, POST_LOOK } from './post.ts';
import { createRimUniforms, setRimLights } from './rim-light.ts';
import { SHOT_LOOK, createShotUniforms, setShotLight } from './shot-light.ts';
import { freeShotLight, shotRig } from '../shots/shot-light.ts';
import { gradeLutSteps } from './grade.ts';
import { createRenderer } from './renderer.ts';
import { aimGap, easeAim, easeShare, soloAim } from './solo-light.ts';
import { STAGE_SHADOW, WALNUT_STAGE, createStage, noBakeUniforms } from './stage.ts';
import { VariantMaterials } from './variants.ts';
import type { StageBakeUniforms } from './stage.ts';
import { bodyProxyMesh } from './body-proxies.ts';
import { bakeStageSteps } from './stage-bake.ts';
import { compileInto, gpuDoneSteps, programsReadySteps } from './programs.ts';
import { depthGeometryOf } from './shared-corners.ts';
import type { WireframeRenderer } from './wireframe.ts';

/**
 * Gives the strength of the vignette of a frame (design 4.5, post effects). A close shot gets the
 * stronger vignette of `SHOT_LOOK`. In the letterbox, the vignette of the frame takes the same
 * ratio as a boost.
 *
 * @param light The weight of the light of a close shot, from 0 to 1.
 * @param cinema The share of the letterbox, from 0 (Free mode) to 1 (Cinematic mode).
 * @returns The part of the light that the vignette takes from the corners.
 */
function vignetteOf(light: number, cinema: number): number {
  const free = POST_LOOK.vignette + (SHOT_LOOK.vignette - POST_LOOK.vignette) * light;
  const boost = SHOT_LOOK.vignette / POST_LOOK.vignette;
  const frame = FRAME_VIGNETTE.strength * (1 + (boost - 1) * light);
  return free + (frame - free) * cinema;
}

/** The inputs of {@link StageScene}. */
interface StageSceneOptions {
  readonly tier: QualityTier;
  readonly devicePixelRatio: number;
  /** The color format of a render target of the GPU, from the probe of WebGL2 (design 2.6). */
  readonly targetFormat: TargetFormat;
  /** True if the user prefers reduced motion (design 2.5). */
  readonly reducedMotion: boolean;
}

/**
 * Gives the players of a layout and the conductor on the podium (design 4.5, 4.6). The conductor
 * is not in `layout.players`. `layout.conductor` gives its place on the podium top, and a chamber
 * group has no conductor (design 4.2).
 *
 * @param layout The layout of a score.
 * @returns The places of the players, then of the conductor, if the layout has one.
 */
export function playerSpots(layout: SceneLayout): PlayerSpot[] {
  const spots: PlayerSpot[] = layout.players.map(({ cast, position, facing }) => ({
    species: cast.species,
    instrument: cast.instrument,
    kettles: cast.kettles,
    support: cast.support,
    position,
    facing,
  }));
  if (layout.conductor) {
    spots.push({ ...CONDUCTOR, kettles: 4, support: 'stand', ...layout.conductor });
  }
  return spots;
}

/** The top of a head above the middle of its head bone, in meters: the head of the elephant. */
const HEAD_TOP = 0.5;

/**
 * Gives the boxes of the bodies of the players and of the conductor, for the contact occlusion of
 * the bake (design 4.5). The props have their own geometry in the bake.
 *
 * @param layout The layout.
 * @param models The player models of the layout.
 * @returns The placed boxes.
 */
function bodyBoxes(layout: SceneLayout, models: ModelCache): PlacedBox[] {
  const count = layout.players.length + (layout.conductor ? 1 : 0);
  return layoutObstacles(layout, models)
    .slice(0, count)
    .flatMap((obstacle) => obstacle.boxes);
}

/**
 * Gives the highest point of the players above the stage top: the top of the stage in the first
 * screen (design 2.8).
 *
 * @param layout The layout.
 * @param models The player models of the layout.
 * @returns The height in meters, or 0 with no players.
 */
function playersTop(layout: SceneLayout, models: ModelCache): number {
  let top = 0;
  for (const place of layout.players) {
    const { species, instrument, kettles, support } = place.cast;
    const head = headOf(models.get(species, instrument, kettles, support), place);
    top = Math.max(top, head[1] + HEAD_TOP);
  }
  return top;
}

/**
 * Gives the players and the conductor of a layout for the focus of Free mode (design 4.5): the
 * middle of each head.
 *
 * @param layout The layout.
 * @param models The player models of the layout.
 * @returns One spot for each player, then the conductor, if any.
 */
function focusSpots(layout: SceneLayout, models: ModelCache): FocusSpot[] {
  return playerSpots(layout).map((spot) => {
    const model = models.get(spot.species, spot.instrument, spot.kettles, spot.support);
    const [x, top, z] = headOf(model, spot);
    return { x, z, top };
  });
}

/**
 * Fixes the matrices of the static objects of a layout (design 9.7): each object of the trees
 * composes its matrix one time and keeps it, so an update of the world matrices of a frame does
 * not compose it again. Nothing moves the stage, the hall, the props, or a player mesh after the
 * build. A pose moves the bones and the corners of a player, and the mesh stays at its place. An
 * object that writes its own matrix, such as the bands of a harp, keeps it.
 *
 * @param roots The static trees of the layout.
 */
function fixMatrices(roots: readonly Object3D[]): void {
  for (const root of roots) {
    root.traverse((object) => {
      if (object.matrixAutoUpdate) {
        object.updateMatrix();
        object.matrixAutoUpdate = false;
      }
    });
  }
}

/**
 * Lets three.js cull the player meshes in each pass (design 4.5): each player whose geometry has
 * bone spheres (`boneSpheres()`) gets a bounding sphere, which the stage fits to the pose of each
 * frame (`fitPoseSphere()`). The players of one model share the spheres of their shared geometry
 * (`sharedGeometryOf()`), also a pianist with positions of its own.
 *
 * @param players The player meshes.
 * @returns The steps, which return the bone spheres of each culled mesh.
 */
function* cullPlayersSteps(players: readonly SkinnedMesh[]): Steps<Map<SkinnedMesh, BoneSpheres>> {
  const byGeometry = new Map<BufferGeometry, BoneSpheres | null>();
  const culled = new Map<SkinnedMesh, BoneSpheres>();
  for (const mesh of players) {
    const geometry = sharedGeometryOf(mesh);
    let spheres = byGeometry.get(geometry);
    if (spheres === undefined) {
      yield;
      spheres = boneSpheres(geometry, mesh.skeleton.bones.length);
      byGeometry.set(geometry, spheres);
    }
    if (spheres) {
      mesh.boundingSphere = new Sphere();
      mesh.frustumCulled = true;
      culled.set(mesh, spheres);
    }
  }
  return culled;
}

/**
 * Gives the poses of a frame for the players that it needs (`StageScene.render()`, design 9.7):
 * `poseAt()` of the song time of the frame, with the flags of the needed players.
 *
 * @param needed A flag for each player, then one for the conductor: 1 when the frame needs it.
 * @returns The poses. A pose with the flag 0 can keep the values of an older frame.
 */
export type FramePoser = (needed: Uint8Array) => ScenePose;

/** The product of the projection matrix and the view matrix of a camera, written before each read. */
const viewProjection = new Matrix4();

/**
 * Calculates the view of a camera for the cull of the poses (design 9.7). It updates the world
 * matrix of the camera, as the renderer does before it draws, so the renderer gets the same view.
 *
 * @param camera The camera of the frame.
 * @param out The view to write.
 * @returns `out`.
 */
function cameraView(camera: PerspectiveCamera, out: Frustum): Frustum {
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return out.setFromProjectionMatrix(viewProjection, camera.coordinateSystem, camera.reversedDepth);
}

/**
 * Gives the index of the mesh of a hero in {@link LayoutView}.players.
 *
 * @param view The layout of the frame.
 * @param hero The hero of a shot (`Shot.hero`): a player, `CONDUCTOR_OWNER`, or `null`.
 * @returns The index, or `null` for no hero or a hero with no mesh.
 */
function heroMeshIndex(view: LayoutView, hero: number | null): number | null {
  if (hero === null) {
    return null;
  }
  const index = hero === CONDUCTOR_OWNER && view.layout.conductor ? view.players.length - 1 : hero;
  return index >= 0 && index < view.players.length ? index : null;
}

/** The head of the hero of a frame, which {@link heroDepth} writes before it reads it. */
const heroHead: HeadPoints = { eyeL: [0, 0, 0], eyeR: [0, 0, 0], head: [0, 0, 0] };

/** The place of the camera of a frame in Free mode, written before each read. */
const freePlace: [number, number, number] = [0, 0, 0];

/** The place of the camera for the see-through objects of the venue, written before each read. */
const seeCamera: [number, number, number] = [0, 0, 0];

/** The point that the camera of a frame looks at, written before each read. */
const aimPoint = new Vector3();

/**
 * Gives the view depth of the focus on the nearer eye of the hero of a shot, from its posed head
 * (`heroFocusDepth()`, design 4.5, 5.6). The frame must have posed the hero.
 *
 * @param view The layout of the frame.
 * @param camera The camera of the frame.
 * @param hero The hero of the shot, or `null`.
 * @param detail True in a detail insert: with no eye in the frame, the focus stays on the detail.
 * @returns The depth, in meters, or `null` for no hero, or for a hero out of the frame.
 */
function heroDepth(
  view: LayoutView,
  camera: FocusView,
  hero: number | null,
  detail: boolean,
): number | null {
  const index = heroMeshIndex(view, hero);
  const mesh = index === null ? undefined : view.players[index];
  if (!mesh || !writeHeadPoints(mesh, heroHead)) {
    return null;
  }
  return heroFocusDepth(camera, heroHead, detail);
}

/** The flags of a seat that the solo light reads (design 2.4): `SeatFlags` of the app. */
interface SoloFlag {
  /** True if the user soloed the seat. */
  readonly soloed: boolean;
}

/**
 * The layer of the draws of {@link StageScene} that warm a new scene (design 7.2). No object of
 * the stage uses it, so such a draw sees only the objects that the warm step puts on it.
 */
const WARM_LAYER = 31;

/** The difference of two aims below which the ease of the stage lights stops, in meters. */
const AIM_SETTLED = 1e-3;

/** The scene and the camera of one layout. */
interface LayoutView {
  /** The layout of the scene. The solo light reads its players (design 2.4). */
  readonly layout: SceneLayout;
  /** The venue around the stage (design 4.5). */
  readonly venue: SceneId;
  /** The lighting, haze, clear color, and environment of the venue. */
  readonly look: VenueLook;
  /** The stage side `S`, in meters. */
  readonly stageSide: number;
  /** The lamps of the venue, with the places and the cones of the visible beams (design 4.5). */
  readonly lamps: LampSet;
  /** The free space of the film camera, or `null` for a venue with no walls (design 5.6). */
  readonly cameraRoom: ShotRoom | null;
  /** The heads of the players and the conductor, for the focus of Free mode (design 4.5). */
  readonly spots: readonly FocusSpot[];
  readonly scene: Scene;
  readonly camera: StageCamera;
  /** The lights of the stage. Their shadows follow the quality tier. */
  readonly lights: Group;
  /** The meshes of the players in the order of `ScenePose.players`, then the conductor, if any. */
  readonly players: readonly SkinnedMesh[];
  /** The bone spheres of each player mesh that a fitted sphere can cull, by mesh. */
  readonly culled: ReadonlyMap<SkinnedMesh, BoneSpheres>;
  /** The spheres of the players, and the players that the frame poses (design 9.7). */
  readonly poseCull: PoseCull;
  /** The hall around the stage. Its cutaway follows the camera. */
  readonly hall: Group;
  /** The stage group, which holds the stage and podium mesh. */
  readonly stageGroup: Object3D;
  /** The merged props mesh and its child music sheets mesh. */
  readonly props: Object3D;
  /** The light effects that write no depth, such as the visible beam (scene/post.ts). */
  readonly effects: readonly Object3D[];
  /**
   * The objects in the depth pass of the beam that are not in the hall: the stage, the props, and
   * the players. The depth of field copies their depth from that pass (`SceneDepth` of
   * scene/post.ts).
   */
  readonly depthParts: readonly Object3D[];
  /** The bake of the static props, or `null` for a GPU with no target of floats (design 4.5). */
  readonly bake: LayoutBake | null;
  /** The captured environment, or `null` for a GPU with no target of floats (design 4.5). */
  readonly capture: LayoutCapture | null;
}

/** The scene of a layout from {@link StageScene.prepareSteps}, ready to show. */
export interface PreparedLayout {
  /** The scene and the camera of the layout. */
  readonly view: LayoutView;
  /** The aim of the stage lights of the layout with no solo. */
  readonly aim: LightAim;
}

/** The parts of a build that a later build frees if the build does not show. */
interface PendingBuild {
  readonly scene: Scene;
  /** The camera, or `null` before it exists. Its orbit controls connect only in `show()`. */
  camera: StageCamera | null;
  /** The targets of the bake and of the capture. */
  readonly targets: WebGLRenderTarget[];
}

/** The captured environment of a layout, which a restored WebGL context makes again. */
interface LayoutCapture {
  /** The target that holds the environment texture. */
  target: WebGLRenderTarget;
  /** The venue around the stage. */
  readonly venue: SceneId;
  /** The look values of the venue. */
  readonly look: VenueLook;
  /** The hall or venue group of the layout. */
  readonly hall: Group;
  /** The stage side `S`, in meters. */
  readonly stageSide: number;
  /** The point of the capture and the hidden objects. */
  readonly options: CaptureOptions;
}

/** The bake of the static props of a layout, which a restored WebGL context makes again. */
interface LayoutBake {
  /** The stage side `S`, in meters. */
  readonly stageSide: number;
  /** The stage mesh: a caster and the receiver. */
  readonly stage: Mesh;
  /** The merged props of the layout: a caster. */
  readonly props: Mesh;
  /** The proxies of the bodies of the players, which hide the sky in the bake, or `null`. */
  readonly bodies: Mesh | null;
  /** The uniforms of the stage material that hold the bake. */
  readonly uniforms: StageBakeUniforms;
  /** The target that holds the bake. */
  target: WebGLRenderTarget;
}

/**
 * Gives the time of the moving light effects (design 2.5, 4.5): the drift of the haze and of the
 * dust motes, and the film grain.
 *
 * @param nowMs The wall time of the frame, in milliseconds.
 * @param reducedMotion True if the user prefers reduced motion.
 * @returns The wall time in seconds, or 0 with reduced motion, so that the effects stand still.
 */
export function effectTime(nowMs: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : nowMs / 1000;
}

/**
 * Finds the light effects of a scene: the objects whose materials write no depth, such as the
 * visible beam and the light on the floor. The depth pass of the post effects hides them.
 *
 * @param scene The scene.
 * @returns The effects.
 */
export function lightEffects(scene: Object3D): Object3D[] {
  const effects: Object3D[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh || object instanceof Points)) {
      return;
    }
    // The haze cone has a list of two materials, one for each side (`createBeam()`).
    const own: readonly Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material];
    if (own.every((material) => !material.depthWrite)) {
      effects.push(object);
    }
  });
  return effects;
}

/**
 * Renders the scene pass of a frame (design 4.5). The depth pass of the beam renders the shadow
 * map of the frame (`BeamDepth.render`), so the scene pass after it does not render the map again.
 * With no depth pass, the scene pass renders the map. The setting of the shadow map comes back
 * after the pass.
 *
 * @param shadowMap The shadow map of the renderer.
 * @param depthPass True if the depth pass of the beam rendered before the scene pass.
 * @param render Renders the scene, with or without the post effects.
 */
export function renderScenePass(
  shadowMap: Pick<WebGLShadowMap, 'autoUpdate'>,
  depthPass: boolean,
  render: () => void,
): void {
  const shadows = shadowMap.autoUpdate;
  shadowMap.autoUpdate = shadows && !depthPass;
  render();
  shadowMap.autoUpdate = shadows;
}

/** The values of a frame that the blend of a change of the camera mode moves (design 2.5). */
interface ModeLook {
  /** The share of the letterbox, from 0 (Free mode, no bars) to 1 (the frame of `letterbox()`). */
  readonly cinema: number;
  /** The factor of the beam opacity, from 0 to 1. */
  readonly beam: number;
  /** The weight of the light of a close shot, from 0 to 1. */
  readonly light: number;
  /** The weight of the follow-spot of a solo shot, from 0 to 1. */
  readonly spot: number;
  /** The focus of the lens, or `null` before the first frame. */
  readonly focus: Focus | null;
}

/** The blend of a change of the camera mode: its time, and its weight in the last frame. */
interface ModeMove {
  /** The time of the change, in milliseconds. */
  readonly startMs: number;
  /** The weight of the blend in the last frame, from 0 to 1. */
  weight: number;
}

/**
 * The 3D scene of the page: the renderer, and the stage, the lights, the camera, the props, and the
 * players of one layout. The page keeps one renderer, so that a new layout does not compile the
 * shader programs again. The players show the bind pose until {@link StageScene.render} gives them
 * the poses of a frame.
 */
export class StageScene {
  readonly #canvas: HTMLCanvasElement;
  readonly #renderer: WebGLRenderer;
  /**
   * The fallback reflection environment of each venue (design 4.5). A restored WebGL context makes
   * the active environment again.
   */
  readonly #environments = new Map<SceneId, WebGLRenderTarget>();
  /**
   * The module of the Christmas town, which loads when a layout first needs it, so that the
   * first download does not hold it (design 7.2).
   */
  #town: typeof TownModule | null = null;
  /**
   * The module of the sunny island, which loads when a layout first needs it, so that the first
   * download does not hold it (design 7.2).
   */
  #island: typeof IslandModule | null = null;
  /**
   * The PMREM generator of the environment and of the captures. It keeps its materials, so each
   * capture compiles no program again (design 7.2).
   */
  #pmrem: PMREMGenerator;
  /** The exposure of the renderer of a wide shot (design 4.5). A close shot adds to it. */
  readonly #exposure: number;
  /**
   * The post effects, or `null` before the first build and for a GPU that cannot render to a
   * target of floats. The first build makes them, because the lookup table of the grade takes
   * steps (design 7.2).
   */
  #post: PostPipeline | null = null;
  /** The color format of the targets of the post effects, or `none` for no post effects. */
  readonly #postFormat: TargetFormat;
  /** The depth of the scene for the haze of the beam (design 4.5). */
  readonly #beamDepth = new BeamDepth();
  /** The view of the camera of the frame for the cull of the poses, written in each frame. */
  readonly #cameraView = new Frustum();
  /** The place of the key light for the cull of the poses (design 9.7), written in each frame. */
  readonly #keyLight = new Vector3();

  /** The objects that the depth pass of the beam hides in a frame, written before each read. */
  readonly #hidden: Object3D[] = [];
  #tier: QualityTier;
  readonly #reducedMotion: boolean;
  /** The pool of the stage lights (design 4.5), which the materials of the scene share. */
  readonly #pool = createPoolUniforms();
  /** The light of a close shot (design 4.5, 5.6), which the shared material reads. */
  readonly #shot = createShotUniforms();
  /** The rim lights of the current layout in the materials (design 4.5). */
  readonly #rim = createRimUniforms();
  readonly #materials = createMaterials(this.#pool, this.#shot, this.#rim);
  /** The copies of the shared material for each program variant of the players. */
  readonly #variants = new VariantMaterials(this.#materials);
  #view: LayoutView | null = null;
  /** The build of a layout that does not show yet, or `null`. */
  #pending: PendingBuild | null = null;
  /**
   * The target that is current while a build compiles the programs of a pass into a target. Its
   * size does not change the programs, and no pass draws into it.
   */
  readonly #compileTarget = new WebGLRenderTarget(1, 1);
  #width = 1;
  #height = 1;
  #devicePixelRatio = 1;
  /** The focus distance of the last frame, in meters, or `null` before the first frame. */
  #focusDistance: number | null = null;
  /** The time of the last frame, in milliseconds, for the move of the focus of Free mode. */
  #focusMs = 0;
  /** The solo flags of the last call of {@link StageScene.solo}, or `null` after a new layout. */
  #soloFlags: readonly SoloFlag[] | null = null;
  /** The aim of the stage lights of the last frame (design 2.4, 4.5). */
  #aim: LightAim | null = null;
  /** The aim that the stage lights ease to: the aim of the solo flags. */
  #aimTarget: LightAim | null = null;
  /** The time of the last frame, in milliseconds, for the ease of the stage lights. */
  #aimMs = 0;
  /** True when the last frame was in Cinematic mode (design 2.5). */
  #cinematic = false;
  /** The values of the last frame that a change of the camera mode blends. */
  #shown: ModeLook = { cinema: 0, beam: 1, light: 0, spot: 0, focus: null };
  /** The blend of the last change of the camera mode, or `null` after its end (design 2.5). */
  #modeMove: ModeMove | null = null;
  /** True when the next change of the camera mode also blends the camera: the toggle. */
  #blendCamera = false;
  /** True while the stage renders in wireframe mode with the bone armature (design 2.8). */
  #wireframe = false;
  /** The wireframe and armature renderer, loaded on the first enable (design 7.2). */
  #wireframeRenderer: WireframeRenderer | null = null;
  /** True while the lazy chunk of `scene/wireframe.ts` is loading. */
  #wireframeLoading = false;

  /**
   * Creates the renderer on a canvas. The scene shows nothing until {@link StageScene.show}.
   *
   * @param canvas The canvas of the page. The CSS sets its size.
   * @param options The quality tier and the motion preference.
   */
  constructor(canvas: HTMLCanvasElement, options: StageSceneOptions) {
    this.#canvas = canvas;
    this.#tier = options.tier;
    setBodyMapScale(TIER_SETTINGS[options.tier].bodyMapScale);
    this.#reducedMotion = options.reducedMotion;
    this.#devicePixelRatio = options.devicePixelRatio;
    // A GPU with no target of floats renders with no post effects, so its canvas has the MSAA
    // (design 2.6).
    const look = options.targetFormat === 'none' ? 'stage' : 'post';
    this.#renderer = createRenderer(canvas, options.tier, options.devicePixelRatio, look);
    this.#renderer.setOpaqueSort(this.#variants.opaqueSort);
    this.#exposure = this.#renderer.toneMappingExposure;
    this.#pmrem = new PMREMGenerator(this.#renderer);
    this.#postFormat = targetFormatOf(this.#renderer);
  }

  /**
   * Makes the post effects in steps on the first build (design 7.2): the lookup table of the
   * grade, then the passes. A GPU that cannot render to a target of floats gets none.
   *
   * @returns The steps.
   */
  *#postSteps(): Steps<undefined> {
    if (this.#post || this.#postFormat === 'none') {
      return undefined;
    }
    yield* gradeLutSteps();
    const post = new PostPipeline(this.#renderer, this.#postFormat, this.#tier, this.#variants);
    const buffer = this.#renderer.getDrawingBufferSize(new Vector2());
    post.setSize(buffer.x, buffer.y);
    this.#post = post;
    return undefined;
  }

  /**
   * Builds the scene of a layout in steps (design 7.2), with no change of the shown layout. The
   * steps compile the shader programs of the scene and wait for the GPU, so that the first frame
   * of the layout compiles nothing. {@link StageScene.show} then shows the scene. A stopped build
   * calls {@link StageScene.cancelBuild}, and a new build also frees the scene of a build that did
   * not show.
   *
   * @param layout The positions of the stage, the players, and the stands.
   * @param models The player models of the score, which the layout and the pose plan share.
   * @param venue The venue around the stage (design 4.5). The default is {@link DEFAULT_SCENE}.
   * @returns The steps, which return the scene of the layout.
   */
  *prepareSteps(
    layout: SceneLayout,
    models: ModelCache,
    venue: SceneId = DEFAULT_SCENE,
  ): Steps<PreparedLayout> {
    this.#discardPending();
    yield* this.#postSteps();
    const look = venueLookOf(venue);
    let environment = this.#environments.get(venue);
    if (!environment) {
      environment = yield* createEnvironmentSteps(
        this.#renderer,
        this.#pmrem,
        this.#compileTarget,
        look.environment,
      );
      this.#environments.set(venue, environment);
    }
    const scene = new Scene();
    const pending: PendingBuild = { scene, camera: null, targets: [] };
    this.#pending = pending;
    scene.environment = environment.texture;
    scene.environmentIntensity = ENVIRONMENT.intensity;
    const materials = this.#materials;
    let hall: Group;
    // The style of the stage of the venue (design 4.5). A venue with no style of its own has the
    // walnut stage.
    let stageStyle = WALNUT_STAGE;
    if (venue === 'christmas-town') {
      const town = yield* this.#townSteps();
      hall = town.createChristmasTown(layout.stageSide, this.#tier);
      stageStyle = town.TOWN_STAGE;
    } else if (venue === 'sunny-island') {
      const island = yield* this.#islandSteps();
      hall = island.createSunnyIsland(layout.stageSide);
      stageStyle = island.ISLAND_STAGE;
    } else {
      hall = yield* createHallSteps(layout.stageSide);
      stageStyle = hallStage(layout.stageSide);
    }
    scene.add(hall);
    yield;
    const podium = layout.conductor ? layout.podium : null;
    const aim = defaultAim(layout.stageSide, podium);
    // The capture of the environment renders the stage with the aim and the rim lights of the
    // new layout. A shown layout is under the cover of the stage while a new one builds (PF1).
    setPoolAim(this.#pool, aim);
    const bakeUniforms = noBakeUniforms();
    bakeUniforms.uKeyContact.value = look.lights.keyContact;
    bakeUniforms.uStageTint.value.set(...look.lights.stageTint);
    bakeUniforms.uStepTone.value.set(...look.lights.stepTone);
    const stageGroup = createStage(
      layout.stageSide,
      podium,
      this.#pool,
      bakeUniforms,
      this.#rim,
      stageStyle,
    );
    scene.add(stageGroup);
    yield;
    const lights = createLights(layout.stageSide, this.#tier, layout.conductor, {
      palette: look.lights,
      beamPalette: look.beam,
    });
    scene.add(lights);
    setRimLights(this.#rim, lights, look.lights.rimFloor);
    yield;
    const props = createStaticMesh(buildSceneProps(layout), materials);
    const sheets = createSheetMesh(buildSheets(layout, models), materials[0]);
    if (sheets) {
      props.add(sheets);
    }
    scene.add(props);
    const players = yield* createPlayersSteps(playerSpots(layout), materials, models);
    this.#variants.assign(players);
    const culled = yield* cullPlayersSteps(players);
    const playerGroup = new Group().add(...players);
    scene.add(playerGroup);
    // The scene stays at the origin, so a frame updates the world matrices of the moved objects
    // only, such as the lights, with no update of all objects from the root.
    scene.matrixAutoUpdate = false;
    fixMatrices([hall, stageGroup, props, playerGroup]);
    playerGroup.updateMatrixWorld();
    const poseCull = createPoseCull(players, culled);
    // The camera gets the pointer events only in `show()`. A drag during the build thus moves
    // only the shown camera, and the new stage starts at its default view.
    const cameraRoom = cameraRoomOf(venue, layout.stageSide);
    const camera = new StageCamera(
      null,
      layout.stageSide,
      this.#reducedMotion,
      playersTop(layout, models),
      look.view,
      look.far,
      cameraRoom,
    );
    pending.camera = camera;
    camera.resize(this.#width, this.#height);
    yield;
    const stage = stageGroup.children.find((child) => child instanceof Mesh);
    const beam = lights.children.find((child) => child instanceof Group);
    // The capture of the environment hides the falling snow and each part of the venue that asks
    // for it, such as the many bulbs of the Christmas town, which made the reflections too light.
    const venueHidden = hall.children.filter(
      (child) =>
        (child instanceof Points && child.name === 'snowfall') ||
        child.userData['captureHidden'] === true,
    );
    // The bake and the capture render the scene, so its programs compile first.
    yield* this.#compileSteps(scene, camera.camera, players);
    let bake: LayoutBake | null = null;
    if (this.#post && stage) {
      const bodies = look.lights.keyContact > 0 ? bodyProxyMesh(bodyBoxes(layout, models)) : null;
      bake = yield* this.#bakeSteps(
        scene,
        layout.stageSide,
        stage,
        props,
        bodies,
        bakeUniforms,
        pending,
      );
    }
    const captureHidden: Object3D[] = [playerGroup, props];
    if (beam) {
      captureHidden.push(beam);
    }
    captureHidden.push(...venueHidden);
    const capture = this.#post
      ? yield* this.#captureSteps(
          scene,
          venue,
          look,
          hall,
          layout.stageSide,
          {
            position: [aim.center[0], CAPTURE.height, aim.center[1]],
            hidden: captureHidden,
          },
          pending,
        )
      : null;
    // The captured environment can give other programs to the materials that reflect it.
    yield* this.#compileSteps(scene, camera.camera, players);
    yield* this.#warmSteps(scene, camera.camera, players);
    return {
      aim,
      view: {
        layout,
        venue,
        look,
        stageSide: layout.stageSide,
        lamps: lampsOf(venue, layout.stageSide),
        cameraRoom,
        spots: focusSpots(layout, models),
        scene,
        camera,
        lights,
        players,
        culled,
        poseCull,
        hall,
        stageGroup,
        props,
        effects: lightEffects(scene),
        depthParts: [stageGroup, props, playerGroup],
        bake,
        capture,
      },
    };
  }

  /**
   * Shows the scene of a layout from {@link StageScene.prepareSteps}. The scene of the previous
   * layout frees its geometries, its own materials, and its lights. The shared material stays for
   * the next layout. The camera returns to the default view of the new stage, at the current size
   * of the canvas: {@link StageScene.resize} during the build resized only the shown camera.
   *
   * @param prepared The scene of the layout.
   */
  show(prepared: PreparedLayout): void {
    const { view, aim } = prepared;
    view.camera.resize(this.#width, this.#height);
    // A change of the tier during the build changed only the lights of the shown layout.
    setLightsTier(view.lights, this.#tier);
    if (view.venue === 'christmas-town') {
      this.#town?.setChristmasTownTier(view.hall, this.#tier);
    }
    if (view.venue === 'sunny-island') {
      this.#island?.setSunnyIslandTier(view.hall, this.#tier);
    }
    this.#renderer.setClearColor(view.look.clearColor, 1);
    this.#pending = null;
    setPoolAim(this.#pool, aim);
    setRimLights(this.#rim, view.lights, view.look.lights.rimFloor);
    this.#variants.useScene(view.scene);
    this.#disposeView();
    // The controls connect after the old controls disconnect, because a disconnect clears the
    // `touch-action` of the canvas.
    view.camera.connect(this.#canvas);
    this.#focusDistance = null;
    // The lights of a new layout start at the aim with no solo, with no ease from the old stage.
    this.#soloFlags = null;
    this.#aim = aim;
    this.#aimTarget = aim;
    this.#view = view;
  }

  /**
   * Frees the scene of a stopped build (design 7.2), and gives the shown layout its own lights
   * again. The build wrote the pool and the rim lights of its layout into the shared uniforms.
   */
  cancelBuild(): void {
    this.#discardPending();
    const view = this.#view;
    const aim = this.#aim;
    if (!view || !aim) {
      return;
    }
    setPoolAim(this.#pool, aim);
    setRimLights(this.#rim, view.lights, view.look.lights.rimFloor);
  }

  /**
   * Frees the scene of a build that did not show: a later selection replaced it (design 7.2).
   */
  #discardPending(): void {
    const pending = this.#pending;
    if (!pending) {
      return;
    }
    this.#pending = null;
    for (const target of pending.targets) {
      target.dispose();
    }
    disposeTree(pending.scene, new Set([...this.#materials, ...this.#variants.copies]));
    pending.camera?.dispose();
  }

  /**
   * Compiles the shader programs of each pass of a frame of a scene, and waits until the GPU
   * links them (`KHR_parallel_shader_compile`, design 7.2): the scene pass, the depth passes of
   * the beam and of the depth of field, the shadow map, and the post effects. A program then
   * links during the build, and the first frame waits for none. Each pass renders into a target,
   * so each compile has a target too: three.js gives a target other programs than the canvas.
   *
   * @param scene The scene of the layout.
   * @param camera The camera of the layout.
   * @param players The player meshes, which cast the shadows.
   * @returns The steps.
   */
  *#compileSteps(scene: Scene, camera: Camera, players: readonly SkinnedMesh[]): Steps<undefined> {
    const renderer = this.#renderer;
    const target = this.#compileTarget;
    const meshes: Object3D[] = [];
    scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof Points || object instanceof Line) {
        meshes.push(object);
      }
    });
    for (const mesh of meshes) {
      compileInto(renderer, target, () => {
        renderer.compile(mesh, camera, scene);
      });
      yield;
    }
    for (const mesh of meshes) {
      this.#variants.renderDepthOf(mesh, () => {
        compileInto(renderer, target, () => {
          renderer.compile(mesh, camera, scene);
        });
      });
      yield;
    }
    // The shadow map draws each player with its depth material, the other side of its own
    // material (`getDepthMaterial()` of three.js), and its depth geometry: the depth pass of the
    // beam renders the shadow map (`VariantMaterials.renderDepth()`).
    for (const mesh of players) {
      const own = mesh.material;
      const full = mesh.geometry;
      const depth = mesh.customDepthMaterial;
      if (depth) {
        const side = depth.side;
        depth.side = BackSide;
        mesh.material = depth;
        mesh.geometry = depthGeometryOf(full) ?? full;
        compileInto(renderer, target, () => {
          renderer.compile(mesh, camera, scene);
        });
        mesh.material = own;
        mesh.geometry = full;
        depth.side = side;
      }
      yield;
    }
    if (this.#post) {
      yield* this.#post.compileSteps(target);
    }
    yield* programsReadySteps(renderer);
    return undefined;
  }

  /**
   * Draws each player geometry of a scene one time into the target of the compile, each in its own
   * step (design 7.2). The first draw of a geometry uploads its buffers and builds the texture of
   * its morph targets: 25 ms for the default demo on the development Mac. The first frame then
   * does neither. The draws see only one player and the lights ({@link WARM_LAYER}): one draw of
   * the geometry with the program of the scene pass, and one draw of its depth geometry with the
   * programs of the depth passes and of the shadow map. The next frame renders the shadow map
   * again.
   *
   * @param scene The scene of the layout.
   * @param camera The camera of the layout.
   * @param players The player meshes.
   * @returns The steps.
   */
  *#warmSteps(scene: Scene, camera: Camera, players: readonly SkinnedMesh[]): Steps<undefined> {
    const renderer = this.#renderer;
    const view = camera.clone();
    view.layers.set(WARM_LAYER);
    const lights: Object3D[] = [];
    scene.traverse((object) => {
      if (object instanceof Light) {
        lights.push(object);
      }
    });
    const geometries = new Set<BufferGeometry>();
    for (const mesh of players) {
      if (geometries.has(mesh.geometry)) {
        continue;
      }
      geometries.add(mesh.geometry);
      const culled = mesh.frustumCulled;
      mesh.frustumCulled = false;
      for (const object of [...lights, mesh]) {
        object.layers.enable(WARM_LAYER);
      }
      // The scene pass draws the geometry, and the depth passes and the shadow map draw the depth
      // geometry (`VariantMaterials.renderDepth()`).
      const shadows = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      compileInto(renderer, this.#compileTarget, () => {
        renderer.render(scene, view);
      });
      renderer.shadowMap.autoUpdate = shadows;
      this.#variants.renderDepthOf(mesh, () => {
        compileInto(renderer, this.#compileTarget, () => {
          renderer.render(scene, view);
        });
      });
      for (const object of [...lights, mesh]) {
        object.layers.disable(WARM_LAYER);
      }
      mesh.frustumCulled = culled;
      yield;
    }
    yield* gpuDoneSteps(renderer);
    return undefined;
  }

  /**
   * Captures the environment of a layout (`captureEnvironmentSteps()`, design 4.5) in steps: the
   * venue and the lit stage, with no players, no props, and no beam, from above the middle of the
   * pool of light. During the capture, the reflections use the fallback environment of the venue,
   * and the venue shows in full from the point of the capture.
   *
   * @param scene The scene of the layout.
   * @param venue The venue around the stage.
   * @param look The look values of the venue.
   * @param hall The hall or venue group of the layout.
   * @param stageSide The stage side `S`, in meters.
   * @param options The point of the capture and the hidden objects.
   * @param pending The build that frees the target if it does not show, or `null`.
   * @returns The steps, which return the capture of the layout. The scene then uses it as its
   *   environment.
   */
  *#captureSteps(
    scene: Scene,
    venue: SceneId,
    look: VenueLook,
    hall: Group,
    stageSide: number,
    options: CaptureOptions,
    pending: PendingBuild | null,
  ): Steps<LayoutCapture> {
    scene.environment = this.#environments.get(venue)?.texture ?? null;
    scene.environmentIntensity = ENVIRONMENT.intensity;
    this.#updateVenue(venue, hall, new Vector3(...options.position), CAPTURE.size, 0);
    const target = yield* captureEnvironmentSteps(this.#renderer, this.#pmrem, scene, options);
    pending?.targets.push(target);
    scene.environment = target.texture;
    scene.environmentIntensity = CAPTURE.intensity;
    return { target, venue, look, hall, stageSide, options };
  }

  /**
   * Loads the module of the Christmas town once, as a step that waits for the load.
   *
   * @returns The steps, which return the module.
   * @throws Error when the load gives no module.
   */
  *#townSteps(): Steps<typeof TownModule> {
    if (!this.#town) {
      yield import('./christmas-town.ts').then((module) => {
        this.#town = module;
      });
    }
    if (!this.#town) {
      throw new Error('The module of the Christmas town did not load.');
    }
    return this.#town;
  }

  /**
   * Loads the module of the sunny island once, as a step that waits for the load.
   *
   * @returns The steps, which return the module.
   * @throws Error when the load gives no module.
   */
  *#islandSteps(): Steps<typeof IslandModule> {
    if (!this.#island) {
      yield import('./island.ts').then((module) => {
        this.#island = module;
      });
    }
    if (!this.#island) {
      throw new Error('The module of the sunny island did not load.');
    }
    return this.#island;
  }

  /**
   * Updates the active venue group for a camera position and frame time.
   *
   * @param venue The venue identifier.
   * @param hall The hall or venue group.
   * @param camera The camera position.
   * @param pixels The drawing buffer height, in pixels.
   * @param timeSec The effect time, in seconds.
   * @param spots The players for the see-through objects, or `null` to leave them as they are.
   */
  #updateVenue(
    venue: SceneId,
    hall: Group,
    camera: Vector3,
    pixels: number,
    timeSec: number,
    spots: readonly FocusSpot[] | null = null,
  ): void {
    if (spots) {
      updateSeeThrough(hall, camera.toArray(seeCamera), spots, performance.now() / 1000);
    }
    if (venue === 'christmas-town') {
      this.#town?.setChristmasTownFrame(hall, pixels, timeSec);
    } else if (venue === 'sunny-island') {
      this.#island?.setSunnyIslandFrame(hall, timeSec);
    } else {
      setHallCamera(hall, pixels);
    }
  }

  /**
   * Bakes the light of the static props on the stage top (`scene/stage-bake.ts`, design 4.5) in
   * steps. The stage and the props then cast no shadow in the shadow map of each frame, so their
   * shadows come only from the bake, and the players keep the shadow map.
   *
   * @param scene The scene of the layout.
   * @param stageSide The stage side `S`, in meters.
   * @param stage The stage mesh.
   * @param props The merged props.
   * @param bodies The proxies of the bodies of the players, or `null`.
   * @param uniforms The uniforms of the stage material that get the bake.
   * @param pending The build that frees the target if it does not show, or `null`.
   * @returns The steps, which return the bake of the layout.
   */
  *#bakeSteps(
    scene: Scene,
    stageSide: number,
    stage: Mesh,
    props: Mesh,
    bodies: Mesh | null,
    uniforms: StageBakeUniforms,
    pending: PendingBuild | null,
  ): Steps<LayoutBake> {
    scene.updateMatrixWorld(true);
    const target = yield* bakeStageSteps(this.#renderer, {
      stageSide,
      keyPosition: keyLightPosition(stageSide),
      casters: [stage, props],
      receiver: stage,
      skyCasters: bodies ? [bodies] : [],
    });
    pending?.targets.push(target);
    uniforms.uStageBake.value = target.texture;
    uniforms.uShadowLift.value = 0;
    uniforms.uStageBlur.value = STAGE_SHADOW.radius;
    stage.castShadow = false;
    props.castShadow = false;
    return { stageSide, stage, props, bodies, uniforms, target };
  }

  /**
   * Sets the solo flags of the seats (design 2.4, 4.5). The key light, its pool, and the visible
   * beam move to the players of the soloed seats in the next frames, and back when no seat is
   * soloed. The app gives the flags in each frame. A new list gives a new aim, and the same list
   * keeps the aim. With no layout, it does nothing.
   *
   * @param flags The flags of each seat, by the index of the seat in `Score.seats`.
   */
  solo(flags: readonly SoloFlag[]): void {
    if (!this.#view || flags === this.#soloFlags) {
      return;
    }

    this.#soloFlags = flags;
    this.#aimTarget = soloAim(
      this.#view.layout,
      flags.map((flag) => flag.soloed),
    );
  }

  /**
   * Sets the size of the drawing buffer and of the camera view. A browser zoom or a move to
   * another display changes the `devicePixelRatio`, so the pixel ratio of the tier follows it.
   *
   * @param width The width of the canvas, in CSS pixels.
   * @param height The height of the canvas, in CSS pixels.
   * @param devicePixelRatio The current `devicePixelRatio` of the window.
   */
  resize(width: number, height: number, devicePixelRatio: number): void {
    this.#width = width;
    this.#height = height;
    this.#devicePixelRatio = devicePixelRatio;
    const pixelRatio = tierPixelRatio(this.#tier, devicePixelRatio);
    if (pixelRatio !== this.#renderer.getPixelRatio()) {
      this.#renderer.setPixelRatio(pixelRatio);
    }
    this.#renderer.setSize(width, height, false);
    const buffer = this.#renderer.getDrawingBufferSize(new Vector2());
    this.#post?.setSize(buffer.x, buffer.y);
    this.#beamDepth.setSize(buffer.x, buffer.y);
    setBandViewHeight(buffer.y);
    this.#view?.camera.resize(width, height);
  }

  /** True if the user prefers reduced motion (design 2.5). */
  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  /**
   * The free space of the film camera of the venue of the layout (design 5.6), or `null` for a
   * venue with no walls or with no layout. The shots of Cinematic mode stand inside it.
   */
  get cameraRoom(): ShotRoom | null {
    return this.#view?.cameraRoom ?? null;
  }

  /** The position of the camera of the last frame, for the smoke test. */
  get cameraPosition(): Vec3 | null {
    return this.#view ? this.#view.camera.camera.position.toArray() : null;
  }

  /** The unit direction of the view of the camera of the last frame, for the probes. */
  get cameraLook(): Vec3 | null {
    return this.#view ? this.#view.camera.camera.getWorldDirection(new Vector3()).toArray() : null;
  }

  /** The camera of the last frame, for the ray of a click on the stage (design 2.3). */
  get viewCamera(): PerspectiveCamera | null {
    return this.#view?.camera.camera ?? null;
  }

  /** The vertical field of view of the camera of the last frame, in degrees, for the probes. */
  get cameraFov(): number | null {
    return this.#view?.camera.camera.fov ?? null;
  }

  /** The quality tier of the renderer (design 2.6). */
  get tier(): QualityTier {
    return this.#tier;
  }

  /**
   * Changes the quality tier (design 2.6): the pixel ratio of the canvas, the shadow map and the
   * shadow blur of the spotlight, and the haze samples and the dust motes of the beam. The next
   * layout also uses the new tier. The post effects change in a later frame, when the GPU links
   * the programs of their new passes (`PostPipeline.setTier()`).
   *
   * @param tier The new tier.
   */
  setTier(tier: QualityTier): void {
    if (tier === this.#tier) {
      return;
    }
    this.#tier = tier;
    setBodyMapScale(TIER_SETTINGS[tier].bodyMapScale);
    if (this.#view) {
      setLightsTier(this.#view.lights, tier);
      if (this.#view.venue === 'christmas-town') {
        this.#town?.setChristmasTownTier(this.#view.hall, tier);
      }
      if (this.#view.venue === 'sunny-island') {
        this.#island?.setSunnyIslandTier(this.#view.hall, tier);
      }
    }
    this.#post?.setTier(tier, this.#compileTarget);
    this.resize(this.#width, this.#height, this.#devicePixelRatio);
  }

  /** True while the stage renders in wireframe mode with the bone armature (design 2.8). */
  get wireframe(): boolean {
    return this.#wireframe;
  }

  /**
   * Turns wireframe mode with the bone armature on or off (design 2.8). The module
   * `scene/wireframe.ts` loads on the first enable so the first download holds none of it (design
   * 7.2), and normal rendering keeps its materials untouched.
   *
   * @param enabled True for wireframe mode with armature.
   */
  setWireframe(enabled: boolean): void {
    this.#wireframe = enabled;
    if (enabled && !this.#wireframeRenderer && !this.#wireframeLoading) {
      this.#wireframeLoading = true;
      import('./wireframe.ts')
        .then(({ WireframeRenderer }) => {
          this.#wireframeRenderer = new WireframeRenderer({
            bodyBones: BODY_BONES,
            digitBones: DIGIT_BONES,
            boneIndex,
            armatureOf: playerArmatureOf,
          });
          this.#wireframeLoading = false;
        })
        .catch((error: Error) => {
          this.#wireframeLoading = false;
          reportError(error);
        });
    }
  }

  /**
   * Returns the camera to the default view of the stage ("Reset view", design 2.5). The app then
   * renders in Free mode.
   */
  resetView(): void {
    this.#view?.camera.reset();
  }

  /**
   * True while the camera is not at the default view of "Reset view" (design 2.5), for example
   * after a drag. False with no layout.
   */
  get viewMoved(): boolean {
    return this.#view?.camera.moved ?? false;
  }

  /** The frame of the camera on the canvas, in CSS pixels (design 4.5), or `null` with no layout. */
  get frame(): ViewFrame | null {
    return this.#view?.camera.frame ?? null;
  }

  /**
   * The height of the canvas from the last {@link StageScene.resize}, in CSS pixels. A read of the
   * canvas size in a frame after a write of the DOM forces a style and layout pass.
   */
  get height(): number {
    return this.#height;
  }

  /** The width of the canvas divided by its height, for the shots of design 5.6. */
  get aspect(): number {
    return this.#width / this.#height;
  }

  /**
   * The height of the top bar of the letterbox, in CSS pixels (design 2.5): 0 in Free mode and on
   * a canvas wider than 21:9 with no strip. It comes from the current canvas size, the strip, and
   * the move of the bars. The visible box of the last frame does not change it. A frame with no
   * layout, such as a frame during the load, does not update that box, so the box of a 1 × 1
   * canvas lifted the bar of the controls to the middle of the window.
   */
  get letterboxBar(): number {
    const box = this.#cinemaBox();
    return this.#barSize(box.y - box.height / 2);
  }

  /**
   * The height of the bottom bar of the letterbox, in CSS pixels (design 2.5). A strip above the
   * bar makes it higher than the top bar. It has the source of {@link StageScene.letterboxBar}.
   */
  get letterboxBottom(): number {
    const box = this.#cinemaBox();
    return this.#barSize(this.#height - box.y - box.height / 2);
  }

  /**
   * The width of each of the side bars of the letterbox, in CSS pixels (design 2.5): 0 in Free
   * mode and on a canvas narrower than 21:9 with no strip. It has the source of
   * {@link StageScene.letterboxBar}.
   */
  get letterboxSide(): number {
    return this.#barSize((this.#width - this.#cinemaBox().width) / 2);
  }

  /**
   * Gives the frame of Cinematic mode on the canvas: the letterbox above the strip of the page
   * (design 2.5). With no layout, it has no strip.
   *
   * @returns The box, in CSS pixels.
   */
  #cinemaBox(): FrameBox {
    return this.#view?.camera.cinemaBox ?? letterbox(this.#width, this.#height);
  }

  /**
   * Gives the size of one bar of the letterbox at the current move of the bars.
   *
   * @param full The size of the bar in Cinematic mode, in CSS pixels.
   * @returns The size of the bar, in CSS pixels.
   */
  #barSize(full: number): number {
    const share = this.#shown.cinema;
    if (share <= 0) {
      return 0;
    }
    return Math.max(0, full * share);
  }

  /**
   * Asks the next change of the camera mode to blend the camera too (design 2.5). The toggle
   * asks it. A drag, a pinch, a wheel, or "Reset view" changes the mode with no blend of the
   * camera, so the user input or the default view takes the camera at once. The bars, the light
   * of the shot, and the focus blend at each change.
   */
  blendNextModeChange(): void {
    this.#blendCamera = true;
  }

  /**
   * Starts the blend of a change of the camera mode in the frame of the change (design 2.5), and
   * gives the share of the rest of the way that this frame moves the values on the screen toward
   * the live values (`blendShare()`). With reduced motion, the change is a hard cut.
   *
   * @param camera The camera of the layout.
   * @param cinematic True in Cinematic mode.
   * @param nowMs The time of the frame, in milliseconds.
   * @returns The share: 1 with no blend.
   */
  #followMode(camera: StageCamera, cinematic: boolean, nowMs: number): number {
    if (cinematic !== this.#cinematic) {
      this.#cinematic = cinematic;
      this.#modeMove = this.#reducedMotion ? null : { startMs: nowMs, weight: 0 };
      if (this.#blendCamera) {
        camera.startBlend(nowMs, cinematic);
      } else {
        camera.stopBlend();
      }
    }
    this.#blendCamera = false;

    const move = this.#modeMove;
    if (!move) {
      return 1;
    }
    const w = modeBlendWeight(nowMs - move.startMs);
    const share = blendShare(move.weight, w);
    move.weight = w;
    if (w >= 1) {
      this.#modeMove = null;
    }
    return share;
  }

  /**
   * Gives the view of the frame for a share of the letterbox (design 2.5).
   *
   * @param share The share of the letterbox, from 0 (Free mode) to 1 (Cinematic mode).
   * @returns The view of the post effects.
   */
  #letterboxView(share: number): PostView {
    if (share <= 0) {
      return { rect: null, imageHeight: 1, cinema: 0 };
    }

    const width = this.#width;
    const height = this.#height;
    const frame = this.#cinemaBox();
    const visible = mixBox({ x: width / 2, y: height / 2, width, height }, frame, share);
    return {
      rect: uvRectOf(visible, width, height),
      imageHeight: 1 + (frame.height / height - 1) * share,
      cinema: share,
    };
  }

  /**
   * Renders one frame of the current layout. With no layout, it does nothing. The beam takes the
   * factor of the shot, or in Free mode the factor of the camera distance (design 4.5, 5.6). In
   * Cinematic mode, the scene shows in the letterbox, and the canvas is black around it (design
   * 2.5). No pass renders the scene under the bars.
   *
   * When the camera and the key shadow of the frame are set, the frame poses only the players in
   * the view of the camera, or whose shadow can fall into it ({@link FramePoser},
   * `markNeeded()`, design 5.1, 9.7). The other players hide until a frame needs
   * them again. A pose is a function of the song time, so such a player shows the correct pose.
   *
   * @param shot The camera of the shot of the frame in Cinematic mode, or `null` in Free mode.
   *   Then the orbit controls move the camera (design 2.5).
   * @param cover The parts of the page over the canvas, which move the frame (design 2.8).
   * @param ring The box of the load ring of the play button of the first screen, in CSS pixels,
   *   or `null` while it does not show. The stage shrinks until it is clear of it.
   * @param poser The poses of the frame, or `null` to keep the poses of the players. Then all
   *   players show.
   */
  render(
    shot: CameraPose | null,
    cover: FrameCover,
    ring: ScreenBox | null,
    poser: FramePoser | null,
  ): void {
    const view = this.#view;
    if (!view) {
      return;
    }
    const nowMs = performance.now();
    const cinematic = shot !== null;
    const share = this.#followMode(view.camera, cinematic, nowMs);
    let beam: number;
    let light: number;
    let spot = 0;
    if (shot) {
      view.camera.follow(shot, nowMs);
      beam = shot.beam;
      light = shot.light;
      spot = shot.spot;
    } else {
      view.camera.update(nowMs);
      const place = view.camera.camera.position.toArray(freePlace);
      beam = freeBeamOpacity(view.stageSide, this.aspect, place);
      light = freeShotLight(view.stageSide, this.aspect, place);
    }
    // The blend of a change of the mode moves the values of the last frame toward the live ones.
    const shown = this.#shown;
    const cinema = mix(shown.cinema, cinematic ? 1 : 0, share);
    beam = mix(shown.beam, beam, share);
    light = mix(shown.light, light, share);
    spot = mix(shown.spot, spot, share);
    // A close shot of players fits the key shadow to its subject. The blend of a change of the
    // mode shows more of the stage, so it keeps the map of the stage (design 4.5).
    fitKeyShadow(view.lights, shot && share >= 1 ? (shot.shadowFit ?? null) : null);
    this.#lightShot(view, light, spot);
    // The frame of the camera glides first, so the letterbox of the post effects has its strip.
    view.camera.frameTo(cover, ring, performance.now(), Math.max(0, cinema));
    const postView = this.#letterboxView(cinema);
    const feet = this.#followAim(view, performance.now());
    const camera = view.camera.camera;
    const timeSec = effectTime(performance.now(), this.#reducedMotion);
    if (this.#wireframe && this.#wireframeRenderer) {
      this.#updateVenue(
        view.venue,
        view.hall,
        camera.position,
        this.#beamDepth.size[1],
        timeSec,
        view.spots,
      );
      this.#holdPose(view, poser, shot, false);
      const live = this.#focusOf(view, shot, performance.now());
      const focus = shown.focus ? blendFocus(shown.focus, live, share) : live;
      this.#shown = { cinema, beam, light, spot, focus };
      const wire = this.#wireframeRenderer;
      if (this.#post) {
        this.#post.renderRaw(() => {
          wire.render(this.#renderer, camera, view);
        }, postView);
      } else {
        this.#scissorCanvas(postView.rect);
        wire.render(this.#renderer, camera, view);
      }
      view.scene.matrixWorldAutoUpdate = true;
      releaseSkeletons(view.players);
      return;
    }
    const beamGroup = view.lights.children.find((child) => child instanceof Group);
    const depthPass = beamGroup instanceof Group;
    if (depthPass) {
      this.#holdPose(view, poser, shot);
      const hidden = this.#hidden;
      hidden.length = 0;
      hidden.push(...view.effects, view.hall);
      this.#beamDepth.crop(postView.rect);
      this.#beamDepth.render(this.#renderer, view.scene, camera, hidden, this.#variants);
      setBeamFrame(beamGroup, {
        stageSide: view.stageSide,
        factor: beam,
        camera,
        timeSec,
        depth: this.#beamDepth,
        feet,
        lamps: view.lamps,
        strengthScale: view.look.beam.strengthScale,
        floorFade: view.look.beam.floorFade,
        growth: view.look.beam.growth,
      });
    }
    this.#updateVenue(
      view.venue,
      view.hall,
      camera.position,
      this.#beamDepth.size[1],
      timeSec,
      view.spots,
    );
    if (!depthPass) {
      this.#holdPose(view, poser, shot);
    }
    // The focus reads the posed head of the hero of the shot.
    const live = this.#focusOf(view, shot, performance.now());
    const focus = shown.focus ? blendFocus(shown.focus, live, share) : live;
    this.#shown = { cinema, beam, light, spot, focus };
    renderScenePass(this.#renderer.shadowMap, depthPass, () => {
      if (this.#post) {
        const haze = depthPass ? this.#hazeOf(view) : null;
        const vignette = vignetteOf(light, postView.cinema) * view.look.vignette;
        this.#post.render(view.scene, camera, focus, view.effects, timeSec, {
          haze,
          depth: depthPass ? { texture: this.#beamDepth.texture, parts: view.depthParts } : null,
          vignette,
          view: postView,
          bloomThreshold: view.look.bloomThreshold,
          bloomStrength: view.look.bloomStrength,
          bloomDiffusion: view.look.bloomDiffusion,
          shadowTint: view.look.shadowTint,
          toe: view.look.toe,
          black: view.look.black,
          grain: view.look.grain,
          floorGloss: view.look.floorGloss,
          contactShade: view.look.contactShade,
        });
      } else {
        this.#scissorCanvas(postView.rect);
        this.#renderer.render(view.scene, camera);
      }
    });
    view.scene.matrixWorldAutoUpdate = true;
    releaseSkeletons(view.players);
  }

  /**
   * Limits the render to the canvas to the letterbox, with no post effects (design 2.5). The
   * browser clears the canvas before each frame, so the bars stay black.
   *
   * @param rect The part of the canvas that shows the scene, or `null` for the full canvas.
   */
  #scissorCanvas(rect: UvRect | null): void {
    const renderer = this.#renderer;
    renderer.setScissorTest(rect !== null);
    if (rect) {
      const width = this.#width;
      const height = this.#height;
      renderer.setScissor(
        rect.left * width,
        rect.bottom * height,
        (rect.right - rect.left) * width,
        (rect.top - rect.bottom) * height,
      );
    }
  }

  /**
   * Poses the players that a frame needs, and updates the world matrices and the bone matrices of
   * the frame one time, before its first render (`holdSkeletons()`). The renders of the frame then
   * update neither of them again. The camera and the key shadow of the frame must be set.
   *
   * @param view The layout of the frame.
   * @param poser The poses of the frame, or `null` to keep the poses. Then all players show.
   * @param shot The camera of the shot of the frame, or `null` in Free mode. The frame poses its
   *   heroes, because the focus reads their heads (design 4.5, 5.6).
   * @param shadows True to also pose players whose shadows can fall into the view.
   */
  #holdPose(
    view: LayoutView,
    poser: FramePoser | null,
    shot: CameraPose | null,
    shadows = true,
  ): void {
    const cull = view.poseCull;
    const needed = cull.needed;
    if (poser) {
      const camera = cameraView(view.camera.camera, this.#cameraView);
      const light = this.#keyLight;
      const shadow =
        shadows && this.#renderer.shadowMap.enabled ? keyShadowView(view.lights, light) : null;
      markNeeded(cull, camera, shadow, light);
      const hero = heroMeshIndex(view, shot?.hero ?? null);
      if (hero !== null) {
        needed[hero] = 1;
      }
      const heroFrom = heroMeshIndex(view, shot?.heroFrom ?? null);
      if (heroFrom !== null) {
        needed[heroFrom] = 1;
      }
      applyScenePose(view.players, poser(needed), needed);
    } else {
      needed.fill(1);
    }
    for (let i = 0; i < view.players.length; i++) {
      const mesh = view.players[i];
      if (mesh) {
        mesh.visible = needed[i] === 1;
      }
    }

    view.scene.updateMatrixWorld();
    view.scene.matrixWorldAutoUpdate = false;
    holdSkeletons(view.players, needed);
    for (const [mesh, spheres] of view.culled) {
      if (mesh.boundingSphere && mesh.visible) {
        fitPoseSphere(mesh, spheres, mesh.boundingSphere);
      }
    }
  }

  /**
   * Sets the light of the shot of a frame (design 4.5, 5.6): the lamps of a close shot around the
   * target of the camera, which light the players and the props, and the extra exposure. The
   * exposure takes the shade share of the rig, as the soft key does.
   *
   * @param view The layout of the frame. Its camera has the place of the frame.
   * @param light The weight of the light of a close shot, from 0 to 1.
   * @param spot The weight of the follow-spot, from 0 to 1.
   */
  #lightShot(view: LayoutView, light: number, spot: number): void {
    const camera = view.camera.camera;
    const rig = shotRig(camera.position.toArray(), view.camera.target, camera.fov, spot);
    setShotLight(this.#shot, rig, light, spot);
    const stops = SHOT_LOOK.exposure * light * rig.shade;
    this.#renderer.toneMappingExposure = this.#exposure * 2 ** stops;
  }

  /**
   * Gives the room haze of a frame (design 4.5): it starts at the point that the camera looks at,
   * so the subject and the stage in front of it stay clear.
   *
   * @param view The layout of the frame. The depth pass of the beam rendered its depth.
   * @returns The haze.
   */
  #hazeOf(view: LayoutView): HazeFrame {
    const camera = view.camera.camera;
    const haze = view.look.haze;
    const frame: HazeFrame = {
      depth: this.#beamDepth.texture,
      start: camera.position.distanceTo(aimPoint.fromArray(view.camera.target)),
      stageSide: view.stageSide,
      light: rimLightPlace(view.stageSide),
      floorY: -STAGE_THICKNESS,
      color: haze.color,
      density: haze.density,
      forward: haze.forward,
      skyFade: haze.skyFade,
      height: haze.height,
    };
    return view.venue === 'hall' ? { ...frame, shell: hallShell(view.stageSide) } : frame;
  }

  /**
   * Eases the stage lights to the aim of the solo flags (design 2.4, 4.5): the pool, the hot spot,
   * the aim of the key light, the aim of the rim lights, and the pools of the beams. The ease stops
   * when the lights reach the aim.
   *
   * @param view The layout of the frame.
   * @param nowMs The time of the frame, in milliseconds.
   * @returns The feet of the visible beams of the frame, or `undefined` with no aim.
   */
  #followAim(view: LayoutView, nowMs: number): readonly StagePair[] | undefined {
    const from = this.#aim;
    const target = this.#aimTarget;
    const dtSec = (nowMs - this.#aimMs) / 1000;
    this.#aimMs = nowMs;
    if (!from || !target) {
      return undefined;
    }
    let aim = from;
    if (from !== target) {
      const eased = easeAim(from, target, easeShare(dtSec, this.#reducedMotion));
      aim = aimGap(eased, target) < AIM_SETTLED ? target : eased;
      this.#aim = aim;
      setPoolAim(this.#pool, aim);
      aimKeyLight(view.lights, view.stageSide, aim.center[0], aim.center[1]);
      aimRimLights(view.lights, view.stageSide, aim.beam[0], aim.beam[1]);
      setRimLights(this.#rim, view.lights, view.look.lights.rimFloor);
    }
    const feet = lampFeet(aim, view.stageSide);
    setLampPools(this.#pool, feet, view.stageSide, view.look.lights.lampPool, view.lamps);
    return feet;
  }

  /**
   * Calculates the focus of a frame (design 4.5). A shot focuses on the nearer eye of its hero,
   * or on the detail of an insert, after the focus pull of a cut (`CameraPose.focusPull`). Free mode focuses on the first player or the stage top
   * in the middle of the frame, and the focus moves to a new distance in about 0.3 s, at once
   * with reduced motion.
   *
   * @param view The layout of the frame.
   * @param shot The camera of the shot of the frame, or `null` in Free mode.
   * @param nowMs The time of the frame, in milliseconds.
   * @returns The focus.
   */
  #focusOf(view: LayoutView, shot: CameraPose | null, nowMs: number): Focus {
    const camera = view.camera.camera;
    const position = camera.position.toArray();
    const target = view.camera.target;
    let focus: Focus;
    if (shot) {
      const focusView = { position, target, fov: camera.fov, aspect: CINEMA_ASPECT };
      const detail = shot.detail ?? false;
      const to = heroDepth(view, focusView, shot.hero ?? null, detail);
      const from = heroDepth(view, focusView, shot.heroFrom ?? shot.hero ?? null, detail);
      const share = shot.heroShare ?? 1;
      // During a blend, the focus goes from the eye of the hero of the previous shot. A hero with
      // no eye or head in the frame takes the point that the camera looks at.
      const toPoint = camera.position.distanceTo(aimPoint.fromArray(target));
      const depth =
        to === null && from === null
          ? null
          : (from ?? toPoint) + ((to ?? toPoint) - (from ?? toPoint)) * share;
      focus = focusOf(
        position,
        target,
        camera.fov,
        camera.far,
        view.stageSide,
        shot.focusPull ?? 1,
        depth,
      );
    } else if (view.look.backdrop) {
      const orbit = camera.position.distanceTo(aimPoint.fromArray(target));
      focus = backdropFocusOf(orbit, camera.far, view.stageSide, view.look.backdrop);
    } else {
      let distance = freeFocusDistance(position, target, view.stageSide, view.spots);
      const last = this.#focusDistance;
      if (last !== null && !this.#reducedMotion) {
        const share = Math.exp(-(nowMs - this.#focusMs) / FREE_LENS.glideMs);
        distance += (last - distance) * share;
      }
      const orbit = camera.position.distanceTo(aimPoint.fromArray(target));
      focus = freeFocusOf(orbit, distance, camera.fov, camera.far, view.stageSide);
    }

    this.#focusDistance = focus.distance;
    this.#focusMs = nowMs;
    return focus;
  }

  /**
   * Makes the environment of the reflections, the bake of the static props, and the captured
   * environment of the shown layout again after a restored WebGL context, in steps (design 7.2).
   * The PMREM of the environment, the bake, and the capture render one time, so a lost context
   * loses their content. The renderer makes its own state again in its listener of the restore.
   * The steps wait for the GPU, and WebGL changes the status of a fence or of a parallel compile
   * only between two tasks, so `runAll()` cannot run them: the app runs them in slices.
   *
   * @returns The steps.
   */
  *restoreSteps(): Steps<undefined> {
    // The generator of the lost context holds no valid target, so a new one makes the maps.
    this.#pmrem.dispose();
    this.#pmrem = new PMREMGenerator(this.#renderer);
    for (const target of this.#environments.values()) {
      target.dispose();
    }
    this.#environments.clear();
    const view = this.#view;
    if (!view) {
      return undefined;
    }

    const environment = yield* createEnvironmentSteps(
      this.#renderer,
      this.#pmrem,
      this.#compileTarget,
      view.look.environment,
    );
    this.#environments.set(view.venue, environment);
    view.scene.environment = environment.texture;
    const bake = view.bake;
    if (bake) {
      bake.target.dispose();
      const { target } = yield* this.#bakeSteps(
        view.scene,
        bake.stageSide,
        bake.stage,
        bake.props,
        bake.bodies,
        bake.uniforms,
        null,
      );
      bake.target = target;
    }
    const capture = view.capture;
    if (capture) {
      capture.target.dispose();
      const { target } = yield* this.#captureSteps(
        view.scene,
        capture.venue,
        capture.look,
        capture.hall,
        capture.stageSide,
        capture.options,
        null,
      );
      capture.target = target;
    }
    return undefined;
  }

  #disposeView(): void {
    if (!this.#view) {
      return;
    }
    this.#view.bake?.target.dispose();
    this.#view.bake?.bodies?.geometry.dispose();
    this.#view.capture?.target.dispose();
    disposeTree(this.#view.scene, new Set([...this.#materials, ...this.#variants.copies]));
    this.#view.camera.dispose();
    this.#view = null;
  }
}
