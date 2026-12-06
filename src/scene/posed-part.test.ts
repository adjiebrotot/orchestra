import { describe, expect, it } from 'vitest';

import { MathUtils, Quaternion, Vector3 } from 'three';

import { buildPlayer } from '@pawchestra/core/models/player.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { BIND_ROTATIONS } from '@pawchestra/core/pose/frames.ts';
import { posedPart } from '@pawchestra/core/pose/test-clearance.ts';
import { poseSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import type { AnimalPose } from '@pawchestra/core/pose/types.ts';
import { createMaterials } from './geometry.ts';
import { applyPose, createPlayerGeometry, createPlayerMesh } from './player.ts';

/**
 * Makes a pose that bends the right elbow forward.
 *
 * @param degrees The bend, in degrees.
 * @returns The pose, with open eyes.
 */
function bentElbow(degrees: number): AnimalPose {
  const rotations = Float32Array.from(BIND_ROTATIONS);
  new Quaternion()
    .setFromAxisAngle(new Vector3(1, 0, 0), degrees * MathUtils.DEG2RAD)
    .toArray(rotations, boneIndex('forearmR') * 4);
  return { rotations, rootOffset: [0, 0, 0], slideOffset: [0, 0, 0], blink: 0 };
}

describe('posedPart', () => {
  it('poses each corner with its two bones, as the skin of three.js does', () => {
    const model = buildPlayer('rabbit', 'violin');
    const mesh = createPlayerMesh(model, createPlayerGeometry(model), createMaterials());
    const pose = bentElbow(90);
    applyPose(mesh, pose);
    mesh.updateMatrixWorld(true);
    const part = posedPart(poseSkeleton(model, pose), ['upperArmR', 'forearmR']);

    // The triangles of the two bones, in the order of the mesh, against the vertices of three.js.
    const wanted = new Set([boneIndex('upperArmR'), boneIndex('forearmR')]);
    const firsts = [];
    for (let v = 0; v < model.mesh.bones.length; v += 3) {
      if (wanted.has(model.mesh.bones[v] ?? -1)) {
        firsts.push(v);
      }
    }
    expect(part.triangles).toHaveLength(firsts.length);
    const vertex = new Vector3();
    let largest = 0;
    let blended = 0;
    for (const [i, v] of firsts.entries()) {
      const triangle = part.triangles[i];
      for (const [k, corner] of [triangle?.a, triangle?.b, triangle?.c].entries()) {
        mesh.getVertexPosition(v + k, vertex);
        largest = Math.max(largest, vertex.distanceTo(corner ?? new Vector3()));
        if ((model.mesh.blendWeights[v + k] ?? 0) > 0.2) {
          blended++;
        }
      }
    }
    expect(blended).toBeGreaterThan(0);
    expect(largest).toBeLessThan(1e-6);
  });
});
