import { describe, expect, it } from 'vitest';

import { buildPlayer } from '@pawchestra/core/models/player.ts';
import { layoutScene } from '@pawchestra/core/models/layout-scene.ts';
import { chainFrames, posePoint } from '@pawchestra/core/pose/frames.ts';
import { createFrames } from '@pawchestra/core/pose/test-kinematics.ts';
import { scoreOf } from '@pawchestra/core/score/test-score.ts';
import { patchedDemo } from '@pawchestra/core/test-demos.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import type { AnimalPose } from '@pawchestra/core/pose/types.ts';
import { conductorPose, playingPoses } from './view-poses.ts';

/** Finds the posed place of the bind position of a bone, with the frames of the pose. */
function posed(model: PlayerModel, pose: AnimalPose, bone: BoneName) {
  const frames = chainFrames(
    model.skeleton,
    pose.rotations,
    createFrames(model.skeleton.positions.length),
  );
  const frame = frames[boneIndex(bone)];
  const bind = model.skeleton.positions[boneIndex(bone)] ?? [0, 0, 0];
  if (!frame) {
    throw new Error(`No frame for ${bone}.`);
  }
  return posePoint(frame, bind, bind);
}

describe('conductorPose', () => {
  it('raises the right wrist to the height of the head', () => {
    const model = buildPlayer('bear', 'baton');
    const pose = conductorPose(model);
    const wrist = posed(model, pose, 'handR');
    expect(wrist.y).toBeGreaterThan(model.body.positions.neck[1]);
    expect(wrist.x).toBeGreaterThan(model.body.positions.upperArmR[0]);
  });
});

describe('playingPoses', () => {
  it('gives the bowed string players of the Beethoven 9 demo their playing pose', async () => {
    const score = scoreOf((await patchedDemo('beethoven-9.mid')).bytes, 'auto');
    const poses = playingPoses(score, layoutScene(score));
    for (const key of ['rabbit violin', 'fox-red violin', 'dog cello'] as const) {
      const pose = poses.get(key);
      expect(pose, key).toBeDefined();
      // The bow arm is not in the bind pose.
      const arm = boneIndex('upperArmR') * 4;
      expect(pose?.rotations[arm + 3]).toBeLessThan(0.999);
    }
    // The violin moves forward while the player plays (design 5.3), as on the stage.
    const [x, y, z] = poses.get('fox-red violin')?.instrumentOffset ?? [0, 0, 0];
    expect(Math.hypot(x, y, z)).toBeGreaterThan(0.01);
    // The wolf plays the clarinet on the stage. The rabbit and the red fox keep the grip pose.
    expect(poses.has('wolf clarinet')).toBe(true);
    expect(poses.has('rabbit clarinet')).toBe(false);
    expect(poses.has('fox-red clarinet')).toBe(false);
  });
});
