/**
 * Renders the views of `pnpm arm-check --views <dir>` (`tools/rig/src/arm-check.ts`). For each role
 * with an arm that fails, or each role with `--views-all`, it renders frames with
 * `pnpm close-views play --at <species>`, with the commit of `--base` beside the working tree:
 *
 * - the worst play sample of each such arm: the sample of the measure that is farthest over its
 *   limit, or of the worst measure for an arm that passes;
 * - a strike: the note of the seat of the player nearest to the middle of the demo;
 * - a rest: the middle of the longest gap between the notes of the seat, when it is
 *   {@link REST_GAP_SEC} or longer.
 *
 * The views take the azimuths of {@link VIEW_AZIMUTHS}, and a view that a music stand or another
 * player hides takes a spare azimuth ({@link frameViews}). Then the tool writes one image of each
 * frame, `<dir>/<role>-<demo>-<time>-arms.webp`: one row for each arm and one column for each
 * view, with a crop of the commit on the left and of the working tree on the right, or a crop of
 * the working tree alone with no base. The box of a crop holds the arm of the working tree, from
 * the clavicle to the fingers, with a margin. A box of {@link CROP_SIDE} or less shows at 2x. The
 * frames of one demo render in one run of `close-views` with one `--time` for each frame, so each
 * tree builds one time for them ({@link renderFrames}), into `<dir>/<role>-<demo>/time-<time>/`. A
 * folder that holds the frames of an earlier run keeps them, and the tool renders no frame again. A
 * recast role `<role>@<species>` renders with `--recast` of `close-views play`, so the app of each
 * tree puts the species into the seats of the role, as the gate does. The commit keeps the
 * instrument scale of its own app.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';

import type {
  ARM_LIMITS,
  CheckArgs,
  GateRow,
  RoleReport,
  armVertices,
  labelTime,
} from './arm-check.ts';
import {
  AIM_ELEVATION,
  PLAY_FRAME,
  aimPose,
  aimTarget,
  playTimeDir,
  shotSubject,
  subjectName,
} from './close-views/play-args.ts';
import { findRole, roleBodies, roleScene, roleSpecies } from './fold-probe.ts';
import type { RoleSource } from './fold-probe.ts';
import { patchedDemo } from '@pawchestra/core/test-demos.ts';
import { ROOT, runChild } from '@pawchestra/site/ref-tree.ts';
import { toWebp } from '@pawchestra/measure/screenshots.ts';
import { SITE_DEMO_IDS, demoInfo } from '@pawchestra/core/contract/demos.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import { bodyBoundsOf, speciesItems } from '@pawchestra/web/gallery/items.ts';
import type { Side } from '@pawchestra/core/models/body-format.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import {
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
  bodyOffsets,
} from '@pawchestra/core/models/body-rig.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { PLAYING, allAudible } from '@pawchestra/core/pose/test-scene.ts';

const VIEW_AZIMUTHS: readonly number[] = [0, 35, -35, 90];

const SPARE_AZIMUTHS: readonly number[] = [60, -60, -90, 120, -120, 20, -20, 180];

/**
 * `tools/rig/src/arm-check.ts` passes them, because a static import of the gate from this module
 * would wait for the top-level await of the gate.
 */
interface GateParts {
  readonly limits: typeof ARM_LIMITS;
  readonly armVertices: typeof armVertices;
  readonly labelTime: typeof labelTime;
}

const REST_GAP_SEC = 1.5;

const FRAME_FROM_SEC = 5;

const FRAME_END_MARGIN_SEC = 0.05;

function frameInDemo(frame: Frame): Frame {
  const last = Number((demoInfo(frame.demo).lengthSec - FRAME_END_MARGIN_SEC).toFixed(2));
  if (frame.time <= last) {
    return frame;
  }
  return { ...frame, time: last, reason: `${frame.reason}, moved from ${frame.time} s` };
}

const CROP_SIDE = 200;

const CELL_SIDE = 2 * CROP_SIDE;

const CROP_MARGIN = 0.2;

interface Frame {
  readonly demo: DemoId;
  readonly time: number;
  readonly reason: string;
}

interface RoleRun {
  readonly role: string;
  readonly tree: RoleReport | null;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly side: number;
}

function demoOf(file: string): DemoId | null {
  const id = file.replace(/\.mid$/, '');
  return SITE_DEMO_IDS.find((demo) => demo === id) ?? null;
}

function worstFrame(tree: RoleReport, rows: readonly GateRow[], parts: GateParts): Frame | null {
  const ratio = (row: GateRow): number => {
    const limit = parts.limits[row.measure];
    const worse = limit.up ? row.value - (row.base ?? 0) : (row.base ?? 0) - row.value;
    if (row.base !== null && limit.margin !== null) {
      return worse / limit.margin;
    }
    return limit.up ? row.value / limit.limit : limit.limit / Math.max(1e-6, row.value);
  };
  for (const row of rows.toSorted((a, b) => ratio(b) - ratio(a))) {
    const label = tree.arms[row.side][row.measure].play?.view ?? '';
    const time = parts.labelTime(label);
    const demo = demoOf(label.split(' ')[0] ?? '');
    if (time !== null && demo !== null) {
      return { demo, time, reason: `worst ${row.side} ${parts.limits[row.measure].name}` };
    }
  }
  return null;
}

async function noteFrames(role: string, demo: DemoId): Promise<Frame[]> {
  const source = findRole(role);
  if (!source) {
    return [];
  }
  const scene = roleScene(source, (await patchedDemo(`${demo}.mid`)).bytes);
  const [body] = roleBodies(source, scene);
  const seat =
    body?.index === null || body === undefined
      ? null
      : (scene.layout.players[body.index]?.cast.seatIndex ?? null);
  const end = scene.score.durationSec - 1;
  const starts = scene.score.notes
    .filter((note) => seat === null || note.seatIndex === seat)
    .map((note) => note.startSec)
    .filter((start) => start >= FRAME_FROM_SEC && start < end);
  const frames: Frame[] = [];
  const middle = scene.score.durationSec / 2;
  const strike = starts.toSorted((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  if (strike !== undefined) {
    frames.push({ demo, time: Number(strike.toFixed(2)), reason: 'strike' });
  }
  let gap = { from: 0, length: 0 };
  for (let i = 1; i < starts.length; i++) {
    const length = (starts[i] ?? 0) - (starts[i - 1] ?? 0);
    if (length > gap.length) {
      gap = { from: starts[i - 1] ?? 0, length };
    }
  }
  if (gap.length >= REST_GAP_SEC) {
    frames.push({ demo, time: Number((gap.from + gap.length / 2).toFixed(2)), reason: 'rest' });
  }
  return frames;
}

interface FrameViews {
  readonly azimuths: readonly number[];
  readonly boxes: ReadonlyMap<Side, readonly Box[]>;
  readonly hidden: readonly number[];
}

type Corners = readonly (readonly [number, number, number])[];

function cornersOf(min: Vec3, max: Vec3): Corners {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
    k & 1 ? max[0] : min[0],
    k & 2 ? max[1] : min[1],
    k & 4 ? max[2] : min[2],
  ]);
}

function screenBox(
  points: readonly Vector3[],
  camera: PerspectiveCamera,
): {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly near: number;
} | null {
  let [x0, y0, x1, y1, near] = [Infinity, Infinity, -Infinity, -Infinity, Infinity];
  const p = new Vector3();
  for (const point of points) {
    near = Math.min(near, point.distanceTo(camera.position));
    p.copy(point).project(camera);
    if (p.z > 1) {
      return null;
    }
    const sx = ((p.x + 1) / 2) * PLAY_FRAME.width;
    const sy = ((1 - p.y) / 2) * PLAY_FRAME.height;
    [x0, y0, x1, y1] = [Math.min(x0, sx), Math.min(y0, sy), Math.max(x1, sx), Math.max(y1, sy)];
  }
  return { x0, y0, x1, y1, near };
}

const HIDDEN_SHARE = 0.25;

async function frameViews(
  role: string,
  frame: Frame,
  sides: readonly Side[],
  parts: GateParts,
): Promise<FrameViews> {
  const source = findRole(role);
  const species = source ? roleSpecies(source)[0] : undefined;
  const none: FrameViews = { azimuths: VIEW_AZIMUTHS, boxes: new Map(), hidden: [] };
  if (!source || species === undefined) {
    return none;
  }
  const scene = roleScene(source, (await patchedDemo(`${frame.demo}.mid`)).bytes);
  const [body] = roleBodies(source, scene);
  if (!body) {
    return none;
  }
  const rig = body.model.bodyRig;
  const start = -countInAt(scene.plan.beats, 0).lengthSec;
  const poses = poseAt(
    scene.plan,
    frame.time,
    10 + frame.time - start,
    PLAYING,
    allAudible(scene.score),
    createScenePose(scene.plan),
  );
  const pose = body.index === null ? poses.conductor : poses.players[body.index];
  if (!pose) {
    return none;
  }
  const bodyPose = poseBodyBones(
    rig,
    body.model.skeleton,
    pose.rotations,
    bodyOffsets(pose),
    1,
    createBodyPose(),
  );
  const posed = skinBodyMesh(rig.mesh, bodyPose);
  const target = await aimTarget(
    frame.demo,
    shotSubject(atText(source, species)),
    null,
    source.kind === 'player' ? (source.recast ?? null) : null,
  );
  const onStage = (
    place: { readonly position: Vec3; readonly facing: number },
    x: number,
    y: number,
    z: number,
  ): Vector3 => {
    const cos = Math.cos(place.facing);
    const sin = Math.sin(place.facing);
    return new Vector3(
      place.position[0] + x * cos + z * sin,
      place.position[1] + y,
      place.position[2] - x * sin + z * cos,
    );
  };
  const arms = new Map(
    sides.map((side) => [
      side,
      parts
        .armVertices(rig, side)
        .map((v) =>
          onStage(target.place, posed[v * 3] ?? 0, posed[v * 3 + 1] ?? 0, posed[v * 3 + 2] ?? 0),
        ),
    ]),
  );
  const same = (a: Vec3, b: Vec3): boolean => Math.hypot(a[0] - b[0], a[2] - b[2]) < 1e-3;
  const occluders = [
    ...scene.layout.players
      .filter((place) => !same(place.position, target.place.position))
      .map((place) => {
        const { species: who, instrument, kettles, support } = place.cast;
        const box = bodyBoundsOf(scene.models.get(who, instrument, kettles, support).mesh);
        return cornersOf(box.min, box.max).map(([x, y, z]) => onStage(place, x, y, z));
      }),
    ...scene.layout.stands.map((stand) =>
      cornersOf([-0.25, 0, -0.15], [0.25, stand.deskHeight + 0.2, 0.15]).map(([x, y, z]) =>
        onStage(stand, x, y, z),
      ),
    ),
  ];
  const views = [...VIEW_AZIMUTHS, ...SPARE_AZIMUTHS].map((azimuth) => {
    const aim = aimPose(target.place, target.box, { azimuth, elevation: AIM_ELEVATION, zoom: 1 });
    const camera = new PerspectiveCamera(aim.fov, PLAY_FRAME.width / PLAY_FRAME.height);
    camera.position.set(...aim.position);
    camera.lookAt(...aim.target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    let hidden = false;
    const boxes = sides.map((side): Box => {
      const arm = screenBox(arms.get(side) ?? [], camera);
      if (!arm) {
        hidden = true;
        return { x: 0, y: 0, side: PLAY_FRAME.height };
      }
      const area = Math.max(1, (arm.x1 - arm.x0) * (arm.y1 - arm.y0));
      for (const corners of occluders) {
        const box = screenBox(corners, camera);
        if (box && box.near < arm.near) {
          const w = Math.min(box.x1, arm.x1) - Math.max(box.x0, arm.x0);
          const h = Math.min(box.y1, arm.y1) - Math.max(box.y0, arm.y0);
          hidden ||= w > 0 && h > 0 && (w * h) / area > HIDDEN_SHARE;
        }
      }
      const sideOf = Math.min(
        PLAY_FRAME.height,
        Math.max(CROP_SIDE, Math.max(arm.x1 - arm.x0, arm.y1 - arm.y0) * (1 + 2 * CROP_MARGIN)),
      );
      const cx = (arm.x0 + arm.x1) / 2;
      const cy = (arm.y0 + arm.y1) / 2;
      return {
        x: Math.min(PLAY_FRAME.width - sideOf, Math.max(0, cx - sideOf / 2)),
        y: Math.min(PLAY_FRAME.height - sideOf, Math.max(0, cy - sideOf / 2)),
        side: sideOf,
      };
    });
    return { azimuth, hidden, boxes };
  });
  const shown = views.filter((view) => !view.hidden);
  const chosen = (shown.length > 0 ? shown : views).slice(
    0,
    shown.length > 0 ? VIEW_AZIMUTHS.length : 1,
  );
  return {
    azimuths: chosen.map((view) => view.azimuth),
    boxes: new Map(
      sides.map((side, k) => [
        side,
        chosen.map((view) => view.boxes[k] ?? view.boxes[0] ?? { x: 0, y: 0, side: CROP_SIDE }),
      ]),
    ),
    hidden: views.filter((view) => view.hidden).map((view) => view.azimuth),
  };
}

interface PairCell {
  readonly label: string;
  readonly row: number;
  readonly column: number;
  readonly base: string | null;
  readonly tree: string;
  readonly box: Box;
}

async function writePairs(cells: readonly PairCell[], file: string): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const url = async (path: string | null): Promise<string | null> =>
      path === null ? null : `data:image/png;base64,${(await readFile(path)).toString('base64')}`;
    const rows = await Promise.all(
      cells.map(async (cell) => ({
        label: cell.label,
        row: cell.row,
        column: cell.column,
        base: await url(cell.base),
        tree: (await url(cell.tree)) ?? '',
        box: cell.box,
      })),
    );
    const data = await page.evaluate(
      async ({ list, side }) => {
        const label = 28;
        const columns = Math.max(...list.map((cell) => cell.column)) + 1;
        const lines = Math.max(...list.map((cell) => cell.row)) + 1;
        const pair = list.some((cell) => cell.base !== null) ? 2 : 1;
        const canvas = document.createElement('canvas');
        canvas.width = columns * side * pair;
        canvas.height = lines * (side + label);
        const context = canvas.getContext('2d');
        if (!context) {
          return '';
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const load = async (source: string): Promise<HTMLImageElement> => {
          const image = new Image();
          image.src = source;
          await image.decode();
          return image;
        };
        for (const cell of list) {
          const top = cell.row * (side + label);
          const left = cell.column * side * pair;
          context.fillStyle = '#000000';
          context.font = '16px sans-serif';
          context.fillText(cell.label, left + 6, top + 20);
          const { x, y, side: crop } = cell.box;
          const sources = pair === 2 ? [cell.base, cell.tree] : [cell.tree];
          for (const [k, source] of sources.entries()) {
            if (source) {
              context.drawImage(
                await load(source),
                x,
                y,
                crop,
                crop,
                left + k * side,
                top + label,
                side,
                side,
              );
            }
          }
        }
        return canvas.toDataURL('image/png');
      },
      { list: rows, side: CELL_SIDE },
    );
    const png = Buffer.from(data.replace(/^data:image\/png;base64,/, ''), 'base64');
    await writeFile(`${file}.webp`, await toWebp(browser, png));
    const what = cells.some((cell) => cell.base !== null)
      ? 'pairs, the base on the left of each pair'
      : 'crops of the working tree';
    console.log(`${file}.webp: ${cells.length} ${what}`);
  } finally {
    await browser.close();
  }
}

interface PlannedFrame {
  readonly frame: Frame;
  readonly views: FrameViews;
  readonly out: string;
  readonly done: boolean;
}

function atText(source: RoleSource | undefined, species: string): string {
  const many = speciesItems().filter((item) => item.species === species).length > 1;
  return source?.kind === 'player' && (many || source.recast)
    ? `${species}:${source.instrument}`
    : species;
}

/**
 * One time renders into the folder of its time, and more times render into the folder of the demo,
 * which `close-views` splits into the same folders of the times (`playTimeDir()`).
 */
async function renderFrames(
  plans: readonly PlannedFrame[],
  folder: (demo: DemoId) => string,
  species: string,
  base: string | null,
  recast: string | null,
): Promise<void> {
  const demos = [...new Set(plans.map((plan) => plan.frame.demo))];
  for (const demo of demos) {
    const own = plans.filter((plan) => plan.frame.demo === demo);
    const azimuths = [...new Set(own.flatMap((plan) => plan.views.azimuths))];
    const times = own.flatMap((plan) => ['--time', String(plan.frame.time)]);
    const [single] = own;
    const out = own.length === 1 && single ? single.out : folder(demo);
    console.log(`${demo}: ${own.length} frames from one build of each tree into ${out}`);
    await runChild(
      'pnpm',
      [
        'close-views',
        'play',
        out,
        '--demo',
        demo,
        ...times,
        '--at',
        species,
        ...azimuths.flatMap((a) => ['--azimuth', String(a)]),
        ...(base === null ? [] : ['--base', base]),
        ...(recast === null ? [] : ['--recast', recast]),
      ],
      ROOT,
    );
  }
}

export async function renderViews(
  reports: readonly RoleRun[],
  rows: readonly GateRow[],
  options: CheckArgs,
  parts: GateParts,
): Promise<void> {
  const dir = options.views ?? '';
  await mkdir(dir, { recursive: true });
  for (const { role, tree } of reports) {
    const source = findRole(role);
    const species = source ? roleSpecies(source)[0] : undefined;
    if (!tree || species === undefined) {
      continue;
    }
    const own = rows.filter((row) => row.role === role);
    const sides = (['L', 'R'] as const).filter(
      (side) => options.viewsAll || own.some((r) => r.side === side && r.verdict === 'FAIL'),
    );
    if (sides.length === 0) {
      continue;
    }
    const worst = sides.flatMap((side) => {
      const failing = own.filter((r) => r.side === side && r.verdict === 'FAIL');
      const frame = worstFrame(
        tree,
        failing.length > 0 ? failing : own.filter((r) => r.side === side),
        parts,
      );
      return frame ? [frame] : [];
    });
    const first = worst[0];
    const frames = [...worst, ...(first ? await noteFrames(role, first.demo) : [])]
      .map(frameInDemo)
      .filter(
        (frame, i, all) =>
          all.findIndex((f) => f.demo === frame.demo && Math.abs(f.time - frame.time) < 0.5) === i,
      );
    const planned: PlannedFrame[] = [];
    for (const frame of frames) {
      const views = await frameViews(role, frame, sides, parts);
      if (views.hidden.length > 0) {
        console.log(
          `A stand or another player hides an arm at the azimuths ${views.hidden.join(', ')}.`,
        );
      }
      const out = playTimeDir(join(dir, `${role}-${frame.demo}`), frame.time);
      const name = subjectName(shotSubject(atText(source, species)));
      const cameras = views.azimuths.map((azimuth) => `at-${name}-az${azimuth}`);
      const prefixes = options.base === null ? ['play-'] : ['play-', 'play-base-'];
      const files = cameras.flatMap((camera) =>
        prefixes.map((prefix) => join(out, `${prefix}${camera}.png`)),
      );
      console.log(`${role}: ${frame.reason} at ${frame.demo} ${frame.time} s into ${out}`);
      const done = files.every((file) => existsSync(file));
      if (done) {
        console.log(`${out} holds the frames of an earlier run, so the tool renders none.`);
      }
      planned.push({ frame, views, out, done });
    }
    await renderFrames(
      planned.filter((plan) => !plan.done),
      (demo) => join(dir, `${role}-${demo}`),
      atText(source, species),
      options.base,
      source?.kind === 'player' && source.recast ? role : null,
    );
    for (const { frame, views, out } of planned) {
      const cells: PairCell[] = [];
      for (const [row, side] of sides.entries()) {
        for (const [column, azimuth] of views.azimuths.entries()) {
          const box = views.boxes.get(side)?.[column];
          if (box) {
            const camera = `at-${subjectName(shotSubject(atText(source, species)))}-az${azimuth}`;
            cells.push({
              row,
              column,
              label: `${side}, ${frame.reason}, ${frame.demo} ${frame.time} s, azimuth ${azimuth}`,
              base: options.base === null ? null : join(out, `play-base-${camera}.png`),
              tree: join(out, `play-${camera}.png`),
              box,
            });
          }
        }
      }
      if (cells.length > 0) {
        await writePairs(cells, join(dir, `${role}-${frame.demo}-${frame.time.toFixed(2)}-arms`));
      }
    }
  }
}
