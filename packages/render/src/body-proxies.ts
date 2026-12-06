import { BufferAttribute, BufferGeometry, Mesh } from 'three';

import type { PlacedBox } from '@pawchestra/core/models/footprint.ts';

/** The corners of a unit box, as signs of the x, y, and z half sizes. */
const CORNERS = [
  [-1, 0, -1],
  [1, 0, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [-1, 1, 1],
] as const;

/** The 12 triangles of a box, as indexes of {@link CORNERS}. */
const TRIANGLES = [
  [0, 1, 2],
  [0, 2, 3],
  [4, 6, 5],
  [4, 7, 6],
  [0, 4, 5],
  [0, 5, 1],
  [3, 2, 6],
  [3, 6, 7],
  [0, 3, 7],
  [0, 7, 4],
  [1, 5, 6],
  [1, 6, 2],
] as const;

/**
 * Makes one mesh from the boxes of the bodies of the players (`layoutObstacles()`): the proxies
 * that give the floor near a body its contact occlusion in the bake (`scene/stage-bake.ts`). The
 * boxes are in the stage axes, so the mesh has the identity matrix. The mesh never draws in a
 * frame: only the bake reads it.
 *
 * @param boxes The placed boxes of the bodies.
 * @returns The mesh, or `null` with no box.
 */
export function bodyProxyMesh(boxes: readonly PlacedBox[]): Mesh | null {
  if (boxes.length === 0) {
    return null;
  }
  const positions = new Float32Array(boxes.length * TRIANGLES.length * 9);
  let at = 0;
  for (const box of boxes) {
    const corner = (index: number): [number, number, number] => {
      const [sx, sy, sz] = CORNERS[index] ?? [0, 0, 0];
      const x = sx * box.halfX;
      const z = sz * box.halfZ;
      // The box turns in the plane of the stage top: its x axis is (cos, -sin), its z axis (sin, cos).
      return [
        box.x + x * box.cos + z * box.sin,
        box.minY + sy * (box.maxY - box.minY),
        box.z - x * box.sin + z * box.cos,
      ];
    };
    for (const triangle of TRIANGLES) {
      for (const index of triangle) {
        positions.set(corner(index), at);
        at += 3;
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  const mesh = new Mesh(geometry);
  mesh.name = 'body-proxies';
  mesh.frustumCulled = false;
  return mesh;
}
