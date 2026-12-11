import { MeshBasicMaterial, MeshNormalMaterial } from 'three';
import type { SkinnedMesh } from 'three';

import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import type { GalleryProbe } from './items.ts';

/**
 * Applies a probe of the query `probe` to the body of a player (design 7.1). The triangles of a
 * body come first in the mesh (`bodyRenderMesh()`), so `colors` and `normals` keep the instrument
 * as it is.
 */
export function applyProbe(mesh: SkinnedMesh, model: PlayerModel, probe: GalleryProbe): void {
  if (probe === 'noshadow') {
    mesh.receiveShadow = false;
    return;
  }

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const material =
    probe === 'colors'
      ? new MeshBasicMaterial({ vertexColors: true, toneMapped: false })
      : new MeshNormalMaterial();
  const { geometry } = mesh;
  const corners = geometry.index?.count ?? geometry.getAttribute('position').count;
  const body = Math.min(corners, model.bodyRig.mesh.corners.length);
  geometry.clearGroups();
  geometry.addGroup(0, body, materials.length);
  if (body < corners) {
    geometry.addGroup(body, corners - body, 0);
  }
  mesh.material = [...materials, material];
}
