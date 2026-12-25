import { FINISHES, FINISH_ORDER } from './mesh.ts';
import type { MeshData } from './mesh.ts';

/** In meters. Absorbs float differences of a few micrometers across seams. */
const WELD_STEP = 1e-4;

/** Corners welded by position, even across seams between bones (design 4.4). */
interface Welds {
  /** Offsets into `corners`: vertex `v` owns `start[v]` to `start[v + 1] - 1`. */
  readonly start: Uint32Array;
  readonly corners: Uint32Array;
}

export function weldCorners(mesh: MeshData): Welds {
  const cornerCount = mesh.bones.length;
  const vertexOf = new Uint32Array(cornerCount);
  const p = mesh.positions;
  // Open hash table: each slot holds vertex index + 1, or 0 when free.
  let size = 1;
  while (size < cornerCount * 2) {
    size *= 2;
  }
  const slots = new Uint32Array(size);
  const grid = new Int32Array(cornerCount * 3);
  let vertexCount = 0;
  for (let c = 0; c < cornerCount; c++) {
    const x = Math.round((p[c * 3] ?? 0) / WELD_STEP);
    const y = Math.round((p[c * 3 + 1] ?? 0) / WELD_STEP);
    const z = Math.round((p[c * 3 + 2] ?? 0) / WELD_STEP);
    let slot =
      (Math.imul(x, 73_856_093) ^ Math.imul(y, 19_349_663) ^ Math.imul(z, 83_492_791)) & (size - 1);
    for (;;) {
      const entry = slots[slot] ?? 0;
      if (entry === 0) {
        grid[vertexCount * 3] = x;
        grid[vertexCount * 3 + 1] = y;
        grid[vertexCount * 3 + 2] = z;
        vertexCount++;
        slots[slot] = vertexCount;
        vertexOf[c] = vertexCount - 1;
        break;
      }
      const v = entry - 1;
      if (grid[v * 3] === x && grid[v * 3 + 1] === y && grid[v * 3 + 2] === z) {
        vertexOf[c] = v;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  const start = new Uint32Array(vertexCount + 1);
  for (const vertex of vertexOf) {
    start[vertex + 1] = (start[vertex + 1] ?? 0) + 1;
  }
  for (let v = 0; v < vertexCount; v++) {
    start[v + 1] = (start[v + 1] ?? 0) + (start[v] ?? 0);
  }
  const fill = start.slice(0, vertexCount);
  const corners = new Uint32Array(cornerCount);
  for (let c = 0; c < cornerCount; c++) {
    const vertex = vertexOf[c] ?? 0;
    const at = fill[vertex] ?? 0;
    corners[at] = c;
    fill[vertex] = at + 1;
  }
  return { start, corners };
}

interface FaceData {
  /** Unit normal per triangle, or (0, 0, 0) for zero area. */
  readonly normals: Float32Array;
  /** Corner angle in radians times the area of the face in square meters. */
  readonly weights: Float32Array;
}

function faceData(mesh: MeshData): FaceData {
  const p = mesh.positions;
  const triangleCount = mesh.finishes.length;
  const normals = new Float32Array(triangleCount * 3);
  const weights = new Float32Array(triangleCount * 3);
  for (let t = 0; t < triangleCount; t++) {
    const i = t * 9;
    const ax = p[i] ?? 0;
    const ay = p[i + 1] ?? 0;
    const az = p[i + 2] ?? 0;
    const ux = (p[i + 3] ?? 0) - ax;
    const uy = (p[i + 4] ?? 0) - ay;
    const uz = (p[i + 5] ?? 0) - az;
    const wx = (p[i + 6] ?? 0) - ax;
    const wy = (p[i + 7] ?? 0) - ay;
    const wz = (p[i + 8] ?? 0) - az;
    const nx = uy * wz - uz * wy;
    const ny = uz * wx - ux * wz;
    const nz = ux * wy - uy * wx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (length > 0) {
      normals[t * 3] = nx / length;
      normals[t * 3 + 1] = ny / length;
      normals[t * 3 + 2] = nz / length;
    }
    for (let k = 0; k < 3; k++) {
      const o = i + k * 3;
      const b = i + ((k + 1) % 3) * 3;
      const c = i + ((k + 2) % 3) * 3;
      const ex = (p[b] ?? 0) - (p[o] ?? 0);
      const ey = (p[b + 1] ?? 0) - (p[o + 1] ?? 0);
      const ez = (p[b + 2] ?? 0) - (p[o + 2] ?? 0);
      const fx = (p[c] ?? 0) - (p[o] ?? 0);
      const fy = (p[c + 1] ?? 0) - (p[o + 1] ?? 0);
      const fz = (p[c + 2] ?? 0) - (p[o + 2] ?? 0);
      const lengths = Math.sqrt((ex * ex + ey * ey + ez * ez) * (fx * fx + fy * fy + fz * fz));
      weights[t * 3 + k] =
        lengths > 0
          ? length * Math.acos(Math.min(1, Math.max(-1, (ex * fx + ey * fy + ez * fz) / lengths)))
          : 0;
    }
  }
  return { normals, weights };
}

/** In the order of {@link FINISH_ORDER}. */
const CREASE_COSINES = FINISH_ORDER.map((finish) =>
  Math.cos((FINISHES[finish].crease * Math.PI) / 180),
);

/**
 * Crease normals per corner (design 4.5, materials). A large face counts more than a small face,
 * so a narrow bevel shades as a round edge and the wide faces beside it stay flat.
 */
function creaseNormals(mesh: MeshData, welds: Welds, data: FaceData): Float32Array {
  const { normals: faces, weights } = data;
  const out = new Float32Array(mesh.bones.length * 3);
  const vertexCount = welds.start.length - 1;
  for (let v = 0; v < vertexCount; v++) {
    const first = welds.start[v] ?? 0;
    const end = welds.start[v + 1] ?? 0;
    for (let i = first; i < end; i++) {
      const corner = welds.corners[i] ?? 0;
      const own = Math.floor(corner / 3);
      const ox = faces[own * 3] ?? 0;
      const oy = faces[own * 3 + 1] ?? 0;
      const oz = faces[own * 3 + 2] ?? 0;
      const finishCrease = CREASE_COSINES[mesh.finishes[own] ?? 0] ?? 1;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let j = first; j < end; j++) {
        const other = welds.corners[j] ?? 0;
        const face = Math.floor(other / 3);
        const fx = faces[face * 3] ?? 0;
        const fy = faces[face * 3 + 1] ?? 0;
        const fz = faces[face * 3 + 2] ?? 0;
        if (other === corner || ox * fx + oy * fy + oz * fz >= finishCrease - 1e-6) {
          const weight = weights[other] ?? 0;
          sx += fx * weight;
          sy += fy * weight;
          sz += fz * weight;
        }
      }
      let length = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (length === 0) {
        [sx, sy, sz] = ox !== 0 || oy !== 0 || oz !== 0 ? [ox, oy, oz] : [0, 1, 0];
        length = 1;
      }
      out[corner * 3] = sx / length;
      out[corner * 3 + 1] = sy / length;
      out[corner * 3 + 2] = sz / length;
    }
  }
  return out;
}

/** Calculates the crease normals of a mesh (design 4.5, materials). */
export function shadeMesh(mesh: MeshData): Float32Array {
  const welds = weldCorners(mesh);
  const data = faceData(mesh);
  return creaseNormals(mesh, welds, data);
}
