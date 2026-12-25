import {
  BackSide,
  Frustum,
  Group,
  Light,
  Line,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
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
  Object3D,
  PerspectiveCamera,
  SkinnedMesh,
  WebGLRenderer,
  WebGLShadowMap,
} from 'three';

import { rimLightPlace } from '@pawchestra/core/models/beam.ts';
import type { LampSet } from '@pawchestra/core/models/beam.ts';
import { BODY_BONES, DIGIT_BONES } from '@pawchestra/core/models/body-format.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import type { PlacedBox } from '@pawchestra/core/models/footprint.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { layoutObstacles } from '@pawchestra/core/models/layout-scene.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { headOf } from '@pawchestra/core/pose/plan.ts';
import type { ScenePose } from '@pawchestra/core/pose/types.ts';
import { freeBeamOpacity } from '@pawchestra/core/shots/beam-opacity.ts';
import type { FrameCover, ScreenBox, ViewFrame } from '@pawchestra/core/shots/frame.ts';
import { CONDUCTOR_OWNER } from '@pawchestra/core/shots/clearance.ts';
import type { ShotRoom } from '@pawchestra/core/shots/room.ts';
import type { CameraPose } from '@pawchestra/core/shots/types.ts';
import { CINEMA_ASPECT } from '@pawchestra/core/shots/view.ts';
import type { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import { buildSceneProps } from '@pawchestra/core/models/props.ts';
import { STAGE_THICKNESS, buildSheets, buildStage } from '@pawchestra/core/models/stage.ts';
import type { Score } from '@pawchestra/core/score/types.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { StageCamera } from './camera.ts';
import { disposeTree, materialsOf } from './dispose.ts';
import {
  CAPTURE,
  ENVIRONMENT,
  captureEnvironmentSteps,
  createEnvironmentSteps,
} from './environment.ts';
import type { CaptureOptions } from './environment.ts';
import {
  backdropFocusOf,
  focusOf,
  heroFocusDepth,
  holdFocusOf,
} from '@pawchestra/core/lens/focus.ts';
import type { Focus, FocusSpot, FocusView } from '@pawchestra/core/lens/focus.ts';
import { createGeometry, createMaterials } from './geometry.ts';
import { createHallSteps, hallShell } from './hall/hall.ts';
import { hallStage } from './hall/hall-stage.ts';
import { updateSeeThrough } from './see-through.ts';
import type * as TownModule from './christmas-town/christmas-town.ts';
import type * as IslandModule from './island/island.ts';
import type * as WoodHallModule from './wood-hall/wood-hall.ts';
import { woodHallBox } from './wood-hall/wood-hall-room.ts';
import { DEFAULT_SCENE, cameraRoomOf, lampsOf, setVenueFrame, venueLookOf } from './venue.ts';
import type { SceneId, VenueLook } from './venue.ts';
import { BeamDepth, setBeamFrame } from './beam.ts';
import { setBodyMapScale } from './body-texture.ts';
import { letterbox, mixBox, uvRectOf } from './letterbox.ts';
import type { FrameBox, UvRect } from './letterbox.ts';
import { blendFocus, blendShare, mix, modeBlendWeight } from './mode-blend.ts';
import { boneSpheres, fitPoseSphere } from './bounds.ts';
import { FineBodies } from './fine-bodies.ts';
import { setFineStrands } from './fur-strands.ts';
import { runSliced } from './slices.ts';
import type { BoneSpheres } from './bounds.ts';
import {
  aimKeyLight,
  aimRimLights,
  fitKeyShadow,
  createLights,
  keyShadowView,
  placeKeyLight,
  setLightsTier,
  styleLights,
} from './lights.ts';
import type { LightRigSettings } from './lights.ts';
import { LIGHT_RIGS, rigKeyPlace } from './light-rigs.ts';
import { stageLampRig } from './beam-lamp.ts';
import { dressingAnchors } from './backdrop.ts';
import { addToClearance, clearanceBounds, closeUnreached, emptyClearance } from './clearance.ts';
import type { Clearance } from './clearance.ts';
import { venueTriangles } from './venue-triangles.ts';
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
import { createSheetPrint } from './sheets.ts';
import type { SheetPrint, SheetTitles } from './sheets.ts';
import { NO_PROP_DRESSING, PropDecor, standSway } from './prop-dressing.ts';
import type { DressingParts, PropDressing } from './prop-dressing.ts';
import { PostPipeline, targetFormatOf } from './post.ts';
import type { HazeFrame, PostView, TargetFormat } from './post.ts';
import { FRAME_VIGNETTE, POST_LOOK } from './post.ts';
import { createRimUniforms, setRimLights } from './rim-light.ts';
import { SHOT_LOOK, createShotUniforms, setShotLight } from './shot-light.ts';
import { freeShotLight, shotRig } from '@pawchestra/core/shots/shot-light.ts';
import { gradeLutSteps } from './grade.ts';
import { createRenderer } from './renderer.ts';
import { aimGap, easeAim, easeShare, soloAim } from './solo-light.ts';
import {
  CLASSIC_LOOK,
  STAGE_SHADOW,
  WALNUT_STAGE,
  classicFinishUniforms,
  createStage,
  createStageMaterial,
  noBakeUniforms,
  setFinishUniforms,
  stageOfStyle,
} from './stage.ts';
import type { StageLook, StageStyle } from './stage.ts';
import { noStageTextUniforms } from './stage-text.ts';
import type { StageTextUniforms } from './stage-text.ts';
import { VariantMaterials } from './variants.ts';
import type { StageBakeUniforms } from './stage.ts';
import { bodyProxyMesh } from './body-proxies.ts';
import { bakeStageSteps } from './stage-bake.ts';
import { compileInto, gpuDoneSteps, programsReadySteps } from './programs.ts';
import { depthGeometryOf } from './shared-corners.ts';
import type { WireframeRenderer } from './wireframe.ts';
import { STAGE_STYLES } from './stage-style.ts';
import type { LightStyle } from './stage-style.ts';
import { DEFAULT_BACKDROP } from './backdrop-settings.ts';
import type { LightSettings, WindSettings } from './backdrop-settings.ts';
import { windAt, windDrift, windState } from './wind.ts';

/**
 * Gives the strength of the vignette of a frame (design 4.5, post effects). `light` and `cinema`
 * are from 0 to 1.
 */
function vignetteOf(light: number, cinema: number): number {
  const free = POST_LOOK.vignette + (SHOT_LOOK.vignette - POST_LOOK.vignette) * light;
  const boost = SHOT_LOOK.vignette / POST_LOOK.vignette;
  const frame = FRAME_VIGNETTE.strength * (1 + (boost - 1) * light);
  return free + (frame - free) * cinema;
}

interface StageSceneOptions {
  readonly tier: QualityTier;
  readonly devicePixelRatio: number;
  /** The color format of a render target of the GPU, from the probe of WebGL2 (design 2.6). */
  readonly targetFormat: TargetFormat;
  readonly reducedMotion: boolean;
}

/**
 * Gives the players of `layout`, then the conductor on the podium if the layout has one (design
 * 4.2, 4.5, 4.6).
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
 */
function bodyBoxes(layout: SceneLayout, models: ModelCache): PlacedBox[] {
  const count = layout.players.length + (layout.conductor ? 1 : 0);
  return layoutObstacles(layout, models)
    .slice(0, count)
    .flatMap((obstacle) => obstacle.boxes);
}

/** Gives the highest point of the players above the stage top, in meters (design 2.8). */
function playersTop(layout: SceneLayout, models: ModelCache): number {
  let top = 0;
  for (const place of layout.players) {
    const { species, instrument, kettles, support } = place.cast;
    const head = headOf(models.get(species, instrument, kettles, support), place);
    top = Math.max(top, head[1] + HEAD_TOP);
  }
  return top;
}

/** Gives the heads of the players and the conductor, for the lens of the far views (design 4.5). */
function focusSpots(layout: SceneLayout, models: ModelCache): FocusSpot[] {
  return playerSpots(layout).map((spot) => {
    const model = models.get(spot.species, spot.instrument, spot.kettles, spot.support);
    const [x, top, z] = headOf(model, spot);
    return { x, z, top };
  });
}

/**
 * Fixes the matrices of the static objects so frames do not compose them again (design 9.7). An
 * object that writes its own matrix, such as the bands of a harp, keeps it.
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
 * Lets three.js cull the player meshes in each pass (design 4.5). The players of one model share
 * the spheres of their shared geometry, also a pianist with positions of its own.
 */
function* cullPlayersSteps(players: readonly SkinnedMesh[]): Steps<Map<SkinnedMesh, BoneSpheres>> {
  const byGeometry = new Map<BufferGeometry, BoneSpheres | null>();
  const culled = new Map<SkinnedMesh, BoneSpheres>();
  for (const mesh of players) {
    const geometry = sharedGeometryOf(mesh);
    let spheres = byGeometry.get(geometry);
    if (!spheres) {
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
 * Gives the poses of a frame for the players with the flag 1 in `needed` (design 9.7): one flag
 * for each player, then one for the conductor. A pose with the flag 0 can keep the values of an
 * older frame.
 */
export type FramePoser = (needed: Uint8Array) => ScenePose;

const viewProjection = new Matrix4();

/**
 * Calculates the view of `camera` into `out` for the cull of the poses (design 9.7). It updates
 * the world matrix of `camera`, so the renderer gets the same view.
 */
function cameraView(camera: PerspectiveCamera, out: Frustum): Frustum {
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return out.setFromProjectionMatrix(viewProjection, camera.coordinateSystem, camera.reversedDepth);
}

function heroMeshIndex(view: LayoutView, hero: number | null): number | null {
  if (hero === null) {
    return null;
  }
  const index = hero === CONDUCTOR_OWNER && view.layout.conductor ? view.players.length - 1 : hero;
  return index >= 0 && index < view.players.length ? index : null;
}

const heroHead: HeadPoints = { eyeL: [0, 0, 0], eyeR: [0, 0, 0], head: [0, 0, 0] };
const freePlace: [number, number, number] = [0, 0, 0];
const seeCamera: [number, number, number] = [0, 0, 0];
const aimPoint = new Vector3();

/**
 * Gives the view depth of the focus on the nearer eye of `hero`, in meters (design 4.5, 5.6), or
 * `null` for no hero or a hero out of the frame. The frame must have posed the hero. When `detail`
 * is true and no eye is in the frame, the focus stays on the detail.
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

/** The flags of a seat that the solo light reads (design 2.4). */
interface SoloFlag {
  readonly soloed: boolean;
}

/**
 * The layer of the draws of {@link StageScene} that warm a new scene (design 7.2). No object of
 * the stage uses it, so such a draw sees only the objects that the warm step puts on it.
 */
const WARM_LAYER = 31;

/** The difference of two aims below which the ease of the stage lights stops, in meters. */
const AIM_SETTLED = 1e-3;

interface LayoutView {
  readonly layout: SceneLayout;
  readonly venue: SceneId;
  readonly look: VenueLook;
  /** In meters. */
  readonly stageSide: number;
  readonly lamps: LampSet;
  /** The free space of the film camera, or `null` for a venue with no walls (design 5.6). */
  readonly cameraRoom: ShotRoom | null;
  /** The heads of the players and the conductor, for the lens of the far views (design 4.5). */
  readonly spots: readonly FocusSpot[];
  readonly scene: Scene;
  readonly camera: StageCamera;
  readonly lights: Group;
  readonly beam: Group;
  /** The meshes of the players in the order of `ScenePose.players`, then the conductor, if any. */
  readonly players: readonly SkinnedMesh[];
  readonly culled: ReadonlyMap<SkinnedMesh, BoneSpheres>;
  readonly poseCull: PoseCull;
  readonly fine: FineBodies;
  readonly hall: Group;
  readonly stageGroup: Object3D;
  readonly props: Object3D;
  /** The light effects that write no depth, such as the visible beam (post.ts). */
  readonly effects: readonly Object3D[];
  /**
   * The objects in the depth pass of the beam that are not in the hall: the stage, the props, and
   * the players. The depth of field copies their depth from that pass (`SceneDepth` of
   * post.ts).
   */
  readonly depthParts: readonly Object3D[];
  /** The stage mesh, which a new stage style builds again (design 4.5, stage style). */
  readonly stage: Mesh | null;
  /** The stage of the venue, which the classic stage style keeps (design 4.5, stage style). */
  readonly venueStage: StageStyle;
  /** The uniforms of the bake of the stage material, which a new stage style keeps. */
  readonly bakeUniforms: StageBakeUniforms;
  /** The bake of the static props, or `null` for a GPU with no target of floats (design 4.5). */
  readonly bake: LayoutBake | null;
  /** The captured environment, or `null` for a GPU with no target of floats (design 4.5). */
  readonly capture: LayoutCapture | null;
  /** The banners and the logos of the prop dressing on the layout (design 4.5). */
  readonly dressing: {
    readonly parts: DressingParts;
    /** The dressing of the objects. */
    from: PropDressing;
    objects: Object3D[];
  };
}

/** The scene of a layout from {@link StageScene.prepareSteps}, ready to show. */
export interface PreparedLayout {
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
  target: WebGLRenderTarget;
  readonly venue: SceneId;
  readonly look: VenueLook;
  readonly hall: Group;
  /** In meters. */
  readonly stageSide: number;
  readonly options: CaptureOptions;
}

/** The bake of the static props of a layout, which a restored WebGL context makes again. */
interface LayoutBake {
  /** In meters. */
  readonly stageSide: number;
  readonly stage: Mesh;
  readonly props: Mesh;
  /** The proxies of the bodies of the players, which hide the sky in the bake, or `null`. */
  readonly bodies: Mesh | null;
  readonly uniforms: StageBakeUniforms;
  target: WebGLRenderTarget;
  /** The place of the key light of the bake (design 4.5, light setups). */
  keyPosition: Vec3;
}

/**
 * Returns the wall time of `nowMs` (in milliseconds) in seconds, or 0 with reduced motion (design
 * 2.5, 4.5).
 */
export function effectTime(nowMs: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : nowMs / 1000;
}

/**
 * Finds the objects whose materials write no depth, which the depth pass of the post effects hides.
 */
export function lightEffects(scene: Object3D): Object3D[] {
  const effects: Object3D[] = [];
  scene.traverse((object) => {
    if (!(object instanceof Mesh || object instanceof Points)) {
      return;
    }
    // The haze cone has a list of two materials, one for each side (`createBeam()`).
    if (materialsOf(object).every((material) => !material.depthWrite)) {
      effects.push(object);
    }
  });
  return effects;
}

/**
 * Renders the scene pass of a frame (design 4.5). The depth pass of the beam already rendered the
 * shadow map (`BeamDepth.render`), so this pass does not render the map again and restores
 * `shadowMap.autoUpdate` afterward.
 */
export function renderScenePass(
  shadowMap: Pick<WebGLShadowMap, 'autoUpdate'>,
  render: () => void,
): void {
  const shadows = shadowMap.autoUpdate;
  shadowMap.autoUpdate = false;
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

interface ModeMove {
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
   * The module of the wood hall, which loads when a layout first needs it, so that the first
   * download does not hold it (design 7.2).
   */
  #woodHall: typeof WoodHallModule | null = null;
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
  readonly #postFormat: TargetFormat;
  readonly #beamDepth = new BeamDepth();
  readonly #cameraView = new Frustum();
  readonly #keyLight = new Vector3();

  readonly #hidden: Object3D[] = [];
  #tier: QualityTier;
  readonly #reducedMotion: boolean;
  readonly #pool = createPoolUniforms();
  readonly #shot = createShotUniforms();
  readonly #rim = createRimUniforms();
  readonly #materials = createMaterials(this.#pool, this.#shot, this.#rim);
  readonly #variants = new VariantMaterials(this.#materials);
  /** The banners and the logos of the props (design 4.5, stand banner and folder logo). */
  readonly #decor = new PropDecor(this.#materials[0]);
  #propDressing: PropDressing = NO_PROP_DRESSING;
  /** The wind of the user (design 4.5, wind), for the stand banners and the falling snow. */
  #wind: WindSettings = DEFAULT_BACKDROP.wind;
  readonly #windVector = new Vector3();
  #view: LayoutView | null = null;
  /** The free space of each layout for the stage dressing ({@link StageScene.clearance}). */
  readonly #clearances = new WeakMap<LayoutView, Clearance>();
  #pending: PendingBuild | null = null;
  /**
   * The target that is current while a build compiles the programs of a pass into a target. Its
   * size does not change the programs, and no pass draws into it.
   */
  readonly #compileTarget = new WebGLRenderTarget(1, 1);
  #width = 1;
  /** The aspect of the frame of Cinematic mode (design 2.5, render). */
  #frameAspect = CINEMA_ASPECT;
  #height = 1;
  #devicePixelRatio = 1;
  /** The solo flags of the last call of {@link StageScene.solo}, or `null` after a new layout. */
  #soloFlags: readonly SoloFlag[] | null = null;
  #aim: LightAim | null = null;
  #aimTarget: LightAim | null = null;
  #aimMs = 0;
  #cinematic = false;
  #shown: ModeLook = { cinema: 0, beam: 1, light: 0, spot: 0, focus: null };
  #modeMove: ModeMove | null = null;
  /** True when the next change of the camera mode also blends the camera: the toggle. */
  #blendCamera = false;
  #wireframe = false;
  /** The wireframe and armature renderer, loaded on the first enable (design 7.2). */
  #wireframeRenderer: WireframeRenderer | null = null;
  #wireframeLoading = false;
  /** The stage dressing (design 4.5, backdrop), which the hall of the shown layout holds. */
  #backdrop: Group | null = null;
  /** The colors of the stage lights of the stage style (design 4.5, stage style). */
  #lightStyle: LightStyle = STAGE_STYLES.classic.light;
  /** The light controls of the user (design 4.5, light controls). */
  #lightSettings: LightSettings = DEFAULT_BACKDROP.light;
  /**
   * The uniforms of the stage text (design 4.5, stage text). The stage of each layout shares
   * them, so a new text shows at once on the shown stage.
   */
  readonly stageText: StageTextUniforms = noStageTextUniforms();
  /** The title and the subtitle on the first page of the sheets (design 4.5, sheet music). */
  #sheetTitles: SheetTitles = { title: '', subtitle: '' };
  /** The printed music of the shown layout and of a build, until their dispose. */
  readonly #sheetPrints = new Set<SheetPrint>();
  /** The look of the stage in the stage style (design 4.5, stage style). */
  #stageLook: StageLook = CLASSIC_LOOK;
  /**
   * The uniforms of the finish of the stage style. The stage of each layout shares them, so a new
   * style shows at once on the shown stage.
   */
  readonly #stageFinish = classicFinishUniforms();

  /** Creates the renderer on `canvas`. The scene shows nothing until {@link StageScene.show}. */
  constructor(canvas: HTMLCanvasElement, options: StageSceneOptions) {
    this.#canvas = canvas;
    this.#tier = options.tier;
    setBodyMapScale(TIER_SETTINGS[options.tier].bodyMapScale);
    setFineStrands(TIER_SETTINGS[options.tier].fineStrands);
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
   * Builds the scene of a layout in steps (design 4.5, 7.2), with no change of the shown layout.
   * The steps compile the shader programs of the scene and wait for the GPU, so that the first
   * frame of the layout compiles nothing. {@link StageScene.show} shows the scene;
   * {@link StageScene.cancelBuild} or a new build frees a build that did not show. `venue` is the
   * venue around the stage, and the sheets print the parts of `score` (design 4.5, sheet music).
   */
  *prepareSteps(
    layout: SceneLayout,
    models: ModelCache,
    venue: SceneId,
    score: Score,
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
    let stageStyle = WALNUT_STAGE;
    if (venue === 'christmas-town') {
      const town = yield* this.#townSteps();
      hall = yield* town.createChristmasTownSteps(layout.stageSide, this.#tier);
      stageStyle = town.TOWN_STAGE;
    } else if (venue === 'sunny-island') {
      const island = yield* this.#islandSteps();
      hall = yield* island.createSunnyIslandSteps(layout.stageSide);
      stageStyle = island.ISLAND_STAGE;
    } else if (venue === 'wood-hall') {
      const woodHall = yield* this.#woodHallSteps();
      hall = yield* woodHall.createWoodHallSteps(layout.stageSide);
      stageStyle = woodHall.woodHallStage(layout.stageSide);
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
    const venueStage = stageStyle;
    const stageGroup = createStage(
      layout.stageSide,
      podium,
      this.#pool,
      bakeUniforms,
      this.#rim,
      stageOfStyle(venueStage, this.#stageLook, this.#stageFinish),
      this.stageText,
      this.#stageLook.build.colors,
    );
    scene.add(stageGroup);
    yield;
    const lights = createLights(layout.stageSide, this.#tier, layout.conductor, {
      palette: look.lights,
      beamPalette: look.beam,
      lamps: stageLampRig(venue, layout.stageSide),
    });
    // The bake and the capture of the environment then see the lights of the stage style and of
    // the light setup, over the colors of the venue.
    placeKeyLight(lights, layout.stageSide, LIGHT_RIGS[this.#lightSettings.rig]);
    styleLights(lights, this.#styleColors(), this.#rigSetup());
    scene.add(lights);
    setRimLights(this.#rim, lights, look.lights.rimFloor);
    yield;
    const props = createStaticMesh(buildSceneProps(layout), materials);
    const sheets = createSheetPrint(
      buildSheets(layout, models),
      layout,
      score,
      materials[0],
      this.#sheetTitles,
    );
    if (sheets) {
      props.add(sheets.mesh);
      this.#sheetPrints.add(sheets);
      sheets.mesh.material.addEventListener('dispose', () => {
        this.#sheetPrints.delete(sheets);
      });
    }
    scene.add(props);
    const spots = playerSpots(layout);
    const players = yield* createPlayersSteps(spots, materials, models);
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
      layout.stageSide,
      this.#reducedMotion,
      playersTop(layout, models),
      look.view,
      look.far,
      cameraRoom,
    );
    pending.camera = camera;
    camera.setFrameAspect(this.#frameAspect);
    camera.resize(this.#width, this.#height);
    yield;
    const stage = stageGroup.children.find((child) => child instanceof Mesh);
    const beam = lights.children.find((child) => child instanceof Group);
    if (!beam) {
      throw new Error('The stage lights have no beam group.');
    }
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
    const captureHidden: Object3D[] = [playerGroup, props, beam];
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
    // The banners and the logos come after the bake and the capture, so a change of them later
    // gives the same light as at the build.
    const parts: DressingParts = { layout, models, spots, players, props };
    const dressing = {
      parts,
      from: this.#propDressing,
      objects: this.#decor.attach(parts),
    };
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
        beam,
        players,
        culled,
        poseCull,
        fine: new FineBodies(players),
        hall,
        stageGroup,
        props,
        effects: lightEffects(scene),
        depthParts: [stageGroup, props, playerGroup],
        stage: stage ?? null,
        venueStage,
        bakeUniforms,
        bake,
        capture,
        dressing,
      },
    };
  }

  /**
   * Shows the scene of a layout from {@link StageScene.prepareSteps} and frees the previous layout,
   * keeping the shared material. Resizes the camera because {@link StageScene.resize} during the
   * build resized only the shown camera.
   */
  show(prepared: PreparedLayout): void {
    const { view, aim } = prepared;
    view.camera.setFrameAspect(this.#frameAspect);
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
    // The dressing lives on from layout to layout, so the dispose of the old scene skips it.
    this.#backdrop?.removeFromParent();
    this.#disposeView();
    // The controls connect after the old controls disconnect, because a disconnect clears the
    // `touch-action` of the canvas.
    view.camera.connect(this.#canvas);
    // The lights of a new layout start at the aim with no solo, with no ease from the old stage.
    this.#soloFlags = null;
    this.#aim = aim;
    this.#aimTarget = aim;
    this.#view = view;
    if (this.#backdrop) {
      view.hall.add(this.#backdrop);
    }
    if (view.dressing.from !== this.#propDressing) {
      this.#attachDressing(view);
    }
  }

  /**
   * Sets the title and the subtitle on the first page of the sheets (design 4.5, sheet music),
   * from the fields of the render panel. The shown layout and a build draw their pages again.
   */
  setSheetTitles(titles: SheetTitles): void {
    this.#sheetTitles = titles;
    for (const print of this.#sheetPrints) {
      print.draw(titles);
    }
  }

  /**
   * Sets the props that carry an image of the user: the stand banners and the folder logos
   * (design 4.5). The shown layout changes at once.
   */
  setPropDressing(dressing: PropDressing): void {
    this.#propDressing = dressing;
    this.#decor.set(dressing);
    if (this.#view) {
      this.#attachDressing(this.#view);
    }
  }

  /**
   * Sets the wind of the user (design 4.5, wind): the stand banners sway in it, and the falling
   * snow of the town drifts with it, from the next frame.
   */
  setWind(wind: WindSettings): void {
    this.#wind = wind;
  }

  /** Replaces the banners and the logos of a layout with those of the current dressing. */
  #attachDressing(view: LayoutView): void {
    PropDecor.detach(view.dressing.objects);
    view.dressing.objects = this.#decor.attach(view.dressing.parts);
    view.dressing.from = this.#propDressing;
  }

  /**
   * Sets the stage dressing (design 4.5, backdrop), or `null` for none. The hall of each shown
   * layout holds it, so the depth of field reads its depth, and the depth pass of the beam skips
   * it, as the hall. The caller builds it for the venue of the shown layout ({@link
   * StageScene.venue}).
   */
  setBackdrop(group: Group | null): void {
    this.#backdrop?.removeFromParent();
    this.#backdrop = group;
    if (group && this.#view) {
      this.#view.hall.add(group);
    }
  }

  /** The venue of the shown layout, or the default venue with no layout (design 4.5). */
  get venue(): SceneId {
    return this.#view?.venue ?? DEFAULT_SCENE;
  }

  /**
   * Sets the colors of the stage lights of a stage style (design 4.5, stage style). The classic
   * style keeps the colors of the venue. The shown layout changes at once. Its bake and its
   * captured environment keep the lights of its build until the next build.
   */
  setLightStyle(style: LightStyle): void {
    this.#lightStyle = style;
    this.#restyleLights();
  }

  /**
   * Sets the look of the stage of a stage style (design 4.5, stage style): the boards, the edge,
   * the skirt, the podium, and the finish. The classic style keeps the stage of the venue. The
   * shown stage gets a new geometry and material at once. Its bake keeps the light of its build
   * until the next build.
   */
  setStageLook(look: StageLook): void {
    if (look === this.#stageLook) {
      return;
    }
    this.#stageLook = look;
    setFinishUniforms(this.#stageFinish, look);
    const view = this.#view;
    const stage = view?.stage;
    if (!view || !stage) {
      return;
    }
    const podium = view.layout.conductor ? view.layout.podium : null;
    const style = stageOfStyle(view.venueStage, look, this.#stageFinish);
    const oldGeometry = stage.geometry;
    stage.geometry = createGeometry(
      buildStage(view.stageSide, podium, style.parts, look.build.colors),
    );
    oldGeometry.dispose();
    const oldMaterial = stage.material;
    stage.material = createStageMaterial(
      view.stageSide,
      this.#pool,
      view.bakeUniforms,
      this.#rim,
      style.surface,
      podium,
      this.stageText,
    );
    if (oldMaterial instanceof MeshPhysicalMaterial) {
      oldMaterial.dispose();
    }
  }

  /**
   * Sets the light controls of the user (design 4.5, light controls, light setups): the light
   * setup, the center light, the haze, the beams, and the brightness. The shown layout changes at
   * once. Returns true when the bake of the shown layout has another place of the key light: it
   * then needs a new bake of the static props ({@link StageScene.relightSteps}).
   */
  setLightSettings(settings: LightSettings): boolean {
    this.#lightSettings = settings;
    const view = this.#view;
    if (view) {
      placeKeyLight(view.lights, view.stageSide, LIGHT_RIGS[settings.rig]);
    }
    this.#restyleLights();
    return this.#bakeIsOld();
  }

  /**
   * Makes the bake of the static props of the shown layout again for the place of the key light
   * of the light setup (design 4.5, light setups), in steps. The old bake stays on the stage
   * until the new one is ready. With the bake at the place already, the steps do nothing. The
   * captured environment keeps the light of its build, as for a change of the stage style.
   */
  *relightSteps(): Steps<undefined> {
    const view = this.#view;
    const bake = view?.bake;
    if (!view || !bake || !this.#bakeIsOld()) {
      return undefined;
    }
    const old = bake.target;
    const { target, keyPosition } = yield* this.#bakeSteps(
      view.scene,
      bake.stageSide,
      bake.stage,
      bake.props,
      bake.bodies,
      bake.uniforms,
      null,
    );
    // A new layout during the steps freed the old view and its targets.
    if (this.#view !== view) {
      target.dispose();
      return undefined;
    }
    bake.target = target;
    bake.keyPosition = keyPosition;
    old.dispose();
    return undefined;
  }

  /** True when the bake of the shown layout has another place of the key light than the setup. */
  #bakeIsOld(): boolean {
    const bake = this.#view?.bake;
    if (!bake) {
      return false;
    }
    const place = rigKeyPlace(bake.stageSide, LIGHT_RIGS[this.#lightSettings.rig]);
    return place.some((value, i) => Math.abs(value - (bake.keyPosition[i] ?? 0)) > 1e-6);
  }

  /** Gives the light setup and the controls of the user that change the stage lights. */
  #rigSetup(): LightRigSettings {
    const light = this.#lightSettings;
    return { rig: LIGHT_RIGS[light.rig], beams: light.beams, center: light.center };
  }

  /**
   * Gives the light colors of the stage style, or `null` for the classic style, which keeps the
   * light colors of the venue (design 4.5, light).
   */
  #styleColors(): LightStyle | null {
    return this.#lightStyle === STAGE_STYLES.classic.light ? null : this.#lightStyle;
  }

  /** Writes the stage style and the light controls to the lights of the shown layout. */
  #restyleLights(): void {
    const view = this.#view;
    if (view) {
      styleLights(view.lights, this.#styleColors(), this.#rigSetup());
      setRimLights(this.#rim, view.lights, view.look.lights.rimFloor);
    }
  }

  /** The stage side `S` of the shown layout, in meters, or 0 with no layout. */
  get stageSide(): number {
    return this.#view?.stageSide ?? 0;
  }

  /**
   * The free space of the shown layout for the stage dressing (design 4.5, dressing places): the
   * plan grid of the venue, the stage, and the batten of the lamps, or `null` with no layout. The
   * grid of a layout builds once, on the first read.
   */
  get clearance(): Clearance | null {
    const view = this.#view;
    if (!view) {
      return null;
    }
    let grid = this.#clearances.get(view);
    if (!grid) {
      const anchors = dressingAnchors(view.venue, view.stageSide);
      const ground = anchors.ground;
      grid = emptyClearance(clearanceBounds(view.stageSide));
      // The dressing is a part of the hall, but it is not a part of the venue.
      const dressing = this.#backdrop;
      const shown = dressing?.visible ?? false;
      if (dressing) {
        dressing.visible = false;
      }
      const batten = view.beam.getObjectByName('lamp-batten');
      const parts = [view.hall, view.stageGroup, ...(batten ? [batten] : [])];
      for (const part of parts) {
        part.updateWorldMatrix(true, true);
        addToClearance(grid, part, ground);
      }
      // In a hall, each item keeps its place, and the exact test needs the triangles.
      if (!anchors.moves) {
        grid = { ...grid, triangles: venueTriangles(parts, ground) };
      }
      if (dressing) {
        dressing.visible = shown;
      }
      closeUnreached(grid, ground, view.stageSide);
      this.#clearances.set(view, grid);
    }
    return grid;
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
   * Compiles the shader programs of each pass of a scene and waits until the GPU links them
   * (`KHR_parallel_shader_compile`, design 7.2). Each pass renders into a target, so each compile
   * uses `#compileTarget`: three.js gives a target other programs than the canvas.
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
   * Draws each player geometry and its depth geometry one time into `#compileTarget` on
   * {@link WARM_LAYER} (design 7.2). The first draw of a geometry uploads its buffers and builds
   * the texture of its morph targets: 25 ms for the default demo on the development Mac.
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
      const visible = mesh.visible;
      mesh.frustumCulled = false;
      mesh.visible = true;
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
      mesh.visible = visible;
      yield;
    }
    yield* gpuDoneSteps(renderer);
    return undefined;
  }

  /**
   * Captures the environment of a layout in steps (design 4.5), using the fallback environment
   * during the capture and setting the captured texture on `scene` afterward.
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

  *#townSteps(): Steps<typeof TownModule> {
    if (!this.#town) {
      yield import('./christmas-town/christmas-town.ts').then((module) => {
        this.#town = module;
      });
    }
    if (!this.#town) {
      throw new Error('The module of the Christmas town did not load.');
    }
    return this.#town;
  }

  *#islandSteps(): Steps<typeof IslandModule> {
    if (!this.#island) {
      yield import('./island/island.ts').then((module) => {
        this.#island = module;
      });
    }
    if (!this.#island) {
      throw new Error('The module of the sunny island did not load.');
    }
    return this.#island;
  }

  *#woodHallSteps(): Steps<typeof WoodHallModule> {
    if (!this.#woodHall) {
      yield import('./wood-hall/wood-hall.ts').then((module) => {
        this.#woodHall = module;
      });
    }
    if (!this.#woodHall) {
      throw new Error('The module of the wood hall did not load.');
    }
    return this.#woodHall;
  }

  /**
   * `pixels` is the drawing buffer height in pixels. When `spots` is `null`, see-through objects
   * stay as they are.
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
    setVenueFrame(hall, pixels, timeSec);
    if (venue === 'sunny-island') {
      this.#island?.setSunnyIslandTime(timeSec);
    }
    const wind = windState(this.#wind, venue);
    const air = windAt(wind, timeSec, 0, 0, this.#windVector);
    const still = this.#propDressing.stand?.fixed ?? false;
    this.#decor.setSway(timeSec, standSway(still ? 0 : air.length()));
    if (venue === 'christmas-town') {
      const drift = windDrift(wind, timeSec, this.#windVector);
      this.#town?.setChristmasTownWind(hall, drift.x, drift.z);
    }
  }

  /**
   * Bakes the light of the static props on the stage top in steps (design 4.5). The stage and the
   * props then cast no shadow in the shadow map of each frame, so only the players use it.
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
    const keyPosition = rigKeyPlace(stageSide, LIGHT_RIGS[this.#lightSettings.rig]);
    const target = yield* bakeStageSteps(this.#renderer, {
      stageSide,
      keyPosition,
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
    return { stageSide, stage, props, bodies, uniforms, target, keyPosition };
  }

  /**
   * Sets the solo flags of the seats by their index in `Score.seats` (design 2.4, 4.5). A new list
   * gives a new aim, and the same list keeps the aim.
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
   * `width` and `height` are in CSS pixels. Updates the pixel ratio when `devicePixelRatio`
   * changes.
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

  get reducedMotion(): boolean {
    return this.#reducedMotion;
  }

  /** The free space of the film camera (design 5.6), or `null` for no walls or no layout. */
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

  get tier(): QualityTier {
    return this.#tier;
  }

  /**
   * True when the shown layout has each fine body that its tier shows (design 4.4), so that two
   * renders of one frame give the same picture.
   */
  get finePlayersReady(): boolean {
    return !this.#view || this.#view.fine.ready || !this.#showsFineBodies();
  }

  /** True when the frame shows each part of its tier: the post passes and the fine bodies. */
  get tierReady(): boolean {
    return !this.#post?.changing && this.finePlayersReady;
  }

  #showsFineBodies(): boolean {
    return Number.isFinite(TIER_SETTINGS[this.#tier].fineBodyPixels);
  }

  /**
   * Starts the build of the fine bodies of a shown layout after its first frame (design 4.4, 7.2),
   * in slices between the frames. A new layout ends the build.
   */
  #startFineBodies(view: LayoutView): void {
    if (view.fine.started || !this.#showsFineBodies()) {
      return;
    }
    const camera = view.camera.camera;
    const steps = view.fine.buildSteps((mesh) => this.#warmSteps(view.scene, camera, [mesh]));
    runSliced(steps, () => this.#view === view).catch((error: Error) => {
      console.warn('The fine bodies did not build.', error);
    });
  }

  /**
   * Changes the quality tier (design 2.6). The post effects change in a later frame, when the GPU
   * links the programs of their new passes (`PostPipeline.setTier()`).
   */
  setTier(tier: QualityTier): void {
    if (tier === this.#tier) {
      return;
    }
    this.#tier = tier;
    setBodyMapScale(TIER_SETTINGS[tier].bodyMapScale);
    setFineStrands(TIER_SETTINGS[tier].fineStrands);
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

  get wireframe(): boolean {
    return this.#wireframe;
  }

  /**
   * Turns wireframe mode with the bone armature on or off (design 2.8). `wireframe.ts` loads
   * on the first enable so the first download holds none of it (design 7.2).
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

  /** Returns the camera to the default view of the stage ("Reset view", design 2.5). */
  resetView(): void {
    this.#view?.camera.reset();
  }

  /** True while the camera is not at the default view of "Reset view" (design 2.5). */
  get viewMoved(): boolean {
    return this.#view?.camera.moved ?? false;
  }

  /**
   * The frame of the camera on the canvas, in CSS pixels (design 4.5), or `null` with no layout.
   */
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

  /** The height of the bottom bar of the letterbox, in CSS pixels (design 2.5). */
  get letterboxBottom(): number {
    const box = this.#cinemaBox();
    return this.#barSize(this.#height - box.y - box.height / 2);
  }

  /** The width of each of the side bars of the letterbox, in CSS pixels (design 2.5). */
  get letterboxSide(): number {
    return this.#barSize((this.#width - this.#cinemaBox().width) / 2);
  }

  /** In CSS pixels (design 2.5). */
  #cinemaBox(): FrameBox {
    return (
      this.#view?.camera.cinemaBox ?? letterbox(this.#width, this.#height, 0, this.#frameAspect)
    );
  }

  /**
   * Sets the aspect of the frame of Cinematic mode (design 2.5, render): `CINEMA_ASPECT`, or the
   * aspect of the video of a full-frame render, which then has no bars.
   */
  setFrameAspect(aspect: number): void {
    this.#frameAspect = aspect;
    this.#view?.camera.setFrameAspect(aspect);
  }

  /** In CSS pixels. */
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
   * Starts and steps the blend of a change of the camera mode (design 2.5). Returns the share of
   * the rest of the way for this frame, or 1 with no blend or with reduced motion.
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

  /** `share` is from 0 (Free mode) to 1 (Cinematic mode) (design 2.5). */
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
   * Renders one frame of the current layout (design 2.5, 4.5, 5.1, 5.6, 9.7). When `shot` is
   * `null`, Free mode orbit controls move the camera. `ring` is the box of the load ring of the
   * play button in CSS pixels (design 2.8), or `null` while it does not show. When `poser` is
   * `null`, all players keep their poses and show.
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
      view.fine.showCoarse();
      this.#holdPose(view, poser, shot, false);
      const live = this.#focusOf(view, shot);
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
    view.fine.select(camera, this.#beamDepth.size[1], TIER_SETTINGS[this.#tier].fineBodyPixels);
    this.#holdPose(view, poser, shot);
    const hidden = this.#hidden;
    hidden.length = 0;
    hidden.push(...view.effects, view.hall);
    this.#beamDepth.crop(postView.rect);
    this.#beamDepth.render(this.#renderer, view.scene, camera, hidden, this.#variants);
    setBeamFrame(view.beam, {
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
    this.#updateVenue(
      view.venue,
      view.hall,
      camera.position,
      this.#beamDepth.size[1],
      timeSec,
      view.spots,
    );
    // The focus reads the posed head of the hero of the shot.
    const live = this.#focusOf(view, shot);
    const focus = shown.focus ? blendFocus(shown.focus, live, share) : live;
    this.#shown = { cinema, beam, light, spot, focus };
    renderScenePass(this.#renderer.shadowMap, () => {
      if (this.#post) {
        const haze = this.#hazeOf(view);
        const vignette = vignetteOf(light, postView.cinema) * view.look.vignette;
        this.#post.render(view.scene, camera, focus, view.effects, timeSec, {
          haze,
          depth: { texture: this.#beamDepth.texture, parts: view.depthParts },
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
    this.#startFineBodies(view);
  }

  /**
   * Limits the render to the canvas to `rect` when post effects are off (design 2.5). The browser
   * clears the canvas before each frame, so the bars stay black.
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
   * Poses the needed players and freezes the world matrices and the bone matrices for the renders
   * of the frame (`holdSkeletons()`). The camera and the key shadow must be set. The heroes of
   * `shot` are always posed because the focus reads their heads (design 4.5, 5.6).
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
   * Sets the light and exposure of a close shot (design 4.5, 5.6). `light` and `spot` are from 0 to
   * 1.
   */
  #lightShot(view: LayoutView, light: number, spot: number): void {
    const camera = view.camera.camera;
    const rig = shotRig(camera.position.toArray(), view.camera.target, camera.fov, spot);
    setShotLight(this.#shot, rig, light, spot);
    const stops = SHOT_LOOK.exposure * light * rig.shade;
    const styleStops = this.#styleColors()?.exposure ?? 0;
    this.#renderer.toneMappingExposure =
      this.#exposure * this.#lightSettings.brightness * 2 ** (stops + styleStops);
  }

  /** Gives the room haze starting at the camera target so the subject stays clear (design 4.5). */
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
      // The haze control of the user scales the haze of the venue (design 4.5, light controls).
      density: haze.density * this.#lightSettings.haze,
      forward: haze.forward,
      skyFade: haze.skyFade,
      height: haze.height,
      reach: haze.reach,
    };
    if (view.venue === 'wood-hall') {
      return { ...frame, shell: woodHallBox(view.stageSide) };
    }
    return view.venue === 'hall' ? { ...frame, shell: hallShell(view.stageSide) } : frame;
  }

  /**
   * Eases the stage lights to the solo aim and returns the feet of the visible beams (design 2.4,
   * 4.5).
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
   * Calculates the focus of a frame (design 4.5): the nearer eye of the shot hero (or the detail
   * of an insert), or all the players in Free mode and the far shots.
   */
  #focusOf(view: LayoutView, shot: CameraPose | null): Focus {
    const camera = view.camera.camera;
    const position = camera.position.toArray();
    const target = view.camera.target;
    if (shot) {
      const focusView = { position, target, fov: camera.fov, aspect: this.#frameAspect };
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
      return focusOf(
        position,
        target,
        camera.fov,
        camera.far,
        view.stageSide,
        view.spots,
        shot.focusPull ?? 1,
        depth,
      );
    }
    if (view.look.backdrop) {
      const orbit = camera.position.distanceTo(aimPoint.fromArray(target));
      return backdropFocusOf(orbit, camera.far, view.stageSide, view.look.backdrop);
    }
    return holdFocusOf(position, target, view.spots);
  }

  /**
   * Makes the reflection environment, the bake of the static props, and the captured environment
   * again after a restored WebGL context, in steps (design 7.2). WebGL changes the status of a
   * fence or of a parallel compile only between two tasks, so `runAll()` cannot run them: the app
   * runs them in slices.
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
      const { target, keyPosition } = yield* this.#bakeSteps(
        view.scene,
        bake.stageSide,
        bake.stage,
        bake.props,
        bake.bodies,
        bake.uniforms,
        null,
      );
      bake.target = target;
      bake.keyPosition = keyPosition;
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
    this.#view.fine.dispose();
    disposeTree(this.#view.scene, new Set([...this.#materials, ...this.#variants.copies]));
    this.#view.camera.dispose();
    this.#view = null;
  }
}
