import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { Page } from '@playwright/test';

import { DEFAULT_DEMO, SITE_DEMO_IDS, demoInfo } from '@pawchestra/core/contract/demos.ts';
import { DEFAULT_SCENE, SCENE_IDS } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import { BAR_HIDE_SEC } from '@pawchestra/web/app/bar-rules.ts';
import { bodyBoundsOf } from '@pawchestra/web/gallery/items.ts';
import type { Bounds } from '@pawchestra/core/models/bounds.ts';
import type { PlayerPlace, SceneLayout } from '@pawchestra/core/models/layout.ts';
import { SPECIES_IDS, isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import { INSTRUMENT_IDS } from '@pawchestra/core/models/instruments/catalog.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { SHOT_SEED, prepareShots } from '@pawchestra/core/shots/prepare.ts';
import type { CameraPose, Shot } from '@pawchestra/core/shots/types.ts';
import { FIELD_OF_VIEW } from '@pawchestra/core/shots/view.ts';
import type { Recast } from '@pawchestra/core/pose/test-scene.ts';
import { demoLayout } from '@pawchestra/measure/demo-layout.ts';
import type { DemoLayout } from '@pawchestra/measure/demo-layout.ts';
import { patchedDemo } from '@pawchestra/core/test-demos.ts';
import { midiPath } from '../probe-demos.ts';
import { sha256 } from '@pawchestra/site/ref-tree.ts';
import { castRoleOf } from './roles.ts';
import type { CellSize } from './images.ts';
import { elevationOf, modeLine, namedItem, onceEach } from './options.ts';

/**
 * A drag across the stage and wheel steps of the orbit controls after "Reset view" (design 2.5), as
 * a person moves it with the pointer and the wheel. A drag of the height of the canvas turns the
 * camera 360° (the rotate speed 1 of the orbit controls).
 */
export interface PlayCamera {
  readonly name: string;
  readonly dx: number;
  readonly dy: number;
  readonly wheel: number;
  readonly aim?: AimView;
  readonly pose?: CameraPose;
}

interface AimView {
  readonly azimuth: number;
  readonly elevation: number;
  readonly zoom: number;
}

/**
 * At 10°, as in the mode `species`, the players in front of the elephant timpanist hid most of its
 * body.
 */
export const AIM_ELEVATION = 20;

/**
 * It looks at the middle of the box of the body from the azimuth and the elevation of the view. At
 * the zoom 1, the sphere around the box fills the height of the field of view of the stage
 * (`FIELD_OF_VIEW` of `packages/core/src/shots/view.ts`). The player faces -z in the axes of its
 * model, and turns by its facing around y on the stage.
 */
export function aimPose(
  place: Pick<PlayerPlace, 'position' | 'facing'>,
  box: Bounds,
  view: AimView,
): CameraPose {
  const middle = (k: 0 | 1 | 2): number => (box.min[k] + box.max[k]) / 2;
  const cos = Math.cos(place.facing);
  const sin = Math.sin(place.facing);
  const target: Vec3 = [
    place.position[0] + middle(0) * cos + middle(2) * sin,
    place.position[1] + middle(1),
    place.position[2] - middle(0) * sin + middle(2) * cos,
  ];

  const size = [0, 1, 2].map((k) => (box.max[k] ?? 0) - (box.min[k] ?? 0));
  const radius = Math.hypot(...size) / 2;
  const distance = radius / Math.sin((FIELD_OF_VIEW * Math.PI) / 360) / view.zoom;
  const azimuth = (view.azimuth * Math.PI) / 180 - place.facing;
  const elevation = (view.elevation * Math.PI) / 180;
  const flat = distance * Math.cos(elevation);
  const position: Vec3 = [
    target[0] + flat * Math.sin(azimuth),
    target[1] + distance * Math.sin(elevation),
    target[2] - flat * Math.cos(azimuth),
  ];
  return { position, target, fov: FIELD_OF_VIEW, beam: 1, close: false, light: 0, spot: 0 };
}

export const PLAY_CAMERAS: readonly PlayCamera[] = [
  { name: 'default', dx: 0, dy: 0, wheel: 0 },
  { name: 'violins', dx: 45, dy: -60, wheel: 12 },
  { name: 'orchestra', dx: 0, dy: -15, wheel: 5 },
];

const PLAY_TIME_SEC = 6;

export const PLAY_FRAME = { width: 1440, height: 900 } as const;

const PLAY_SIZE_RANGE = [320, 4096] as const;

/**
 * To render the window of a given screenshot. The landscape rule and the portrait rule of the
 * camera follow the aspect (design 4.5), and a short side below 600 px gives the low tier (design
 * 2.6).
 */
function playSize(text: string): CellSize {
  const match = /^(\d+)x(\d+)$/.exec(text);
  const [low, high] = PLAY_SIZE_RANGE;
  const sides = match ? [Number(match[1]), Number(match[2])] : [];
  const [width = 0, height = 0] = sides;
  if (!match || sides.some((side) => side < low || side > high)) {
    throw new Error(
      `The size "${text}" is not a frame size, such as 2022x1076. Each side is from ${low} to ${high} px.`,
    );
  }
  return { width, height };
}

/**
 * A grid of two cameras with `--base` then gives a WebP file of about 260 kB, below {@link
 * MAX_WEBP_BYTES}.
 */
export function playCell(columns: number, frame: CellSize = PLAY_FRAME): CellSize {
  const scale = Math.min(2 / 3, 4 / 3 / Math.max(1, columns));
  return {
    width: Math.round(frame.width * scale),
    height: Math.round(frame.height * scale),
  };
}

export const DRAG_START = { x: 720, y: 400 } as const;

export const SEEK_LEAD_SEC = BAR_HIDE_SEC + 1;

const CINEMATIC_CAMERA: PlayCamera = { name: 'cinematic', dx: 0, dy: 0, wheel: 0 };

type ShotSubject =
  | {
      readonly kind: 'seat';
      readonly seat: number;
    }
  | {
      readonly kind: 'species';
      readonly species: SpeciesId;
      readonly instrument: InstrumentId | null;
    };

export function subjectName(subject: ShotSubject): string {
  if (subject.kind === 'seat') {
    return `seat${subject.seat}`;
  }
  return subject.instrument === null ? subject.species : `${subject.species}-${subject.instrument}`;
}

function isSubjectPlayer(subject: ShotSubject, cast: PlayerPlace['cast']): boolean {
  if (subject.kind === 'seat') {
    return cast.seatIndex === subject.seat;
  }
  return (
    cast.species === subject.species &&
    (subject.instrument === null || cast.instrument === subject.instrument)
  );
}

type PlayTime =
  | {
      readonly kind: 'song';
      readonly sec: number;
    }
  | {
      readonly kind: 'shot';
      readonly subject: ShotSubject;
    };

export interface PlayArgs {
  readonly demo: DemoId;
  /**
   * The page opens the file with its file input, as a user does, so the file stays outside the
   * repository.
   */
  readonly midi: string | null;
  readonly time: PlayTime;
  readonly otherTimes: readonly number[];
  readonly cameras: readonly PlayCamera[];
  readonly frame: CellSize;
  readonly cinematic: boolean;
  readonly out: string;
  readonly url: string | null;
  readonly base: string | null;
  readonly at: ShotSubject | null;
  readonly holds: readonly string[];
  readonly holdsIndex: number | null;
  readonly strip: readonly number[] | null;
  readonly pause: boolean;
  readonly recast: PlayRecast | null;
  /**
   * A pinned tier keeps the automatic tier from a drop during the capture, so that two trees render
   * on one tier (design 2.6).
   */
  readonly quality: PlayQuality | null;
  readonly scene: SceneId;
}

const PLAY_QUALITIES = ['High', 'Medium', 'Low'] as const;

type PlayQuality = (typeof PLAY_QUALITIES)[number];

function playQuality(text: string | null): PlayQuality | null {
  if (text === null) {
    return null;
  }
  const found = PLAY_QUALITIES.find((label) => label.toLowerCase() === text);
  if (!found) {
    throw new Error(`The quality "${text}" is not known. The values are high, medium, and low.`);
  }
  return found;
}

export async function pinQuality(page: Page, quality: PlayQuality): Promise<void> {
  const tab = page.getByRole('tab', { name: 'Settings' });
  if (!(await tab.isVisible())) {
    await page.locator('.bar button[aria-expanded]').click();
  }
  await tab.click();
  await page
    .getByRole('group', { name: 'Quality' })
    .getByRole('button', { name: quality, exact: true })
    .click();
}

interface PlayRecast {
  readonly name: string;
  readonly recast: Recast;
}

interface CameraJson {
  readonly position?: readonly number[];
  readonly target?: readonly number[];
  readonly fov?: number;
}

/**
 * The format is `{"position":[x,y,z],"target":[x,y,z],"fov":<deg>}` in the axes of the stage, in
 * meters, with no `fov` for the field of view of the stage (`FIELD_OF_VIEW`). A site of `--url` has
 * no such build, so it shows the default view: there, use a drag camera, such as `250,0,0`. The
 * name of the camera is `pose-` and the first 6 hex digits of the SHA-256 of the text.
 */
function jsonCamera(text: string): PlayCamera {
  let parsed: CameraJson | null = null;
  try {
    // SAFETY: the text comes from the command line, and the checks below read each field.
    parsed = JSON.parse(text) as CameraJson | null;
  } catch {
    parsed = null;
  }
  const point = (found: readonly number[] | undefined): Vec3 | null => {
    if (!Array.isArray(found) || found.length !== 3 || !found.every(Number.isFinite)) {
      return null;
    }
    const [x = 0, y = 0, z = 0] = found;
    return [x, y, z];
  };
  const position = point(parsed?.position);
  const target = point(parsed?.target);
  const fov = parsed?.fov ?? FIELD_OF_VIEW;
  if (!position || !target || !Number.isFinite(fov) || !(fov > 1 && fov < 170)) {
    throw new Error(
      `The camera "${text}" is not a camera in JSON, such as {"position":[0,3,9],"target":[0,1,0],"fov":40}: a position and a target of 3 numbers each in meters, and a field of view from 1° to 170°.`,
    );
  }
  const name = `pose-${sha256(text).slice(0, 6)}`;
  const pose = { position, target, fov, beam: 1, close: false, light: 0, spot: 0 };
  return { name, dx: 0, dy: 0, wheel: 0, pose };
}

export async function resetView(page: Page): Promise<void> {
  const reset = page.locator('.reset-view:not([hidden])');
  if (await reset.isVisible()) {
    await reset.click();
  }
}

function playCamera(text: string): PlayCamera {
  if (text.trimStart().startsWith('{')) {
    return jsonCamera(text);
  }
  const drag = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+)$/.exec(text);
  if (drag) {
    const [dx, dy, wheel] = [Number(drag[1]), Number(drag[2]), Number(drag[3])];
    return { name: `drag${dx}_${dy}_${wheel}`, dx, dy, wheel };
  }
  const named = PLAY_CAMERAS.find((camera) => camera.name === text);
  if (named) {
    return named;
  }
  const names = PLAY_CAMERAS.map((camera) => camera.name).join(', ');
  throw new Error(
    `The camera "${text}" is not known. The correct names are: ${names}. A camera can also be <dx>,<dy>,<wheel>, such as 45,-60,12, or JSON, such as {"position":[0,3,9],"target":[0,1,0]}.`,
  );
}

const CAMERA_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * A camera is a text, such as `violins` or `45,-60,12`, or an object of a camera in JSON ({@link
 * jsonCamera}). Each camera takes its label as its name, so the file of each frame and the label of
 * each cell name it, such as `play-knee-R-az60.png`.
 */
function cameraFile(path: string): PlayCamera[] {
  let parsed: Readonly<Record<string, string | CameraJson>> | null = null;
  try {
    // SAFETY: the file comes from the command line, and the checks below read each entry.
    parsed = JSON.parse(readFileSync(path, 'utf8')) as Readonly<
      Record<string, string | CameraJson>
    > | null;
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    throw new Error(`The camera file ${path} cannot be read as JSON: ${cause}`, { cause: error });
  }
  const entries = parsed instanceof Object && !Array.isArray(parsed) ? Object.entries(parsed) : [];
  if (entries.length === 0) {
    throw new Error(
      `The camera file ${path} holds no JSON object of labels and cameras, such as {"knee-R-az60":{"position":[-2.7,0.1,1.6],"target":[-3.7,0.3,1.5],"fov":30},"wide":"orchestra"}.`,
    );
  }

  const cameras: PlayCamera[] = [];
  for (const [label, value] of entries) {
    if (!CAMERA_LABEL.test(label)) {
      throw new Error(
        `The label "${label}" of the camera file ${path} is not a part of a file name. A label has letters, digits, ".", "_", and "-", and starts with a letter or a digit.`,
      );
    }
    const text = value instanceof Object ? JSON.stringify(value) : String(value);
    let camera: PlayCamera;
    try {
      camera = playCamera(text);
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      throw new Error(`The camera "${label}" of the camera file ${path} is wrong. ${cause}`, {
        cause: error,
      });
    }
    cameras.push({ ...camera, name: label });
  }
  return cameras;
}

export function pieceText(demo: DemoId, midi: string | null): string {
  return midi === null ? `demo ${demo}` : `file ${basename(midi)}`;
}

export function pieceName(args: Pick<PlayArgs, 'demo' | 'midi'>): string {
  return args.midi === null ? args.demo : basename(args.midi);
}

function pieceLength(demo: DemoId, midi: string | null): number {
  if (midi === null) {
    return demoInfo(demo).lengthSec;
  }
  const result = buildScore(new Uint8Array(readFileSync(midi)), 'auto');
  if (!result.ok) {
    throw new Error(`The file ${midi} of --midi is not valid: ${result.error}.`);
  }
  return result.score.durationSec;
}

function frameTime(time: number, demo: DemoId, midi: string | null = null): number {
  if (time < SEEK_LEAD_SEC) {
    throw new Error(
      `The time ${time} s is below ${SEEK_LEAD_SEC} s, the smallest time of the mode play. The tool seeks to ${SEEK_LEAD_SEC} s before the time, so that the bar hides before the frame.`,
    );
  }
  const lengthSec = pieceLength(demo, midi);
  if (time >= lengthSec) {
    throw new Error(
      `The time ${time} s is not before the end of the ${pieceText(demo, midi)} (${lengthSec} s).`,
    );
  }
  return time;
}

export function shotSubject(text: string): ShotSubject {
  if (/^\d+$/.test(text)) {
    return { kind: 'seat', seat: Number(text) };
  }
  const [species = '', instrument] = text.split(':');
  if (isSpeciesId(species) && instrument === undefined) {
    return { kind: 'species', species, instrument: null };
  }
  const known = INSTRUMENT_IDS.find((id) => id === instrument);
  if (isSpeciesId(species) && known !== undefined) {
    return { kind: 'species', species, instrument: known };
  }
  throw new Error(
    `The subject "${text}" of --shot is not a seat or a species. A seat is a whole number, such as 4. A species can take an instrument after a colon, such as badger:cymbals. The species are: ${SPECIES_IDS.join(', ')}.`,
  );
}

export function playTimeDir(out: string, sec: number): string {
  return join(out, `time-${sec.toFixed(2)}`);
}

export function playSetDir(out: string, index: number): string {
  return join(out, `set-${index + 1}`);
}

export function playParts(args: PlayArgs): PlayArgs[] {
  const variants: PlayArgs[] = [];
  if (args.holds.length > 1) {
    for (const index of args.holds.keys()) {
      variants.push({ ...args, holdsIndex: index, out: playSetDir(args.out, index) });
    }
  } else {
    variants.push(args);
  }
  const parts: PlayArgs[] = [];
  for (const variant of variants) {
    if (variant.otherTimes.length === 0 || variant.time.kind !== 'song') {
      parts.push(variant);
      continue;
    }
    for (const sec of [variant.time.sec, ...variant.otherTimes]) {
      parts.push({
        ...variant,
        time: { kind: 'song', sec },
        otherTimes: [],
        out: playTimeDir(variant.out, sec),
      });
    }
  }
  return parts;
}

/**
 * Reads the command line of the mode `play`:
 * `play <dir> [--demo <id> | --midi <path>] [--time <s>... | --strip <from>:<step>:<count>] [--camera <name>|<dx>,<dy>,<wheel>|<JSON>]... [--camera-file <json>] [--cinematic] [--shot <seat|species>] [--at <seat|species> [--azimuth <deg>]... [--zoom <z>] [--elevation <deg>]] [--url <url>] [--base <ref>] [--set <changes>]... [--size <w>x<h>] [--pause] [--quality <tier>] [--scene <id>]`. `--scene` opens the page with a venue, such as `christmas-town`.
 * `--pause` pauses the play at the time of the frame, so that the frame shows the rest pose
 * ({@link pauseFrame}). `--quality` pins the setting "Quality" at `high`, `medium`, or `low`
 * ({@link pinQuality}), because the automatic tier can drop during a slow capture. With no
 * `--camera`, the camera is `default`. `--camera-file` gives labelled cameras in place of
 * `--camera` ({@link cameraFile}). `--midi` renders a MIDI file of the user in place of a demo
 * ({@link openMidi}). `--strip` renders frames at exact song times from one page each
 * ({@link stripTimes}, {@link stripViews}). A frame of `--time` or `--shot` also shows the exact
 * song time, except with `--pause` or `--url` ({@link freezesTime}). `--cinematic` renders the
 * camera of the shot plan of the app ({@link CINEMATIC_CAMERA}). `--shot` also gives the time: a
 * frame of the first solo or section shot of its subject, out of each detail insert
 * ({@link chooseShot}). `--at` aims the stage camera at one player ({@link aimCamerasOf},
 * {@link aimPose}). `--set` renders a variant of the holds of the working tree from a build of its
 * own ({@link startVariantSite}). More than one `--set` renders each variant into its own folder
 * ({@link playSetDir}) from that one build. More than one `--time` renders each time into its own
 * folder ({@link playTimeDir}) from one build of each tree ({@link playParts}). `--recast
 * <role>@<species>` puts the species into the seats of the role in the app of each tree
 * ({@link recastPlugin}), so that `pnpm arm-check --views` shows a recast role. The working tree
 * takes the scale of the size rule of the instrument (`recastChanges()` of
 * `tools/rig/src/recast-scale.ts`), and the build of `--base` keeps the scale of its commit.
 */
export function playArgs(args: readonly string[]): PlayArgs | null {
  if (args[0] !== 'play') {
    return null;
  }
  const line = modeLine(
    args.slice(1),
    [
      '--demo',
      '--midi',
      '--time',
      '--camera',
      '--camera-file',
      '--shot',
      '--at',
      '--azimuth',
      '--zoom',
      '--elevation',
      '--url',
      '--base',
      '--set',
      '--size',
      '--strip',
      '--recast',
      '--quality',
      '--scene',
    ],
    ['--camera', '--azimuth', '--time', '--set'],
    ['--cinematic', '--pause'],
  );
  const [out, ...extra] = line.words;
  if (!out || extra.length > 0) {
    throw new Error('The mode play takes one output directory, such as: play scratch/play');
  }

  const scenes = SCENE_IDS.map((name) => ({ name }));
  const scene = namedItem(line.options.get('--scene')?.[0] ?? DEFAULT_SCENE, scenes, 'scene').name;
  const demos = SITE_DEMO_IDS.map((name) => ({ name }));
  const demo = namedItem(line.options.get('--demo')?.[0] ?? DEFAULT_DEMO ?? '', demos, 'demo').name;
  const midiText = line.options.get('--midi')?.[0] ?? null;
  if (midiText !== null && line.options.has('--demo')) {
    throw new Error('The option --midi gives the piece, so it takes no --demo.');
  }
  const midi = midiText === null ? null : midiPath(midiText);
  const shotText = line.options.get('--shot')?.[0] ?? null;
  const cinematic = line.flags.has('--cinematic') || shotText !== null;
  const cameraTexts = line.options.get('--camera');
  const cameraPath = line.options.get('--camera-file')?.[0] ?? null;
  if (cinematic && (cameraTexts || cameraPath !== null)) {
    throw new Error(
      'The options --cinematic and --shot take no --camera or --camera-file, because a drag or a wheel turns the camera to Free (design 2.5).',
    );
  }
  if (cameraTexts && cameraPath !== null) {
    throw new Error('The option --camera-file gives the cameras, so it takes no --camera.');
  }
  const timeTexts = line.options.get('--time') ?? [];
  if (shotText !== null && timeTexts.length > 0) {
    throw new Error('The option --shot gives the time of the frame, so it takes no --time.');
  }
  const url = line.options.get('--url')?.[0] ?? null;
  const base = line.options.get('--base')?.[0] ?? null;
  const sizeText = line.options.get('--size')?.[0] ?? null;
  const frame = sizeText === null ? PLAY_FRAME : playSize(sizeText);
  const atText = line.options.get('--at')?.[0] ?? null;
  const aimCameras = atText === null ? null : aimCamerasOf(atText, line.options);
  if (atText === null && ['--azimuth', '--zoom', '--elevation'].some((o) => line.options.has(o))) {
    throw new Error('The options --azimuth, --zoom, and --elevation need --at.');
  }
  if (aimCameras && (cinematic || cameraTexts || cameraPath !== null)) {
    throw new Error(
      'The option --at gives the camera, so it takes no --camera, --camera-file, --cinematic, or --shot.',
    );
  }
  if (aimCameras && url !== null) {
    throw new Error('The option --at builds a site of its own, so --url does not go.');
  }
  const holds = onceEach(line.options.get('--set') ?? [], 'set');
  const stripText = line.options.get('--strip')?.[0] ?? null;
  if (stripText !== null && (shotText !== null || timeTexts.length > 0)) {
    throw new Error(
      'The option --strip gives the times of the frames, so it takes no --time or --shot.',
    );
  }
  if (stripText !== null && url !== null) {
    throw new Error('The option --strip builds a site of its own, so --url does not go.');
  }
  const strip = stripText === null ? null : stripTimes(stripText, pieceLength(demo, midi));
  const pause = line.flags.has('--pause');
  const quality = playQuality(line.options.get('--quality')?.[0] ?? null);
  if (pause && (stripText !== null || shotText !== null)) {
    throw new Error(
      'The option --pause renders the rest pose after a seek, so it takes no --strip or --shot.',
    );
  }
  if (holds.length > 0 && (url !== null || base !== null)) {
    throw new Error(
      'The option --set builds a site of its own and moves the player of --at, so --url and --base do not go.',
    );
  }
  const recast = playRecast(line.options.get('--recast')?.[0] ?? null);
  if (recast && (url !== null || holds.length > 0)) {
    throw new Error('The option --recast builds a site of its own, so --url and --set do not go.');
  }

  if (shotText !== null) {
    const subject = shotSubject(shotText);
    const camera = { ...CINEMATIC_CAMERA, name: `shot-${subjectName(subject)}` };
    const time: PlayTime = { kind: 'shot', subject };
    return {
      demo,
      midi,
      time,
      otherTimes: [],
      cameras: [camera],
      frame,
      cinematic,
      out,
      url,
      base,
      at: null,
      holds,
      holdsIndex: null,
      strip: null,
      pause,
      recast,
      quality,
      scene,
    };
  }
  const [first = PLAY_TIME_SEC, ...others] = (
    strip ? [String(strip[0] ?? 0)] : timeTexts.length > 0 ? timeTexts : [String(PLAY_TIME_SEC)]
  ).map((text) => {
    const sec = Number(text);
    if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isFinite(sec)) {
      throw new Error(`The time "${text}" is not a song time in seconds, such as 6 or 30.5.`);
    }
    return strip ? sec : frameTime(sec, demo, midi);
  });
  onceEach(
    [first, ...others].map((sec) => playTimeDir(out, sec)),
    'time folder',
  );
  const time: PlayTime = { kind: 'song', sec: first };
  const fileCameras = cameraPath === null ? null : cameraFile(cameraPath);
  const cameras =
    aimCameras?.cameras ??
    fileCameras ??
    (cinematic ? [CINEMATIC_CAMERA] : (cameraTexts ?? ['default']).map(playCamera));
  return {
    demo,
    midi,
    time,
    otherTimes: others,
    cameras,
    frame,
    cinematic,
    out,
    url,
    base,
    at: aimCameras?.subject ?? null,
    holds,
    holdsIndex: null,
    strip,
    pause,
    recast,
    quality,
    scene,
  };
}

function playRecast(text: string | null): PlayRecast | null {
  if (text === null) {
    return null;
  }
  const recast = castRoleOf(text)?.recast;
  if (!recast) {
    throw new Error(
      `The option --recast takes a recast role <role>@<species>, such as violinist@wolf, and not "${text}".`,
    );
  }
  return { name: text, recast };
}

function recastLayout(layout: SceneLayout, recast: Recast | null): SceneLayout {
  if (!recast) {
    return layout;
  }
  const players = layout.players.map((place) =>
    place.cast.instrument === recast.instrument && recast.from.includes(place.cast.species)
      ? { ...place, cast: { ...place.cast, species: recast.species } }
      : place,
  );
  return { ...layout, players };
}

const STRIP_LIMIT = 120;

function stripTimes(text: string, lengthSec: number): number[] {
  const found = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?):(\d+)$/.exec(text);
  const [from, step, count] = [Number(found?.[1]), Number(found?.[2]), Number(found?.[3])];
  if (!found || !(step > 0) || count < 1 || count > STRIP_LIMIT) {
    throw new Error(
      `The strip "${text}" is not <from>:<step>:<count>, such as 30:0.05:40, with a step above 0 and a count from 1 to ${STRIP_LIMIT}.`,
    );
  }
  const times = Array.from({ length: count }, (_, i) => Number((from + i * step).toFixed(6)));
  const last = times.at(-1) ?? from;
  if (last >= lengthSec) {
    throw new Error(`The last time ${last} s of the strip is not before the end (${lengthSec} s).`);
  }
  return times;
}

interface AimCameras {
  readonly subject: ShotSubject;
  readonly cameras: readonly PlayCamera[];
}

function aimCamerasOf(text: string, options: ReadonlyMap<string, readonly string[]>): AimCameras {
  const subject = shotSubject(text);
  const zoomText = options.get('--zoom')?.[0] ?? '1';
  const zoom = Number(zoomText);
  if (!Number.isFinite(zoom) || zoom <= 0) {
    throw new Error(
      `The option --zoom of --at takes a number above 0, such as 2, and not "${zoomText}".`,
    );
  }
  const elevation = elevationOf(options.get('--elevation')?.[0]) ?? AIM_ELEVATION;
  const azimuths = onceEach(options.get('--azimuth') ?? ['0'], 'azimuth').map((value) => {
    const azimuth = Number(value);
    if (value.trim() === '' || !Number.isFinite(azimuth)) {
      throw new Error(
        `The option --azimuth takes a number of degrees, such as 90, and not "${value}".`,
      );
    }
    return azimuth;
  });
  const name = subjectName(subject);
  const cameras = azimuths.map((azimuth) => ({
    name: `at-${name}-az${azimuth}`,
    dx: 0,
    dy: 0,
    wheel: 0,
    aim: { azimuth, elevation, zoom },
  }));
  return { subject, cameras };
}

const SHOT_FRAME_SHARE = 0.5;

const SHOT_FRAME_MARGIN_SEC = 0.5;

interface ChosenShot {
  readonly shot: Shot;
  readonly species: readonly SpeciesId[];
  readonly frameSec: number;
}

function shotsOf(
  shots: readonly Shot[],
  players: readonly PlayerPlace[],
  subject: ShotSubject,
): Shot[] {
  const seats = new Set(
    subject.kind === 'seat'
      ? [subject.seat]
      : players
          .filter((player) => isSubjectPlayer(subject, player.cast))
          .map((player) => player.cast.seatIndex),
  );
  return shots.filter(
    (shot) =>
      (shot.kind === 'solo' || shot.kind === 'section') && shot.seats.some((s) => seats.has(s)),
  );
}

function shotFrameSec(
  shot: Shot,
  inserts: readonly Shot[],
  start: number,
  end: number,
): number | null {
  const margin = SHOT_FRAME_MARGIN_SEC;
  let free: (readonly [number, number])[] = [
    [Math.max(start, shot.startSec + shot.blendSec) + margin, end - margin],
  ];
  for (const insert of inserts) {
    const from = insert.startSec - margin;
    const to = insert.endSec + margin;
    free = free.flatMap(([a, b]): (readonly [number, number])[] =>
      to <= a || from >= b
        ? [[a, b]]
        : [
            [a, Math.min(b, from)],
            [Math.max(a, to), b],
          ],
    );
  }
  const goal = start + (end - start) * SHOT_FRAME_SHARE;
  let best: number | null = null;
  for (const [a, b] of free) {
    const first = Math.ceil(a * 10) / 10;
    const last = Math.floor(b * 10) / 10;
    if (first > last) {
      continue;
    }
    const sec = Math.min(last, Math.max(first, Math.round(goal * 10) / 10));
    if (best === null || Math.abs(sec - goal) < Math.abs(best - goal)) {
      best = sec;
    }
  }
  return best;
}

function shotSubjectsText(shots: readonly Shot[], players: readonly PlayerPlace[]): string {
  const seats = new Set(
    shots
      .filter((shot) => shot.kind === 'solo' || shot.kind === 'section')
      .flatMap((shot) => shot.seats),
  );
  return [...seats]
    .toSorted((a, b) => a - b)
    .map((seat) => `${speciesOfSeat(players, seat)} (seat ${seat})`)
    .join(', ');
}

function speciesOfSeat(players: readonly PlayerPlace[], seat: number): SpeciesId {
  const player = players.find((place) => place.cast.seatIndex === seat);
  if (!player) {
    throw new Error(`The layout has no player of the seat ${seat}.`);
  }
  return player.cast.species;
}

async function playLayout(
  demo: DemoId,
  midi: string | null,
  recast: Recast | null = null,
): Promise<DemoLayout> {
  const bytes =
    midi === null ? (await patchedDemo(`${demo}.mid`)).bytes : new Uint8Array(await readFile(midi));
  const { score, layout, models } = demoLayout(bytes, `The ${pieceText(demo, midi)} is not valid`);
  return { score, layout: recastLayout(layout, recast), models };
}

export async function chooseShot(
  demo: DemoId,
  subject: ShotSubject,
  midi: string | null = null,
  recast: Recast | null = null,
): Promise<ChosenShot> {
  const { score, layout, models } = await playLayout(demo, midi, recast);
  const { shots, inserts } = prepareShots(score, layout, SHOT_SEED, models);

  const candidates = shotsOf(shots, layout.players, subject);
  const name = subject.kind === 'seat' ? `the seat ${subject.seat}` : subjectName(subject);
  if (candidates.length === 0) {
    throw new Error(
      `The ${pieceText(demo, midi)} has no solo or section shot of ${name}. Its solo and section shots show: ${shotSubjectsText(shots, layout.players)}.`,
    );
  }
  for (const shot of candidates) {
    const start = Math.max(0, shot.startSec);
    const end = Math.min(pieceLength(demo, midi), shot.endSec);
    const frameSec = shotFrameSec(shot, inserts, start, end);
    if (frameSec !== null) {
      const species = shot.seats.map((seat) => speciesOfSeat(layout.players, seat));
      return { shot, species, frameSec: frameTime(frameSec, demo, midi) };
    }
  }
  throw new Error(
    `The ${pieceText(demo, midi)} has no time in a solo or section shot of ${name} that is ${SHOT_FRAME_MARGIN_SEC} s or more from each cut and each detail insert.`,
  );
}

export function chosenShotText(demo: string, chosen: ChosenShot): string {
  const { shot } = chosen;
  const seats = shot.seats.map((seat, i) => `${seat} (${chosen.species[i] ?? '?'})`).join(', ');
  const noun = shot.seats.length === 1 ? 'the seat' : 'the seats';
  const end = Number.isFinite(shot.endSec) ? `${shot.endSec.toFixed(2)} s` : 'the end';
  return `The shot of ${demo}: ${shot.kind} of ${noun} ${seats}, ${Math.max(0, shot.startSec).toFixed(2)} s to ${end}. The frame is at ${chosen.frameSec} s.`;
}

export async function shotAtText(args: PlayArgs, time: number): Promise<string> {
  const { score, layout, models } = await playLayout(args.demo, args.midi, args.recast?.recast);
  const { shots, inserts } = prepareShots(score, layout, SHOT_SEED, models);
  const shot = shots.findLast((s) => s.startSec <= time) ?? shots[0];
  if (!shot) {
    return `The ${pieceText(args.demo, args.midi)} has no shot.`;
  }
  const subjectText = (seatsOf: readonly number[]): string => {
    const seats = seatsOf.map((seat) => `${seat} (${speciesOfSeat(layout.players, seat)})`);
    return seats.length === 0
      ? ''
      : ` of the seat${seats.length > 1 ? 's' : ''} ${seats.join(', ')}`;
  };
  const end = Number.isFinite(shot.endSec) ? `${shot.endSec.toFixed(2)} s` : 'the end';
  const blend =
    time < shot.startSec + shot.blendSec
      ? `, in the blend of ${shot.blendSec.toFixed(2)} s from the previous shot`
      : '';
  const insert = inserts.find((s) => s.startSec <= time && time < s.endSec);
  const insertText = insert
    ? ` The frame shows the ${insert.detail ?? 'detail'} insert${subjectText(insert.seats)}, ${insert.startSec.toFixed(2)} s to ${insert.endSec.toFixed(2)} s.`
    : '';
  return `The shot of ${pieceName(args)} at ${time.toFixed(2)} s: ${shot.kind}${subjectText(shot.seats)}, ${Math.max(0, shot.startSec).toFixed(2)} s to ${end}${blend}.${insertText}`;
}

export interface AimTarget {
  readonly place: PlayerPlace;
  readonly box: Bounds;
}

export async function aimTarget(
  demo: DemoId,
  subject: ShotSubject,
  midi: string | null = null,
  recast: Recast | null = null,
): Promise<AimTarget> {
  const { layout, models } = await playLayout(demo, midi, recast);
  const place = layout.players.find((player) => isSubjectPlayer(subject, player.cast));
  if (!place) {
    const name = subject.kind === 'seat' ? `the seat ${subject.seat}` : subjectName(subject);
    const seats = [
      ...new Set(layout.players.map((p) => `${p.cast.species} (seat ${p.cast.seatIndex})`)),
    ];
    throw new Error(
      `The ${pieceText(demo, midi)} has no player of ${name}. Its players are: ${seats.join(', ')}.`,
    );
  }
  const { cast } = place;
  const model = models.get(cast.species, cast.instrument, cast.kettles, cast.support);
  return { place, box: bodyBoundsOf(model.mesh) };
}

export function aimTargetText(demo: string, target: AimTarget): string {
  const { cast } = target.place;
  return `The camera of --at aims at the ${cast.species} of the seat ${cast.seatIndex} (${cast.instrument}) of ${demo}.`;
}
