import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, PointsMaterial } from 'three';
import type { Color, Texture } from 'three';

/** The options of a {@link Particles} pool. */
export interface ParticleOptions {
  /** The largest number of live particles. */
  readonly max: number;
  /** The size of a particle, in meters. */
  readonly size: number;
  /** The gravity, in meters per second squared. */
  readonly gravity: number;
  /** The share of the speed that a particle loses in each second, from 0 to 1. */
  readonly drag: number;
  /** True if the particles twinkle while they fade. */
  readonly twinkle: boolean;
  /** The order of the draw among the objects of the field. */
  readonly renderOrder: number;
}

/**
 * A pool of glowing particles that fly, fall, and fade (design 2.9): the sparks of a hit and the
 * glitter of the gems. One draw call draws the pool.
 */
export class Particles {
  /** The points of the pool, for the scene of the field. */
  readonly points: Points;
  readonly #options: ParticleOptions;
  readonly #positions: Float32Array;
  readonly #colors: Float32Array;
  readonly #velocity: Float32Array;
  readonly #life: Float32Array;
  readonly #age: Float32Array;
  readonly #color: Color[] = [];
  #count = 0;

  /**
   * Makes the pool.
   *
   * @param options The options.
   * @param map The texture of one particle.
   */
  constructor(options: ParticleOptions, map: Texture) {
    this.#options = options;
    this.#positions = new Float32Array(options.max * 3);
    this.#colors = new Float32Array(options.max * 4);
    this.#velocity = new Float32Array(options.max * 3);
    this.#life = new Float32Array(options.max);
    this.#age = new Float32Array(options.max);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.#positions, 3));
    geometry.setAttribute('color', new BufferAttribute(this.#colors, 4));
    this.points = new Points(
      geometry,
      new PointsMaterial({
        map,
        size: options.size,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = options.renderOrder;
  }

  /** True when the pool has no room for one more particle. */
  get full(): boolean {
    return this.#count >= this.#options.max;
  }

  /**
   * Adds a particle, when the pool has room.
   *
   * @param position The start point: x, y, and z, in meters.
   * @param velocity The start speed: x, y, and z, in meters per second.
   * @param life The life, in seconds.
   * @param color The color.
   */
  add(
    position: readonly [number, number, number],
    velocity: readonly [number, number, number],
    life: number,
    color: Color,
  ): void {
    if (this.full) {
      return;
    }
    const i = this.#count++;
    for (let k = 0; k < 3; k++) {
      this.#positions[i * 3 + k] = position[k] ?? 0;
      this.#velocity[i * 3 + k] = velocity[k] ?? 0;
    }
    this.#life[i] = life;
    this.#age[i] = 0;
    this.#color[i] = color;
  }

  /** Removes each particle. */
  clear(): void {
    this.#count = 0;
    this.points.geometry.setDrawRange(0, 0);
  }

  /**
   * Moves the particles, and removes the dead ones.
   *
   * @param dtSec The time since the last frame, in seconds.
   */
  step(dtSec: number): void {
    const { gravity, drag, twinkle } = this.#options;
    const keep = Math.max(0, 1 - drag * dtSec);
    const p = this.#positions;
    const v = this.#velocity;
    let kept = 0;
    for (let i = 0; i < this.#count; i++) {
      const age = (this.#age[i] ?? 0) + dtSec;
      const life = this.#life[i] ?? 0;
      if (age >= life) {
        continue;
      }
      const j = kept++;
      this.#age[j] = age;
      this.#life[j] = life;
      const color = this.#color[i] ?? this.#color[j];
      if (color) {
        this.#color[j] = color;
      }
      for (let k = 0; k < 3; k++) {
        v[j * 3 + k] = (v[i * 3 + k] ?? 0) * keep;
        p[j * 3 + k] = (p[i * 3 + k] ?? 0) + (v[j * 3 + k] ?? 0) * dtSec;
      }
      v[j * 3 + 1] = (v[j * 3 + 1] ?? 0) - gravity * dtSec;
      const fade = 1 - age / life;
      const shine = twinkle ? 0.55 + 0.45 * Math.sin(age * 34 + j * 1.7) : 1;
      this.#colors[j * 4] = color?.r ?? 1;
      this.#colors[j * 4 + 1] = color?.g ?? 1;
      this.#colors[j * 4 + 2] = color?.b ?? 1;
      this.#colors[j * 4 + 3] = fade * shine;
    }
    this.#count = kept;
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, kept);
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('color').needsUpdate = true;
  }
}
