import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Box3, MathUtils, Matrix4, Quaternion, Ray, Triangle, Vector3 } from 'three';

import { SPECIES_COLORS } from '@pawchestra/core/models/colors.ts';
import type { SpeciesColors } from '@pawchestra/core/models/colors.ts';
import { EYE, eyeAxes, ovalCorners } from '@pawchestra/core/models/eyes.ts';
import type { EyeBend, OvalFaces, SurfacePoint } from '@pawchestra/core/models/eyes.ts';
import { PIANO_BENCH } from '@pawchestra/core/models/instruments/piano.ts';
import type { Finish } from '@pawchestra/core/models/mesh.ts';
import { CHAIR_BACK_CLEARANCE } from '@pawchestra/core/models/player.ts';
import { CHAIR, CHAIR_LEG } from '@pawchestra/core/models/props.ts';
import {
  COLOR_STEPS,
  OPTIONAL_BODY_BONES,
  BODY_ARM_BONES,
  BODY_BONES,
  BODY_LEG_BONES,
  BODY_RAISES,
  BODY_TAIL_BONES,
  BODY_TRUNK_BONES,
  packBodyMesh,
  packBodyPalette,
  packBodyUvs,
  unpackBodyMesh,
} from '@pawchestra/core/models/body-format.ts';
import type {
  Side,
  Body,
  BodyBone,
  BodyEyes,
  BodyHeads,
  BodyPalette,
  BodyRaise,
  BodyStanding,
  BodyTexture,
  BodyTriangle,
  BodyTriangleUvs,
  BodyVertex,
} from '@pawchestra/core/models/body-format.ts';
import type { Quat, Vec3 } from '@pawchestra/core/models/tuples.ts';
import { bodyBudget, gzipSize } from '@pawchestra/core/models/test-body-budgets.ts';
import { ROOT, sha256 } from '@pawchestra/site/ref-tree.ts';
import { paletteMap } from './body-palette.ts';
import type { PaletteMap } from './body-palette.ts';

const BODY_DIR = join(ROOT, 'packages', 'core', 'src', 'models', 'bodies');

interface AnimalSettings {
  /**
   * The landmark is the shoulder joints of the standing body ({@link standingShoulder}). It sets
   * the scale (design 4.4).
   */
  readonly height: number;
  /**
   * The bind pose has the legs bent for the seat, with the hips at their standing height, so the
   * body drops until its soles are on the floor.
   */
  readonly seated: boolean;
  /**
   * For a seated body that also stands, as the violinist rabbit as a soloist (design 4.5). The
   * export keeps the leg corrective shapes and the leg turns of the pose of the sheet.
   */
  readonly soloist: boolean;
  /**
   * The front edge of the chair of the app then lies this far in front of the front edge of the
   * chair of the rig. The chair grows forward when the move would put the trunk nearer than
   * {@link CHAIR_BACK_CLEARANCE} to the back posts, so the body moves back only to that clearance
   * (design 4.4, 4.5). In meters.
   */
  readonly seatBack?: number;
  /**
   * The room behind the back, beyond {@link CHAIR_BACK_CLEARANCE}, in meters (design 4.4, 4.5).
   * The body keeps its place at the front edge of the seat, so that it sits further forward on a
   * deeper seat, as a seated string player sits on the front half of the chair.
   */
  readonly backRoom?: number;
  /**
   * In meters, when the haunch is wider than the chair of design 4.5 (`Body.chairWidth`). With no
   * value, the body sits on that chair.
   */
  readonly seatWidth?: number;
  readonly constant: string;
  /**
   * In degrees (design 4.4, 4.5). The bears take a large angle, so that their fur looks smooth and
   * round. The reference rabbits have more facet contrast than each render of the app rabbit, so
   * the angle of the rabbit comes from the play frames.
   */
  readonly crease: number;
  /**
   * In each sRGB channel from 0 to 1 (`Body.colorBlend`, design 4.5). No body of the app takes it.
   */
  readonly colorBlend?: number;
  /**
   * The eye light of the players shines only on the finish `eye`. A body whose color map paints a
   * light on each eye takes a less glossy finish, so that the painted light is the only light. With
   * no value, the eyes take {@link EYEBALL_FINISH}.
   */
  readonly eyeFinish?: Finish;
  /**
   * The rig that `pnpm rig-export` writes from a hand rig (`docs/agents/rigging.md`, "The asset
   * chain"). The scratch settings of a probe or of `--inspect` can have none.
   */
  readonly glb?: string;
  /**
   * Each with the map from the colors of the mesh (`tools/rig/src/body-palette.ts`, design 4.4).
   */
  readonly palettes?: Readonly<Partial<Record<BodyPalette, PaletteMap>>>;
  /**
   * The web copy of the color map of each other palette (`BodyTexture.palettes`, design 4.5), such
   * as the map of the tan fox.
   */
  readonly paletteMaps?: Readonly<Partial<Record<BodyPalette, string>>>;
  /**
   * In the units of the GLB file, for a long nose that follows the head below the chin, as the
   * trunk of the elephant, or for a throat that bone heat gives to the head, as on the rhino. The
   * head measures then leave out the vertices below it.
   */
  readonly headFloor?: number;
  /**
   * In the units of the GLB file, for a horn that stands above the muzzle, as on the rhino. The
   * front of the muzzle below this height is then the tip of the nose, so that the mouth lies under
   * the muzzle and not under the tip of the horn.
   */
  readonly noseTop?: number;
  /**
   * In the units of the GLB file, for a body whose tip of the nose is far in front of the mouth,
   * as the snout disc of the pig. The middle of the mouth is then the front of the lips at this
   * height ({@link mouthOf}). Read the height from a cut of the head with the middle plane: the
   * crease between the lips. With no value, the mouth lies `MOUTH_DROP` H below the tip of the nose
   * (`packages/core/src/models/body.ts`).
   */
  readonly mouthHeight?: number;
  /**
   * In the units of the GLB file, for antlers or horns that rise from the skull top and follow the
   * head, as the antlers of the deer. The head measures then leave out the vertices above it.
   */
  readonly headCeiling?: number;
  /** In degrees (`Body.cueHeadLeft`, design 5.4). */
  readonly cueHeadLeft?: number;
  /** In degrees (`Body.cueHeadRight`, design 5.4). */
  readonly cueHeadRight?: number;
  /** In degrees (`Body.cueLift`, design 5.4). */
  readonly cueLift?: number;
}

/**
 * The settings of an animal that are facts of its body. A hand rig holds them as custom
 * properties of the armature of its `.blend`, and the export writes them into the extras `body`
 * of its GLB file (`body_of()` of `tools/rig/blender/export_rig.py`, design 4.4, "Hand rig").
 */
const BODY_FACTS = [
  'height',
  'crease',
  'colorBlend',
  'seatBack',
  'backRoom',
  'seatWidth',
  'headFloor',
  'noseTop',
  'mouthHeight',
  'headCeiling',
  'cueHeadLeft',
  'cueHeadRight',
  'cueLift',
] as const satisfies readonly (keyof AnimalSettings)[];

type BodyFact = (typeof BODY_FACTS)[number];

/** A hand rig has no fact of the body, because its GLB file holds them ({@link settingsOf}). */
export type AnimalEntry = AnimalSettings | Omit<AnimalSettings, BodyFact>;

/**
 * The tan palette maps the face colors before the color shift (`COLOR_1`: `colors.shift` of
 * `tools/mesh-rigs/fox.json` at cbc8db5e4), so the tan fox keeps its colors when the shift of
 * the red fox changes.
 */
const FOX_TEXTURE_COLORS: SpeciesColors = {
  fur: '#f0934c',
  belly: '#f6eee0',
  accent: '#4a3324',
};

export const ANIMALS: ReadonlyMap<string, AnimalEntry> = new Map<string, AnimalEntry>([
  // The hand rig of the Tripo P2 mesh (`assets/models/bear/tripo-hand/bear.blend`) of the chain
  // `tools/rig/blender/hand/bear/`. The scale keeps the eye height of the older Tripo bear (1.481
  // m).
  [
    'bear',
    {
      seated: false,
      soloist: false,
      constant: 'BODY_BEAR',
      glb: 'assets/models/bear/tripo-hand/bear.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/polar-bear/tripo-hand/polar-bear.blend`. The scale keeps H of
  // the main polar bear. The thighs slope 22° down for the longer shins. The map keeps the eye
  // paint of the source with its painted light, so the eyes take the finish `varnish` and no eye
  // light.
  [
    'polar-bear',
    {
      seated: true,
      soloist: false,
      constant: 'BODY_POLAR_BEAR',
      glb: 'assets/models/polar-bear/tripo-hand/polar-bear.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/rabbit/tripo-hand/rabbit.blend`. The scale keeps the seated eye
  // height of the third Tripo rabbit. The seat is 1 cm deeper, so that its back keeps off the chair
  // back. The thighs of its bind slope 15° down, and most of each thigh lies on the seat, as for a
  // seated violinist. The eyes take the finish `eye` and the eye light.
  [
    'rabbit',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_RABBIT',
      glb: 'assets/models/rabbit/tripo-hand/rabbit.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/fox/tripo-hand/fox.blend`, with arms 1.25 times longer and
  // smaller fore paws, so its chair fits the legs of the source. The scale keeps the eye height of
  // the fox before (design 4.2). The tan fox takes the same rig with the tan palette, and the color
  // maps of `tools/rig/fox-maps.py`. The source paints a light in each pupil, so the eyes take the
  // finish `varnish` and no eye light.
  [
    'fox',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_FOX',
      glb: 'assets/models/fox/tripo-hand/fox.rig.glb',
      eyeFinish: 'varnish',
      palettes: { tan: { from: FOX_TEXTURE_COLORS, to: SPECIES_COLORS['fox-tan'] } },
      paletteMaps: { tan: 'assets/models/fox/tripo-hand/fox-tan-color.webp' },
    },
  ],
  // The `.blend` is `assets/models/cat/tripo-hand/cat.blend`, with the legs of the source, so its
  // chair is lower. The scale keeps H of the cat of main. The color map of
  // `tools/rig/tripo-maps.py cat` paints a light on each eye, so the eyes take the finish
  // `varnish` and no eye light.
  [
    'cat',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_CAT',
      glb: 'assets/models/cat/tripo-hand/cat.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/dog/tripo-hand/dog.blend`. The scale keeps H of the dog of
  // `dog.rig.glb` at cbc8db5e4. The map paints a light on each eyeball, so the eyes take the finish
  // `varnish` and no eye light.
  [
    'dog',
    {
      seated: true,
      soloist: false,
      constant: 'BODY_DOG',
      glb: 'assets/models/dog/tripo-hand/dog.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/panda/tripo-hand/panda.blend`, by the route of the Tripo wolf.
  // It stands as a soloist. The scale keeps H of the panda of `panda.rig.glb` at cbc8db5e4. The
  // map paints a light on each eyeball, so the eyes take the finish `varnish` and no eye light.
  [
    'panda',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_PANDA',
      glb: 'assets/models/panda/tripo-hand/panda.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/hippo/tripo-hand/hippo.blend`. It stands at its contrabass in
  // the pose of the source. The scale keeps H of the hippo of `hippo.rig.glb` at cbc8db5e4. The map
  // paints a light on each eyeball, so the eyes take the finish `varnish` and no eye light.
  [
    'hippo',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_HIPPO',
      glb: 'assets/models/hippo/tripo-hand/hippo.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/mouse/tripo-hand/mouse.blend`, by the route of the Tripo
  // beaver. It has no chair, and it stands on its legs in the pose of the source. The scale keeps
  // H of the mouse of `mouse.rig.glb` at aa8af0dd8. The source paints no light in the eyes, so the
  // eyes take the finish `eye` and the eye light.
  [
    'mouse',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_MOUSE',
      glb: 'assets/models/mouse/tripo-hand/mouse.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/elephant/tripo-hand/elephant.blend`, by the route of the Tripo
  // wolf. It stands at its timpani in the stance of its bind, with the center of mass over the
  // middle of the soles. The scale keeps H of the elephant of `elephant.rig.glb` at cbc8db5e4. The
  // lowest height of the head measures keeps the trunk out of them. The source paints no light in
  // the eyes, so the eyes take the finish `eye` and the eye light.
  [
    'elephant',
    {
      seated: true,
      soloist: false,
      constant: 'BODY_ELEPHANT',
      glb: 'assets/models/elephant/tripo-hand/elephant.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/beaver/tripo-hand/beaver.blend`, by the route of the Tripo wolf.
  // It has no chair, and it stands on its short legs in the pose of the source. The scale keeps H
  // of the beaver of `beaver.rig.glb` at cbc8db5e4. The map paints a light on each eyeball, so the
  // eyes take the finish `varnish` and no eye light.
  [
    'beaver',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_BEAVER',
      glb: 'assets/models/beaver/tripo-hand/beaver.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/pig/tripo-hand/pig.blend`, by the route of the Tripo wolf. It
  // stands as a soloist. The scale keeps H of the pig of `pig.rig.glb` at cbc8db5e4. The source
  // paints no light in the eyes, so the eyes take the finish `eye` and the eye light.
  [
    'pig',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_PIG',
      glb: 'assets/models/pig/tripo-hand/pig.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/wolf/tripo-hand/wolf.blend`. The scale keeps H of the wolf of
  // `wolf.rig.glb` at cbc8db5e4. The map paints each eye on faces of the head with a light, so the
  // eyes take the finish `varnish` and no eye light.
  [
    'wolf',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_WOLF',
      glb: 'assets/models/wolf/tripo-hand/wolf.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The animal preset of tools/rig/blender/mannequin.py, a test body of the rig chain that no
  // section casts. It keeps the 1.6 m of the preset (design 4.4, "Test mannequin").
  [
    'mannequin',
    {
      height: 1.025662,
      seated: true,
      soloist: true,
      constant: 'BODY_MANNEQUIN',
      crease: 35,
      glb: 'assets/models/mannequin/mannequin.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/badger/tripo-hand/badger.blend`, by the route of the Tripo
  // beaver. It stands at each percussion instrument in the pose of the source. The scale keeps H of
  // the badger of `badger.rig.glb` at aa8af0dd8. The map paints a light on each eyeball, so the
  // eyes take the finish `varnish` and no eye light.
  [
    'badger',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_BADGER',
      glb: 'assets/models/badger/tripo-hand/badger.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/monkey/tripo-hand/monkey.blend`. It stands as a soloist. The
  // scale is 1.2 times the H of the monkey of `monkey.rig.glb` at cbc8db5e4. The map paints a
  // light on each eyeball, so the eyes take the finish `varnish` and no eye light. It has no
  // chair, and its bind stands with the center of mass over the middle of the soles. So the
  // soloist keeps the bind stance: the straight legs of the sheet put the center of mass 2.8 cm
  // behind the middle of the soles.
  [
    'monkey',
    {
      seated: true,
      soloist: false,
      constant: 'BODY_MONKEY',
      glb: 'assets/models/monkey/tripo-hand/monkey.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/rhino/tripo-hand/rhino.blend`, by the route of the Tripo hippo.
  // It stands to play the tuba in the pose of the source. The scale keeps the standing eye height
  // of the rhino of `rhino.rig.glb` at 8e42c4eaa.
  [
    'rhino',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_RHINO',
      glb: 'assets/models/rhino/tripo-hand/rhino.rig.glb',
    },
  ],
  // The `.blend` is `assets/models/deer/tripo-hand/deer.blend`, by the route of the Tripo wolf. It
  // sits on the stool of the harp, and the harp soloist keeps the stool, so it does not stand. The
  // scale is 1.3 times the scale of the standing shoulders of the deer of `deer.rig.glb` at
  // cbc8db5e4, so that the seated crown meets the seated crown of the Tripo wolf. The map paints a
  // light on each eyeball, so the eyes take the finish `varnish` and no eye light.
  [
    'deer',
    {
      seated: true,
      soloist: false,
      constant: 'BODY_DEER',
      glb: 'assets/models/deer/tripo-hand/deer.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
  // The `.blend` is `assets/models/penguin/tripo-hand/penguin.blend`. It stands on its riser, so
  // the export keeps the standing pose of the rig. The scale keeps H of the penguin of
  // `penguin.rig.glb` at cbc8db5e4. The map paints a light on each eyeball, so the eyes take the
  // finish `varnish` and no eye light.
  [
    'penguin',
    {
      seated: true,
      soloist: true,
      constant: 'BODY_PENGUIN',
      glb: 'assets/models/penguin/tripo-hand/penguin.rig.glb',
      eyeFinish: 'varnish',
    },
  ],
]);

const FINISHES: ReadonlyMap<string, Finish> = new Map([
  ['fur', 'matte'],
  ['gloss', 'lacquer'],
]);

/**
 * The wet finish `eye`, so that the lights of the stage and the eye light of the players (design
 * 4.5) give a highlight on each eyeball (design 4.4, "Hand rig").
 */
const EYEBALL_FINISH: Finish = 'eye';

/**
 * The app has its own baton, violin, and bow. The faces of a held prop are a material of their own,
 * which the export drops too ({@link FINISHES}).
 */
const DROPPED_BONES: ReadonlySet<string> = new Set(['baton', 'violin', 'bow']);

/**
 * The app has one finger bone on each hand, so the digits of a paw become the one `fingers` bone of
 * its side, and they curl together.
 */
const DIGIT = /^finger\d_([LR])$/;

export function ownBone(name: string): string {
  const digit = DIGIT.exec(name);
  return digit ? `fingers_${digit[1] ?? ''}` : name;
}

function isOptionalBone(bone: string): boolean {
  return OPTIONAL_BODY_BONES.some((own) => own === bone);
}

const TAIL_BONES: ReadonlySet<string> = new Set(BODY_TAIL_BONES);

/**
 * A vertex of a tail that goes back over the seat and through the open back of the chair (design
 * 4.4, 4.5).
 */
function onTail(vertex: SourceVertex): boolean {
  return vertex.skin.reduce((sum, [bone, w]) => sum + (TAIL_BONES.has(bone) ? w : 0), 0) > 0.5;
}

/**
 * The smallest distance of the middle of a gloss shell of the head from the middle plane, in the
 * units of the body, for an eye. The nose lies on the middle plane.
 */
const EYE_SIDE = 0.02;

/**
 * The export takes the tip only from the vertices this near the plane, because the front-most
 * vertex of the head of the mouse is the tip of a whisker, 0.2 u from the plane, which moves the
 * oboe 0.33 m. The front of the muzzle of the hippo, a nostril, lies 2.8 cm from the plane, and
 * it stays the tip. In meters.
 */
const NOSE_PLANE = 0.03;

/**
 * In H. The crease of the pig mouth goes 1.5 cm into the head, and its lower lip is about 1 cm
 * high. The upper lip of the pig joins the underside of the snout disc 0.4 cm above the crease, so
 * a band above the line would find the disc.
 */
const MOUTH_LIP = 0.025;

/**
 * The lower lip is the cut of the faces of the head with the middle plane, from the line down to
 * {@link MOUTH_LIP} H below it. Thus the point lies at the front of the lips, in front of the
 * crease, and a mouthpiece rests on the lips (design 4.4). `middle`, `height`, and `band` are in
 * the units of the body.
 *
 * @throws Error if no face of the head cuts the middle plane in the band.
 */
function mouthOf(mesh: SourceMesh, middle: number, height: number, band: number): Vector3 {
  const onHead = (c: number): boolean =>
    (mesh.vertices[c]?.skin.find(([bone]) => bone === 'head')?.[1] ?? 0) > 0.5;
  let front = -Infinity;
  for (const face of mesh.faces) {
    if (!face.corners.every(onHead)) {
      continue;
    }
    for (let e = 0; e < 3; e++) {
      const a = mesh.vertices[face.corners[e] ?? 0]?.position;
      const b = mesh.vertices[face.corners[(e + 1) % 3] ?? 0]?.position;
      if (!a || !b || a.x === b.x || a.x < middle === b.x < middle) {
        continue;
      }
      const cut = a.clone().lerp(b, (middle - a.x) / (b.x - a.x));
      if (cut.y <= height && cut.y >= height - band) {
        front = Math.max(front, cut.z);
      }
    }
  }
  if (front === -Infinity) {
    throw new Error(`No face of the head cuts the middle plane below the mouth line ${height}.`);
  }
  return new Vector3(middle, height, front);
}

export const CORRECTIVE_NAMES = ['arm_down_L', 'arm_down_R'] as const;

export const LEG_CORRECTIVE_NAMES = ['legs_straight_L', 'legs_straight_R'] as const;

/**
 * A file with a list of poses names the target of each pose, such as `arm_raise_R2` for the second
 * shape of the right arm.
 */
const RAISE_NAMES = { L: 'arm_raise_L', R: 'arm_raise_R' } as const;

const RAISE_TARGET = /^arm_raise_[LR]\d*$/;

export function keptCorrectives(
  settings: AnimalSettings,
  raised: readonly string[],
): readonly string[] {
  return [...CORRECTIVE_NAMES, ...raised, ...(settings.soloist ? LEG_CORRECTIVE_NAMES : [])];
}

function targetNamesOf(glb: Glb): readonly string[] {
  const node = glb.json.nodes.find((n) => n.mesh !== undefined && n.skin !== undefined);
  const mesh = node?.mesh === undefined ? undefined : glb.json.meshes[node.mesh];
  return mesh?.extras?.targetNames ?? [];
}

interface RigSeat extends SeatExtras {
  readonly width: number;
  readonly depth: number;
}

const SEATS: ReadonlyMap<string, Pick<RigSeat, 'width' | 'depth'>> = new Map([
  ['bench', { width: PIANO_BENCH.width, depth: PIANO_BENCH.depth }],
  ['chair', { width: CHAIR.seatWidth, depth: CHAIR.seatDepth }],
]);

interface GltfNode {
  readonly name?: string;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
  readonly matrix?: readonly number[];
  readonly mesh?: number;
  readonly skin?: number;
}

interface GltfSparse {
  readonly count: number;
  readonly indices: {
    readonly bufferView: number;
    readonly byteOffset?: number;
    readonly componentType: number;
  };
  readonly values: { readonly bufferView: number; readonly byteOffset?: number };
}

interface GltfAccessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
  readonly normalized?: boolean;
  readonly sparse?: GltfSparse;
}

interface GltfBufferView {
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

interface GltfPrimitive {
  readonly attributes: Readonly<Record<string, number>>;
  readonly indices: number;
  readonly material?: number;
  readonly targets?: readonly Readonly<Record<string, number>>[];
}

interface GltfChannel {
  readonly sampler: number;
  readonly target: { readonly node: number; readonly path: string };
}

interface GltfAnimation {
  readonly name?: string;
  readonly channels: readonly GltfChannel[];
  readonly samplers: readonly { readonly input: number; readonly output: number }[];
}

interface Gltf {
  readonly nodes: readonly GltfNode[];
  readonly meshes: readonly {
    readonly primitives: readonly GltfPrimitive[];
    readonly extras?: { readonly targetNames?: readonly string[] };
  }[];
  readonly skins: readonly {
    readonly joints: readonly number[];
    readonly inverseBindMatrices: number;
  }[];
  readonly accessors: readonly GltfAccessor[];
  readonly bufferViews: readonly GltfBufferView[];
  readonly animations?: readonly GltfAnimation[];
  readonly materials?: readonly { readonly name?: string }[];
  readonly asset?: {
    readonly extras?: {
      /** The file has no factor when the head keeps its size. */
      readonly headFactor?: number;
      /** The file has no factor when the neck keeps its length. */
      readonly neckFactor?: number;
      /**
       * In the units and the axes of the body. The file has no move when the rig smooths no part
       * of the mesh.
       */
      readonly headShift?: readonly number[];
      /** In degrees (`bind.trunk` of the config of the mesh rig). */
      readonly trunk?: number;
      readonly raise?: RaiseExtras | readonly RaiseExtras[];
      /** As indices of the triangles of the primitive `fur` (`Body.rim`). */
      readonly rim?: readonly number[];
      /**
       * In the axes of the file (`bind.straightArms` of the config of the mesh rig,
       * `Body.hinges`).
       */
      readonly hinges?: Readonly<Record<Side, readonly number[]>>;
      /** The seat under the seated bind pose, or under the sit pose of a standing bind. */
      readonly seat?: SeatExtras;
      /**
       * From `eyes_of()` of `tools/rig/blender/export_rig.py`. A mesh rig file, such as the
       * mannequin, has none.
       */
      readonly eyes?: Readonly<Partial<Record<Side, EyeExtras>>>;
      /**
       * From `own_eyes_of()` of `tools/rig/blender/export_rig.py`. The body then has no bead
       * eyes.
       */
      readonly ownEyes?: Readonly<Partial<Record<Side, OwnEyeExtras>>>;
      readonly lids?: LidExtras;
      readonly body?: Readonly<Record<string, number>>;
      /**
       * From `texture_of()` of `tools/rig/blender/export_rig.py`. The primitives then hold
       * `TEXCOORD_0`.
       */
      readonly texture?: string;
    };
  };
}

/** In the axes of the body (design 4.4, "Hand rig"). */
interface LidExtras {
  readonly angle?: number;
  readonly axes?: Readonly<Record<Side, readonly number[]>>;
  readonly faces?: Readonly<Partial<Record<Side, readonly number[]>>>;
}

interface FileLids {
  readonly angle: number;
  readonly axes: Record<Side, Vector3>;
  readonly faces: ReadonlyMap<number, Side>;
}

/**
 * The eye object of its `.blend` in the bind pose, in the axes and the units of the body (design
 * 4.4, "Hand rig").
 */
interface EyeExtras {
  readonly middle?: readonly number[];
  readonly direction?: readonly number[];
  readonly size?: number;
}

/**
 * An eyeball whose color map paints the eye, in the bind pose, in the axes and the units of the
 * body (design 4.4, "Hand rig").
 */
interface OwnEyeExtras {
  readonly middle?: readonly number[];
  readonly faces?: readonly number[];
}

interface FileEye {
  readonly middle: Vector3;
  readonly direction: Vector3;
  readonly size: number;
}

const EYE_SIZE_GAP = 1e-5;

/** In `H` of the eyes. */
const EYE_REACH = 0.3;

interface RaiseExtras {
  readonly side?: string;
  readonly bone?: string;
  readonly turn?: readonly number[];
  readonly fade?: readonly number[];
  readonly target?: string;
}

/** The file holds no prop, so that it holds only the animal (design 4.4). */
interface SeatExtras {
  readonly prop: string;
  readonly top: number;
  readonly front: number;
  readonly back: number;
  readonly halfWidth: number;
}

export interface Glb {
  readonly json: Gltf;
  readonly bin: Uint8Array;
}

function rimFacesOf(glb: Glb): ReadonlySet<number> {
  const faces = glb.json.asset?.extras?.rim ?? [];
  if (faces.some((t) => !Number.isInteger(t) || t < 0)) {
    throw new Error(`The rim ${JSON.stringify(faces)} of the file are not triangle indices.`);
  }
  return new Set(faces);
}

function hingesOf(glb: Glb): Record<Side, Vector3> | null {
  return sideAxes(glb.json.asset?.extras?.hinges, 'hinge');
}

function sideAxes(
  axes: Readonly<Record<Side, readonly number[]>> | undefined,
  name: string,
): Record<Side, Vector3> | null {
  if (axes === undefined) {
    return null;
  }
  const axis = (side: Side): Vector3 => {
    const [x, y, z] = axes[side];
    const out = new Vector3(x, y, z);
    if (axes[side].length !== 3 || Math.abs(out.length() - 1) > 1e-3) {
      throw new Error(`The ${name} ${side} of the file is not a unit vector of three numbers.`);
    }
    return out;
  };
  return { L: axis('L'), R: axis('R') };
}

export function eyesOf(glb: Glb): Record<Side, FileEye> | null {
  const eyes = glb.json.asset?.extras?.eyes;
  if (eyes === undefined) {
    return null;
  }
  const eye = (side: Side): FileEye => {
    const { middle = [], direction = [], size = NaN } = eyes[side] ?? {};
    if (middle.length !== 3 || !middle.every((x) => Number.isFinite(x))) {
      throw new Error(`The middle of the eye ${side} of the file is not three numbers.`);
    }
    const facing = new Vector3().fromArray(direction);
    if (direction.length !== 3 || !(Math.abs(facing.length() - 1) <= 1e-4)) {
      throw new Error(`The direction of the eye ${side} of the file is not a unit vector.`);
    }
    if (!(size > 0)) {
      throw new Error(`The size of the eye ${side} of the file is not a positive number.`);
    }
    return { middle: new Vector3().fromArray(middle), direction: facing, size };
  };
  const out = { L: eye('L'), R: eye('R') };
  if (Math.abs(out.L.size - out.R.size) > EYE_SIZE_GAP * out.L.size) {
    throw new Error(`The eyes of the file have two sizes: ${out.L.size} and ${out.R.size}.`);
  }
  return out;
}

function ownEyesOf(glb: Glb): Record<Side, Vector3> | null {
  const extras = glb.json.asset?.extras;
  const eyes = extras?.ownEyes;
  if (eyes === undefined) {
    return null;
  }
  if (extras?.eyes !== undefined) {
    throw new Error('The GLB file holds bead eyes and the eyes of its mesh.');
  }
  const middle = (side: Side): Vector3 => {
    const point = eyes[side]?.middle ?? [];
    if (point.length !== 3 || !point.every((x) => Number.isFinite(x))) {
      throw new Error(`The middle of the eye ${side} of the mesh is not three numbers.`);
    }
    return new Vector3().fromArray(point);
  };
  return { L: middle('L'), R: middle('R') };
}

function ownEyeFacesOf(glb: Glb): ReadonlySet<number> {
  const eyes = glb.json.asset?.extras?.ownEyes;
  if (eyes === undefined) {
    return new Set();
  }
  const out = new Set<number>();
  for (const side of ['L', 'R'] as const) {
    const list = eyes[side]?.faces ?? [];
    if (list.length === 0 || list.some((t) => !Number.isInteger(t) || t < 0)) {
      throw new Error(`The eye triangles ${side} of the file are empty or not triangle indices.`);
    }
    for (const t of list) {
      out.add(t);
    }
  }
  return out;
}

function lidsOf(glb: Glb): FileLids | null {
  const extras = glb.json.asset?.extras;
  const lids = extras?.lids;
  if (lids === undefined) {
    return null;
  }
  if (extras?.ownEyes === undefined) {
    throw new Error('The GLB file holds lids and no eyes of its mesh.');
  }
  const { angle = NaN, axes, faces = {} } = lids;
  if (!(angle > 0 && angle < 2 * Math.PI)) {
    throw new Error(`The angle ${angle} of the lids is not from 0 to 2π.`);
  }
  const hinges = sideAxes(axes, 'lid axis');
  if (!hinges) {
    throw new Error('The lids of the file have no axes.');
  }
  const sides = new Map<number, Side>();
  for (const side of ['L', 'R'] as const) {
    const list = faces[side] ?? [];
    if (list.length === 0 || list.some((t) => !Number.isInteger(t) || t < 0 || sides.has(t))) {
      throw new Error(`The lid triangles ${side} of the file are empty or not triangle indices.`);
    }
    for (const t of list) {
      sides.set(t, side);
    }
  }
  return { angle, axes: hinges, faces: sides };
}

function hasBodyFacts(entry: AnimalEntry): entry is AnimalSettings {
  return 'height' in entry && 'crease' in entry;
}

export function rigMeshSettings(animal: string): AnimalSettings | undefined {
  const entry = ANIMALS.get(animal);
  if (entry && !hasBodyFacts(entry)) {
    throw new Error(`The animal ${animal} is a hand rig: its .blend holds the facts of its body.`);
  }
  return entry;
}

export function settingsOf(glb: Glb, entry: AnimalEntry): AnimalSettings {
  const facts = glb.json.asset?.extras?.body;
  if (facts === undefined) {
    if (!hasBodyFacts(entry)) {
      throw new Error('The GLB file holds no facts of the body, and the settings give none.');
    }
    return entry;
  }
  const given = BODY_FACTS.find((key) => key in entry);
  if (given !== undefined) {
    throw new Error(`The GLB file holds the facts of the body, so the settings give no ${given}.`);
  }
  const read: Partial<Record<BodyFact, number>> = {};
  for (const [key, value] of Object.entries(facts)) {
    const fact = BODY_FACTS.find((name) => name === key);
    if (fact === undefined || !Number.isFinite(value)) {
      throw new Error(`The fact ${key} ${String(value)} of the file is no fact of the body.`);
    }
    read[fact] = value;
  }
  const { height, crease } = read;
  if (height === undefined || crease === undefined) {
    throw new Error('The facts of the body of the file give no height or no crease angle.');
  }
  return { ...entry, ...read, height, crease };
}

function headFactorOf(glb: Glb): number {
  const factor = glb.json.asset?.extras?.headFactor ?? 1;
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error(`The head factor ${factor} of the file is not a positive number.`);
  }
  return factor;
}

function neckFactorOf(glb: Glb): number {
  const factor = glb.json.asset?.extras?.neckFactor ?? 1;
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error(`The neck factor ${factor} of the file is not a positive number.`);
  }
  return factor;
}

/**
 * The smoothing removes the fur spikes at the back of the head of the fox mesh, which set the back
 * of the box of the head, so the move keeps the holds in their places (design 4.4).
 */
function headShiftOf(glb: Glb): Vector3 {
  const shift = glb.json.asset?.extras?.headShift ?? [0, 0, 0];
  if (!Array.isArray(shift) || shift.length !== 3 || !shift.every((x) => Number.isFinite(x))) {
    throw new Error(`The head shift ${JSON.stringify(shift)} of the file is not three numbers.`);
  }
  return new Vector3(...shift);
}

interface FileRaise {
  readonly pose: BodyRaise;
  readonly target: string;
}

/** The turn turns by a half circle around y, and the angles go to radians. */
export function raisesOf(glb: Glb): FileRaise[] {
  const extras = glb.json.asset?.extras?.raise;
  if (!extras) {
    return [];
  }
  const list: readonly RaiseExtras[] = Array.isArray(extras) ? extras : [extras];
  if (list.length > BODY_RAISES) {
    throw new Error(`The file has ${list.length} raised arms, more than ${BODY_RAISES}.`);
  }
  const targets = targetNamesOf(glb);
  const out: FileRaise[] = [];
  for (const raise of list) {
    const { side, bone, turn = [], fade = [] } = raise;
    if (side !== 'L' && side !== 'R') {
      throw new Error(`The side ${String(side)} of the raised arm is not L or R.`);
    }
    if (bone !== undefined && bone !== 'forearm' && bone !== 'hand') {
      throw new Error(`The bone ${bone} of the raised arm is not forearm or hand.`);
    }
    const [x = 0, y = 0, z = 0, w = 0] = turn;
    if (
      turn.length !== 4 ||
      !turn.every((v) => Number.isFinite(v)) ||
      Math.abs(Math.hypot(x, y, z, w) - 1) > 1e-4
    ) {
      throw new Error(
        `The turn ${JSON.stringify(turn)} of the raised arm is not a unit quaternion.`,
      );
    }
    const [full = NaN, none = NaN] = fade;
    if (fade.length !== 2 || !(full >= 0 && none > full)) {
      throw new Error(`The angles ${JSON.stringify(fade)} of the raised arm do not fade.`);
    }
    const target = raise.target ?? RAISE_NAMES[side];
    if (!RAISE_TARGET.test(target)) {
      throw new Error(`The target ${target} of the raised arm is not arm_raise_<side>.`);
    }
    if (out.some((other) => other.target === target)) {
      throw new Error(`Two raised arms have the morph target ${target}.`);
    }
    if (!targets.includes(target)) {
      throw new Error(`The file has no morph target ${target}.`);
    }
    // The turn of a half circle around y moves a rotation into the model axes: x and z change
    // sign.
    const model: Quat = [round(-x), round(y), round(-z), round(w)];
    const angles: [number, number] = [
      round(full * MathUtils.DEG2RAD),
      round(none * MathUtils.DEG2RAD),
    ];
    const pose: BodyRaise =
      bone === undefined
        ? { side, turn: model, fade: angles }
        : { side, bone, turn: model, fade: angles };
    out.push({ pose, target });
  }
  return out;
}

/**
 * The rig grows the head and the ears around the neck joint by the head factor, then moves them by
 * {@link HeadRig.drop}. The neck stretches by the neck factor between the neck joint and the head
 * joint of the source.
 */
interface HeadRig {
  readonly neck: Vector3;
  readonly axis: Vector3;
  readonly length: number;
  readonly headFactor: number;
  readonly neckFactor: number;
  readonly drop: Vector3;
}

export function headRig(
  neck: Vector3,
  head: Vector3,
  headFactor: number,
  neckFactor: number,
): HeadRig {
  const span = head.clone().sub(neck);
  return {
    neck,
    axis: span.clone().normalize(),
    length: span.length() / (headFactor * neckFactor),
    headFactor,
    neckFactor,
    drop: span.clone().multiplyScalar((neckFactor - 1) / neckFactor),
  };
}

/**
 * The rig moves each vertex by the moves of its bones, blended by its weights: `p' = p + head
 * ((factor - 1) (p - neck) + drop) + neck (neck factor - 1) along(p) axis`, with `along(p)` the
 * place of the source point along the neck, clamped from 0 at the neck joint to the length of the
 * neck. The drop lies along the neck, so the place along the neck of `p'` gives `along(p)` on each
 * of the three pieces of the clamp. The inverse then adds the whole drop, so the head before the
 * growth sits on the short neck. The inverse is exact for the vertices of the head, of the neck,
 * and of the bones that do not move.
 */
export function ungrown(
  place: Vector3,
  shares: { readonly head: number; readonly neck: number },
  rig: HeadRig,
): Vector3 {
  const { neck, axis, length, headFactor, neckFactor, drop } = rig;
  const grow = 1 + shares.head * (headFactor - 1);
  const stretch = shares.neck * (neckFactor - 1);
  const along = place.clone().sub(neck).dot(axis) - shares.head * drop.dot(axis);
  // The place along the neck of `p'` grows with the place of `p` on each piece, so the clamp of
  // the place of the middle piece gives the clamped place of `p`.
  const clamped = MathUtils.clamp(along / (grow + stretch), 0, length);
  return place
    .clone()
    .addScaledVector(axis, -stretch * clamped)
    .addScaledVector(drop, -shares.head)
    .sub(neck)
    .divideScalar(grow)
    .add(neck)
    .add(drop);
}

export function readGlb(bytes: Uint8Array): Glb {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) {
    throw new Error('The file is not a GLB file of version 2.');
  }

  const jsonLength = view.getUint32(12, true);
  const text = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength));
  const binAt = 20 + jsonLength;
  const binLength = view.getUint32(binAt, true);
  // SAFETY: the JSON chunk of a GLB file holds a glTF document, and the reads below check the
  // fields that they use.
  const json = JSON.parse(text) as Gltf;
  return { json, bin: bytes.subarray(binAt + 8, binAt + 8 + binLength) };
}

const COMPONENTS: ReadonlyMap<string, number> = new Map([
  ['SCALAR', 1],
  ['VEC2', 2],
  ['VEC3', 3],
  ['VEC4', 4],
  ['MAT4', 16],
]);

const INTEGERS: ReadonlyMap<number, readonly [bytes: number, max: number]> = new Map([
  [5121, [1, 255]],
  [5123, [2, 65535]],
  [5125, [4, 4294967295]],
]);

function component(view: DataView, at: number, type: number): number {
  switch (type) {
    case 5126:
      return view.getFloat32(at, true);
    case 5121:
      return view.getUint8(at);
    case 5123:
      return view.getUint16(at, true);
    case 5125:
      return view.getUint32(at, true);
    default:
      throw new Error(`The component type ${type} is not read.`);
  }
}

/** A normalized integer becomes a number from 0 to 1. */
function readAccessor(glb: Glb, index: number): Float64Array {
  const accessor = glb.json.accessors[index];
  if (!accessor) {
    throw new Error(`The accessor ${index} does not exist.`);
  }

  const n = COMPONENTS.get(accessor.type) ?? 1;
  const out = new Float64Array(accessor.count * n);
  const view = new DataView(glb.bin.buffer, glb.bin.byteOffset, glb.bin.byteLength);
  const size = INTEGERS.get(accessor.componentType)?.[0] ?? 4;
  const max = accessor.normalized ? (INTEGERS.get(accessor.componentType)?.[1] ?? 1) : 1;
  const bufferView =
    accessor.bufferView === undefined ? undefined : glb.json.bufferViews[accessor.bufferView];
  if (bufferView) {
    const stride = bufferView.byteStride ?? size * n;
    const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    for (let i = 0; i < accessor.count; i++) {
      for (let k = 0; k < n; k++) {
        out[i * n + k] =
          component(view, start + i * stride + k * size, accessor.componentType) / max;
      }
    }
  }
  const sparse = accessor.sparse;
  if (sparse) {
    const indexView = glb.json.bufferViews[sparse.indices.bufferView];
    const valueView = glb.json.bufferViews[sparse.values.bufferView];
    const indexSize = INTEGERS.get(sparse.indices.componentType)?.[0] ?? 4;
    for (let s = 0; s < sparse.count; s++) {
      const target = component(
        view,
        (indexView?.byteOffset ?? 0) + (sparse.indices.byteOffset ?? 0) + s * indexSize,
        sparse.indices.componentType,
      );
      for (let k = 0; k < n; k++) {
        const at = (valueView?.byteOffset ?? 0) + (sparse.values.byteOffset ?? 0);
        out[target * n + k] =
          component(view, at + (s * n + k) * size, accessor.componentType) / max;
      }
    }
  }
  return out;
}

function localMatrix(node: GltfNode, pose: NodePose | undefined): Matrix4 {
  if (node.matrix) {
    return new Matrix4().fromArray(node.matrix);
  }
  const t = pose?.translation ?? node.translation ?? [0, 0, 0];
  const r = pose?.rotation ?? node.rotation ?? [0, 0, 0, 1];
  const s = pose?.scale ?? node.scale ?? [1, 1, 1];
  return new Matrix4().compose(
    new Vector3(t[0], t[1], t[2]),
    new Quaternion(r[0], r[1], r[2], r[3]),
    new Vector3(s[0], s[1], s[2]),
  );
}

interface NodePose {
  translation?: readonly number[];
  rotation?: readonly number[];
  scale?: readonly number[];
}

function worldMatrices(gltf: Gltf, poses: ReadonlyMap<number, NodePose>): Matrix4[] {
  const parents = new Map<number, number>();
  for (const [i, node] of gltf.nodes.entries()) {
    for (const child of node.children ?? []) {
      parents.set(child, i);
    }
  }
  const worlds: (Matrix4 | undefined)[] = [];
  const worldOf = (i: number): Matrix4 => {
    const known = worlds[i];
    if (known) {
      return known;
    }
    const node = gltf.nodes[i] ?? {};
    const local = localMatrix(node, poses.get(i));
    const parent = parents.get(i);
    const world = parent === undefined ? local : worldOf(parent).clone().multiply(local);
    worlds[i] = world;
    return world;
  };
  return gltf.nodes.map((_, i) => worldOf(i));
}

interface FirstKeys {
  readonly nodes: Map<number, NodePose>;
  readonly weights: readonly number[];
}

function firstKeys(glb: Glb, name: string): FirstKeys {
  const animation = glb.json.animations?.find((a) => a.name === name);
  if (!animation) {
    throw new Error(`The file has no animation "${name}".`);
  }

  const nodes = new Map<number, NodePose>();
  let weights: readonly number[] = [];
  for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler];
    if (!sampler) {
      continue;
    }
    const output = readAccessor(glb, sampler.output);
    const pose = nodes.get(channel.target.node) ?? {};
    const path = channel.target.path;
    if (path === 'rotation') {
      pose.rotation = Array.from(output.subarray(0, 4));
    } else if (path === 'translation') {
      pose.translation = Array.from(output.subarray(0, 3));
    } else if (path === 'scale') {
      pose.scale = Array.from(output.subarray(0, 3));
    } else if (path === 'weights') {
      const keys = glb.json.accessors[sampler.input]?.count ?? 1;
      weights = Array.from(output.subarray(0, output.length / keys));
    }
    nodes.set(channel.target.node, pose);
  }
  return { nodes, weights };
}

/**
 * The body animal faces +z with its left side at +x, and the app animal faces -z with its left side
 * at -x (design 4.4). The turn of a half circle around y keeps the order of the corners of each
 * face.
 */
export function toModelAxes(p: Vector3, scale: number): Vec3 {
  return [round(-p.x * scale), round(p.y * scale), round(-p.z * scale)];
}

/** The module stays short and the same on each run. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6 + 0;
}

interface SourceVertex {
  readonly position: Vector3;
  skin: readonly (readonly [bone: string, weight: number])[];
  readonly moves: Vector3[];
  readonly material: string;
}

interface SourceMesh {
  readonly vertices: SourceVertex[];
  readonly faces: {
    readonly corners: [number, number, number];
    readonly color: Vec3;
    /**
     * The color is the color when the file has no shift (`COLOR_1`, `colors.shift` of
     * `tools/rig/blender/body_lib.py`).
     */
    readonly base?: Vec3;
    readonly finish: Finish;
    readonly rim?: boolean;
    readonly lid?: Side | null;
    readonly eyeball?: boolean;
    /** `null` for a face with no texture, such as the gloss nose or a whisker. */
    readonly uvs?: BodyTriangleUvs;
  }[];
}

/**
 * The faces of the body are flat, with one color each, so a vertex needs no normal and no color.
 * The primitive of a dropped bone, such as the baton, is not in the mesh.
 */
export function weldMesh(
  glb: Glb,
  kept: readonly string[],
  eyeFinish: Finish = EYEBALL_FINISH,
): SourceMesh {
  const node = glb.json.nodes.find((n) => n.mesh !== undefined && n.skin !== undefined);
  const mesh = node?.mesh === undefined ? undefined : glb.json.meshes[node.mesh];
  const skin = node?.skin === undefined ? undefined : glb.json.skins[node.skin];
  if (!mesh || !skin) {
    throw new Error('The file has no skinned mesh.');
  }
  const names = mesh.extras?.targetNames ?? [];
  const targets = kept.map((name) => names.indexOf(name));
  if (targets.some((t) => t < 0)) {
    throw new Error(`The shapes are ${names.join(', ')}, with no ${kept.join(', ')}.`);
  }

  const jointNames = skin.joints.map((j) => ownBone(glb.json.nodes[j]?.name ?? ''));
  const rim = rimFacesOf(glb);
  const lids = lidsOf(glb)?.faces ?? new Map<number, Side>();
  const eyeballs = ownEyeFacesOf(glb);
  const vertices: SourceVertex[] = [];
  const faces: SourceMesh['faces'] = [];
  for (const primitive of mesh.primitives) {
    const material = glb.json.materials?.[primitive.material ?? -1]?.name ?? '';
    const finish = FINISHES.get(material);
    if (!finish) {
      continue;
    }
    const at = (name: string): Float64Array => readAccessor(glb, primitive.attributes[name] ?? -1);
    const positions = at('POSITION');
    const joints = at('JOINTS_0');
    const weights = at('WEIGHTS_0');
    const colors = at('COLOR_0');
    const bases = primitive.attributes['COLOR_1'] === undefined ? null : at('COLOR_1');
    const texcoords = primitive.attributes['TEXCOORD_0'] === undefined ? null : at('TEXCOORD_0');
    // The export gives (-1, -1) to each corner of a face with no texture.
    const uvsOf = (corners: readonly number[]): BodyTriangleUvs => {
      if (!texcoords) {
        return null;
      }
      const [a, b, c] = corners.map((k) => [texcoords[k * 2] ?? -1, texcoords[k * 2 + 1] ?? -1]);
      if (!a || !b || !c || [a, b, c].some(([u]) => (u ?? -1) < 0)) {
        return null;
      }
      return [
        [a[0] ?? 0, a[1] ?? 0],
        [b[0] ?? 0, b[1] ?? 0],
        [c[0] ?? 0, c[1] ?? 0],
      ];
    };
    const colorSize = colors.length / (positions.length / 3);
    const moves = targets.map((t) => readAccessor(glb, primitive.targets?.[t]?.['POSITION'] ?? -1));
    const indices = readAccessor(glb, primitive.indices);

    const welded = new Map<string, number>();
    const vertexOf = (v: number): number => {
      const key = [
        ...positions.subarray(v * 3, v * 3 + 3),
        ...joints.subarray(v * 4, v * 4 + 4),
      ].join(' ');
      const known = welded.get(key);
      if (known !== undefined) {
        return known;
      }
      const sums = new Map<string, number>();
      for (let k = 0; k < 4; k++) {
        const bone = jointNames[joints[v * 4 + k] ?? 0] ?? '';
        const w = weights[v * 4 + k] ?? 0;
        if (w > 0) {
          sums.set(bone, (sums.get(bone) ?? 0) + w);
        }
      }
      const skinOf = [...sums];
      if (skinOf.some(([bone]) => DROPPED_BONES.has(bone))) {
        throw new Error(`A vertex of the material "${material}" follows a dropped bone.`);
      }
      vertices.push({
        position: new Vector3().fromArray(positions, v * 3),
        skin: skinOf,
        moves: moves.map((m) => new Vector3().fromArray(m, v * 3)),
        material,
      });
      welded.set(key, vertices.length - 1);
      return vertices.length - 1;
    };

    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t] ?? 0, indices[t + 1] ?? 0, indices[t + 2] ?? 0];
      const color = Array.from(colors.subarray(a * colorSize, a * colorSize + 3));
      for (const other of [b, c]) {
        const second = colors.subarray(other * colorSize, other * colorSize + 3);
        if (color.some((value, k) => Math.abs(value - (second[k] ?? 0)) > 1e-6)) {
          throw new Error(`The face ${t / 3} of the material "${material}" has two colors.`);
        }
      }
      const base = bases?.subarray(a * colorSize, a * colorSize + 3) ?? color;
      const eyeball = material === 'fur' && eyeballs.has(t / 3);
      faces.push({
        corners: [vertexOf(a), vertexOf(b), vertexOf(c)],
        color: [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0],
        base: [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0],
        finish: eyeball ? eyeFinish : finish,
        eyeball,
        rim: material === 'fur' && rim.has(t / 3),
        lid: material === 'fur' ? (lids.get(t / 3) ?? null) : null,
        uvs: uvsOf([a, b, c]),
      });
    }
  }
  const rimCount = faces.filter((face) => face.rim === true).length;
  if (rimCount !== rim.size) {
    throw new Error(`The file names ${rim.size} rim faces, and the primitive fur has ${rimCount}.`);
  }
  const lidCount = faces.filter((face) => face.lid).length;
  if (lidCount !== lids.size) {
    throw new Error(
      `The file names ${lids.size} lid faces, and the primitive fur has ${lidCount}.`,
    );
  }
  const eyeCount = faces.filter((face) => face.eyeball === true).length;
  if (eyeCount !== eyeballs.size) {
    throw new Error(
      `The file names ${eyeballs.size} eye faces, and the primitive fur has ${eyeCount}.`,
    );
  }
  return { vertices, faces };
}

interface SourceSkeleton {
  readonly binds: ReadonlyMap<string, Matrix4>;
  readonly nodes: ReadonlyMap<string, number>;
}

/** It checks that the nodes of the scene give the same pose. */
export function readSkeleton(glb: Glb): SourceSkeleton {
  const skin = glb.json.skins[0];
  if (!skin) {
    throw new Error('The file has no skin.');
  }
  const inverse = readAccessor(glb, skin.inverseBindMatrices);
  const worlds = worldMatrices(glb.json, new Map());
  const binds = new Map<string, Matrix4>();
  const nodes = new Map<string, number>();
  for (const [k, joint] of skin.joints.entries()) {
    const name = glb.json.nodes[joint]?.name ?? '';
    const bind = new Matrix4().fromArray(inverse, k * 16).invert();
    const world = worlds[joint] ?? new Matrix4();
    const error = Math.max(...bind.elements.map((e, i) => Math.abs(e - (world.elements[i] ?? 0))));
    if (error > 1e-4) {
      throw new Error(`The node of "${name}" is ${error} from its bind pose.`);
    }
    binds.set(name, bind);
    nodes.set(name, joint);
  }
  for (const side of ['L', 'R'] as const) {
    const digits = [...binds].filter(([name]) => ownBone(name) === `fingers_${side}`);
    if (!binds.has(`fingers_${side}`) && digits.length > 0) {
      binds.set(`fingers_${side}`, mergedBind(digits.map(([, bind]) => bind)));
    }
  }
  const body = BODY_BONES.filter((b) => !b.startsWith('eye_'));
  const missing = body.filter((b) => !binds.has(b) && !isOptionalBone(b));
  const extra = [...binds.keys()].filter(
    (b) => !DROPPED_BONES.has(b) && !DIGIT.test(b) && !body.some((own) => own === b),
  );
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`The joints lack ${missing.join(', ')} and add ${extra.join(', ')}.`);
  }
  return { binds, nodes };
}

/**
 * The head is at the middle of the heads of the digits, the y axis along the mean digit, and the z
 * axis (the side of the palm) along the mean z axis of the digits. The digits start on one line
 * across the paw, so a curl around this bone stays near the curl of each digit around its own head.
 */
function mergedBind(digits: readonly Matrix4[]): Matrix4 {
  const head = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  const axes = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const digit of digits) {
    digit.extractBasis(axes[0], axes[1], axes[2]);
    head.add(new Vector3().setFromMatrixPosition(digit));
    y.add(axes[1].normalize());
    z.add(axes[2].normalize());
  }
  head.divideScalar(digits.length);
  y.normalize();
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new Vector3().crossVectors(y, z);
  return new Matrix4().makeBasis(x, y, z).setPosition(head);
}

function headOf(skeleton: SourceSkeleton, bone: string): Vector3 {
  return new Vector3().setFromMatrixPosition(skeleton.binds.get(bone) ?? new Matrix4());
}

/** `axis` is 0 for x, 1 for y (along the bone), 2 for z. */
function axisOf(skeleton: SourceSkeleton, bone: string, axis: number): Vector3 {
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  (skeleton.binds.get(bone) ?? new Matrix4()).extractBasis(x, y, z);
  return [x, y, z][axis]?.normalize() ?? new Vector3();
}

/**
 * Each eye of the body is a few nested shells and a light, and each eye of a mesh rig is one gloss
 * fan over the dark faces of the eye. The export drops them, and the app adds the bead eyes at
 * their places (design 4.5).
 */
export function eyeVertices(mesh: SourceMesh): Readonly<Record<Side, ReadonlySet<number>>> {
  const parent = mesh.vertices.map((_, v) => v);
  const rootOf = (v: number): number => {
    let r = v;
    while (parent[r] !== r) {
      r = parent[r] ?? r;
    }
    return r;
  };
  const onHead = mesh.faces.filter((face) =>
    face.corners.every((c) => {
      const v = mesh.vertices[c];
      return v?.material === 'gloss' && v.skin.length === 1 && v.skin[0]?.[0] === 'head';
    }),
  );
  for (const face of onHead) {
    const [a, b, c] = face.corners.map(rootOf);
    parent[b ?? 0] = a ?? 0;
    parent[rootOf(c ?? 0)] = a ?? 0;
  }
  const shells = new Map<number, number[]>();
  for (const face of onHead) {
    const root = rootOf(face.corners[0]);
    const shell = shells.get(root) ?? [];
    shell.push(...face.corners);
    shells.set(root, shell);
  }

  const out = { L: new Set<number>(), R: new Set<number>() };
  for (const shell of shells.values()) {
    const x = shell.reduce((sum, c) => sum + (mesh.vertices[c]?.position.x ?? 0), 0) / shell.length;
    if (Math.abs(x) > EYE_SIDE) {
      // The body puts the left side of the animal at +x.
      for (const c of shell) {
        out[x > 0 ? 'L' : 'R'].add(c);
      }
    }
  }
  return out;
}

/** A fur face of the head has each corner more than half on the head bone (design 4.5). */
export function eyeOnHead(mesh: SourceMesh, middle: Vector3): Vector3 {
  const point = new Vector3();
  const near = new Vector3();
  const triangle = new Triangle();
  let best = Infinity;
  for (const face of mesh.faces) {
    const corners = face.corners.map((c) => mesh.vertices[c]);
    const onHead = corners.every(
      (v) => v?.material === 'fur' && (v.skin.find(([bone]) => bone === 'head')?.[1] ?? 0) > 0.5,
    );
    const [a, b, c] = corners;
    if (onHead && a && b && c) {
      triangle.set(a.position, b.position, c.position).closestPointToPoint(middle, near);
      if (near.distanceTo(middle) < best) {
        best = near.distanceTo(middle);
        point.copy(near);
      }
    }
  }
  if (best === Infinity) {
    throw new Error('The head has no fur face.');
  }
  return point;
}

const BEND_SAMPLES = 6;

const BEND_REACH = 1.1;

const BEND_LEAST_SAMPLES = 12;

function surfaceHeight(
  triangles: readonly Triangle[],
  base: Vector3,
  axis: Vector3,
  reach: number,
): number | null {
  const ray = new Ray(base.clone().addScaledVector(axis, -reach), axis);
  const hit = new Vector3();
  const normal = new Vector3();
  let best: number | null = null;
  for (const triangle of triangles) {
    if (
      triangle.getNormal(normal).dot(axis) > 0 &&
      ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit)
    ) {
      const height = hit.sub(base).dot(axis);
      if (Math.abs(height) <= reach && (best === null || Math.abs(height) < Math.abs(best))) {
        best = height;
      }
    }
  }
  return best;
}

function solveLinear(a: number[][]): number[] {
  const n = a.length;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) {
      if (Math.abs(a[r]?.[c] ?? 0) > Math.abs(a[pivot]?.[c] ?? 0)) {
        pivot = r;
      }
    }
    const top = a[pivot] ?? [];
    a[pivot] = a[c] ?? [];
    a[c] = top;
    const lead = top[c] ?? 0;
    if (Math.abs(lead) < 1e-12) {
      throw new Error('The linear system is singular.');
    }
    for (let r = 0; r < n; r++) {
      const row = a[r] ?? [];
      const f = r === c ? 0 : (row[c] ?? 0) / lead;
      for (let k = c; k <= n; k++) {
        row[k] = (row[k] ?? 0) - f * (top[k] ?? 0);
      }
    }
  }
  return a.map((row, r) => (row[n] ?? 0) / (row[r] ?? 1));
}

/**
 * A least squares fit of the heights of the head surface along the axis of the eye, over the oval
 * and a margin around it ({@link BEND_REACH}) (design 4.5). Each corner of the bent oval then keeps
 * its depth from the head surface, as on a flat face of a parametric head: the rim lies at the fur,
 * and the front stands out of it. The direction of the eye can differ from the normal of the
 * surface, and the bend takes that slope.
 */
export function eyeBend(
  triangles: readonly Triangle[],
  surface: Vec3,
  axis: Vec3,
  h: number,
): EyeBend {
  const { across, up, n } = eyeAxes(axis);
  const sums = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0, 0]);
  let count = 0;
  for (let i = -BEND_SAMPLES; i <= BEND_SAMPLES; i++) {
    for (let j = -BEND_SAMPLES; j <= BEND_SAMPLES; j++) {
      const a = i / BEND_SAMPLES;
      const b = j / BEND_SAMPLES;
      if (a * a + b * b > 1) {
        continue;
      }
      const u = 0.5 * EYE[0] * BEND_REACH * a;
      const v = 0.5 * EYE[1] * BEND_REACH * b;
      const base = new Vector3(...surface)
        .addScaledVector(across, u * h)
        .addScaledVector(up, v * h);
      const height = surfaceHeight(triangles, base, n, 0.3 * h);
      if (height === null) {
        continue;
      }
      const terms = [u, v, u * u, u * v, v * v];
      for (const [r, row] of sums.entries()) {
        for (const [c, term] of terms.entries()) {
          row[c] = (row[c] ?? 0) + (terms[r] ?? 0) * term;
        }
        row[5] = (row[5] ?? 0) + (terms[r] ?? 0) * (height / h);
      }
      count++;
    }
  }
  if (count < BEND_LEAST_SAMPLES) {
    throw new Error(`Only ${count} samples of the head surface lie under the bead eye.`);
  }
  const [k0 = 0, k1 = 0, k2 = 0, k3 = 0, k4 = 0] = solveLinear(sums).map(round);
  return [k0, k1, k2, k3, k4];
}

/**
 * A finer or a turned oval has other corners near the rim. A test of the oval of the app moved
 * one eye of the hippo out by 0.038 H and one eye of the panda by 0.028 H, so the two eyes of
 * each stood out by different amounts, and a dark slit showed beside the hippo eye. It closed no
 * notch of the fur: the notches lie at the rim, which this test leaves in the head.
 */
const PUSH_OVAL: OvalFaces = [8, 4];

const EYE_PUSH_STEP = 0.001;

const EYE_PUSH_LIMIT = 0.1;

/**
 * The smallest move, in steps of {@link EYE_PUSH_STEP}, that puts each corner of the oval more than
 * a quarter of its depth in front of its middle outside the head (design 4.5). A corner is outside
 * when it lies on the outer side of the nearest face of the head. The rim of the oval stays in the
 * head, as the rim of an eye of a parametric body does. A bent eye ({@link eyeBend}) follows the
 * head surface, so it needs a move only where the fit of the bend misses a face.
 */
export function eyePush(
  triangles: readonly Triangle[],
  eye: SurfacePoint,
  h: number,
  bend?: EyeBend,
): number {
  const facing = new Vector3(...eye.normal);
  const front = ovalCorners(eye, h, bend, PUSH_OVAL, false)
    .filter((corner) => corner.depth > 0.25 * EYE[2] * h)
    .map((corner) => new Vector3(...corner.point));

  const near = new Vector3();
  const normal = new Vector3();
  const outside = (p: Vector3): boolean => {
    let best = Infinity;
    let side = 1;
    for (const triangle of triangles) {
      triangle.closestPointToPoint(p, near);
      if (near.distanceTo(p) < best) {
        best = near.distanceTo(p);
        side = p.clone().sub(near).dot(triangle.getNormal(normal));
      }
    }
    return side >= 0;
  };
  for (let step = 0; step * EYE_PUSH_STEP <= EYE_PUSH_LIMIT + 1e-12; step++) {
    const push = step * EYE_PUSH_STEP * h;
    if (front.every((p) => outside(p.clone().addScaledVector(facing, push)))) {
      return push;
    }
  }
  throw new Error(`No move up to ${EYE_PUSH_LIMIT} H puts the front of the eye out of the head.`);
}

interface SheetPose {
  readonly arms: Readonly<Record<Side, Vector3>>;
  readonly weights: readonly number[];
}

export function sheetArms(glb: Glb, skeleton: SourceSkeleton): SheetPose {
  const keys = firstKeys(glb, 'reference');
  const posed = worldMatrices(glb.json, keys.nodes);
  const turn = (bone: string): Quaternion => {
    const node = skeleton.nodes.get(bone) ?? -1;
    const world = new Quaternion().setFromRotationMatrix(posed[node] ?? new Matrix4());
    const bind = new Quaternion().setFromRotationMatrix(skeleton.binds.get(bone) ?? new Matrix4());
    return world.multiply(bind.invert());
  };
  const chest = turn('chest').invert();
  const arm = (side: Side): Vector3 => {
    const rest = headOf(skeleton, `forearm_${side}`).sub(headOf(skeleton, `upper_arm_${side}`));
    return rest
      .normalize()
      .applyQuaternion(turn(`upper_arm_${side}`))
      .applyQuaternion(chest);
  };
  return { arms: { L: arm('L'), R: arm('R') }, weights: keys.weights };
}

function boneIndexOf(bone: string): number {
  const index = BODY_BONES.findIndex((own) => own === bone);
  if (index < 0) {
    throw new Error(`"${bone}" is not a bone of a body.`);
  }
  return index;
}

interface OrderedMesh {
  readonly vertices: readonly SourceVertex[];
  readonly faces: readonly BodyTriangle[];
}

export function orderByFirstUse(mesh: SourceMesh): OrderedMesh {
  const index = new Map<number, number>();
  const vertices: SourceVertex[] = [];
  const faces = mesh.faces.map((face): BodyTriangle => {
    const corners = face.corners.map((c) => {
      let known = index.get(c);
      if (known === undefined) {
        known = vertices.length;
        index.set(c, known);
        const vertex = mesh.vertices[c];
        if (!vertex) {
          throw new Error(`A face names the vertex ${c}, which does not exist.`);
        }
        vertices.push(vertex);
      }
      return known;
    });
    return {
      corners: [corners[0] ?? 0, corners[1] ?? 0, corners[2] ?? 0],
      color: face.color,
      finish: face.finish,
    };
  });
  return { vertices, faces };
}

interface SceneFrame {
  readonly scale: number;
  readonly offset: Vector3;
  readonly chairDepth: number | null;
  readonly chairWidth: number | null;
  readonly bench: BenchFit | null;
}

function seatOf(glb: Glb): RigSeat {
  const seat = glb.json.asset?.extras?.seat;
  if (!seat) {
    throw new Error(
      'The file has no seat in the extras of its asset. Export it with pnpm rig-export.',
    );
  }
  const size = SEATS.get(seat.prop);
  if (!size) {
    throw new Error(
      `The seat ${seat.prop} of the file is no seat of the app: ${[...SEATS.keys()].join(' or ')}.`,
    );
  }
  return { ...seat, ...size };
}

/** The recline does not change the scale. */
function standingShoulder(glb: Glb, skeleton: SourceSkeleton): number {
  if (!reclines(glb)) {
    return headOf(skeleton, 'upper_arm_L').y;
  }
  const posed = worldMatrices(glb.json, firstKeys(glb, 'reference').nodes);
  return new Vector3().setFromMatrixPosition(
    posed[skeleton.nodes.get('upper_arm_L') ?? -1] ?? new Matrix4(),
  ).y;
}

function reclines(glb: Glb): boolean {
  return (glb.json.asset?.extras?.trunk ?? 0) !== 0;
}

/**
 * A standing body keeps its place: the soles of the body are on the floor. A seated body drops
 * until the lowest point of its mesh, a sole, is on the floor, and moves forward so that the front
 * edge of the seat of the rig is at the front edge of the seat of the app (design 4.4).
 */
function sceneFrame(
  glb: Glb,
  skeleton: SourceSkeleton,
  mesh: SourceMesh,
  settings: AnimalSettings,
): SceneFrame {
  const scale = settings.height / standingShoulder(glb, skeleton);
  if (!settings.seated) {
    return { scale, offset: new Vector3(), chairDepth: null, chairWidth: null, bench: null };
  }

  const drop = Math.min(...mesh.vertices.map((v) => v.position.y));
  const seat = seatOf(glb);
  const back = seat.prop === 'chair' ? (settings.seatBack ?? 0) : 0;
  const bench = seat.prop === 'bench' ? benchFitOf(mesh, seat, scale) : null;
  const depth =
    seat.prop === 'chair'
      ? chairDepthOf(mesh, seat, scale, back, settings.backRoom ?? 0)
      : bench
        ? round(bench.ahead + bench.behind)
        : seat.depth;
  // A chair keeps its back at the back of the chair of design 4.5, and a shorter seat ends further
  // back. The bench stands around the floor point, and the body sits with the front edge of the
  // seat of the rig the reach under the thighs behind its front edge.
  const appFront =
    seat.prop === 'chair' ? depth - CHAIR.seatDepth / 2 : depth / 2 - (bench?.ahead ?? 0);
  const frame = {
    scale,
    offset: new Vector3(0, -drop, (appFront - back) / scale - seat.front),
    chairDepth: seat.prop === 'chair' ? round(depth) : null,
    chairWidth: seat.prop === 'chair' ? (settings.seatWidth ?? null) : null,
    bench,
  };
  return frame;
}

const BENCH_BACK_ROOM = 0.02;

const BENCH_HAUNCH = 0.15;

const BENCH_STEP = 0.01;

const BENCH_SINK = 0.01;

interface BenchFit {
  readonly ahead: number;
  readonly behind: number;
}

/**
 * The bench holds the whole haunch and a part of the level thighs (design 4.4, 4.5). The back edge
 * is {@link BENCH_BACK_ROOM} behind the last point of the haunch, from the seat top up to {@link
 * BENCH_HAUNCH} above it. The front edge goes forward from the front edge of the seat of the rig,
 * in steps of {@link BENCH_STEP}, while the underside of the thighs stays above {@link BENCH_SINK}
 * below the seat top: further forward, a level thigh is thicker, and it would go deep into the
 * seat. The haunch sets the seat top ({@link seatHeightOf}), so the thighs press a little into the
 * pad. The tail does not count.
 */
function benchFitOf(mesh: SourceMesh, seat: SeatExtras, scale: number): BenchFit {
  const half = seat.halfWidth;
  const body = mesh.vertices.filter((v) => !onTail(v) && Math.abs(v.position.x) <= half);
  let top = Infinity;
  for (const { position: p } of body) {
    if (p.z >= seat.back && p.z <= seat.front) {
      top = Math.min(top, p.y);
    }
  }
  let last = Infinity;
  let first = -Infinity;
  for (const { position: p } of body) {
    if (p.y >= top && p.y <= top + BENCH_HAUNCH / scale) {
      last = Math.min(last, p.z);
    }
    first = Math.max(first, p.z);
  }
  const step = BENCH_STEP / scale;
  let ahead = 0;
  for (let z = seat.front; z < first; z += step) {
    const low = body.reduce(
      (least, { position: p }) => (p.z >= z && p.z < z + step ? Math.min(least, p.y) : least),
      Infinity,
    );
    if (low < top - BENCH_SINK / scale) {
      break;
    }
    ahead = (z + step - seat.front) * scale;
  }
  return { ahead, behind: (seat.front - last) * scale + BENCH_BACK_ROOM };
}

/**
 * The chair grows back until its back posts keep {@link CHAIR_BACK_CLEARANCE} behind the trunk, and
 * then by the room behind the back and the move of the body back on it. The body lies the move
 * behind the front edge of the chair of the rig, so it moves back up to that clearance, and the
 * chair grows forward under it by the rest of the move. The tail goes back through the open back
 * under the top rail, so it does not count (design 4.4, 4.5).
 */
function chairDepthOf(
  mesh: SourceMesh,
  chair: SeatExtras,
  scale: number,
  move: number,
  room: number,
): number {
  // The tail goes back over the seat, so it does not count.
  let seat = Infinity;
  for (const vertex of mesh.vertices) {
    const p = vertex.position;
    if (
      !onTail(vertex) &&
      Math.abs(p.x) <= chair.halfWidth &&
      p.z >= chair.back &&
      p.z <= chair.front
    ) {
      seat = Math.min(seat, p.y);
    }
  }
  const top = seat + CHAIR.back / scale;
  let back = Infinity;
  for (const vertex of mesh.vertices) {
    const p = vertex.position;
    if (!onTail(vertex) && p.y <= top && Math.abs(p.x) <= chair.halfWidth) {
      back = Math.min(back, p.z);
    }
  }
  const chairSpan = (chair.front - chair.back) * scale;
  return Math.max(
    chairSpan,
    (chair.front - back) * scale + CHAIR_LEG + CHAIR_BACK_CLEARANCE + room + move,
  );
}

/**
 * The body rests on the seat and no part of it goes into the seat. A tail goes back over the seat
 * and through the open back of the chair, so it does not count: the seat is under the haunch
 * (design 4.4, 4.5).
 */
function seatHeightOf(glb: Glb, mesh: SourceMesh, frame: SceneFrame): number {
  const seat = seatOf(glb);
  const halfX = (frame.chairWidth ?? seat.width) / 2 / frame.scale;
  // The haunch sets the bench top: the part of the bench behind the front edge of the seat of the
  // rig.
  const fit = frame.bench;
  const bench = fit ? fit.ahead + fit.behind : seat.depth;
  const back = frame.chairDepth === null ? -bench / 2 : -CHAIR.seatDepth / 2;
  const depth = frame.chairDepth ?? (fit ? fit.behind : bench);
  let low = Infinity;
  for (const vertex of mesh.vertices) {
    const p = vertex.position.clone().add(frame.offset);
    const z = p.z * frame.scale;
    if (!onTail(vertex) && Math.abs(p.x) <= halfX && z >= back && z <= back + depth) {
      low = Math.min(low, p.y);
    }
  }
  return round(low * frame.scale);
}

/**
 * The turns of the leg bones in the first key of the clip `reference`, the pose of the sheet, in
 * which the leg corrective shapes have their full weight. The trunk keeps its bind pose in that
 * key, so the hips stay, and the body moves back from its seat to stand over the origin (design
 * 4.4).
 */
function standingOf(glb: Glb, skeleton: SourceSkeleton, frame: SceneFrame): BodyStanding {
  const posed = worldMatrices(glb.json, firstKeys(glb, 'reference').nodes);
  const turn = (bone: string): Quaternion => {
    const node = skeleton.nodes.get(bone) ?? -1;
    const world = new Quaternion().setFromRotationMatrix(posed[node] ?? new Matrix4());
    const bind = new Quaternion().setFromRotationMatrix(skeleton.binds.get(bone) ?? new Matrix4());
    return world.multiply(bind.invert());
  };
  const hips = new Vector3().setFromMatrixPosition(
    posed[skeleton.nodes.get('hips') ?? -1] ?? new Matrix4(),
  );
  const reclined = reclines(glb);
  if (
    !reclined &&
    (hips.distanceTo(headOf(skeleton, 'hips')) > 1e-4 ||
      turn('hips').angleTo(new Quaternion()) > 1e-3)
  ) {
    throw new Error('The hips move in the pose of the sheet, so the legs alone do not make it.');
  }
  // The turn of a half circle around y moves a rotation into the model axes: x and z change sign.
  const model = (q: Quaternion): Quat => [round(-q.x), round(q.y), round(-q.z), round(q.w)];
  const turns = <T extends string>(bones: readonly T[]): Record<T, Quat> =>
    // SAFETY: the entries hold each bone of the list one time.
    Object.fromEntries(bones.map((bone) => [bone, model(turn(bone))])) as Record<T, Quat>;
  const two = skeleton.binds.has('tail_tip');
  const standing: BodyStanding = {
    lift: toModelAxes(frame.offset.clone().negate(), frame.scale),
    turns: turns(BODY_LEG_BONES),
  };
  const upright: BodyStanding = reclined
    ? {
        ...standing,
        trunkTurns: turns([...BODY_TRUNK_BONES, ...(two ? [] : (['tail'] as const))]),
        armTurns: turns(BODY_ARM_BONES),
      }
    : standing;
  if (!two) {
    return upright;
  }
  return { ...upright, tailTurns: turns(BODY_TAIL_BONES) };
}

interface ClipHead {
  readonly places: readonly Vector3[];
  readonly neck: Vector3;
  readonly head: Vector3;
  readonly back: Matrix4;
}

/**
 * The place of each vertex with each corrective shape at its full weight except the shapes of a
 * raised arm or of a bent wrist, the neck and the head joints, and the move of the head bone from
 * the clip back to the bind pose. The form of the source.
 */
function clipHead(
  glb: Glb,
  skeleton: SourceSkeleton,
  mesh: SourceMesh,
  kept: readonly string[],
): ClipHead {
  const posed = worldMatrices(glb.json, firstKeys(glb, 'reference').nodes);
  const worldOf = (bone: string): Matrix4 => posed[skeleton.nodes.get(bone) ?? -1] ?? new Matrix4();
  const moves = new Map<string, Matrix4>();
  for (const [bone, bind] of skeleton.binds) {
    moves.set(bone, worldOf(bone).clone().multiply(bind.clone().invert()));
  }
  const shares = kept.map((name) => (name.startsWith('arm_raise') ? 0 : 1));
  const places = mesh.vertices.map((vertex) => {
    const p = vertex.position.clone();
    for (const [s, move] of vertex.moves.entries()) {
      p.addScaledVector(move, shares[s] ?? 0);
    }
    const out = new Vector3();
    for (const [bone, w] of vertex.skin) {
      out.addScaledVector(p.clone().applyMatrix4(moves.get(bone) ?? new Matrix4()), w);
    }
    return out;
  });
  return {
    places,
    neck: new Vector3().setFromMatrixPosition(worldOf('neck')),
    head: new Vector3().setFromMatrixPosition(worldOf('head')),
    back: (moves.get('head') ?? new Matrix4()).clone().invert(),
  };
}

interface Export {
  readonly body: Body;
  /** For the module of the points of the body ({@link bodyUvsModule}). */
  readonly uvPoints: string | null;
  readonly sheetWeights: readonly number[];
  /**
   * In `H` of the eyes, for the report. `null` for a hand rig, which holds its eyes ({@link
   * eyesOf}, {@link ownEyesOf}).
   */
  readonly eyeShifts: Readonly<Record<Side, number>> | null;
  /** In `H` of the eyes. */
  readonly eyePushes: Readonly<Record<Side, number>> | null;
}

export function glbBody(bytes: Uint8Array, source: string, entry: AnimalEntry): Export {
  const glb = readGlb(bytes);
  const settings = settingsOf(glb, entry);
  const skeleton = readSkeleton(glb);
  const raises = raisesOf(glb);
  const kept = keptCorrectives(
    settings,
    raises.map((raise) => raise.target),
  );
  const mesh = weldMesh(glb, kept, settings.eyeFinish);
  const frame = sceneFrame(glb, skeleton, mesh, settings);
  const scale = frame.scale;
  const model = (p: Vector3): Vec3 => toModelAxes(p.clone().add(frame.offset), scale);
  const direction = (d: Vector3): Vec3 => toModelAxes(d.clone().normalize(), 1);

  // The faces under the gloss fan of a mesh rig have the color of the fur around the eye. A hand
  // rig holds its bead eyes, or shows the eyes of its mesh with no bead eyes, so no rule of the
  // settings places them (design 4.5).
  const fileEyes = eyesOf(glb);
  const ownEyes = ownEyesOf(glb);
  const handEyes = fileEyes !== null || ownEyes !== null;
  const eyes = eyeVertices(mesh);
  if (handEyes && eyes.L.size + eyes.R.size > 0) {
    throw new Error(
      'The GLB file holds its bead eyes and the gloss fans of old eyes. Remove the fans in Blender, so that Blender shows the eyes of the app.',
    );
  }
  const eyeCenter = (side: Side): Vector3 => {
    const center = new Vector3();
    for (const v of eyes[side]) {
      center.add(mesh.vertices[v]?.position ?? new Vector3());
    }
    return center.divideScalar(Math.max(1, eyes[side].size));
  };
  const inEye = (v: number): boolean => eyes.L.has(v) || eyes.R.has(v);
  const withoutEyes: SourceMesh = {
    vertices: mesh.vertices,
    faces: mesh.faces.filter((face) => !face.corners.every(inEye)),
  };

  const heads = Object.fromEntries(
    BODY_BONES.flatMap((bone): [BodyBone, Vec3][] => {
      if (bone === 'eye_L' || bone === 'eye_R') {
        return [];
      }
      if (!skeleton.binds.has(bone)) {
        return [];
      }
      return [[bone, model(headOf(skeleton, bone))]];
    }),
  );

  const fingerTip = (side: Side): Vec3 => {
    const head = headOf(skeleton, `fingers_${side}`);
    const along = axisOf(skeleton, `fingers_${side}`, 1);
    let far = 0;
    for (const vertex of mesh.vertices) {
      if (vertex.skin.some(([bone, w]) => bone === `fingers_${side}` && w > 0.5)) {
        far = Math.max(far, vertex.position.clone().sub(head).dot(along));
      }
    }
    return model(head.addScaledVector(along, far));
  };

  // The holds are in head heights and start at the head center, so a head that the rig grows keeps
  // the head height and the center of the head before its factor, and the holds keep their places
  // (design 4.4). A head that the rig smooths keeps the center of the head before the smoothing.
  // A rig with a reclined trunk turns the neck and the head by different shares in the seated
  // bind pose, and the vertices of the chin with a part of the neck weight move against the head.
  // The head then takes its measures in the clip `reference`, the form of the source
  // (`clipHead()`), and the head center and the middle of the bead eyes move back onto the head
  // bone of the bind pose, so that the head height and the bead eyes keep their sizes.
  const clip = reclines(glb) ? clipHead(glb, skeleton, mesh, kept) : null;
  const rig = headRig(
    clip?.neck ?? headOf(skeleton, 'neck'),
    clip?.head ?? headOf(skeleton, 'head'),
    headFactorOf(glb),
    neckFactorOf(glb),
  );
  const toBind = (p: Vector3): Vector3 => (clip ? p.applyMatrix4(clip.back) : p);
  let top = -Infinity;
  let chin = Infinity;
  const shown = new Box3();
  const box = {
    min: new Vector3(Infinity, Infinity, Infinity),
    max: new Vector3(-Infinity, -Infinity, -Infinity),
  };
  // Only the vertices within NOSE_PLANE of the middle plane count, so that the tip of a whisker
  // does not become the tip of the nose. With no such vertex, the tip comes from all vertices.
  let nose = new Vector3(0, 0, -Infinity);
  let snout = new Vector3(0, 0, -Infinity);
  let farNose = new Vector3(0, 0, -Infinity);
  let farSnout = new Vector3(0, 0, -Infinity);
  const floor = settings.headFloor ?? -Infinity;
  const noseTop = settings.noseTop ?? Infinity;
  const ceiling = settings.headCeiling ?? Infinity;
  for (const [v, vertex] of mesh.vertices.entries()) {
    const head = vertex.skin.find(([bone]) => bone === 'head')?.[1] ?? 0;
    if (vertex.position.y < floor || vertex.position.y > ceiling) {
      continue;
    }
    if (vertex.material === 'fur' && head > 0.5) {
      const share = vertex.skin
        .filter(([bone]) => bone === 'head' || bone === 'ear_L' || bone === 'ear_R')
        .reduce((sum, [, w]) => sum + w, 0);
      const neckShare = vertex.skin.find(([bone]) => bone === 'neck')?.[1] ?? 0;
      const position = clip?.places[v] ?? vertex.position;
      const place = ungrown(position, { head: share, neck: neckShare }, rig);
      top = Math.max(top, place.y);
      chin = Math.min(chin, place.y);
      shown.expandByPoint(position);
      box.min.min(place);
      box.max.max(place);
    }
    const near = Math.abs(model(vertex.position)[0]) <= NOSE_PLANE;
    if (vertex.material === 'gloss' && head === 1 && !inEye(v)) {
      if (near && vertex.position.z > nose.z) {
        nose = vertex.position;
      }
      if (vertex.position.z > farNose.z) {
        farNose = vertex.position;
      }
    }
    if (vertex.material === 'fur' && head === 1 && vertex.position.y <= noseTop) {
      if (near && vertex.position.z > snout.z) {
        snout = vertex.position;
      }
      if (vertex.position.z > farSnout.z) {
        farSnout = vertex.position;
      }
    }
  }
  for (const next of [snout, farNose, farSnout]) {
    if (nose.z === -Infinity) {
      nose = next;
    }
  }
  const center = toBind(box.min.clone().add(box.max).multiplyScalar(0.5))
    .add(headShiftOf(glb))
    .setX(0);

  // Each eye faces out from the middle of the head that shows, as an eye on the round head of a
  // parametric body does. Its oval bends to the head surface (`eyeBend()`), so that the rim lies at
  // the fur. Then it moves out along its direction until its front face shows (`eyePush()`).
  const eyeHeight = (shown.max.y - shown.min.y) * scale;
  const eyeSize = fileEyes ? ((fileEyes.L.size + fileEyes.R.size) / 2) * scale : eyeHeight;
  const middle = toBind(shown.getCenter(new Vector3()));
  const facesNear = (at: Vector3, reach: number): Triangle[] =>
    withoutEyes.faces.flatMap((face) => {
      const [a, b, c] = face.corners.map((k) => mesh.vertices[k]?.position ?? new Vector3());
      const triangle = new Triangle(
        new Vector3(...model(a ?? new Vector3())),
        new Vector3(...model(b ?? new Vector3())),
        new Vector3(...model(c ?? new Vector3())),
      );
      const near = triangle.closestPointToPoint(at, new Vector3());
      return near.distanceTo(at) < reach ? [triangle] : [];
    });
  const eyeAt = (side: Side) => {
    const old = eyeCenter(side);
    const point = eyeOnHead(withoutEyes, old);
    const out = point.clone().sub(middle);
    const at = new Vector3(...model(point));
    const near = facesNear(at, 0.3 * eyeHeight);
    const facing = direction(out);
    // A bent eye has its middle on the head surface, so that its rim lies at the fur and the facets
    // of the head between the corners of the oval cover little of its front.
    const eye = { point: model(point), normal: facing };
    const bend = eyeBend(near, model(point), facing, eyeSize);
    const push = eyePush(near, eye, eyeSize, bend);
    const moved = new Vector3(...eye.point).addScaledVector(new Vector3(...facing), push);
    const shift = moved.distanceTo(new Vector3(...model(old))) / eyeHeight;
    const head: Vec3 = [round(moved.x), round(moved.y), round(moved.z)];
    return { head, facing, bend, shift, push: push / eyeHeight };
  };
  // The bend of the oval is a measure of the head surface where the axis of the eye meets it, so
  // that the eye can stand in front of the surface. The push only reports a front that the head
  // covers.
  const handEye = (eye: FileEye, side: Side) => {
    const head = model(eye.middle);
    const facing = direction(eye.direction);
    const at = new Vector3(...head);
    const axis = new Vector3(...facing);
    const near = facesNear(at, EYE_REACH * eyeSize);
    const crossing = surfaceHeight(near, at, axis, EYE_REACH * eyeSize);
    if (crossing === null) {
      throw new Error(`The axis of the eye ${side} of the file meets no outer face of the head.`);
    }
    const surface = at.clone().addScaledVector(axis, crossing);
    const bend = eyeBend(near, [surface.x, surface.y, surface.z], facing, eyeSize);
    const push = eyePush(near, { point: head, normal: facing }, eyeSize, bend);
    return { head, facing, bend, shift: 0, push: push / eyeSize };
  };
  let peaEyes: BodyEyes | null = null;
  let eyeShifts: Record<Side, number> | null = null;
  let eyePushes: Record<Side, number> | null = null;
  if (ownEyes) {
    heads['eye_L'] = model(ownEyes.L);
    heads['eye_R'] = model(ownEyes.R);
  } else {
    const eyeL = fileEyes ? handEye(fileEyes.L, 'L') : eyeAt('L');
    const eyeR = fileEyes ? handEye(fileEyes.R, 'R') : eyeAt('R');
    heads['eye_L'] = eyeL.head;
    heads['eye_R'] = eyeR.head;
    peaEyes = {
      headHeight: round(eyeSize),
      directions: { L: eyeL.facing, R: eyeR.facing },
      bends: { L: eyeL.bend, R: eyeR.bend },
    };
    eyeShifts = fileEyes ? null : { L: eyeL.shift, R: eyeR.shift };
    eyePushes = { L: eyeL.push, R: eyeR.push };
  }

  const ordered = orderByFirstUse(withoutEyes);
  // The `.blend` gives each lid vertex the row `head` 1, so that Blender shows the open lid on the
  // head.
  const lidSides = new Map<number, Side>();
  const others = new Set<number>();
  for (const [t, triangle] of ordered.faces.entries()) {
    const side = withoutEyes.faces[t]?.lid;
    for (const v of triangle.corners) {
      if (side) {
        lidSides.set(v, side);
      } else {
        others.add(v);
      }
    }
  }
  if ([...lidSides.keys()].some((v) => others.has(v))) {
    throw new Error('A vertex of a lid also belongs to a face that is not a lid.');
  }
  const vertices: BodyVertex[] = ordered.vertices.map((v, k) => {
    const side = lidSides.get(k);
    if (side === undefined) {
      return {
        position: model(v.position),
        skin: v.skin.map(([bone, w]) => [boneIndexOf(bone), w] as const),
      };
    }
    if (v.skin.some(([bone, w]) => bone !== 'head' && w > 0)) {
      throw new Error(`A vertex of the lid ${side} does not follow only the head bone.`);
    }
    return { position: model(v.position), skin: [[BODY_BONES.indexOf(`eye_${side}`), 1]] };
  });
  const correctives = kept.map((_, s) =>
    ordered.vertices.map((v) => toModelAxes(v.moves[s] ?? new Vector3(), scale)),
  );
  const sheet = sheetArms(glb, skeleton);

  let body: Body = {
    source,
    sha256: sha256(bytes),
    scale: round(scale),
    // SAFETY: the entries hold each bone of BODY_BONES one time, and readSkeleton() checks
    // that the skeleton lacks only optional bones.
    heads: heads as BodyHeads,
    palms: {
      L: direction(axisOf(skeleton, 'hand_L', 2)),
      R: direction(axisOf(skeleton, 'hand_R', 2)),
    },
    fingerTips: { L: fingerTip('L'), R: fingerTip('R') },
    sheetArms: { L: direction(sheet.arms.L), R: direction(sheet.arms.R) },
    headHeight: round((top - chin) * scale),
    headCenter: model(center),
    nose: model(nose),
    eyes: peaEyes,
    floor: toModelAxes(new Vector3(0, 0, frame.offset.z), scale),
    seatHeight: settings.seated ? seatHeightOf(glb, mesh, frame) : null,
    chairDepth: frame.chairDepth,
    standing: settings.seated && settings.soloist ? standingOf(glb, skeleton, frame) : null,
    crease: settings.crease,
    mesh: packBodyMesh(vertices, ordered.faces, correctives),
  };
  const lids = lidsOf(glb);
  if (lids) {
    body = {
      ...body,
      lids: {
        angle: round(lids.angle),
        axes: { L: direction(lids.axes.L), R: direction(lids.axes.R) },
      },
    };
  }
  if (raises.length > 0) {
    body = { ...body, raises: raises.map((raise) => raise.pose) };
  }
  if (settings.colorBlend !== undefined) {
    body = { ...body, colorBlend: settings.colorBlend };
  }
  if (settings.cueHeadLeft !== undefined) {
    body = { ...body, cueHeadLeft: settings.cueHeadLeft };
  }
  if (settings.cueHeadRight !== undefined) {
    body = { ...body, cueHeadRight: settings.cueHeadRight };
  }
  if (settings.cueLift !== undefined) {
    body = { ...body, cueLift: settings.cueLift };
  }
  if (settings.mouthHeight !== undefined) {
    const band = MOUTH_LIP * (top - chin);
    body = {
      ...body,
      mouth: model(mouthOf(mesh, -frame.offset.x, settings.mouthHeight, band)),
    };
  }
  const rim = withoutEyes.faces.flatMap((face, t) => (face.rim === true ? [t] : []));
  if (rim.length > 0) {
    body = { ...body, rim };
  }
  const eyeballs = withoutEyes.faces.flatMap((face, t) => (face.eyeball === true ? [t] : []));
  if (eyeballs.length > 0) {
    body = { ...body, eyeballs };
  }
  const hinges = hingesOf(glb);
  if (hinges !== null) {
    body = { ...body, hinges: { L: direction(hinges.L), R: direction(hinges.R) } };
  }
  if (frame.chairWidth !== null) {
    body = { ...body, chairWidth: frame.chairWidth };
  }
  if (frame.bench !== null) {
    body = { ...body, benchDepth: round(frame.bench.ahead + frame.bench.behind) };
  }
  const texture = glb.json.asset?.extras?.texture;
  let uvPoints: string | null = null;
  if (texture !== undefined) {
    const uvs = withoutEyes.faces.map((face) => face.uvs ?? null);
    if (!uvs.some((face) => face !== null)) {
      throw new Error(`The file names the color map ${texture}, and no face has texture points.`);
    }
    const packed = unpackBodyMesh(body.mesh);
    const maps = settings.paletteMaps;
    for (const file of Object.values(maps ?? {})) {
      if (!existsSync(file)) {
        throw new Error(`The color map ${file} of a palette is no file of the repository.`);
      }
    }
    const split = packBodyUvs(uvs, packed);
    uvPoints = split.points;
    let textured: BodyTexture = { file: texture, corners: split.corners };
    if (maps) {
      textured = { ...textured, palettes: maps };
    }
    body = { ...body, texture: textured };
  }
  if (settings.palettes) {
    const bases = baseTriangles(ordered.faces, withoutEyes.faces);
    const palettes = Object.entries(settings.palettes).map(
      ([name, map]) => [name, packBodyPalette(bases, paletteMap(map))] as const,
    );
    body = { ...body, palettes: Object.fromEntries(palettes) };
  }
  return {
    body,
    uvPoints,
    sheetWeights: sheet.weights,
    eyeShifts,
    eyePushes,
  };
}

/**
 * The colors from which the other palettes map, such as the tan palette of the fox (`COLOR_1`,
 * design 4.4). The palette of the shifted triangles and the palette of these triangles must have
 * the same order, because a packed palette gives one color for each color of the mesh, in their
 * order.
 */
function baseTriangles(
  triangles: readonly BodyTriangle[],
  faces: SourceMesh['faces'],
): BodyTriangle[] {
  const keyOf = (color: Vec3, finish: Finish): string =>
    `${color.map((c) => Math.round(Math.min(1, Math.max(0, c)) * COLOR_STEPS)).join(' ')} ${finish}`;
  const bases = new Map<string, string>();
  const out = triangles.map((triangle, k) => {
    const base = faces[k]?.base ?? triangle.color;
    const key = keyOf(triangle.color, triangle.finish);
    const baseKey = keyOf(base, triangle.finish);
    if ((bases.get(key) ?? baseKey) !== baseKey) {
      throw new Error(`The color ${key} of the mesh has two base colors.`);
    }
    bases.set(key, baseKey);
    return { ...triangle, color: base };
  });
  if (new Set(bases.values()).size !== bases.size) {
    throw new Error('Two colors of the mesh have one base color, so the palettes cannot map them.');
  }
  return out;
}

interface UnitBox {
  readonly min: Vec3;
  readonly max: Vec3;
}

interface InspectedNode {
  readonly name: string;
  readonly depth: number;
  readonly kind: 'skinned mesh' | 'prop' | 'joint' | 'node';
  readonly faces: ReadonlyMap<string, number>;
  readonly joints: number;
  readonly inside: readonly string[];
}

interface InspectedJoints {
  readonly all: readonly string[];
  readonly digits: Readonly<Record<Side, readonly string[]>>;
  readonly dropped: readonly string[];
  readonly missing: readonly string[];
  readonly unknown: readonly string[];
}

interface InspectedClip {
  readonly name: string;
  readonly seconds: number;
  readonly channels: number;
  /** At the first key, in units of the body. */
  readonly hips: number;
}

interface InspectedProp {
  readonly name: string;
  readonly box: UnitBox;
}

interface InspectedTarget {
  readonly name: string;
  readonly kept: boolean;
}

/**
 * The values are in the axes and the units of the body. The animal faces +z with its left side at
 * +x (design 4.4).
 */
interface BodyInspection {
  readonly scale: number;
  readonly scaleFrom: string;
  readonly nodes: readonly InspectedNode[];
  readonly joints: InspectedJoints;
  readonly targets: readonly InspectedTarget[];
  readonly clips: readonly InspectedClip[];
  /**
   * To the middle of the palm, the midpoint of the hand joint and the finger joint, as the palm of
   * a body in the app. The finger joint of a paw with digits is the middle of the heads of its
   * digits. The rule of a violin shop measures this extended arm.
   */
  readonly arms: Readonly<Record<Side, number | null>>;
  readonly bindHips: number;
  readonly seated: boolean;
  /** A seated body drops by its height in the app, so that the soles are on the floor. */
  readonly lowest: Vec3;
  readonly props: readonly InspectedProp[];
  readonly seat: SeatExtras | null;
  readonly benchTop: number | null;
}

function unitBox(box: Box3): UnitBox {
  return { min: box.min.toArray(), max: box.max.toArray() };
}

function meshBox(glb: Glb, worlds: readonly Matrix4[], nodes: readonly number[]): Box3 {
  const box = new Box3();
  for (const i of nodes) {
    const node = glb.json.nodes[i];
    const mesh = node?.mesh === undefined ? undefined : glb.json.meshes[node.mesh];
    for (const primitive of mesh?.primitives ?? []) {
      const positions = readAccessor(glb, primitive.attributes['POSITION'] ?? -1);
      for (let v = 0; v < positions.length; v += 3) {
        box.expandByPoint(
          new Vector3().fromArray(positions, v).applyMatrix4(worlds[i] ?? new Matrix4()),
        );
      }
    }
  }
  return box;
}

/**
 * The function reads the file as it is. It does not stop on a part that the export refuses: it
 * lists that part. With `entry` null, the scale puts the shoulder joints 1.0 m above the floor.
 */
function inspectBodyGlb(bytes: Uint8Array, entry: AnimalEntry | null): BodyInspection {
  const glb = readGlb(bytes);
  const settings = entry ? settingsOf(glb, entry) : null;
  const gltf = glb.json;
  const skin = gltf.skins[0];
  if (!skin) {
    throw new Error('The file has no skin.');
  }
  const worlds = worldMatrices(gltf, new Map());
  const nodeOf = (name: string): number => gltf.nodes.findIndex((n) => n.name === name);
  const heightOf = (node: number, matrices: readonly Matrix4[]): number =>
    new Vector3().setFromMatrixPosition(matrices[node] ?? new Matrix4()).y;

  const props = [...gltf.nodes.keys()]
    .filter((i) => gltf.nodes[i]?.mesh !== undefined && gltf.nodes[i]?.skin === undefined)
    .map((i) => ({ name: gltf.nodes[i]?.name ?? '', box: meshBox(glb, worlds, [i]) }));
  const bench = props.find((prop) => prop.name === 'bench');
  const seat = gltf.asset?.extras?.seat ?? null;

  const used = settings ?? {
    height: 1,
    seated: false,
    soloist: false,
    constant: '',
    crease: 0,
  };
  const landmark = standingShoulder(glb, readSkeleton(glb));
  const owner = gltf.asset?.extras?.body ? 'the armature of the hand rig' : 'ANIMALS';
  const scaleFrom = settings
    ? `${owner}: the shoulders at ${used.height} m`
    : 'assumed: the shoulders at 1 m, because the animal is not in ANIMALS';

  const all = skin.joints.map((j) => gltf.nodes[j]?.name ?? '');
  const body = BODY_BONES.filter((b) => !b.startsWith('eye_'));
  const digits = {
    L: all.filter((name) => DIGIT.exec(name)?.[1] === 'L'),
    R: all.filter((name) => DIGIT.exec(name)?.[1] === 'R'),
  };
  const joints: InspectedJoints = {
    all,
    digits,
    dropped: all.filter((name) => DROPPED_BONES.has(name)),
    missing: body.filter(
      (bone) => !isOptionalBone(bone) && !all.some((name) => ownBone(name) === bone),
    ),
    unknown: all.filter(
      (name) => !DROPPED_BONES.has(name) && !DIGIT.test(name) && !body.some((b) => b === name),
    ),
  };

  const headAt = (name: string): Vector3 | null => {
    const node = nodeOf(name);
    return node < 0 ? null : new Vector3().setFromMatrixPosition(worlds[node] ?? new Matrix4());
  };
  const armOf = (side: Side): number | null => {
    const fingerHeads =
      nodeOf(`fingers_${side}`) >= 0 ? [headAt(`fingers_${side}`)] : digits[side].map(headAt);
    const shoulder = headAt(`upper_arm_${side}`);
    const elbow = headAt(`forearm_${side}`);
    const wrist = headAt(`hand_${side}`);
    if (!shoulder || !elbow || !wrist || fingerHeads.length === 0) {
      return null;
    }

    const fingers = new Vector3();
    for (const head of fingerHeads) {
      if (!head) {
        return null;
      }
      fingers.add(head);
    }
    fingers.divideScalar(fingerHeads.length);

    const palm = wrist.clone().add(fingers).multiplyScalar(0.5);
    return shoulder.distanceTo(elbow) + elbow.distanceTo(wrist) + wrist.distanceTo(palm);
  };
  const arms = { L: armOf('L'), R: armOf('R') };

  const jointSet = new Set(skin.joints);
  const children = new Set(gltf.nodes.flatMap((n) => n.children ?? []));
  const nodes: InspectedNode[] = [];
  const subtree = (i: number): number[] => [
    i,
    ...(gltf.nodes[i]?.children ?? []).flatMap((c) => subtree(c)),
  ];
  const walk = (i: number, depth: number): void => {
    const node = gltf.nodes[i] ?? {};
    const faces = new Map<string, number>();
    const mesh = node.mesh === undefined ? undefined : gltf.meshes[node.mesh];
    for (const primitive of mesh?.primitives ?? []) {
      const material = gltf.materials?.[primitive.material ?? -1]?.name ?? '';
      const count = (gltf.accessors[primitive.indices]?.count ?? 0) / 3;
      faces.set(material, (faces.get(material) ?? 0) + count);
    }
    const kind =
      node.skin !== undefined ? 'skinned mesh' : mesh ? 'prop' : jointSet.has(i) ? 'joint' : 'node';
    if (kind === 'joint') {
      const tree = subtree(i);
      const inside = tree.filter((t) => !jointSet.has(t)).map((t) => gltf.nodes[t]?.name ?? '');
      const count = tree.length - inside.length;
      nodes.push({ name: node.name ?? '', depth, kind, faces, joints: count, inside });
      return;
    }
    nodes.push({ name: node.name ?? '', depth, kind, faces, joints: 0, inside: [] });
    for (const child of node.children ?? []) {
      walk(child, depth + 1);
    }
  };
  for (const i of gltf.nodes.keys()) {
    if (!children.has(i)) {
      walk(i, 0);
    }
  }

  const skinned = gltf.nodes.find((n) => n.skin !== undefined && n.mesh !== undefined);
  const animal = skinned?.mesh === undefined ? undefined : gltf.meshes[skinned.mesh];
  const targets = (animal?.extras?.targetNames ?? []).map((name) => ({
    name,
    kept: keptCorrectives(
      used,
      raisesOf(glb).map((raise) => raise.target),
    ).includes(name),
  }));
  const lowest = new Vector3(0, Infinity, 0);
  for (const primitive of animal?.primitives ?? []) {
    if (!FINISHES.has(gltf.materials?.[primitive.material ?? -1]?.name ?? '')) {
      continue;
    }
    const positions = readAccessor(glb, primitive.attributes['POSITION'] ?? -1);
    for (let v = 0; v < positions.length; v += 3) {
      if ((positions[v + 1] ?? 0) < lowest.y) {
        lowest.fromArray(positions, v);
      }
    }
  }

  const hips = nodeOf('hips');
  const clips = (gltf.animations ?? []).map((animation): InspectedClip => {
    let seconds = 0;
    for (const sampler of animation.samplers) {
      const times = readAccessor(glb, sampler.input);
      seconds = Math.max(seconds, times.at(-1) ?? 0);
    }
    const posed = worldMatrices(gltf, firstKeys(glb, animation.name ?? '').nodes);
    return {
      name: animation.name ?? '',
      seconds,
      channels: animation.channels.length,
      hips: heightOf(hips, posed),
    };
  });

  return {
    scale: used.height / landmark,
    scaleFrom,
    nodes,
    joints,
    targets,
    clips,
    arms,
    bindHips: heightOf(hips, worlds),
    seated: settings ? settings.seated : bench !== undefined || seat?.prop === 'bench',
    lowest: lowest.toArray(),
    props: props.map((prop) => ({ name: prop.name, box: unitBox(prop.box) })),
    seat,
    benchTop: bench ? bench.box.max.y : null,
  };
}

/** Each length is in the units of the body, and in meters at the scale of the facts. */
function inspectionLines(facts: BodyInspection): string[] {
  const units = (value: number): string =>
    `${value.toFixed(3)} u (${(value * facts.scale).toFixed(3)} m)`;
  const list = (names: readonly string[]): string => (names.length > 0 ? names.join(' ') : 'none');
  const point = (p: Vec3): string => `[${p.map((v) => v.toFixed(3)).join(', ')}] u`;
  const arm = (value: number | null): string =>
    value === null ? 'none (the skin lacks a joint of the arm)' : units(value);
  const lines = [
    `Scale: ${facts.scale.toFixed(4)} m for each unit (${facts.scaleFrom}).`,
    'The body animal faces +z, with its left side at +x.',
    '',
    `Scene nodes (the export keeps the faces of the skinned mesh in ${[...FINISHES.keys()].join(' and ')}):`,
  ];
  for (const node of facts.nodes) {
    const faces = [...node.faces].map(([material, n]) => `${material} ${n}`).join(', ');
    const what =
      node.kind === 'joint'
        ? `root joint of the skin, ${node.joints} joints, other nodes in its tree: ${list(node.inside)}`
        : node.kind === 'node'
          ? 'node'
          : `${node.kind}, faces: ${faces}`;
    lines.push(`  ${'  '.repeat(node.depth)}${node.name}: ${what}`);
  }

  const { joints } = facts;
  lines.push(
    '',
    `Joints of the skin (${joints.all.length}): ${joints.all.join(' ')}`,
    `  Digits of the left paw: ${list(joints.digits.L)}`,
    `  Digits of the right paw: ${list(joints.digits.R)}`,
    `  Dropped by the export: ${list(joints.dropped)}`,
    `  Missing body bones (the export stops): ${list(joints.missing)}`,
    `  Unknown joints (the export stops): ${list(joints.unknown)}`,
    '',
    `Morph targets: ${facts.targets.map((t) => `${t.name} (${t.kept ? 'kept' : 'dropped'})`).join(', ') || 'none'}`,
    '',
    'Clips (the time of the last key, the channels, the hips at the first key):',
    ...facts.clips.map(
      (clip) =>
        `  ${clip.name}: ${clip.seconds.toFixed(3)} s, ${clip.channels} channels, hips ${units(clip.hips)}`,
    ),
    '',
    `Arm from the shoulder joint to the middle of the palm, along the joints: ${(['L', 'R'] as const).map((side) => `${side} ${arm(facts.arms[side])}`).join(', ')}`,
    `Hips in the bind pose: ${units(facts.bindHips)}`,
    `Lowest point of the skin: ${point(facts.lowest)}, height ${units(facts.lowest[1])}`,
    facts.seated
      ? '  Seated: the body drops by this height in the app, so that its soles are on the floor.'
      : '  Standing: no drop.',
    '',
    'Props (the box in units: min, max):',
    ...facts.props.map((prop) => `  ${prop.name}: ${point(prop.box.min)}, ${point(prop.box.max)}`),
  );
  if (facts.props.length === 0) {
    lines.push('  none');
  }
  if (facts.seat) {
    const { prop, top, front, back, halfWidth } = facts.seat;
    lines.push(
      `Seat of the rig (${prop}): top ${units(top)}, front edge z ${units(front)}, back edge z ${units(back)}, half width ${units(halfWidth)}`,
    );
  }
  if (facts.benchTop !== null) {
    lines.push(`Bench top: ${units(facts.benchTop)}`);
  }
  return lines;
}

export function bodyModule(animal: string, constant: string, body: Body): string {
  const fields = JSON.stringify(body, null, 2).replaceAll(
    /\[\s*(-?[\d.e-]+),\s*(-?[\d.e-]+),\s*(-?[\d.e-]+)\s*\]/g,
    '[$1, $2, $3]',
  );
  return [
    '// SPDX-License-Identifier: CC-BY-NC-4.0',
    '',
    `import type { Body } from '../body-format.ts';`,
    '',
    '/**',
    ` * The body of the animal \`${animal}\` (design 4.4), from \`${body.source}\`. The`,
    ` * command \`pnpm body-module ${animal}\` writes this file. Do not change it by hand.`,
    ' */',
    `export const ${constant} = ${fields} satisfies Body;`,
    '',
  ].join('\n');
}

/** The new points of its color map, which the scene loads after the first frame (design 7.2). */
export function bodyUvsModule(animal: string, constant: string, points: string): string {
  return [
    '// SPDX-License-Identifier: CC-BY-NC-4.0',
    '',
    '/**',
    ` * The texture points of the body of the animal \`${animal}\` (design 4.5, 7.2): the packed`,
    ' * new points of its color map (`PackedBodyUvs.points`). The scene loads this module after the',
    ` * first frame. The command \`pnpm body-module ${animal}\` writes this file. Do not change it by`,
    ' * hand.',
    ' */',
    `export const ${constant}_UVS = ${JSON.stringify(points)};`,
    '',
  ].join('\n');
}

export function bodyUvsPath(out: string): string {
  return out.replace(/\.ts$/, '-uvs.ts');
}

/**
 * In the form of the formatter of the repository (design 9.5). For a body with no color map, it
 * removes an old module of points.
 */
async function writeBodyModule(
  out: string,
  animal: string,
  constant: string,
  body: Body,
  uvPoints: string | null,
): Promise<void> {
  await writeFile(out, bodyModule(animal, constant, body));
  const files = [out];
  const uvsOut = bodyUvsPath(out);
  if (uvPoints === null) {
    await rm(uvsOut, { force: true });
  } else {
    await writeFile(uvsOut, bodyUvsModule(animal, constant, uvPoints));
    files.push(uvsOut);
  }
  const format = spawnSync(join(ROOT, 'node_modules', '.bin', 'oxfmt'), files, {
    stdio: 'inherit',
  });
  if (format.status !== 0) {
    throw new Error(`oxfmt failed with the status ${String(format.status)}.`);
  }
}

const HEIGHTS_MODULE = join(ROOT, 'packages', 'core', 'src', 'models', 'body-heights.ts');

/**
 * The app reads these two values for the layout of a piece before it loads the bodies (design 7.2).
 */
function bodyHeightsModule(bodies: ReadonlyMap<string, Body>): string {
  const entries = [...bodies]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(
      ([animal, body]) =>
        `  ${JSON.stringify(animal)}: { headHeight: ${JSON.stringify(body.headHeight)}, seatHeight: ${JSON.stringify(body.seatHeight)} },`,
    );
  return [
    `import type { Body } from './body-format.ts';`,
    '',
    '/**',
    ' * The head height and the seat height of each body (design 4.4), in meters, by the value',
    ' * of `SpeciesParams.body`: the values of the module of each body in `packages/core/src/models/bodies/`. The',
    ' * layout reads them before the app loads the bodies of a piece (design 7.2). The command',
    ' * `pnpm body-module` writes this file. Do not change it by hand.',
    ' */',
    'export const BODY_HEIGHTS = {',
    ...entries,
    `} as const satisfies Readonly<Record<string, Pick<Body, 'headHeight' | 'seatHeight'>>>;`,
    '',
  ].join('\n');
}

interface WrittenBody {
  readonly animal: string;
  readonly body: Body;
}

async function readBodies(written?: WrittenBody): Promise<Map<string, Body>> {
  const loads = [...ANIMALS].map(async ([animal, settings]): Promise<[string, Body] | null> => {
    if (animal === written?.animal) {
      return [animal, written.body];
    }
    const file = join(BODY_DIR, `${animal}.ts`);
    if (!existsSync(file)) {
      return null;
    }
    const module: Readonly<Record<string, Body>> = await import(pathToFileURL(file).href);
    const body = module[settings.constant];
    if (!body) {
      throw new Error(`${relative(ROOT, file)} has no export ${settings.constant}.`);
    }
    return [animal, body];
  });
  return new Map((await Promise.all(loads)).filter((entry) => entry !== null));
}

async function writeBodyHeights(written?: WrittenBody): Promise<void> {
  await writeFile(HEIGHTS_MODULE, bodyHeightsModule(await readBodies(written)));
  const format = spawnSync(join(ROOT, 'node_modules', '.bin', 'oxfmt'), [HEIGHTS_MODULE], {
    stdio: 'inherit',
  });
  if (format.status !== 0) {
    throw new Error(`oxfmt failed with the status ${String(format.status)}.`);
  }
}

export function bodyGlbPath(animal: string, settings?: AnimalEntry): string {
  if (!settings?.glb) {
    throw new Error(
      `The animal ${animal} has no GLB file in ANIMALS of tools/rig/src/body-module.ts. Give one with --inspect --glb <file>.`,
    );
  }
  return join(ROOT, settings.glb);
}

async function readBodyGlb(file: string, animal: string): Promise<Buffer> {
  if (!existsSync(file)) {
    throw new Error(
      `The GLB file ${relative(ROOT, file)} does not exist. Build it with: pnpm hand-chain ${animal}`,
    );
  }
  return readFile(file);
}

function checkBudget(animal: string, body: Body): void {
  const budget = bodyBudget(animal);
  const triangles = unpackBodyMesh(body.mesh).corners.length / 3;
  const meshGzip = gzipSize(body.mesh);

  const faults: string[] = [];
  if (triangles > budget.triangles) {
    faults.push(`${String(triangles)} triangles (budget ${String(budget.triangles)})`);
  }
  if (meshGzip > budget.meshGzip) {
    faults.push(
      `a mesh of ${String(meshGzip)} bytes after gzip (budget ${String(budget.meshGzip)})`,
    );
  }
  if (faults.length > 0) {
    throw new Error(
      `The body ${animal} is above its budget: ${faults.join(' and ')}. The module stays as it was. Make the mesh smaller, or change the budget in packages/core/src/models/test-body-budgets.ts with its reason.`,
    );
  }
  console.log(
    `Budget: ${String(triangles)} of ${String(budget.triangles)} triangles, ${String(meshGzip)} of ${String(budget.meshGzip)} bytes of the mesh after gzip.`,
  );
}

/**
 * Usage: `node tools/rig/src/body-module.ts <animal>` (design 4.4). The GLB file is `glb` of the
 * settings of the animal. The command stops with no write above the budget of the body
 * ({@link checkBudget}), and then it writes the module of the heights of all bodies
 * ({@link bodyHeightsModule}). With `--heights`, it writes only the module of the heights, from
 * the modules of the bodies. With `--inspect`, it writes no file, and it prints the facts of the
 * GLB file that a new body needs. `--inspect --glb <file>` inspects another file with the settings
 * of the animal. An animal that is not in `ANIMALS` needs `--glb`, and gets an assumed scale.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--heights') {
    await writeBodyHeights();
    console.log(`Wrote ${relative(ROOT, HEIGHTS_MODULE)} from the modules of the bodies.`);
    return;
  }
  const inspect = args.includes('--inspect');
  const glbAt = args.indexOf('--glb');
  const glb = glbAt >= 0 ? args[glbAt + 1] : undefined;
  const animal =
    args.find((arg, i) => !arg.startsWith('--') && (glbAt < 0 || i !== glbAt + 1)) ?? '';
  const settings = ANIMALS.get(animal);
  if (glbAt >= 0 && (!inspect || glb === undefined || glb.startsWith('--'))) {
    throw new Error(
      'The option --glb <file> works only with --inspect. The probes take it too: pnpm hold-reach and pnpm fold-probe.',
    );
  }
  if (inspect && animal) {
    const file = glb === undefined ? bodyGlbPath(animal, settings) : resolve(glb);
    const bytes = await readBodyGlb(file, animal);
    console.log(relative(ROOT, file));
    console.log(inspectionLines(inspectBodyGlb(bytes, settings ?? null)).join('\n'));
    return;
  }
  if (!settings) {
    throw new Error(
      `Usage: node tools/rig/src/body-module.ts <animal> [--inspect [--glb <file>]] or --heights, with an animal of: ${[...ANIMALS.keys()].join(', ')}. --inspect --glb <file> also takes another animal.`,
    );
  }

  const file = bodyGlbPath(animal, settings);
  const source = relative(ROOT, file);
  const { body, uvPoints, sheetWeights, eyeShifts, eyePushes } = glbBody(
    await readBodyGlb(file, animal),
    source,
    settings,
  );
  checkBudget(animal, body);
  await mkdir(BODY_DIR, { recursive: true });
  const out = join(BODY_DIR, `${animal}.ts`);
  await writeBodyModule(out, animal, settings.constant, body, uvPoints);
  await writeBodyHeights({ animal, body });
  console.log(`Wrote ${relative(ROOT, out)} from ${source} (sha256 ${body.sha256.slice(0, 12)}).`);
  console.log(`Wrote ${relative(ROOT, HEIGHTS_MODULE)}.`);
  console.log(`Scale ${body.scale} m for each unit, head height ${body.headHeight} m.`);
  console.log(`Corrective weights of the sheet pose: ${sheetWeights.join(', ')}.`);
  if (body.eyes && eyePushes && eyeShifts) {
    console.log(
      `Bead eyes: head height ${body.eyes.headHeight} m. Each eye moves ${eyePushes.L.toFixed(3)} H (left) and ${eyePushes.R.toFixed(3)} H (right) out of the head, and its bone lies ${eyeShifts.L.toFixed(3)} H (left) and ${eyeShifts.R.toFixed(3)} H (right) from the middle of the old eye.`,
    );
  } else if (body.eyes && eyePushes) {
    console.log(
      `Bead eyes of the eye objects of the .blend: head height ${body.eyes.headHeight} m. The front of each eye shows with a move of ${eyePushes.L.toFixed(3)} H (left) and ${eyePushes.R.toFixed(3)} H (right) out of the head.`,
    );
  } else {
    console.log(
      `Eyes of the mesh: no bead eyes. Each eye bone lies at the middle of the eyeball of its side${body.lids ? ', and its lid turns about it' : ''}.`,
    );
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
