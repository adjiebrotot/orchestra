import { Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';

/**
 * The share of the corners of a paw that lie within its girth ({@link pawGirth}), so that a
 * single far corner, such as the tip of a claw, does not count.
 */
const GIRTH_SHARE = 0.9;

function shareOf(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

/**
 * Gives the girth of a paw in the bind pose, in meters (design 5.3, "Grip clearance from the
 * girth").
 */
export function pawGirth(model: PlayerModel, side: 'L' | 'R'): number {
  const at = (bone: 'forearm' | 'hand'): Vector3 =>
    new Vector3(...(model.skeleton.positions[boneIndex(`${bone}${side}`)] ?? [0, 0, 0]));
  const wrist = at('hand');
  const axis = wrist.clone().sub(at('forearm')).normalize();

  const paw = new Set([boneIndex(`hand${side}`), boneIndex(`fingers${side}`)]);
  const { positions, bones } = model.mesh;
  const point = new Vector3();
  const distances: number[] = [];
  for (let c = 0; c < bones.length; c++) {
    if (paw.has(bones[c] ?? -1)) {
      point.fromArray(positions, c * 3).sub(wrist);
      distances.push(point.addScaledVector(axis, -point.dot(axis)).length());
    }
  }
  return shareOf(distances, GIRTH_SHARE);
}

/** The start of the wrist end of a forearm, as a share of the way from the elbow to the wrist. */
const WRIST_END = 0.8;

/**
 * Gives the girth of the wrist end of a forearm in the bind pose, in meters (design 5.3, "Wrist
 * clearance from the girth").
 */
export function wristGirth(model: PlayerModel, side: 'L' | 'R'): number {
  const at = (bone: 'forearm' | 'hand'): Vector3 =>
    new Vector3(...(model.skeleton.positions[boneIndex(`${bone}${side}`)] ?? [0, 0, 0]));
  const elbow = at('forearm');
  const axis = at('hand').sub(elbow);
  const length = axis.length();
  axis.normalize();

  const forearm = boneIndex(`forearm${side}`);
  const { positions, bones } = model.mesh;
  const point = new Vector3();
  const distances: number[] = [];
  for (let c = 0; c < bones.length; c++) {
    if (bones[c] === forearm) {
      point.fromArray(positions, c * 3).sub(elbow);
      const along = point.dot(axis);
      if (along >= WRIST_END * length) {
        distances.push(point.addScaledVector(axis, -along).length());
      }
    }
  }
  return shareOf(distances, GIRTH_SHARE);
}

/** The depth of the pads of a paw below its bones, in meters. */
export interface PawPads {
  readonly palm: number;
  readonly fingers: number;
}

/**
 * Gives the depth of the pads of a paw in the bind pose, in meters (design 5.3, "Left paw on the
 * neck"). The paw of the bind pose hangs, with the palm inward.
 */
export function pawPads(model: PlayerModel, side: 'L' | 'R'): PawPads {
  const inward = side === 'L' ? 1 : -1;
  const { positions, bones } = model.mesh;
  const depthOf = (bone: 'hand' | 'fingers'): number => {
    const index = boneIndex(`${bone}${side}`);
    const line = model.skeleton.positions[index]?.[0] ?? 0;
    const depths: number[] = [];
    for (let c = 0; c < bones.length; c++) {
      if (bones[c] === index) {
        depths.push(inward * ((positions[c * 3] ?? 0) - line));
      }
    }
    return Math.max(0, shareOf(depths, GIRTH_SHARE));
  };
  return { palm: depthOf('hand'), fingers: depthOf('fingers') };
}
