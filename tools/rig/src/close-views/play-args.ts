/**
 * The command line of the mode `play` of the close views: the cameras, the times, the shot
 * choice of `--shot`, and the player of `--at`.
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { Page } from '@playwright/test';

import { DEFAULT_DEMO, DEMOS, DEMO_IDS } from '@pawchestra/core/contract/demos.ts';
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
 * A camera of the mode `play`: a drag across the stage and wheel steps of the orbit controls
 * after "Reset view" (design 2.5), as a person moves it with the pointer and the wheel. A drag of
 * the height of the canvas turns the camera 360° (the rotate speed 1 of the orbit controls).
 */
export interface PlayCamera {
  /**
   * The name of the camera in the file names and the labels: a label of `--camera-file`, or a name
   * from the camera.
   */
  readonly name: string;
  /** The drag to the right, in CSS pixels. A drag to the right moves the camera to the left. */
  readonly dx: number;
  /** The drag down, in CSS pixels. A drag up moves the camera lower. */
  readonly dy: number;
  /** The wheel steps of -100 pixels, each a zoom in. A negative count zooms out. */
  readonly wheel: number;
  /** The view of the camera at one player of `--at` ({@link aimPose}), or none. */
  readonly aim?: AimView;
  /** The fixed camera of a camera in JSON ({@link jsonCamera}), or none. */
  readonly pose?: CameraPose;
}

/** The view of a camera of `--at` at one player of the demo. */
interface AimView {
  /**
   * The turn of the camera to the right side of the player, in degrees. 0 is the front of the
   * player, as in a close view of the gallery.
   */
  readonly azimuth: number;
  /** The angle of the camera above the floor, in degrees. */
  readonly elevation: number;
  /** The zoom, above 0: 1 shows the whole body, and 0.5 also the players around it. */
  readonly zoom: number;
}

/**
 * The elevation of `--at` with no `--elevation`, in degrees. At 10°, as in the mode `species`, the
 * players in front of the elephant timpanist hid most of its body.
 */
export const AIM_ELEVATION = 20;

/**
 * Gives the camera of `--at` at one player: it looks at the middle of the box of the body from
 * the azimuth and the elevation of the view. At the zoom 1, the sphere around the box fills the
 * height of the field of view of the stage (`FIELD_OF_VIEW` of `packages/core/src/shots/view.ts`). The player
 * faces -z in the axes of its model, and turns by its facing around y on the stage.
 *
 * @param place The position and the facing of the player on the stage.
 * @param box The box of the body, in the axes of the model (`bodyBoundsOf()`).
 * @param view The view.
 * @returns The camera, as `follow()` of `StageCamera` takes it. The scene sets the beam and the
 *   light of a free camera itself, so these values do nothing.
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

/**
 * The named cameras of the mode `play`:
 *
 * - `default`: the default view of "Reset view", as the play frame of `pnpm snapshot`.
 * - `violins`: low from the front left, close to the first and the second violins, with the back
 *   of the conductor on the right. The drag up of 60 px puts the camera at the lowest elevation
 *   of the orbit limits (10°).
 * - `orchestra`: the default view, a little lower and closer, so that the stage fills the frame
 *   as in `orchestra-latest.png`. `pnpm look-lab` measures its regions against that image.
 */
export const PLAY_CAMERAS: readonly PlayCamera[] = [
  { name: 'default', dx: 0, dy: 0, wheel: 0 },
  { name: 'violins', dx: 45, dy: -60, wheel: 12 },
  { name: 'orchestra', dx: 0, dy: -15, wheel: 5 },
];

/** The song time of the play frame with no `--time`, in seconds, as `pnpm screenshots --play`. */
const PLAY_TIME_SEC = 6;

/**
 * The size of a play frame with no `--size`, in CSS pixels: the size of the reference images of
 * the scene.
 */
export const PLAY_FRAME = { width: 1440, height: 900 } as const;

/** The smallest and the largest side of a play frame of `--size`, in CSS pixels. */
const PLAY_SIZE_RANGE = [320, 4096] as const;

/**
 * Reads the size of the play frames of `--size`, such as `2022x1076`, to render the window of a
 * given screenshot. The landscape rule and the portrait rule of the camera follow the aspect
 * (design 4.5), and a short side below 600 px gives the low tier (design 2.6).
 *
 * @param text The size: the width, `x`, and the height, in CSS pixels.
 * @returns The size.
 * @throws Error for a text that is not a size, or a side outside {@link PLAY_SIZE_RANGE}.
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
 * Gives the size of a play frame in the grid of the mode `play`: two thirds of the frame for one
 * or two cameras, and smaller for more cameras, so that the grid is at most 1920 px wide. A grid
 * of two cameras with `--base` then gives a WebP file of about 260 kB, below
 * {@link MAX_WEBP_BYTES}.
 *
 * @param columns The number of cameras.
 * @param frame The size of a play frame, in CSS pixels.
 * @returns The size of one cell, in CSS pixels.
 */
export function playCell(columns: number, frame: CellSize = PLAY_FRAME): CellSize {
  const scale = Math.min(2 / 3, 4 / 3 / Math.max(1, columns));
  return {
    width: Math.round(frame.width * scale),
    height: Math.round(frame.height * scale),
  };
}

/** The point where the drag of a camera starts, in CSS pixels: on the stage. */
export const DRAG_START = { x: 720, y: 400 } as const;

/**
 * The time of play from the seek to the play frame, in seconds. It is longer than the time after
 * which the bar hides (design 2.3), so the frame shows the scene only.
 */
export const SEEK_LEAD_SEC = BAR_HIDE_SEC + 1;

/**
 * The camera of `--cinematic`: the camera of the shot plan of the app at the song time (Cinematic
 * mode, design 2.5, 5.6), with no "Reset view", no drag, and no wheel.
 */
const CINEMATIC_CAMERA: PlayCamera = { name: 'cinematic', dx: 0, dy: 0, wheel: 0 };

/**
 * The subject of `--shot` and `--at`: a seat of the score, or each seat of a species, or of a
 * species with one instrument.
 */
type ShotSubject =
  | {
      /** A seat. */
      readonly kind: 'seat';
      /** The index of the seat in `Score.seats`. */
      readonly seat: number;
    }
  | {
      /** Each seat whose players are of a species. */
      readonly kind: 'species';
      /** The species. */
      readonly species: SpeciesId;
      /**
       * The instrument of the players, or `null` for each instrument. The badger plays five
       * percussion instruments in one seat, so `badger:cymbals` selects one of its players.
       */
      readonly instrument: InstrumentId | null;
    };

/**
 * Gives the name of a subject in the names of the cameras and the files, such as `seat4`,
 * `hippo`, or `badger-cymbals`.
 *
 * @param subject The subject.
 * @returns The name.
 */
export function subjectName(subject: ShotSubject): string {
  if (subject.kind === 'seat') {
    return `seat${subject.seat}`;
  }
  return subject.instrument === null ? subject.species : `${subject.species}-${subject.instrument}`;
}

/**
 * Tells if a player is a player of a subject.
 *
 * @param subject The subject.
 * @param cast The cast of the player.
 * @returns True for a player of the seat, or of the species with the instrument of the subject.
 */
function isSubjectPlayer(subject: ShotSubject, cast: PlayerPlace['cast']): boolean {
  if (subject.kind === 'seat') {
    return cast.seatIndex === subject.seat;
  }
  return (
    cast.species === subject.species &&
    (subject.instrument === null || cast.instrument === subject.instrument)
  );
}

/** The time of the frames of the mode `play`. */
type PlayTime =
  | {
      /** A song time of `--time`, or {@link PLAY_TIME_SEC}. */
      readonly kind: 'song';
      /**
       * The song time, in seconds: at least {@link SEEK_LEAD_SEC}, and before the end of the
       * demo.
       */
      readonly sec: number;
    }
  | {
      /**
       * A frame of the first solo or section shot of a subject that a detail insert does not
       * cover (`--shot`).
       */
      readonly kind: 'shot';
      /** The subject. */
      readonly subject: ShotSubject;
    };

/** The command line of the mode `play`. */
export interface PlayArgs {
  /** The demo, or the default demo with `--midi`. */
  readonly demo: DemoId;
  /**
   * The absolute path of the MIDI file of the user of `--midi`, or `null` for the demo. The page
   * opens the file with its file input, as a user does, so the file stays outside the repository.
   */
  readonly midi: string | null;
  /** The time of the frames. */
  readonly time: PlayTime;
  /**
   * The song times of the other `--time` values, in seconds, in their order. With more than one
   * time, each time renders into a folder of its own ({@link playTimeDir}) on the same builds
   * ({@link playParts}).
   */
  readonly otherTimes: readonly number[];
  /** The cameras, one frame each. In Cinematic mode, one camera with no drag and no wheel. */
  readonly cameras: readonly PlayCamera[];
  /** The size of the frames, in CSS pixels: the size of `--size`, or {@link PLAY_FRAME}. */
  readonly frame: CellSize;
  /**
   * True in Cinematic mode (`--cinematic` or `--shot`): the shots of the app move the camera, and
   * the tool clicks no "Reset view".
   */
  readonly cinematic: boolean;
  /** The output directory. */
  readonly out: string;
  /** The URL of a running site of the working tree, or `null` for the built site. */
  readonly url: string | null;
  /** The commit, the branch, or the tag to compare with the working tree, or `null`. */
  readonly base: string | null;
  /** The player of `--at`, whose cameras have an {@link AimView}, or `null`. */
  readonly at: ShotSubject | null;
  /**
   * The hold changes of each `--set` (`setHolds()` of `tools/rig/src/hold-sets.ts`) for the working tree,
   * or none. The changes also move the player of `--at`, such as larger kettles.
   */
  readonly holds: readonly string[];
  /**
   * The index in {@link PlayArgs.holds} of the variant of this part, when one build renders more
   * than one `--set` ({@link playParts}), or `null`.
   */
  readonly holdsIndex: number | null;
  /**
   * The song times of the frames of `--strip`, in seconds, in their order, or `null` for the
   * frames of a seek. A strip freezes the song time of the page ({@link freezePlugin}).
   */
  readonly strip: readonly number[] | null;
  /**
   * True for `--pause`: the tool pauses the play at the time of the frame, and waits for the hold
   * and the slowest lowering, so that the frame shows the rest pose in the stage light (design
   * 5.2) ({@link pauseFrame}).
   */
  readonly pause: boolean;
  /**
   * The recast role of `--recast <role>@<species>` with its recast, or `null` for the cast of the
   * app. The app of each tree then puts the species into the seats of the role
   * ({@link recastPlugin}), and the working tree takes the scale of the size rule.
   */
  readonly recast: PlayRecast | null;
  /**
   * The button of the setting "Quality" of `--quality`, such as `High`, or `null` for "Auto". A
   * pinned tier keeps the automatic tier from a drop during the capture, so that two trees render
   * on one tier (design 2.6).
   */
  readonly quality: PlayQuality | null;
  /** The venue around the stage of `--scene`, such as `christmas-town` (design 4.5). */
  readonly scene: SceneId;
}

/** The buttons of the setting "Quality" that `--quality` can pin. */
const PLAY_QUALITIES = ['High', 'Medium', 'Low'] as const;

/** A button of the setting "Quality" that `--quality` can pin. */
type PlayQuality = (typeof PLAY_QUALITIES)[number];

/**
 * Reads the tier of `--quality`.
 *
 * @param text The value: `high`, `medium`, or `low`, or `null` with no option.
 * @returns The label of the button, or `null` for "Auto".
 * @throws Error for another value.
 */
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

/**
 * Pins the setting "Quality" of the page at a tier (design 2.6): it opens the tab "Settings" of
 * the drawer and clicks the button of the tier.
 *
 * @param page The page after the first play.
 * @param quality The label of the button.
 */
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

/** A recast role of the mode `play` (`--recast`). */
interface PlayRecast {
  /** The name of the recast role, such as `violinist@wolf`. */
  readonly name: string;
  /** The recast of the role (`findRole()` of `tools/rig/src/fold-probe.ts`). */
  readonly recast: Recast;
}

/** The fields of a camera in JSON of the command line ({@link jsonCamera}), before the checks. */
interface CameraJson {
  /** The position of the camera, in meters. */
  readonly position?: readonly number[];
  /** The point that the camera looks at, in meters. */
  readonly target?: readonly number[];
  /** The vertical field of view, in degrees. */
  readonly fov?: number;
}

/**
 * Reads a camera in JSON: `{"position":[x,y,z],"target":[x,y,z],"fov":<deg>}` in the axes of the
 * stage, in meters, with no `fov` for the field of view of the stage (`FIELD_OF_VIEW`). The stage
 * camera of the build follows it in each frame, as the camera of `--at` ({@link aimPlugin}). A
 * site of `--url` has no such build, so it shows the default view: there, use a drag camera, such
 * as `250,0,0`. The name of the camera is `pose-` and the first 6 hex digits of the SHA-256 of the
 * text. A camera of `--camera-file` takes its label in place of that name ({@link cameraFile}).
 *
 * @param text The JSON text.
 * @returns The camera.
 * @throws Error for a text that is not such an object.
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

/**
 * Clicks "Reset view" over the stage (design 2.5). The button shows only after a change of the
 * view in Free mode, so with no button the view is the default view already.
 *
 * @param page The page, during play.
 */
export async function resetView(page: Page): Promise<void> {
  const reset = page.locator('.reset-view:not([hidden])');
  if (await reset.isVisible()) {
    await reset.click();
  }
}

/**
 * Reads a camera of the command line: a name of {@link PLAY_CAMERAS}, `<dx>,<dy>,<wheel>` with
 * the drag in CSS pixels and a whole number of wheel steps, or a camera in JSON
 * ({@link jsonCamera}). The name of a drag camera is `drag<dx>_<dy>_<wheel>`.
 *
 * @param text The camera.
 * @returns The camera.
 * @throws Error that lists the names of the cameras, for a text that is not a camera.
 */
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

/** The form of a label of `--camera-file`: a part of a file name. */
const CAMERA_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Reads the cameras of `--camera-file <json>`: a JSON object that maps a label to a camera of
 * `--camera` ({@link playCamera}). A camera is a text, such as `violins` or `45,-60,12`, or an
 * object of a camera in JSON ({@link jsonCamera}). Each camera takes its label as its name, so the
 * file of each frame and the label of each cell name it, such as `play-knee-R-az60.png`.
 *
 * @param path The path of the file.
 * @returns The cameras, in the order of the file.
 * @throws Error that names the file, if it cannot be read, holds no object with a camera, has a
 *   label that is not a part of a file name, or has a camera that {@link playCamera} refuses.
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

/**
 * Names the piece of the mode `play` in the messages: `demo <id>`, or `file <name>` for the file
 * of `--midi`.
 *
 * @param demo The demo.
 * @param midi The path of the file of `--midi`, or `null`.
 * @returns The text, such as `demo beethoven-9`.
 */
export function pieceText(demo: DemoId, midi: string | null): string {
  return midi === null ? `demo ${demo}` : `file ${basename(midi)}`;
}

/**
 * Names the piece of the mode `play` in the labels of the grids: the demo, or the name of the file
 * of `--midi`.
 *
 * @param args The demo and the file.
 * @returns The name, such as `beethoven-9`.
 */
export function pieceName(args: Pick<PlayArgs, 'demo' | 'midi'>): string {
  return args.midi === null ? args.demo : basename(args.midi);
}

/**
 * Gives the length of the piece of the mode `play`: the length of the demo, or of the score of the
 * file of `--midi` as the app reads it.
 *
 * @param demo The demo.
 * @param midi The path of the file of `--midi`, or `null`.
 * @returns The length, in seconds.
 * @throws Error when the file is not a valid MIDI file.
 */
function pieceLength(demo: DemoId, midi: string | null): number {
  if (midi === null) {
    return DEMOS[demo].lengthSec;
  }
  const result = buildScore(new Uint8Array(readFileSync(midi)), 'auto');
  if (!result.ok) {
    throw new Error(`The file ${midi} of --midi is not valid: ${result.error}.`);
  }
  return result.score.durationSec;
}

/**
 * Checks that a song time is a time of a play frame of a demo.
 *
 * @param time The song time, in seconds.
 * @param demo The demo.
 * @param midi The path of the file of `--midi`, which replaces the demo, or `null`.
 * @returns The time.
 * @throws Error for a time below {@link SEEK_LEAD_SEC}, or a time at or after the end of the demo.
 */
function frameTime(time: number, demo: DemoId, midi: string | null = null): number {
  // Below the seek lead, the seek goes to 0 s, and the frame comes when the bar hides, at about
  // 3.3 s.
  if (time < SEEK_LEAD_SEC) {
    throw new Error(
      `The time ${time} s is below ${SEEK_LEAD_SEC} s, the smallest time of the mode play. The tool seeks to ${SEEK_LEAD_SEC} s before the time, so that the bar hides before the frame.`,
    );
  }
  // The seek bar does not pass the end, and the bar shows when the music stops.
  const lengthSec = pieceLength(demo, midi);
  if (time >= lengthSec) {
    throw new Error(
      `The time ${time} s is not before the end of the ${pieceText(demo, midi)} (${lengthSec} s).`,
    );
  }
  return time;
}

/**
 * Reads the subject of `--shot`: a whole number is a seat, and each other text is a species, or a
 * species and an instrument after a colon, such as `badger:cymbals`.
 *
 * @param text The subject, such as `4` or `hippo`.
 * @returns The subject.
 * @throws Error that lists the species, for a text that is not a seat or a species.
 */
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

/**
 * Gives the folder of the frames of one time of a run of the mode `play` with more than one
 * `--time`, such as `<dir>/time-12.25`.
 *
 * @param out The output directory of the run.
 * @param sec The song time, in seconds.
 * @returns The folder.
 */
export function playTimeDir(out: string, sec: number): string {
  return join(out, `time-${sec.toFixed(2)}`);
}

/**
 * Gives the folder of the frames of one variant of a run of the mode `play` with more than one
 * `--set`, such as `<dir>/set-2` for the second `--set`.
 *
 * @param out The output directory of the run.
 * @param index The index of the variant, from 0.
 * @returns The folder.
 */
export function playSetDir(out: string, index: number): string {
  return join(out, `set-${index + 1}`);
}

/**
 * Splits a command line of the mode `play` into one command line for each variant and each time:
 * with more than one `--set`, each variant renders into its own folder ({@link playSetDir}), and
 * with more than one `--time`, each time renders into its own folder ({@link playTimeDir}) in the
 * folder of its variant. The parts share the site of the working tree, which applies the variant
 * of its query ({@link variantPlugin}), and one build of the commit (`renderModes()`).
 *
 * @param args The command line.
 * @returns The command line of each part, by variant, then in the order of the times.
 */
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
 * ({@link pinQuality}), because the automatic tier can drop during a slow capture.
 * With no `--camera`, the camera is `default`. `--camera-file` gives labelled cameras in place of
 * `--camera` ({@link cameraFile}). `--midi` renders a MIDI file of the user in place
 * of a demo ({@link openMidi}). `--strip` renders frames at exact song times from one page each
 * ({@link stripTimes}, {@link stripViews}). A frame of `--time` or `--shot` also shows the exact
 * song time, except with `--pause` or `--url` ({@link freezesTime}). `--size` sets the size of the frames
 * ({@link playSize}). `--cinematic` renders the camera of the shot plan
 * of the app ({@link CINEMATIC_CAMERA}). `--shot` also gives the time: a frame of the first solo
 * or section shot of its subject, out of each detail insert ({@link chooseShot}). `--at` aims the stage camera at one player
 * ({@link aimCamerasOf}, {@link aimPose}). `--set` renders a variant of the holds of the working
 * tree from a build of its own ({@link startVariantSite}). More than one `--set` renders each
 * variant into its own folder ({@link playSetDir}) from that one build. More than one `--time` renders each
 * time into its own folder ({@link playTimeDir}) from one build of each tree ({@link playParts}).
 * `--recast <role>@<species>` puts the species into the seats of the role in the app of each tree
 * ({@link recastPlugin}), so that `pnpm arm-check --views` shows a recast role. The working tree
 * takes the scale of the size rule of the instrument (`recastChanges()` of
 * `tools/rig/src/recast-scale.ts`), and the build of `--base` keeps the scale of its commit.
 *
 * @param args The arguments after the script.
 * @returns The command line, or `null` when the first argument is not `play`.
 * @throws Error that lists the correct names, for an unknown demo, camera, or species, and an
 *   error for a wrong time, a time below {@link SEEK_LEAD_SEC}, a time at or after the end of the
 *   demo, a file of `--midi` that does not exist or comes with `--demo`, two times with one
 *   folder, `--camera` or `--camera-file` with `--cinematic` or `--shot`, `--camera-file` with
 *   `--camera`, a wrong camera file, `--time` with `--shot`, `--at` with `--camera`,
 *   `--camera-file`, `--cinematic`, `--shot`, or `--url`, `--set` with `--url` or `--base`, an
 *   option of `--at` with no `--at`, `--pause` with `--strip` or `--shot`, `--recast` with no
 *   recast role, `--url`, or `--set`, a wrong option, or a missing word.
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
  const demos = DEMO_IDS.map((name) => ({ name }));
  const demo = namedItem(line.options.get('--demo')?.[0] ?? DEFAULT_DEMO, demos, 'demo').name;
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
    // A strip freezes the song time, so it needs no seek lead.
    return strip ? sec : frameTime(sec, demo, midi);
  });
  // Two times with one folder would write the same files.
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

/**
 * Reads the recast role of `--recast <role>@<species>` of the mode `play`.
 *
 * @param text The value of the option, or `null` with no option.
 * @returns The recast role, or `null` with no option.
 * @throws Error if the text is not a recast role ({@link castRoleOf}).
 */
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

/**
 * Puts the species of a recast into the seats of its role in a layout, as `recastScene()` of
 * `packages/core/src/pose/test-scene.ts` does: each player with the instrument of the recast and a species of
 * the role gets the new species, and keeps its place. {@link recastPlugin} does the same in the
 * app.
 *
 * @param layout The layout of the cast of the score.
 * @param recast The recast, or `null`.
 * @returns The layout with the recast, or the same layout with no recast.
 */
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

/** The most frames of `--strip`. */
const STRIP_LIMIT = 120;

/**
 * Reads the times of `--strip <from>:<step>:<count>`: `<count>` song times from `<from>` at steps
 * of `<step>` seconds, such as `30:0.05:40` for 2 s from 30 s.
 *
 * @param text The value of the option.
 * @param lengthSec The length of the piece, in seconds.
 * @returns The song times, in seconds.
 * @throws Error for a text of another form, a step that is not above 0, a count that is not a
 *   whole number from 1 to {@link STRIP_LIMIT}, or a last time at or after the end of the piece.
 */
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

/** The player and the cameras of `--at`. */
interface AimCameras {
  /** The seat or the species of the player. */
  readonly subject: ShotSubject;
  /** The cameras, one for each azimuth. */
  readonly cameras: readonly PlayCamera[];
}

/**
 * Reads the cameras of `--at <seat|species>`: one camera for each `--azimuth` (0 by default), at
 * the `--zoom` (1 by default) and the `--elevation` ({@link AIM_ELEVATION} by default) of all.
 * The name of a camera is `at-<subject>-az<azimuth>`, such as `at-elephant-az90`.
 *
 * @param text The subject of `--at`.
 * @param options The options of the mode `play`.
 * @returns The player and the cameras.
 * @throws Error for a subject that is not a seat or a species, an azimuth that is not a number or
 *   that comes two times, a zoom that is not above 0, or a wrong elevation.
 */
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

/** The share of a shot at the frame of `--shot`: the middle, after the blend from the shot before. */
const SHOT_FRAME_SHARE = 0.5;

/**
 * The smallest time from the frame of `--shot` to a cut, to the end of a blend, or to a detail
 * insert, in seconds. In the time of an insert, the insert takes the frame (design 5.6), and it
 * can show the detail of another seat.
 */
const SHOT_FRAME_MARGIN_SEC = 0.5;

/** The shot of `--shot` in the shot plan of a demo. */
interface ChosenShot {
  /** The shot, from `prepareShots()` with the seed of the app. */
  readonly shot: Shot;
  /** The species of the players of each seat of the shot, in the order of the seats. */
  readonly species: readonly SpeciesId[];
  /**
   * The song time of the frame, in seconds, to 0.1 s ({@link shotFrameSec}). The first shot
   * starts at the song start, and the last shot ends at the end of the demo.
   */
  readonly frameSec: number;
}

/**
 * Finds the solo and section shots of a subject in a shot plan: the shots whose seats hold the
 * seat of the subject, or a seat of its species.
 *
 * @param shots The shots of the plan, sorted by their start.
 * @param players The players of the layout of the score.
 * @param subject The subject.
 * @returns The shots, in the order of time. Empty when no solo or section shot has the subject.
 */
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

/**
 * Gives the song time of the frame of a shot: the time nearest to {@link SHOT_FRAME_SHARE} of
 * the shot at which the shot fills the frame. The time is {@link SHOT_FRAME_MARGIN_SEC} or more
 * from each end of the shot, from the end of the blend into it, and from each detail insert.
 *
 * @param shot The shot.
 * @param inserts The detail inserts of the plan.
 * @param start The start of the shot, in seconds, at the song start or later.
 * @param end The end of the shot, in seconds, at the end of the piece or earlier.
 * @returns The time, to 0.1 s, or `null` when the shot has no such time.
 */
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
    // The first and the last time of the span in steps of 0.1 s.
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

/**
 * Writes the seats of the solo and section shots of a plan with their species, for the message
 * of a subject with no shot.
 *
 * @param shots The shots of the plan.
 * @param players The players of the layout of the score.
 * @returns The text, such as `rabbit (seat 0), hippo (seat 4)`.
 */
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

/**
 * Gives the species of the players of a seat.
 *
 * @param players The players of the layout of the score.
 * @param seat The index of the seat.
 * @returns The species of its first player.
 * @throws Error when the layout has no player of the seat.
 */
function speciesOfSeat(players: readonly PlayerPlace[], seat: number): SpeciesId {
  const player = players.find((place) => place.cast.seatIndex === seat);
  if (!player) {
    throw new Error(`The layout has no player of the seat ${seat}.`);
  }
  return player.cast.species;
}

/**
 * Gives the score and the layout of a demo as the app plans them: the demo after
 * `demos/patches.json`, or the file of `--midi` with no patch, the section size "Auto", and the
 * layout of `planSceneSteps()` of `apps/web/src/app/scene-plan.ts`.
 *
 * @param demo The demo.
 * @param midi The path of the file of `--midi`, which replaces the demo, or `null`.
 * @param recast The recast of `--recast` ({@link recastLayout}), or `null`.
 * @returns The score, its layout, and its player models.
 * @throws Error when the demo is not valid.
 */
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

/**
 * Chooses the shot of `--shot` as the app plans it: the layout of the demo ({@link playLayout}),
 * the shots of `planSceneSteps()` of `apps/web/src/app/scene-plan.ts`, and the seed of the app. It
 * is the first solo or section shot of the subject with a frame time ({@link shotFrameSec}),
 * because a detail insert can fill the whole middle of a short shot.
 *
 * @param demo The demo.
 * @param subject The subject.
 * @param midi The path of the file of `--midi`, which replaces the demo, or `null`.
 * @param recast The recast of `--recast`, or `null`.
 * @returns The shot, its species, and the time of its frame.
 * @throws Error when the demo is not valid, when no solo or section shot has the subject, when no
 *   such shot has a frame time, or when the time of the frame is not a time of a play frame
 *   ({@link frameTime}).
 */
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
  // The first shot with a time that no detail insert covers.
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

/**
 * Writes a chosen shot for the output of the tool.
 *
 * @param demo The demo, or the name of the file of `--midi`.
 * @param chosen The shot.
 * @returns The text, such as `solo of the seat 4 (hippo), 232.03 s to 237.03 s`.
 */
export function chosenShotText(demo: string, chosen: ChosenShot): string {
  const { shot } = chosen;
  const seats = shot.seats.map((seat, i) => `${seat} (${chosen.species[i] ?? '?'})`).join(', ');
  const noun = shot.seats.length === 1 ? 'the seat' : 'the seats';
  const end = Number.isFinite(shot.endSec) ? `${shot.endSec.toFixed(2)} s` : 'the end';
  return `The shot of ${demo}: ${shot.kind} of ${noun} ${seats}, ${Math.max(0, shot.startSec).toFixed(2)} s to ${end}. The frame is at ${chosen.frameSec} s.`;
}

/**
 * Writes the shot of the working tree at a song time of a Cinematic frame, as the app plans it,
 * for the output of the tool: its kind, its seats, its times, and the blend into it when the time
 * falls in the blend. When a detail insert covers the time, the text also gives the insert,
 * because the insert then takes the frame.
 *
 * @param args The command line.
 * @param time The song time, in seconds.
 * @returns The text, such as `The shot of beethoven-9 at 39.75 s: solo of the seat 4 (hippo),
 *   36.00 s to 44.00 s.`
 */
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
  // In the time of a detail insert, the insert takes the frame (design 5.6).
  const insert = inserts.find((s) => s.startSec <= time && time < s.endSec);
  const insertText = insert
    ? ` The frame shows the ${insert.detail ?? 'detail'} insert${subjectText(insert.seats)}, ${insert.startSec.toFixed(2)} s to ${insert.endSec.toFixed(2)} s.`
    : '';
  return `The shot of ${pieceName(args)} at ${time.toFixed(2)} s: ${shot.kind}${subjectText(shot.seats)}, ${Math.max(0, shot.startSec).toFixed(2)} s to ${end}${blend}.${insertText}`;
}

/** The player of `--at` on the stage of a demo. */
export interface AimTarget {
  /** The place of the player. */
  readonly place: PlayerPlace;
  /** The box of its body, in the axes of its model (`bodyBoundsOf()`). */
  readonly box: Bounds;
}

/**
 * Finds the player of `--at` in the layout of a demo ({@link playLayout}): the player of the seat,
 * or the first player of the species in the order of the layout.
 *
 * @param demo The demo.
 * @param subject The seat or the species.
 * @param midi The path of the file of `--midi`, which replaces the demo, or `null`.
 * @param recast The recast of `--recast` ({@link recastLayout}), or `null`.
 * @returns The player and the box of its body.
 * @throws Error that lists the players of the demo, when no player matches.
 */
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

/**
 * Writes the player of `--at` for the output of the tool.
 *
 * @param demo The demo, or the name of the file of `--midi`.
 * @param target The player.
 * @returns The text, such as `The camera of --at aims at the elephant of the seat 12 (timpani).`
 */
export function aimTargetText(demo: string, target: AimTarget): string {
  const { cast } = target.place;
  return `The camera of --at aims at the ${cast.species} of the seat ${cast.seatIndex} (${cast.instrument}) of ${demo}.`;
}
