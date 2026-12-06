/**
 * Measures the sight line of each player to the conductor, and the view of the audience on each
 * player, over each demo (design 4.5, seat geometry). The probe builds the score, the layout, the
 * pose plan, and the shot plan as the app does, with no render. About 20 s for all demos.
 *
 * - Conductor: a segment goes from the eyes of each player (the middle of its eye bones, in the
 *   bind pose) to points on the head, the right paw with the baton, and the left paw of the
 *   posed conductor, at {@link CONDUCTOR_TIMES} shares of the song. The probe gives the share of
 *   the points of each part that the triangles of another item hide: a body, an instrument, a
 *   piano case, a harp, or a music stand. A music stand counts only for the head.
 * - Audience: a segment goes from the camera of the default view and of each Cinematic wide shot
 *   to points on the head of each player. The probe gives the share of the points that hide.
 *
 * The count of blocked players is a report. A round has no goal count (design 4.5, sight lines).
 *
 * Usage: pnpm sight-lines [--demo <id>]... [--json <file>] [--all]
 *
 * With no `--all`, the tool prints only the blocked players ({@link isBlocked}) and the players
 * that the audience does not see ({@link isHidden}). To probe a commit, run the tool in
 * the folder of `tools/site/base-tree.sh <ref>`.
 */
import { writeFile } from 'node:fs/promises';

import type { Bounds } from '@pawchestra/core/models/bounds.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import { boundsAround, cornerBounds } from '@pawchestra/core/models/footprint.ts';
import { layoutScene } from '@pawchestra/core/models/layout-scene.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import type { SceneLayout } from '@pawchestra/core/models/layout.ts';
import { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { buildMusicStand } from '@pawchestra/core/models/props.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import {
  eyesOf,
  pointOnStage,
  rayHitsBox,
  rayHitsTriangle,
} from '@pawchestra/core/models/sight.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { preparePoses } from '@pawchestra/core/pose/plan.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { poseSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import { PLAYING, allAudible } from '@pawchestra/core/pose/test-scene.ts';
import { posedCorner } from '@pawchestra/core/pose/test-skin.ts';
import type { Score } from '@pawchestra/core/score/types.ts';
import { cameraAt, createCameraPose } from '@pawchestra/core/shots/camera-at.ts';
import { SHOT_SEED, prepareShots } from '@pawchestra/core/shots/prepare.ts';
import { CINEMA_ASPECT, defaultView } from '@pawchestra/core/shots/view.ts';
import { demoLayout } from './demo-layout.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';

const CONDUCTOR_TIMES = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7];

const TARGET_POINTS = 40;

/** As `close-views play`. */
const VIEW_SIZE = [1600, 1000] as const;

const BLOCKED = { head: 0.1, baton: 0.25, audience: 0.25 } as const;

const HEAD_BONES: readonly BoneName[] = ['head', 'jaw', 'eyeL', 'eyeR', 'earL', 'earR'];

const BATON_BONES: readonly BoneName[] = ['handR', 'fingersR', 'baton'];

const CUE_BONES: readonly BoneName[] = ['handL', 'fingersL'];

const FIRST_INSTRUMENT_BONE = boneIndex('instrument');

type BlockerKind = 'body' | 'instrument' | 'piano' | 'harp' | 'stand' | 'conductor';

interface TriangleGroup extends Bounds {
  /** 9 numbers for each triangle, in the stage axes. */
  readonly corners: Float64Array;
}

interface Blocker extends Bounds {
  readonly label: string;
  readonly kind: BlockerKind;
  readonly player: number;
  readonly groups: readonly TriangleGroup[];
}

const GROUP_SIZE = 64;

function blockerOf(
  label: string,
  kind: BlockerKind,
  player: number,
  corners: readonly number[],
): Blocker | null {
  const count = corners.length / 9;
  if (count === 0) {
    return null;
  }
  const order = Array.from({ length: count }, (_, t) => t).toSorted(
    (a, b) =>
      (corners[a * 9] ?? 0) +
      (corners[a * 9 + 2] ?? 0) * 0.37 -
      (corners[b * 9] ?? 0) -
      (corners[b * 9 + 2] ?? 0) * 0.37,
  );
  const groups: TriangleGroup[] = [];
  for (let g = 0; g < count; g += GROUP_SIZE) {
    const ids = order.slice(g, g + GROUP_SIZE);
    const out = new Float64Array(ids.length * 9);
    ids.forEach((t, k) => {
      for (let i = 0; i < 9; i++) {
        out[k * 9 + i] = corners[t * 9 + i] ?? 0;
      }
    });
    groups.push({ ...cornerBounds(out), corners: out });
  }
  return { label, kind, player, ...boundsAround(groups), groups };
}

/**
 * `keep` tells if a triangle with this bone goes into the list. By default, each triangle goes into
 * it. The result has 9 numbers for each triangle.
 */
function meshCorners(
  mesh: MeshData,
  position: Vec3,
  facing: number,
  keep: (bone: number) => boolean = () => true,
): number[] {
  const p = mesh.positions;
  const out: number[] = [];
  for (let t = 0; t < p.length / 9; t++) {
    if (!keep(mesh.bones[t * 3] ?? 0)) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const i = t * 9 + k * 3;
      out.push(...pointOnStage([p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0], position, facing));
    }
  }
  return out;
}

function playerLabel(layout: SceneLayout, i: number): string {
  const c = layout.players[i]?.cast;
  return c ? `${c.species} ${c.instrument} s${c.seatIndex}p${c.player}` : `player ${i}`;
}

function blockersOf(layout: SceneLayout, models: ModelCache, withConductor: boolean): Blocker[] {
  const out: Blocker[] = [];
  const add = (b: Blocker | null): void => {
    if (b) {
      out.push(b);
    }
  };
  layout.players.forEach((p, i) => {
    const { species, instrument, kettles, support } = p.cast;
    const model = models.get(species, instrument, kettles, support);
    const label = playerLabel(layout, i);
    add(
      blockerOf(
        label,
        'body',
        i,
        meshCorners(model.mesh, p.position, p.facing, (b) => b < FIRST_INSTRUMENT_BONE),
      ),
    );
    let kind: BlockerKind = 'instrument';
    if (instrument === 'piano') {
      kind = 'piano';
    } else if (instrument === 'harp') {
      kind = 'harp';
    }
    add(
      blockerOf(
        `${label} (${instrument})`,
        kind,
        i,
        meshCorners(model.mesh, p.position, p.facing, (b) => b >= FIRST_INSTRUMENT_BONE),
      ),
    );
  });
  const stands = new Map<number, MeshData>();
  layout.stands.forEach((stand, i) => {
    const mesh = stands.get(stand.deskHeight) ?? buildMusicStand(stand.deskHeight);
    stands.set(stand.deskHeight, mesh);
    add(blockerOf(`stand ${i}`, 'stand', -1, meshCorners(mesh, stand.position, stand.facing)));
  });
  if (withConductor && layout.conductor) {
    const { mesh } = models.get(CONDUCTOR.species, CONDUCTOR.instrument);
    const { position, facing } = layout.conductor;
    add(blockerOf('conductor', 'conductor', -1, meshCorners(mesh, position, facing)));
  }
  return out;
}

function blockerOn(
  from: Vec3,
  to: Vec3,
  blockers: readonly Blocker[],
  skip: (b: Blocker) => boolean,
): Blocker | null {
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  for (const b of blockers) {
    if (skip(b) || !rayHitsBox(from, d, b.min, b.max)) {
      continue;
    }
    for (const g of b.groups) {
      if (!rayHitsBox(from, d, g.min, g.max)) {
        continue;
      }
      for (let i = 0; i < g.corners.length; i += 9) {
        if (rayHitsTriangle(from, d, g.corners, i)) {
          return b;
        }
      }
    }
  }
  return null;
}

function pickCorners(model: PlayerModel, bones: readonly BoneName[]): number[] {
  const ids = new Set(bones.map(boneIndex));
  const all: number[] = [];
  for (let c = 0; c < model.mesh.bones.length; c++) {
    if (ids.has(model.mesh.bones[c] ?? -1)) {
      all.push(c);
    }
  }
  const step = Math.max(1, Math.floor(all.length / TARGET_POINTS));
  return all.filter((_, k) => k % step === 0);
}

function headPoints(model: PlayerModel, position: Vec3, facing: number): Vec3[] {
  const p = model.mesh.positions;
  return pickCorners(model, HEAD_BONES).map((c) =>
    pointOnStage([p[c * 3] ?? 0, p[c * 3 + 1] ?? 0, p[c * 3 + 2] ?? 0], position, facing),
  );
}

interface PlayerSight {
  readonly player: string;
  readonly head: number;
  readonly baton: number;
  readonly cue: number;
  readonly blockers: Readonly<Record<string, number>>;
}

interface PlayerView {
  readonly player: string;
  readonly view: number;
  readonly wide: number;
  readonly by: string;
}

interface DemoSight {
  readonly demo: string;
  readonly players: number;
  readonly conductor: boolean;
  readonly sights: readonly PlayerSight[];
  readonly views: readonly PlayerView[];
}

function probeSight(
  demo: string,
  score: Score,
  models = new ModelCache(),
  layout: SceneLayout = layoutScene(score, models),
): DemoSight {
  const blockers = blockersOf(layout, models, false);
  const sights: PlayerSight[] = [];
  if (layout.conductor) {
    const plan = preparePoses(score, layout, 1, models);
    const model = models.get(CONDUCTOR.species, CONDUCTOR.instrument);
    const parts = {
      head: pickCorners(model, HEAD_BONES),
      baton: pickCorners(model, BATON_BONES),
      cue: pickCorners(model, CUE_BONES),
    };
    const buffer = createScenePose(plan);
    const audible = allAudible(score);
    const conductor = layout.conductor;
    const targets = CONDUCTOR_TIMES.map((share) => {
      const pose = poseAt(plan, share * score.durationSec, 10, PLAYING, audible, buffer).conductor;
      if (!pose) {
        throw new Error('The conductor has no pose.');
      }
      const posed = poseSkeleton(model, pose);
      const at = (c: number): Vec3 =>
        pointOnStage(posedCorner(posed, c), conductor.position, conductor.facing);
      return { head: parts.head.map(at), baton: parts.baton.map(at), cue: parts.cue.map(at) };
    });
    layout.players.forEach((p, i) => {
      const { species, instrument, kettles, support } = p.cast;
      const player = models.get(species, instrument, kettles, support);
      const eye = pointOnStage(eyesOf(player), p.position, p.facing);
      const by: Record<string, number> = {};
      const hidden = { head: 0, baton: 0, cue: 0 };
      const counts = { head: 0, baton: 0, cue: 0 };
      let total = 0;
      for (const t of targets) {
        for (const part of ['head', 'baton', 'cue'] as const) {
          for (const point of t[part]) {
            total++;
            counts[part]++;
            const b = blockerOn(
              eye,
              point,
              blockers,
              (x) => x.player === i || (x.kind === 'stand' && part !== 'head'),
            );
            if (b) {
              const key = `${b.label} [${b.kind}]`;
              by[key] = (by[key] ?? 0) + 1;
              hidden[part]++;
            }
          }
        }
      }
      sights.push({
        player: playerLabel(layout, i),
        head: hidden.head / counts.head,
        baton: hidden.baton / counts.baton,
        cue: hidden.cue / counts.cue,
        blockers: Object.fromEntries(
          Object.entries(by)
            .toSorted((a, b) => b[1] - a[1])
            .map(([k, v]) => [k, v / total]),
        ),
      });
    });
  }

  const all = blockersOf(layout, models, true);
  const cameras: Vec3[] = [];
  const shots = prepareShots(score, layout, SHOT_SEED, models);
  const buffer = createCameraPose();
  for (const shot of shots.shots) {
    if (shot.kind !== 'wide') {
      continue;
    }
    const from = Math.max(0, shot.startSec);
    const to = Math.min(score.durationSec, shot.endSec);
    const camera = cameraAt(
      shots,
      (from + to) / 2,
      PLAYING,
      { aspect: CINEMA_ASPECT, still: false },
      buffer,
    );
    cameras.push([...camera.position]);
  }
  const front = defaultView(layout.stageSide, VIEW_SIZE[0], VIEW_SIZE[1]).position;
  const views = layout.players.map((p, i): PlayerView => {
    const { species, instrument, kettles, support } = p.cast;
    const points = headPoints(
      models.get(species, instrument, kettles, support),
      p.position,
      p.facing,
    );
    const by: Record<string, number> = {};
    const share = (camera: Vec3, count: boolean): number => {
      let hidden = 0;
      for (const point of points) {
        const b = blockerOn(camera, point, all, (x) => x.player === i);
        if (b) {
          hidden++;
          if (count) {
            by[b.label] = (by[b.label] ?? 0) + 1;
          }
        }
      }
      return hidden / points.length;
    };
    const view = share(front, true);
    const wide =
      cameras.length > 0
        ? cameras.reduce((sum, c) => sum + share(c, false), 0) / cameras.length
        : 0;
    const top = Object.entries(by).toSorted((a, b) => b[1] - a[1])[0];
    return { player: playerLabel(layout, i), view, wide, by: top ? top[0] : '' };
  });
  return {
    demo,
    players: layout.players.length,
    conductor: layout.conductor !== null,
    sights,
    views,
  };
}

function isBlocked(sight: PlayerSight): boolean {
  return sight.head >= BLOCKED.head || sight.baton >= BLOCKED.baton;
}

function isHidden(view: PlayerView): boolean {
  return view.view >= BLOCKED.audience || view.wide >= BLOCKED.audience;
}

function percent(share: number): string {
  return `${(share * 100).toFixed(0)}%`;
}

export async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const demos = args.flatMap((a, i) => (args[i - 1] === '--demo' ? [a] : []));
  const jsonAt = args.indexOf('--json');
  const showAll = args.includes('--all');
  const results: DemoSight[] = [];
  for (const file of await patchedDemos()) {
    const id = file.id;
    if (demos.length > 0 && !demos.includes(id)) {
      continue;
    }
    const { score, layout, models } = demoLayout(file.bytes, `buildScore() refused ${id}`);
    const result = probeSight(id, score, models, layout);
    results.push(result);
    const blocked = result.sights
      .filter((s) => showAll || isBlocked(s))
      .toSorted((a, b) => b.head + b.baton - a.head - a.baton);
    const hidden = result.views
      .filter((v) => showAll || isHidden(v))
      .toSorted((a, b) => b.view + b.wide - a.view - a.wide);
    const blockedCount = result.sights.filter(isBlocked).length;
    const hiddenCount = result.views.filter(isHidden).length;
    console.log(
      `${id}: ${result.players} players, ${result.conductor ? `${blockedCount} blocked from the conductor` : 'no conductor'}, ${hiddenCount} hidden from the audience`,
    );
    for (const s of blocked) {
      const top = Object.entries(s.blockers)
        .slice(0, 2)
        .map(([k, v]) => `${k} ${percent(v)}`)
        .join(', ');
      console.log(
        `  sight  ${s.player.padEnd(30)} head ${percent(s.head).padStart(4)}  baton ${percent(s.baton).padStart(4)}  left paw ${percent(s.cue).padStart(4)}  ${top}`,
      );
    }
    for (const v of hidden) {
      console.log(
        `  view   ${v.player.padEnd(30)} default ${percent(v.view).padStart(4)}  wide ${percent(v.wide).padStart(4)}  ${v.by}`,
      );
    }
  }
  const players = results.reduce((n, r) => n + r.players, 0);
  const blocked = results.reduce((n, r) => n + r.sights.filter(isBlocked).length, 0);
  const hidden = results.reduce((n, r) => n + r.views.filter(isHidden).length, 0);
  console.log(
    `total: ${blocked} of ${players} players blocked from the conductor, ${hidden} hidden from the audience`,
  );
  const out = jsonAt >= 0 ? args[jsonAt + 1] : undefined;
  if (out) {
    await writeFile(out, `${JSON.stringify(results, null, 1)}\n`);
  }
}

if (import.meta.main) {
  await main();
}
