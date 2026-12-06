import { Light, Mesh, Points, ShaderMaterial, SkinnedMesh, Texture } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';

import { depthGeometryOf } from './shared-corners.ts';

/** Returns the material list of a mesh or points object as an array. */
export function materialsOf(object: Mesh | Points): readonly Material[] {
  return Array.isArray(object.material) ? object.material : [object.material];
}

/**
 * Frees the GPU resources of `root` and of all its children, except the materials in `keep`.
 * Players of one kind share one geometry. A pianist has a geometry of its own that shares all
 * attributes except the positions with the other pianists of its model: the dispose of the first
 * such geometry frees the shared buffers, and each later dispose frees its positions and its
 * morph texture. The object stays usable as a JavaScript object, but it must not render again.
 */
export function disposeTree(root: Object3D, keep: ReadonlySet<Material> = new Set()): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Points) {
      geometries.add(object.geometry);
      for (const material of materialsOf(object)) {
        if (!keep.has(material)) {
          materials.add(material);
        }
      }
    }
    if (object instanceof SkinnedMesh) {
      object.skeleton.dispose();
    }
    if (object instanceof Light) {
      object.dispose();
    }
  });
  for (const geometry of geometries) {
    geometry.dispose();
    depthGeometryOf(geometry)?.dispose();
  }
  for (const material of materials) {
    if (material instanceof ShaderMaterial) {
      for (const uniform of Object.values(material.uniforms)) {
        if (uniform.value instanceof Texture) {
          uniform.value.dispose();
        }
      }
    }
    material.dispose();
  }
}
