import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Sphere, Vector3 } from 'three';

/**
 * The cloth of the stage dressing (design 4.5, cloth): a grid of particles with springs, moved by
 * Verlet steps, as the mass-spring cloth of FlagWaver (https://github.com/krikienoid/flagwaver,
 * MIT license). The values in SI units come from FlagWaver where a name says so.
 */
export const CLOTH = {
  /** The time of one step, in seconds (FlagWaver). */
  step: 1 / 60,
  /** The most steps in one frame. A longer frame drops the rest of its time. */
  maxSteps: 4,
  /**
   * The stiffness of the shear springs across each cell, from 0 to 1. A woven cloth shears with
   * little force, so a limp flag on an upright staff can drop its fly in diagonal folds.
   */
  shear: 0.08,
  /** The passes over the springs in each step (FlagWaver). */
  iterations: 2,
  /** The share of the speed that each step removes (FlagWaver). */
  damping: 0.03,
  /** The damping of the steps that settle a new cloth before its first frame. */
  settleDamping: 0.1,
  /** The time that a new cloth settles before its first frame, in seconds. */
  settleSec: 2.5,
  /** The gravity, in meters per second squared (FlagWaver). */
  gravity: 9.80665,
  /** The density of the air, in kilograms per cubic meter (FlagWaver). */
  air: 1.225,
  /** The pressure drag of a face across the wind (FlagWaver `DRAG_COEFFICIENT`). */
  drag: 0.12,
  /**
   * The drag of a face across the air at a low speed, in newtons for each square meter and each
   * meter per second. The air stops a light cloth that moves slowly, so a cloth in still air
   * comes to rest.
   */
  viscous: 0.3,
  /** The skin friction of a face along the wind, so a flag in a strong wind streams out. */
  friction: 0.02,
  /**
   * The most stretch of a row from the hoist, as a part of its rest length. The one-way springs
   * from the hoist stop the long stretch of a soft grid (FlagWaver `FixedConstraint`).
   */
  slack: 1.2,
  /** The smallest distance of a particle from a plane of {@link ClothPlan}.planes, in meters. */
  planeGap: 0.02,
  /**
   * The motion of a resting cloth, in meters each step, below which the cloth sleeps while the
   * air is still.
   */
  rest: 2e-6,
} as const;

/**
 * Gives the plan of a cloth with a fixed position (design 4.5, cloth): the edge opposite the
 * pinned edge is pinned too. A flag on a staff (a pinned column) has its fly pinned a little
 * nearer to the staff than its width, so the free top and bottom edges sag in soft curves, as a
 * cloth held at two edges. A banner (a pinned row) is held at its top and its bottom edge, as a
 * banner with a weighted hem.
 *
 * @param plan The plan with one pinned edge.
 * @param slack The share of the width that a pinned fly gives as slack.
 * @returns The plan with two pinned edges.
 */
export function fixedPlan(plan: ClothPlan, slack: number): ClothPlan {
  if (plan.pinned === 'row') {
    return { ...plan, fixed: true };
  }
  const width = plan.cols + 1;
  const start = new Float32Array(plan.start);
  for (let j = 0; j <= plan.rows; j++) {
    const h = 3 * j * width;
    for (let i = 1; i <= plan.cols; i++) {
      const n = 3 * (i + j * width);
      for (let k = 0; k < 3; k++) {
        const hoist = start[h + k] ?? 0;
        start[n + k] = hoist + ((start[n + k] ?? 0) - hoist) * (1 - slack);
      }
    }
  }
  return { ...plan, start, fixed: true };
}

/** A plane that the cloth stays in front of: a point and the unit normal to the free side. */
export interface ClothPlane {
  readonly point: Vector3;
  readonly normal: Vector3;
}

/**
 * The plan of one cloth: a grid of `(cols + 1) × (rows + 1)` particles in the axes of the mesh.
 * The particle of column `i` and row `j` has the index `i + j * (cols + 1)`.
 */
export interface ClothPlan {
  readonly cols: number;
  readonly rows: number;
  /** The flat cloth, three values for each particle. The springs keep these distances. */
  readonly flat: Float32Array;
  /** The first place of each particle. A pinned particle stays at its first place. */
  readonly start: Float32Array;
  /** The texture coordinates, two values for each particle. */
  readonly uvs: Float32Array;
  /**
   * The pinned edge: the first column (the hoist of a flag on a staff) or the first row (the top
   * of a banner, or the hoist of a flag along a wall pole).
   */
  readonly pinned: 'col' | 'row';
  /** The mass of the cloth, in kilograms per square meter. */
  readonly density: number;
  /** The stiffness of the bend springs, from 0 (soft) to 1. */
  readonly bend: number;
  /** The planes that the cloth stays in front of: a wall or the floor. */
  readonly planes: readonly ClothPlane[];
  /**
   * True to pin the edge opposite the pinned edge too, at its first places, so the cloth hangs
   * between two edges and the wind does not move it ({@link fixedPlan}).
   */
  readonly fixed: boolean;
}

/** The forces of the air on one cloth for one step, in the axes of the mesh. */
export interface ClothAir {
  /** The velocity of the wind, in meters per second. */
  readonly wind: Vector3;
  /** The strength of the small random push on each particle, in meters per second squared. */
  readonly ripple: number;
  /** The time of the ripple, in seconds. */
  readonly time: number;
}

const edge = new Vector3();
const ab = new Vector3();
const ac = new Vector3();
const normal = new Vector3();
const flow = new Vector3();
const force = new Vector3();

/**
 * One cloth of particles and springs. The springs run along the rows and the columns, across the
 * diagonals of each cell (shear), and over two cells (bend). The one-way springs run from the
 * pinned edge to the free edge, in this order.
 */
export class Cloth {
  readonly plan: ClothPlan;
  /** The places of the particles, three values for each particle. */
  readonly positions: Float32Array;
  readonly #previous: Float32Array;
  readonly #forces: Float32Array;
  /** One over the mass of each particle, 0 for a pinned particle. */
  readonly #inverse: Float32Array;
  readonly #pairs: Int32Array;
  readonly #lengths: Float32Array;
  readonly #stiffness: Float32Array;
  readonly #chain: Int32Array;
  readonly #chainLengths: Float32Array;
  readonly #triangles: Uint32Array;
  /** The area of each triangle of the flat cloth, in square meters. */
  readonly #areas: Float32Array;
  /** The particle in the middle of the cloth, for its place in the wind. */
  readonly middle: number;
  #sleeping = false;

  /**
   * Creates the cloth at its first places.
   *
   * @param plan The plan.
   */
  constructor(plan: ClothPlan) {
    this.plan = plan;
    const { cols, rows, flat, start } = plan;
    const width = cols + 1;
    const count = width * (rows + 1);
    const at = (i: number, j: number): number => i + j * width;
    this.positions = new Float32Array(start);
    this.#previous = new Float32Array(start);
    this.#forces = new Float32Array(count * 3);
    this.middle = at(Math.round(cols / 2), Math.round(rows / 2));

    const triangles: number[] = [];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        triangles.push(at(i, j), at(i, j + 1), at(i + 1, j + 1));
        triangles.push(at(i, j), at(i + 1, j + 1), at(i + 1, j));
      }
    }
    this.#triangles = new Uint32Array(triangles);
    this.#areas = new Float32Array(triangles.length / 3);
    let total = 0;
    for (let t = 0; t < this.#areas.length; t++) {
      const area = triangleArea(
        flat,
        triangles[3 * t] ?? 0,
        triangles[3 * t + 1] ?? 0,
        triangles[3 * t + 2] ?? 0,
      );
      this.#areas[t] = area;
      total += area;
    }

    const mass = Math.max(1e-6, (plan.density * total) / count);
    this.#inverse = new Float32Array(count).fill(1 / mass);
    for (let k = 0; k <= (plan.pinned === 'col' ? rows : cols); k++) {
      this.#inverse[plan.pinned === 'col' ? at(0, k) : at(k, 0)] = 0;
      if (plan.fixed) {
        this.#inverse[plan.pinned === 'col' ? at(cols, k) : at(k, rows)] = 0;
      }
    }

    const pairs: number[] = [];
    const stiffness: number[] = [];
    const spring = (a: number, b: number, k: number): void => {
      pairs.push(a, b);
      stiffness.push(k);
    };
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        if (i < cols) {
          spring(at(i, j), at(i + 1, j), 1);
        }
        if (j < rows) {
          spring(at(i, j), at(i, j + 1), 1);
        }
        if (i < cols && j < rows) {
          spring(at(i, j), at(i + 1, j + 1), CLOTH.shear);
          spring(at(i + 1, j), at(i, j + 1), CLOTH.shear);
        }
        if (plan.bend > 0 && i + 2 <= cols) {
          spring(at(i, j), at(i + 2, j), plan.bend);
        }
        if (plan.bend > 0 && j + 2 <= rows) {
          spring(at(i, j), at(i, j + 2), plan.bend);
        }
      }
    }
    this.#pairs = new Int32Array(pairs);
    this.#stiffness = new Float32Array(stiffness);
    this.#lengths = new Float32Array(stiffness.length);
    for (let s = 0; s < stiffness.length; s++) {
      this.#lengths[s] = distance(flat, pairs[2 * s] ?? 0, pairs[2 * s + 1] ?? 0);
    }

    const chain: number[] = [];
    if (plan.pinned === 'col') {
      for (let j = 0; j <= rows; j++) {
        for (let i = 0; i < cols; i++) {
          chain.push(at(i, j), at(i + 1, j));
        }
      }
    } else {
      for (let i = 0; i <= cols; i++) {
        for (let j = 0; j < rows; j++) {
          chain.push(at(i, j), at(i, j + 1));
        }
      }
    }
    this.#chain = new Int32Array(chain);
    this.#chainLengths = new Float32Array(chain.length / 2);
    for (let c = 0; c < this.#chainLengths.length; c++) {
      this.#chainLengths[c] =
        distance(flat, chain[2 * c] ?? 0, chain[2 * c + 1] ?? 0) * CLOTH.slack;
    }
  }

  /** The triangles of the grid, three particle indices for each. */
  get triangles(): Uint32Array {
    return this.#triangles;
  }

  /**
   * Moves the cloth by one step.
   *
   * @param dt The time of the step, in seconds.
   * @param air The wind and the ripple.
   * @param damping The share of the speed that the step removes.
   */
  step(dt: number, air: ClothAir, damping: number = CLOTH.damping): void {
    const still = air.wind.lengthSq() < 1e-8 && air.ripple <= 0;
    if (still && this.#sleeping) {
      return;
    }
    this.#addForces(dt, air);
    const p = this.positions;
    const q = this.#previous;
    const f = this.#forces;
    const inverse = this.#inverse;
    const keep = 1 - damping;
    const dt2 = dt * dt;
    let motion = 0;
    for (let n = 0; n < inverse.length; n++) {
      const w = inverse[n] ?? 0;
      if (w === 0) {
        continue;
      }
      for (let k = 3 * n; k < 3 * n + 3; k++) {
        const now = p[k] ?? 0;
        const next =
          now +
          (now - (q[k] ?? 0)) * keep +
          ((f[k] ?? 0) * w - (k % 3 === 1 ? CLOTH.gravity : 0)) * dt2;
        q[k] = now;
        p[k] = next;
        motion = Math.max(motion, Math.abs(next - now));
      }
    }
    for (let pass = 0; pass < CLOTH.iterations; pass++) {
      this.#relax(pass % 2 === 1);
    }
    this.#holdChain();
    this.#keepPlanes();
    this.#sleeping = still && motion < CLOTH.rest;
  }

  /**
   * Adds the forces of the air on each particle: the pressure of the wind across each triangle,
   * the friction along it, and the ripple. The wind acts on the velocity of the air relative to
   * the cloth, so the air also slows a cloth that moves in still air.
   */
  #addForces(dt: number, air: ClothAir): void {
    const p = this.positions;
    const f = this.#forces;
    f.fill(0);
    const tris = this.#triangles;
    const half = 0.5 * CLOTH.air;
    for (let t = 0; t < this.#areas.length; t++) {
      const a = tris[3 * t] ?? 0;
      const b = tris[3 * t + 1] ?? 0;
      const c = tris[3 * t + 2] ?? 0;
      ab.set(
        (p[3 * b] ?? 0) - (p[3 * a] ?? 0),
        (p[3 * b + 1] ?? 0) - (p[3 * a + 1] ?? 0),
        (p[3 * b + 2] ?? 0) - (p[3 * a + 2] ?? 0),
      );
      ac.set(
        (p[3 * c] ?? 0) - (p[3 * a] ?? 0),
        (p[3 * c + 1] ?? 0) - (p[3 * a + 1] ?? 0),
        (p[3 * c + 2] ?? 0) - (p[3 * a + 2] ?? 0),
      );
      normal.crossVectors(ab, ac);
      const twice = normal.length();
      if (twice < 1e-9) {
        continue;
      }
      normal.divideScalar(twice);
      // The velocity of the air relative to the triangle: the wind less the mean velocity of the
      // three particles.
      flow.copy(air.wind);
      this.#slowFlow(a, dt);
      this.#slowFlow(b, dt);
      this.#slowFlow(c, dt);
      const across = flow.dot(normal);
      edge.copy(flow).addScaledVector(normal, -across);
      const area = (this.#areas[t] ?? 0) / 3;
      force
        .copy(normal)
        .multiplyScalar(area * across * (half * CLOTH.drag * Math.abs(across) + CLOTH.viscous))
        .addScaledVector(edge, half * CLOTH.friction * area * edge.length());
      this.#push(a);
      this.#push(b);
      this.#push(c);
    }
    if (air.ripple > 0) {
      const count = this.#inverse.length;
      const time = air.time;
      for (let n = 0; n < count; n++) {
        const w = this.#inverse[n] ?? 0;
        if (w === 0) {
          continue;
        }
        // A force over the mass of the particle, so the ripple is an acceleration.
        const scale = air.ripple / w;
        f[3 * n] = (f[3 * n] ?? 0) + scale * Math.sin(1.3 * time + 0.71 * n);
        f[3 * n + 1] = (f[3 * n + 1] ?? 0) + 0.3 * scale * Math.cos(0.9 * time + 1.37 * n);
        f[3 * n + 2] = (f[3 * n + 2] ?? 0) + scale * Math.sin(1.7 * time + 0.53 * n + 1);
      }
    }
  }

  /**
   * Takes a third of the velocity of a particle from the relative air flow of its triangle.
   *
   * @param n The particle.
   * @param dt The time of the step, in seconds.
   */
  #slowFlow(n: number, dt: number): void {
    const p = this.positions;
    const q = this.#previous;
    const scale = 1 / (3 * dt);
    flow.x -= ((p[3 * n] ?? 0) - (q[3 * n] ?? 0)) * scale;
    flow.y -= ((p[3 * n + 1] ?? 0) - (q[3 * n + 1] ?? 0)) * scale;
    flow.z -= ((p[3 * n + 2] ?? 0) - (q[3 * n + 2] ?? 0)) * scale;
  }

  /**
   * Adds the force of the current triangle to a particle.
   *
   * @param n The particle.
   */
  #push(n: number): void {
    const f = this.#forces;
    f[3 * n] = (f[3 * n] ?? 0) + force.x;
    f[3 * n + 1] = (f[3 * n + 1] ?? 0) + force.y;
    f[3 * n + 2] = (f[3 * n + 2] ?? 0) + force.z;
  }

  /**
   * Moves the two particles of each spring toward its rest length, by their inverse masses. The
   * passes go over the springs in the two orders in turn, so the order does not push the cloth to
   * one side.
   *
   * @param backward True to go over the springs from the last.
   */
  #relax(backward: boolean): void {
    const p = this.positions;
    const inverse = this.#inverse;
    const pairs = this.#pairs;
    const lengths = this.#lengths;
    const stiffness = this.#stiffness;
    const count = lengths.length;
    for (let r = 0; r < count; r++) {
      const s = backward ? count - 1 - r : r;
      const a = pairs[2 * s] ?? 0;
      const b = pairs[2 * s + 1] ?? 0;
      const wa = inverse[a] ?? 0;
      const wb = inverse[b] ?? 0;
      const w = wa + wb;
      if (w === 0) {
        continue;
      }
      const dx = (p[3 * b] ?? 0) - (p[3 * a] ?? 0);
      const dy = (p[3 * b + 1] ?? 0) - (p[3 * a + 1] ?? 0);
      const dz = (p[3 * b + 2] ?? 0) - (p[3 * a + 2] ?? 0);
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (length < 1e-9) {
        continue;
      }
      const share = ((stiffness[s] ?? 1) * (length - (lengths[s] ?? 0))) / (length * w);
      p[3 * a] = (p[3 * a] ?? 0) + dx * share * wa;
      p[3 * a + 1] = (p[3 * a + 1] ?? 0) + dy * share * wa;
      p[3 * a + 2] = (p[3 * a + 2] ?? 0) + dz * share * wa;
      p[3 * b] = (p[3 * b] ?? 0) - dx * share * wb;
      p[3 * b + 1] = (p[3 * b + 1] ?? 0) - dy * share * wb;
      p[3 * b + 2] = (p[3 * b + 2] ?? 0) - dz * share * wb;
    }
  }

  /** Pulls each particle that is too far from its neighbor nearer to the pinned edge back. */
  #holdChain(): void {
    const p = this.positions;
    const chain = this.#chain;
    const lengths = this.#chainLengths;
    for (let c = 0; c < lengths.length; c++) {
      const a = chain[2 * c] ?? 0;
      const b = chain[2 * c + 1] ?? 0;
      if (this.#inverse[b] === 0) {
        continue;
      }
      const dx = (p[3 * b] ?? 0) - (p[3 * a] ?? 0);
      const dy = (p[3 * b + 1] ?? 0) - (p[3 * a + 1] ?? 0);
      const dz = (p[3 * b + 2] ?? 0) - (p[3 * a + 2] ?? 0);
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const most = lengths[c] ?? 0;
      if (length > most) {
        const scale = most / length;
        p[3 * b] = (p[3 * a] ?? 0) + dx * scale;
        p[3 * b + 1] = (p[3 * a + 1] ?? 0) + dy * scale;
        p[3 * b + 2] = (p[3 * a + 2] ?? 0) + dz * scale;
      }
    }
  }

  /** Moves each particle behind a plane of the plan back to the free side. */
  #keepPlanes(): void {
    const p = this.positions;
    for (const plane of this.plan.planes) {
      const { point, normal: n } = plane;
      for (let k = 0; k < p.length; k += 3) {
        const depth =
          ((p[k] ?? 0) - point.x) * n.x +
          ((p[k + 1] ?? 0) - point.y) * n.y +
          ((p[k + 2] ?? 0) - point.z) * n.z -
          CLOTH.planeGap;
        if (depth < 0) {
          p[k] = (p[k] ?? 0) - depth * n.x;
          p[k + 1] = (p[k + 1] ?? 0) - depth * n.y;
          p[k + 2] = (p[k + 2] ?? 0) - depth * n.z;
        }
      }
    }
  }
}

/**
 * Gives the distance between two particles of a list of places.
 *
 * @param list The places, three values for each particle.
 * @param a The index of one particle.
 * @param b The index of the other particle.
 * @returns The distance, in meters.
 */
function distance(list: Float32Array, a: number, b: number): number {
  return Math.hypot(
    (list[3 * b] ?? 0) - (list[3 * a] ?? 0),
    (list[3 * b + 1] ?? 0) - (list[3 * a + 1] ?? 0),
    (list[3 * b + 2] ?? 0) - (list[3 * a + 2] ?? 0),
  );
}

/**
 * Gives the area of a triangle of particles.
 *
 * @param list The places, three values for each particle.
 * @returns The area, in square meters.
 */
function triangleArea(list: Float32Array, a: number, b: number, c: number): number {
  ab.set(
    (list[3 * b] ?? 0) - (list[3 * a] ?? 0),
    (list[3 * b + 1] ?? 0) - (list[3 * a + 1] ?? 0),
    (list[3 * b + 2] ?? 0) - (list[3 * a + 2] ?? 0),
  );
  ac.set(
    (list[3 * c] ?? 0) - (list[3 * a] ?? 0),
    (list[3 * c + 1] ?? 0) - (list[3 * a + 1] ?? 0),
    (list[3 * c + 2] ?? 0) - (list[3 * a + 2] ?? 0),
  );
  return normal.crossVectors(ab, ac).length() / 2;
}

/**
 * The cloths of one mesh: the cloths that show one texture. The geometry holds the places of all
 * the particles, and {@link ClothBatch.sync} copies the new places into it after the steps.
 */
export class ClothBatch {
  readonly geometry = new BufferGeometry();
  readonly cloths: readonly Cloth[];
  readonly #position: BufferAttribute;

  /**
   * Creates the geometry of the cloths.
   *
   * @param cloths The cloths.
   */
  constructor(cloths: readonly Cloth[]) {
    this.cloths = cloths;
    const total = cloths.reduce((sum, cloth) => sum + cloth.positions.length / 3, 0);
    const position = new BufferAttribute(new Float32Array(total * 3), 3);
    position.setUsage(DynamicDrawUsage);
    this.#position = position;
    const uvs = new Float32Array(total * 2);
    const index: number[] = [];
    let offset = 0;
    for (const cloth of cloths) {
      uvs.set(cloth.plan.uvs, offset * 2);
      for (const n of cloth.triangles) {
        index.push(offset + n);
      }
      offset += cloth.positions.length / 3;
    }
    this.geometry.setAttribute('position', position);
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    this.geometry.setIndex(index);
    this.sync();
    // The bounds hold each place that a cloth can reach from its pinned edge, so the frustum test
    // never drops a cloth that the wind moves.
    this.geometry.computeBoundingSphere();
    const sphere = this.geometry.boundingSphere ?? new Sphere();
    const reach = Math.max(...cloths.map((cloth) => clothSize(cloth.plan)), 0);
    sphere.radius += reach;
    this.geometry.boundingSphere = sphere;
  }

  /** Copies the places of the particles into the geometry. */
  sync(): void {
    let offset = 0;
    const array = this.#position.array;
    for (const cloth of this.cloths) {
      array.set(cloth.positions, offset);
      offset += cloth.positions.length;
    }
    this.#position.needsUpdate = true;
  }
}

/**
 * Gives the size of a cloth: the largest distance of a particle from the first particle.
 *
 * @param plan The plan of the cloth.
 * @returns The size, in meters.
 */
function clothSize(plan: ClothPlan): number {
  let size = 0;
  for (let n = 1; n < plan.flat.length / 3; n++) {
    size = Math.max(size, distance(plan.flat, 0, n));
  }
  return size;
}
