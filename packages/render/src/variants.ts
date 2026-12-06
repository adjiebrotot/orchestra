import {
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  SkinnedMesh,
} from 'three';
import type { BufferGeometry, Material, MaterialEventMap, Object3D, RenderItem } from 'three';

import { depthGeometryOf } from './shared-corners.ts';

declare module 'three' {
  interface Material<TEventMap extends MaterialEventMap = MaterialEventMap> {
    /**
     * Set by three.js and used by its render list, but not declared in the types of three.js.
     */
    readonly id: number;
  }
}

/**
 * Gives the program variant of a mesh (design 4.5): the parts of a mesh that select its shader
 * program in three.js. three.js keeps one current program for each material, so meshes of two
 * variants that share a material trigger `WebGLRenderer.getProgram()` on each variant switch.
 */
function programVariant(mesh: Mesh): string {
  const geometry = mesh.geometry;
  const morphs = geometry.morphAttributes;
  const attributes = Object.entries(geometry.attributes)
    .map(([name, attribute]) => `${name}${attribute.itemSize}`)
    .toSorted()
    .join(',');
  return [
    mesh instanceof SkinnedMesh ? 'skin' : 'rigid',
    morphs['position']?.length ?? 0,
    morphs['normal']?.length ?? 0,
    morphs['color']?.length ?? 0,
    attributes,
  ].join(':');
}

function writesDepth(object: Object3D): object is Mesh {
  if (!(object instanceof Mesh)) {
    return false;
  }
  const own: readonly Material[] = Array.isArray(object.material)
    ? object.material
    : [object.material];
  return own.every((material) => material.depthWrite);
}

interface DepthMesh {
  readonly mesh: Mesh;
  readonly depth: MeshBasicMaterial;
  /** The depth geometry (`depthGeometryOf()`), or `null` to keep its geometry. */
  readonly geometry: BufferGeometry | null;
  readonly full: BufferGeometry;
  /** The depth material once for each material of a mesh with a list of materials. */
  list: MeshBasicMaterial[];
}

function depthMesh(mesh: Mesh, depth: MeshBasicMaterial): DepthMesh {
  return { mesh, depth, geometry: depthGeometryOf(mesh.geometry), full: mesh.geometry, list: [] };
}

/**
 * Keeps one copy of the shared, shadow, and depth materials for each program variant of the
 * players (design 4.5), so no draw looks up a program again ({@link programVariant}).
 */
export class VariantMaterials {
  readonly #shared: readonly MeshStandardMaterial[];
  readonly #copies = new Map<string, MeshStandardMaterial[]>();
  readonly #sharedIds = new WeakMap<Material, number>();
  readonly #shadows = new Map<string, MeshDepthMaterial>();
  readonly #depths = new Map<string, MeshBasicMaterial>();
  #depthMeshes: DepthMesh[] = [];
  readonly #own: (Material | Material[])[] = [];

  constructor(shared: readonly MeshStandardMaterial[]) {
    this.#shared = shared;
  }

  /**
   * Sorts the opaque draws as `painterSortStable()` of three.js does, with the id of the shared
   * material first so the props draw before the players and the players of one copy draw
   * together. With the copies in the order of their ids before the props, two draws at one depth
   * came in the other order and 1 or 2 pixels of a frozen frame changed by up to 14 of 255.
   */
  readonly opaqueSort = (a: RenderItem, b: RenderItem): number => {
    if (a.groupOrder !== b.groupOrder) {
      return a.groupOrder - b.groupOrder;
    }
    if (a.renderOrder !== b.renderOrder) {
      return a.renderOrder - b.renderOrder;
    }
    const idA = this.#sharedIds.get(a.material) ?? a.material.id;
    const idB = this.#sharedIds.get(b.material) ?? b.material.id;
    if (idA !== idB) {
      return idA - idB;
    }
    if (a.material.id !== b.material.id) {
      return a.material.id - b.material.id;
    }
    if (a.materialVariant !== b.materialVariant) {
      return a.materialVariant - b.materialVariant;
    }
    if (a.z !== b.z) {
      return a.z - b.z;
    }
    return a.id - b.id;
  };

  get copies(): MeshStandardMaterial[] {
    return [...this.#copies.values()].flat();
  }

  /**
   * Gives each player mesh the copy of its material for its variant, and a `customDepthMaterial`
   * for the shadow maps.
   */
  assign(meshes: readonly Mesh[]): void {
    for (const mesh of meshes) {
      const own = this.#ownOf(mesh);
      const variant = `${programVariant(mesh)}:${own.map((material) => material.id).join(',')}`;
      let copies = this.#copies.get(variant);
      if (!copies) {
        copies = own.map((material) => {
          const copy = material.clone();
          // The patch of `createMaterials()` is an arrow function that reads no `this`. The copy
          // keeps the same function, so its program key (the source text of the patch) is the key
          // of the shared material, and it takes the compiled program of the shared material. The
          // copy also keeps the program key and the draw hook of a material with a color map.
          // oxlint-disable-next-line typescript/unbound-method -- see the comment above.
          copy.onBeforeCompile = material.onBeforeCompile;
          // oxlint-disable-next-line typescript/unbound-method -- see the comment above.
          copy.customProgramCacheKey = material.customProgramCacheKey;
          // oxlint-disable-next-line typescript/unbound-method -- see the comment above.
          copy.onBeforeRender = material.onBeforeRender;
          this.#sharedIds.set(copy, material.id);
          return copy;
        });
        this.#copies.set(variant, copies);
      }
      mesh.material = [...copies];
      let shadow = this.#shadows.get(variant);
      if (!shadow) {
        shadow = new MeshDepthMaterial();
        this.#shadows.set(variant, shadow);
      }
      mesh.customDepthMaterial = shadow;
    }
  }

  #ownOf(mesh: Mesh): readonly MeshStandardMaterial[] {
    const own: readonly Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const standard = own.filter((material) => material instanceof MeshStandardMaterial);
    return standard.length === own.length ? standard : this.#shared;
  }

  useScene(scene: Object3D): void {
    const meshes: DepthMesh[] = [];
    scene.traverse((object) => {
      if (writesDepth(object)) {
        meshes.push(depthMesh(object, this.#depthOf(object)));
      }
    });
    this.#depthMeshes = meshes;
  }

  /**
   * Draws a depth pass with the depth material of each variant in place of
   * `Scene.overrideMaterial`.
   */
  renderDepth(draw: () => void): void {
    this.#swapDepth(this.#depthMeshes, this.#own, draw);
  }

  /**
   * Runs `draw` with the depth material of each variant on `object`. The build of a new scene
   * compiles the programs of its depth passes with it (design 7.2).
   */
  renderDepthOf(object: Object3D, draw: () => void): void {
    const meshes: DepthMesh[] = [];
    object.traverse((child) => {
      if (writesDepth(child)) {
        meshes.push(depthMesh(child, this.#depthOf(child)));
      }
    });
    this.#swapDepth(meshes, [], draw);
  }

  #swapDepth(meshes: readonly DepthMesh[], own: (Material | Material[])[], draw: () => void): void {
    own.length = 0;
    for (const entry of meshes) {
      const material = entry.mesh.material;
      own.push(material);
      if (entry.geometry) {
        entry.mesh.geometry = entry.geometry;
      }
      if (Array.isArray(material)) {
        if (entry.list.length !== material.length) {
          entry.list = material.map(() => entry.depth);
        }
        entry.mesh.material = entry.list;
      } else {
        entry.mesh.material = entry.depth;
      }
    }
    try {
      draw();
    } finally {
      for (let i = 0; i < meshes.length; i++) {
        const entry = meshes[i];
        const material = own[i];
        if (!entry) {
          continue;
        }
        if (material) {
          entry.mesh.material = material;
        }
        if (entry.geometry) {
          entry.mesh.geometry = entry.full;
        }
      }
      own.length = 0;
    }
  }

  #depthOf(mesh: Mesh): MeshBasicMaterial {
    const variant = programVariant(mesh);
    let material = this.#depths.get(variant);
    if (!material) {
      material = new MeshBasicMaterial({ colorWrite: false });
      this.#depths.set(variant, material);
    }
    return material;
  }
}
