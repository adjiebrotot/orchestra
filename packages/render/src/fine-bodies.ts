import { MathUtils } from 'three';
import type { BufferGeometry, PerspectiveCamera, SkinnedMesh } from 'three';

import type { Steps } from '@pawchestra/core/score/steps.ts';
import { loadBodyUvs } from './body-uvs.ts';
import { createFineGeometrySteps } from './fine-body.ts';
import { bodyCornersOf, bodyTextureOf, finePlayerGeometry, sharedGeometryOf } from './player.ts';
import { depthGeometryOf } from './shared-corners.ts';

/**
 * The switch between the two meshes of a body (design 4.4, fine bodies). The lengths are in
 * meters.
 */
const FINE_BODY = {
  /** The middle of a player above its place, and the distance from there to its near side. */
  middle: 0.7,
  near: 0.45,
  /** A fine body turns coarse again below this share of the size at which it turned fine. */
  keep: 0.85,
} as const;

interface FinePlayer {
  readonly mesh: SkinnedMesh;
  readonly coarse: BufferGeometry;
  readonly fine: BufferGeometry;
}

/**
 * The fine meshes of the bodies of one layout (design 4.4). They build after the first frame, and
 * each frame shows the fine mesh of a player that is large in the picture.
 */
export class FineBodies {
  readonly #meshes: readonly SkinnedMesh[];
  readonly #players: FinePlayer[] = [];
  #started = false;
  #ready = false;

  constructor(meshes: readonly SkinnedMesh[]) {
    this.#meshes = meshes;
  }

  /** True when the build started. A build that ended early does not start again. */
  get started(): boolean {
    return this.#started;
  }

  /** True when each body has its fine mesh. */
  get ready(): boolean {
    return this.#ready;
  }

  /**
   * Builds the fine mesh of each model in steps (design 7.2). `warm` draws a mesh one time out of
   * the picture, so that the upload of its buffers holds up no frame.
   */
  *buildSteps(warm: (mesh: SkinnedMesh) => Steps<undefined>): Steps<undefined> {
    this.#started = true;
    const byModel = new Map<BufferGeometry, BufferGeometry>();
    for (const mesh of this.#meshes) {
      const shared = sharedGeometryOf(mesh);
      let fine = byModel.get(shared);
      if (!fine) {
        const texture = bodyTextureOf(mesh);
        if (texture) {
          yield loadBodyUvs(texture);
        }
        fine = yield* createFineGeometrySteps(shared, bodyCornersOf(mesh));
        byModel.set(shared, fine);
      }
      const coarse = mesh.geometry;
      const own = finePlayerGeometry(mesh, fine);
      const known = this.#players.some((player) => player.fine === own);
      this.#players.push({ mesh, coarse, fine: own });
      if (!known) {
        mesh.geometry = own;
        yield* warm(mesh);
      }
    }
    this.#ready = true;
    return undefined;
  }

  /**
   * Shows the fine mesh of each player whose size in the picture is at least `pixels` for each
   * meter. `height` is the height of the picture in pixels.
   */
  select(camera: PerspectiveCamera, height: number, pixels: number): void {
    const scale = height / (2 * Math.tan((camera.fov * MathUtils.DEG2RAD) / 2));
    const { x, y, z } = camera.position;
    for (const { mesh, coarse, fine } of this.#players) {
      const place = mesh.position;
      const distance = Math.hypot(x - place.x, y - place.y - FINE_BODY.middle, z - place.z);
      const size = scale / Math.max(0.1, distance - FINE_BODY.near);
      const least = mesh.geometry === fine ? pixels * FINE_BODY.keep : pixels;
      mesh.geometry = size >= least ? fine : coarse;
    }
  }

  /** Shows the coarse mesh of each player, for example in the wireframe mode. */
  showCoarse(): void {
    for (const { mesh, coarse } of this.#players) {
      mesh.geometry = coarse;
    }
  }

  /** Frees the fine meshes. The coarse meshes stay on the players. */
  dispose(): void {
    this.showCoarse();
    for (const { fine } of this.#players) {
      depthGeometryOf(fine)?.dispose();
      fine.dispose();
    }
    this.#players.length = 0;
  }
}
