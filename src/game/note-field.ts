import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { Blending, CanvasTexture, PerspectiveCamera } from 'three';
import type { Vec3 } from '../models/tuples.ts';
import type { Beat } from '../score/types.ts';
import { LANE_COUNTS } from './chart.ts';
import type { Chart, ChartNote } from './chart.ts';
import type { Performance, PlayEvent } from './judge.ts';
import { Particles } from './particles.ts';
import {
  ACCENT,
  DANGER,
  GEM_TEXTURE,
  GOLD_COLOR,
  LANE_COLORS,
  gemTexture,
  glowTexture,
  padTexture,
  ringTexture,
  starTexture,
} from './textures.ts';

/**
 * The places of the lanes around the podium, in meters (design 2.9). The z axis points from the
 * orchestra to the audience, so the pads stand between the conductor and the camera.
 */
export const FIELD = {
  /** The distance between the middles of two lanes, with four lanes and with two. */
  laneSpacing: 0.44,
  twoLaneSpacing: 0.6,
  /** The pads: forward of the podium, and their height above it. */
  padZ: 1.8,
  padY: 0.75,
  /** The far end of the lanes, where a gem lands after its flight from the seat. */
  entryZ: 0.4,
  entryY: 1.05,
  /** The far end of the lanes is this share of their width at the pads. */
  entrySpread: 0.82,
  /** The height of the arc of the flight over the line from the seat to the lane. */
  arc: 1.1,
  /** A gem starts this high above the middle of the heads of its seat. */
  seatLift: 0.45,
} as const;

/** The share of the time from the seat to the pad that a gem spends in its lane (design 2.9). */
const LANE_SHARE = 0.5;

/** The depth past the pads where a passed gem fades out, as a share of the time to the pad. */
const PAST_SHARE = 0.06;

/** The width of a gem as a share of the distance between two lanes. */
const GEM_SHARE = 0.84;

/** The colors of {@link LANE_COLORS} of the lanes: all four, or the outer two for two lanes. */
const PALETTES = { four: [0, 1, 2, 3], two: [0, 3] } as const;

/** The largest number of each pool. */
const POOL = {
  gems: 96,
  flashes: 32,
  rings: 16,
  flares: 16,
  sparks: 900,
  glitter: 700,
  quads: 1600,
} as const;

/** The ages of the effects, in seconds. */
const LIFE = {
  beam: 0.28,
  ring: 0.38,
  flash: 0.55,
  miss: 0.25,
  pulse: 0.14,
  flare: 0.42,
  laneFlash: 0.24,
} as const;

/** The length of the comet trail behind a gem, as a share of the time from the seat to the pad. */
const TRAIL_SHARE = 0.12;

/** The glitter that each gem sheds in each second, in its flight and in its lane. */
const GLITTER_PER_SEC = 12;

/** The time constant of the bounce of the gems at each beat, in song seconds. */
const BEAT_BOUNCE_SEC = 0.12;

/** The sparks of each second at the pad of a held hold note. */
const HOLD_SPARKS_PER_SEC = 36;

/** The half width of the tail of a hold, as a share of the width of a gem. */
const TAIL_HALF = 0.26;

/** The half width of the band of a roll, as a share of the width of a gem. */
const ROLL_HALF = 0.44;

/** The share of the time of one tap of a roll that its stripe fills. */
const STRIPE_SHARE = 0.55;

/**
 * Gives the factor of the alpha of a ribbon at a share of its path: 1 in the lane, and less in the
 * flight toward the seat, so that a long ribbon does not hide the stage.
 *
 * @param share The share of the time that is left.
 * @returns The factor, from 0.35 to 1.
 */
function flightFade(share: number): number {
  return share <= LANE_SHARE ? 1 : 1 - 0.65 * Math.min(1, (share - LANE_SHARE) / (1 - LANE_SHARE));
}

/** The textures of the gems (design 2.9). */
interface GemTextures {
  readonly lanes: readonly CanvasTexture[];
  readonly gold: CanvasTexture;
  readonly missed: CanvasTexture;
  readonly rollLanes: readonly CanvasTexture[];
  readonly rollGold: CanvasTexture;
}

/** The scratch vectors of the paths. They hold no state between calls. */
const scratch = {
  a: new Vector3(),
  b: new Vector3(),
  c: new Vector3(),
  d: new Vector3(),
  e: new Vector3(),
  f: new Vector3(),
  g: new Vector3(),
};

/**
 * Gives the level direction across a path between two points: to the right of a gem that slides
 * down a lane, and across the arc of a flight from a seat at the side.
 *
 * @param from The near point.
 * @param to The far point.
 * @param out The direction, which the function writes.
 * @returns `out`, a unit vector.
 */
function sideOf(from: Vector3, to: Vector3, out: Vector3): Vector3 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  return length < 1e-5 ? out.set(1, 0, 0) : out.set(-dz / length, 0, dx / length);
}

/**
 * Gives the linear values of a CSS color, for the vertex colors.
 *
 * @param color The color, as `#rrggbb`.
 * @returns The color.
 */
function linear(color: string): Color {
  return new Color(color);
}

/** The linear color of each lane, then of a gold gem, then of the accent. */
const LINEAR = {
  lanes: LANE_COLORS.map((color) => linear(color)),
  gold: linear(GOLD_COLOR),
  accent: linear(ACCENT),
  white: linear('#fff3d6'),
  danger: linear(DANGER),
  shade: linear('#0e0b09'),
} as const;

/**
 * A batch of quads with a color and an alpha at each corner: the lanes, the beat lines, the hold
 * tails, and the light beams. One draw call draws the quads of one frame.
 */
class QuadBatch {
  readonly mesh: Mesh;
  readonly #positions: Float32Array;
  readonly #colors: Float32Array;
  readonly #geometry: BufferGeometry;
  #count = 0;

  /**
   * Makes the batch.
   *
   * @param blending The blending of the quads.
   * @param renderOrder The order of the draw among the objects of the field.
   */
  constructor(blending: Blending, renderOrder: number) {
    this.#positions = new Float32Array(POOL.quads * 6 * 3);
    this.#colors = new Float32Array(POOL.quads * 6 * 4);
    this.#geometry = new BufferGeometry();
    this.#geometry.setAttribute('position', new BufferAttribute(this.#positions, 3));
    this.#geometry.setAttribute('color', new BufferAttribute(this.#colors, 4));
    const material = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mesh = new Mesh(this.#geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  /** Starts the quads of a frame. */
  begin(): void {
    this.#count = 0;
  }

  /**
   * Adds a quad: two corners at its near edge, then two at its far edge.
   *
   * @param near1 The first corner of the near edge.
   * @param near2 The second corner of the near edge.
   * @param far2 The second corner of the far edge.
   * @param far1 The first corner of the far edge.
   * @param color The color.
   * @param nearAlpha The alpha at the near edge.
   * @param farAlpha The alpha at the far edge.
   */
  quad(
    near1: Vector3,
    near2: Vector3,
    far2: Vector3,
    far1: Vector3,
    color: Color,
    nearAlpha: number,
    farAlpha: number,
  ): void {
    if (this.#count >= POOL.quads) {
      return;
    }
    const corners = [near1, near2, far2, near1, far2, far1];
    const alphas = [nearAlpha, nearAlpha, farAlpha, nearAlpha, farAlpha, farAlpha];
    const base = this.#count * 6;
    for (let i = 0; i < 6; i++) {
      const corner = corners[i] ?? near1;
      const p = (base + i) * 3;
      this.#positions[p] = corner.x;
      this.#positions[p + 1] = corner.y;
      this.#positions[p + 2] = corner.z;
      const c = (base + i) * 4;
      this.#colors[c] = color.r;
      this.#colors[c + 1] = color.g;
      this.#colors[c + 2] = color.b;
      this.#colors[c + 3] = Math.max(0, Math.min(1, alphas[i] ?? 0));
    }
    this.#count++;
  }

  /** Ends the quads of a frame. */
  end(): void {
    this.#geometry.setDrawRange(0, this.#count * 6);
    const position = this.#geometry.getAttribute('position');
    const color = this.#geometry.getAttribute('color');
    position.needsUpdate = true;
    color.needsUpdate = true;
  }
}

/** One effect with a start time: a ring, a flash at a seat, or the beam of a lane. */
interface Effect {
  readonly startMs: number;
  readonly position: Vec3;
  readonly color: Color;
  readonly strong: boolean;
}

/** The state of one frame of the field. */
export interface FieldFrame {
  readonly songSec: number;
  /** The song seconds from the seat to the pad. */
  readonly lookAheadSec: number;
  readonly chart: Chart;
  readonly performance: Performance;
  /** True for each lane that a key or a finger presses. */
  readonly pressed: readonly boolean[];
  readonly beats: readonly Beat[];
  /** The time of the frame, in milliseconds. */
  readonly nowMs: number;
  /** The time since the last frame, in seconds. */
  readonly dtSec: number;
}

/** The places of the pads on the screen, for the touch areas and the texts (design 2.9). */
export interface PadScreen {
  /** The x of the middle of each pad, in CSS pixels. */
  readonly xs: readonly number[];
  /** The y of the line of the pads, in CSS pixels. */
  readonly y: number;
  /** The width of one lane at the pads, in CSS pixels. */
  readonly laneWidth: number;
  /** The y of the far end of the lanes, in CSS pixels. */
  readonly farY: number;
}

/**
 * The notes of the game in the 3D scene (design 2.9): each gem starts at the seat that plays it,
 * flies over the stage into its lane, and slides down the lane to the pad in front of the
 * conductor. The stage scene draws the field over the frame in its last pass
 * (`StageScene.render()`), on the same canvas.
 */
export class NoteField {
  /** The scene of the field, which the stage scene draws over its frame. */
  readonly scene = new Scene();
  readonly #pads: readonly Vector3[];
  readonly #entries: readonly Vector3[];
  readonly #padSprites: readonly Sprite[];
  readonly #padTextures: readonly (readonly [CanvasTexture, CanvasTexture])[];
  readonly #gemTextures: GemTextures;
  readonly #gems: readonly Sprite[];
  readonly #glows: readonly Sprite[];
  readonly #flashSprites: readonly Sprite[];
  readonly #ringSprites: readonly Sprite[];
  /** The star glint on each gem. */
  readonly #glints: readonly Sprite[];
  readonly #flareSprites: readonly Sprite[];
  readonly #lanes = new QuadBatch(NormalBlending, 0);
  readonly #light = new QuadBatch(AdditiveBlending, 6);
  /** The sparks of the hits, which fly up and fall. */
  readonly #sparks: Particles;
  /** The fine glitter that the gems shed, which floats and twinkles. */
  readonly #glitter: Particles;
  readonly #flashes: Effect[] = [];
  readonly #rings: Effect[] = [];
  /** The star flares of the hits. */
  readonly #flares: Effect[] = [];
  /** The time and the strength of the last beam of each lane. */
  readonly #beams: readonly { startMs: number; level: number }[];
  readonly #missMs: number[];
  /** The time and the strength of the last flash along each lane. */
  readonly #laneFlashes: readonly { startMs: number; level: number }[];
  /** The time of the last tap of a roll in each lane, for the pulse of its head. */
  readonly #pulseMs: number[];
  /** The sparks of each held lane that wait for the next frame. */
  readonly #holdSparks: Float32Array;
  /** The first note that did not start its flight. */
  #spawnNext = 0;
  /** The song time of the last frame, to find a seek back. */
  #lastSongSec = -Infinity;
  /** The time of the start of the spotlight, or `null` while it is off. */
  #spotlightMs: number | null = null;
  /** The start points of the seats: the middle of the heads of each seat, lifted. */
  #seatPoints: readonly (Vec3 | null)[] = [];
  #screen: PadScreen | null = null;
  #longestHold = 0;
  #chart: Chart | null = null;
  /** The number of lanes. */
  readonly #laneCount: number;
  /** The distance between the middles of two lanes, in meters. */
  readonly #spacing: number;
  /** The width of a gem in its lane, in meters. */
  readonly #gemWidth: number;
  /** The linear color of each lane. */
  readonly #laneColors: readonly Color[];
  /** The color of the glitter of each lane: the color of the lane, lighter. */
  readonly #glitterColors: readonly Color[];

  /**
   * Makes the field around a podium.
   *
   * @param laneCount The number of lanes: a value of {@link LANE_COUNTS}.
   * @param keys The key of each lane, or `null` on a touch screen.
   */
  constructor(laneCount: number, keys: readonly string[] | null) {
    this.#laneCount = laneCount;
    this.#spacing = laneCount === LANE_COUNTS.touch ? FIELD.twoLaneSpacing : FIELD.laneSpacing;
    this.#gemWidth = this.#spacing * GEM_SHARE;
    const palette = laneCount === LANE_COUNTS.touch ? PALETTES.two : PALETTES.four;
    this.#laneColors = palette.map((color) => LINEAR.lanes[color] ?? LINEAR.accent);
    this.#glitterColors = this.#laneColors.map((color) => color.clone().lerp(LINEAR.white, 0.45));
    this.#beams = Array.from({ length: laneCount }, () => ({ startMs: -Infinity, level: 0 }));
    this.#laneFlashes = Array.from({ length: laneCount }, () => ({ startMs: -Infinity, level: 0 }));
    this.#missMs = Array.from({ length: laneCount }, () => -Infinity);
    this.#pulseMs = Array.from({ length: laneCount }, () => -Infinity);
    this.#holdSparks = new Float32Array(laneCount);
    this.#pads = Array.from({ length: laneCount }, () => new Vector3());
    this.#entries = Array.from({ length: laneCount }, () => new Vector3());
    this.#padTextures = palette.map(
      (color, lane) =>
        [
          padTexture(color, false, keys?.[lane] ?? null),
          padTexture(color, true, keys?.[lane] ?? null),
        ] as const,
    );
    this.#gemTextures = {
      lanes: palette.map((color) => gemTexture({ lane: color })),
      gold: gemTexture('gold'),
      missed: gemTexture('missed'),
      rollLanes: palette.map((color) => gemTexture({ lane: color }, true)),
      rollGold: gemTexture('gold', true),
    };
    const glow = glowTexture();
    const ring = ringTexture();
    const sprite = (map: CanvasTexture, blending: Blending, renderOrder: number): Sprite => {
      const material = new SpriteMaterial({
        map,
        transparent: true,
        blending,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      const item = new Sprite(material);
      item.renderOrder = renderOrder;
      item.visible = false;
      item.frustumCulled = false;
      this.scene.add(item);
      return item;
    };
    this.scene.add(this.#lanes.mesh);
    this.#padSprites = this.#padTextures.map(([idle]) => {
      const pad = sprite(idle, NormalBlending, 2);
      pad.visible = true;
      return pad;
    });
    this.#glows = Array.from({ length: POOL.gems }, () => sprite(glow, AdditiveBlending, 3));
    this.#gems = Array.from({ length: POOL.gems }, () =>
      sprite(this.#gemTextures.gold, NormalBlending, 4),
    );
    this.#flashSprites = Array.from({ length: POOL.flashes }, () =>
      sprite(glow, AdditiveBlending, 5),
    );
    this.#ringSprites = Array.from({ length: POOL.rings }, () => sprite(ring, AdditiveBlending, 7));
    const star = starTexture();
    this.#glints = Array.from({ length: POOL.gems }, () => sprite(star, AdditiveBlending, 5));
    this.#flareSprites = Array.from({ length: POOL.flares }, () =>
      sprite(star, AdditiveBlending, 7),
    );
    this.scene.add(this.#light.mesh);
    this.#sparks = new Particles(
      { max: POOL.sparks, size: 0.07, gravity: 5.5, drag: 0, twinkle: false, renderOrder: 8 },
      glow,
    );
    this.#glitter = new Particles(
      { max: POOL.glitter, size: 0.055, gravity: 0.3, drag: 1.6, twinkle: true, renderOrder: 8 },
      glow,
    );
    this.scene.add(this.#sparks.points, this.#glitter.points);
  }

  /**
   * Gives the linear color of a lane.
   *
   * @param lane The lane.
   * @returns The color.
   */
  #colorOf(lane: number): Color {
    return this.#laneColors[lane] ?? LINEAR.accent;
  }

  /**
   * Places the lanes at a podium, and sets the start point of each seat (design 2.9).
   *
   * @param podium The podium center of the layout.
   * @param seatPoints The middle of the heads of each seat, or `null` for a seat with no player.
   */
  place(podium: Vec3, seatPoints: readonly (Vec3 | null)[]): void {
    const [x, y, z] = podium;
    for (let lane = 0; lane < this.#laneCount; lane++) {
      const across = (lane - (this.#laneCount - 1) / 2) * this.#spacing;
      this.#pads[lane]?.set(x + across, y + FIELD.padY, z + FIELD.padZ);
      this.#entries[lane]?.set(x + across * FIELD.entrySpread, y + FIELD.entryY, z + FIELD.entryZ);
      const pad = this.#padSprites[lane];
      const at = this.#pads[lane];
      if (pad && at) {
        pad.position.copy(at);
        pad.scale.set(this.#gemWidth * 1.04, this.#gemWidth * 0.52, 1);
      }
    }
    this.#seatPoints = seatPoints.map((point) =>
      point ? [point[0], point[1] + FIELD.seatLift, point[2]] : null,
    );
  }

  /** The places of the pads on the screen of the last frame, or `null` before the first. */
  get screen(): PadScreen | null {
    return this.#screen;
  }

  /** Clears the gems and the effects, for a new play. */
  reset(): void {
    this.#spawnNext = 0;
    this.#lastSongSec = -Infinity;
    this.#flashes.length = 0;
    this.#rings.length = 0;
    this.#flares.length = 0;
    this.#sparks.clear();
    this.#glitter.clear();
    for (const flash of this.#laneFlashes) {
      flash.startMs = -Infinity;
    }
    this.#spotlightMs = null;
    for (const beam of this.#beams) {
      beam.startMs = -Infinity;
    }
    this.#missMs.fill(-Infinity);
    this.#pulseMs.fill(-Infinity);
    this.#holdSparks.fill(0);
  }

  /**
   * Shows the effects of an event of the play.
   *
   * @param event The event.
   * @param chart The chart of the play.
   * @param nowMs The time of the event, in milliseconds.
   */
  show(event: PlayEvent, chart: Chart, nowMs: number): void {
    switch (event.kind) {
      case 'hit': {
        const note = chart.notes[event.note];
        const color = note?.gold ? LINEAR.gold : this.#colorOf(event.lane);
        const strong = event.judgment === 'perfect';
        const level = strong ? 1 : event.judgment === 'great' ? 0.75 : 0.5;
        const beam = this.#beams[event.lane];
        if (beam) {
          beam.startMs = nowMs;
          beam.level = level;
        }
        const pad = this.#pads[event.lane];
        const flash = this.#laneFlashes[event.lane];
        if (flash) {
          flash.startMs = nowMs;
          flash.level = level;
        }
        if (pad) {
          const position: Vec3 = [pad.x, pad.y, pad.z];
          this.#rings.push({ startMs: nowMs, position, color, strong });
          this.#flares.push({ startMs: nowMs, position, color, strong });
          if (this.#flares.length > POOL.flares) {
            this.#flares.shift();
          }
          this.#spray(pad, strong ? 30 : 16, color, strong ? 1.15 : 0.95);
          this.#sprinkle(position, strong ? 14 : 6, color, 0.9);
        }
        break;
      }
      case 'miss':
        this.#missMs[event.lane] = nowMs;
        break;
      case 'gold':
        for (const pad of this.#pads) {
          this.#spray(pad, 10, LINEAR.gold, 0.8);
        }
        break;
      case 'spotlight':
        this.#spotlightMs = event.on ? nowMs : null;
        if (event.on) {
          for (const pad of this.#pads) {
            this.#spray(pad, 30, LINEAR.white, 1.3);
          }
        }
        break;
      case 'hold-end': {
        const pad = this.#pads[event.lane];
        if (pad && event.full) {
          const color = this.#colorOf(event.lane);
          this.#rings.push({
            startMs: nowMs,
            position: [pad.x, pad.y, pad.z],
            color,
            strong: true,
          });
          this.#spray(pad, 24, color, 1.1);
        }
        break;
      }
      case 'roll': {
        const pad = this.#pads[event.lane];
        const full = event.taps >= event.goal;
        const color = full ? LINEAR.gold : this.#colorOf(event.lane);
        this.#pulseMs[event.lane] = nowMs;
        const beam = this.#beams[event.lane];
        if (beam) {
          beam.startMs = nowMs;
          beam.level = full ? 0.8 : 0.55;
        }
        if (pad) {
          this.#spray(
            pad,
            event.taps === event.goal ? 30 : 7,
            color,
            event.taps === event.goal ? 1.3 : 0.75,
          );
          if (event.taps === event.goal) {
            const position: Vec3 = [pad.x, pad.y, pad.z];
            this.#rings.push({ startMs: nowMs, position, color: LINEAR.gold, strong: true });
          }
        }
        break;
      }
      case 'combo':
        break;
    }
  }

  /**
   * Adds sparks at a point.
   *
   * @param at The point.
   * @param count The number of sparks.
   * @param color The color.
   * @param power The factor of the speed.
   */
  #spray(at: Vector3, count: number, color: Color, power: number): void {
    for (let n = 0; n < count && !this.#sparks.full; n++) {
      const angle = Math.random() * Math.PI * 2;
      const out = (0.4 + Math.random() * 0.9) * power;
      this.#sparks.add(
        [at.x + (Math.random() - 0.5) * 0.2, at.y, at.z + (Math.random() - 0.5) * 0.1],
        [Math.cos(angle) * out, (1.6 + Math.random() * 1.8) * power, Math.sin(angle) * out * 0.6],
        0.45 + Math.random() * 0.4,
        color,
      );
    }
  }

  /**
   * Adds glitter at a point: fine sparkles that drift out slowly and twinkle.
   *
   * @param at The point.
   * @param count The number of sparkles.
   * @param color The color.
   * @param spread The radius of the drift, in meters.
   */
  #sprinkle(at: Vec3, count: number, color: Color, spread: number): void {
    const r = (): number => (Math.random() - 0.5) * 2;
    for (let n = 0; n < count && !this.#glitter.full; n++) {
      this.#glitter.add(
        [at[0] + r() * 0.06, at[1] + r() * 0.04, at[2] + r() * 0.06],
        [r() * spread, (0.2 + Math.random() * 0.6) * spread, r() * spread * 0.5],
        0.5 + Math.random() * 0.5,
        color,
      );
    }
  }

  /**
   * Gives the point of a gem on its path: the flight from the seat to the far end of the lane,
   * then the slide down the lane to the pad.
   *
   * @param note The note.
   * @param share The share of the time from the seat to the pad that is left: 1 at the seat, 0
   *   at the pad, and less than 0 past the pad.
   * @param out The point, which the function writes.
   * @returns `out`.
   */
  #pathPoint(note: ChartNote, share: number, out: Vector3): Vector3 {
    const pad = this.#pads[note.lane] ?? scratch.a;
    const entry = this.#entries[note.lane] ?? scratch.a;
    if (share <= LANE_SHARE) {
      return out.copy(pad).lerp(entry, share / LANE_SHARE);
    }
    const t = (1 - share) / (1 - LANE_SHARE);
    const seat = this.#seatPoints[note.seatIndex];
    const start = seat ? scratch.b.set(seat[0], seat[1], seat[2]) : scratch.b.copy(entry);
    const control = scratch.c.copy(start).add(entry).multiplyScalar(0.5);
    control.y += FIELD.arc;
    const u = 1 - t;
    return out
      .copy(start)
      .multiplyScalar(u * u)
      .addScaledVector(control, 2 * u * t)
      .addScaledVector(entry, t * t);
  }

  /**
   * Moves the field to a frame of the play.
   *
   * @param frame The state of the frame.
   */
  update(frame: FieldFrame): void {
    if (frame.chart !== this.#chart) {
      this.#chart = frame.chart;
      this.#longestHold = frame.chart.notes.reduce(
        (longest, note) => Math.max(longest, note.endSec - note.timeSec),
        0,
      );
    }
    if (frame.songSec < this.#lastSongSec - 0.5) {
      this.#spawnNext = 0;
    }
    this.#lastSongSec = frame.songSec;
    this.#spawn(frame);
    this.#lanes.begin();
    this.#light.begin();
    const spot = this.#spotlightLevel(frame.nowMs);
    this.#drawLanes(spot);
    this.#drawBeats(frame, spot);
    this.#drawLaneFlashes(frame.nowMs);
    this.#drawTails(frame);
    this.#drawGems(frame);
    this.#drawPads(frame);
    this.#drawBeams(frame);
    this.#sprayHolds(frame);
    this.#drawEffects(frame.nowMs);
    this.#sparks.step(frame.dtSec);
    this.#glitter.step(frame.dtSec);
    this.#lanes.end();
    this.#light.end();
  }

  /**
   * Starts the flight of the notes that come into view: a flash of light at the seat that plays
   * each one, as if the animals throw it to the conductor (design 2.9).
   *
   * @param frame The state of the frame.
   */
  #spawn(frame: FieldFrame): void {
    const notes = frame.chart.notes;
    const until = frame.songSec + frame.lookAheadSec;
    while (this.#spawnNext < notes.length) {
      const note = notes[this.#spawnNext];
      if (!note || note.timeSec > until) {
        break;
      }
      this.#spawnNext++;
      const seat = this.#seatPoints[note.seatIndex];
      // A seek or a start passes the notes that are already in flight with no flash.
      if (!seat || note.timeSec < until - frame.lookAheadSec * 0.15) {
        continue;
      }
      const color = note.gold ? LINEAR.gold : this.#colorOf(note.lane);
      this.#flashes.push({ startMs: frame.nowMs, position: seat, color, strong: note.gold });
      this.#sprinkle(seat, note.gold ? 12 : 7, color, 0.7);
      if (this.#flashes.length > POOL.flashes) {
        this.#flashes.shift();
      }
    }
  }

  /**
   * Gives the level of the light of the spotlight on the lanes, with a pulse.
   *
   * @param nowMs The time of the frame.
   * @returns The level, from 0 to 1.
   */
  #spotlightLevel(nowMs: number): number {
    if (this.#spotlightMs === null) {
      return 0;
    }
    const rise = Math.min(1, (nowMs - this.#spotlightMs) / 400);
    return rise * (0.75 + 0.25 * Math.sin(nowMs / 140));
  }

  /**
   * Gives a point across the lanes at a share of the lane: -1 at the left edge of lane 0, and
   * twice the number of lanes at the right edge of the last lane, in half lanes.
   *
   * @param halfLane The place across, in half lanes from the left edge.
   * @param share The share along the lane: 0 at the pads, 1 at the far end.
   * @param out The point.
   * @returns `out`.
   */
  #across(halfLane: number, share: number, out: Vector3): Vector3 {
    const lane = Math.min(this.#laneCount - 1, Math.max(0, Math.floor(halfLane / 2)));
    const pad = this.#pads[lane] ?? scratch.a;
    const entry = this.#entries[lane] ?? scratch.a;
    out.copy(pad).lerp(entry, share);
    const offset = (halfLane / 2 - lane - 0.5) * this.#spacing;
    out.x += offset * (1 + (FIELD.entrySpread - 1) * share);
    return out;
  }

  /**
   * Draws the surface of each lane and the rails at the edges.
   *
   * @param spot The level of the spotlight.
   */
  #drawLanes(spot: number): void {
    const near = -PAST_SHARE / LANE_SHARE;
    const { a, b, c, d } = scratch;
    for (let lane = 0; lane < this.#laneCount; lane++) {
      const color = this.#colorOf(lane);
      this.#across(lane * 2 + 0.06, near, a);
      this.#across(lane * 2 + 1.94, near, b);
      this.#across(lane * 2 + 1.94, 1, c);
      this.#across(lane * 2 + 0.06, 1, d);
      this.#lanes.quad(a, b, c, d, LINEAR.shade, 0.62, 0.1);
      this.#lanes.quad(a, b, c, d, color, 0.12 + 0.12 * spot, 0);
    }
    for (let edge = 2; edge < this.#laneCount * 2; edge += 2) {
      this.#across(edge - 0.02, near, a);
      this.#across(edge + 0.02, near, b);
      this.#across(edge + 0.02, 1, c);
      this.#across(edge - 0.02, 1, d);
      this.#lanes.quad(a, b, c, d, LINEAR.white, 0.22, 0);
    }
    const railColor = spot > 0 ? LINEAR.white : LINEAR.accent;
    for (const edge of [0, this.#laneCount * 2]) {
      this.#across(edge - 0.04, near, a);
      this.#across(edge + 0.04, near, b);
      this.#across(edge + 0.04, 1, c);
      this.#across(edge - 0.04, 1, d);
      this.#light.quad(a, b, c, d, railColor, 0.7 + 0.3 * spot, 0);
    }
    // The hit line.
    this.#across(0, -0.008, a);
    this.#across(this.#laneCount * 2, -0.008, b);
    this.#across(this.#laneCount * 2, 0.008, c);
    this.#across(0, 0.008, d);
    this.#light.quad(a, b, c, d, LINEAR.white, 0.4, 0.4);
  }

  /**
   * Draws the lines of the beats across the lanes. A downbeat is brighter.
   *
   * @param frame The state of the frame.
   * @param spot The level of the spotlight.
   */
  #drawBeats(frame: FieldFrame, spot: number): void {
    const { beats, songSec, lookAheadSec } = frame;
    const { a, b, c, d } = scratch;
    const laneSec = lookAheadSec * LANE_SHARE;
    for (const beat of beats) {
      if (beat.timeSec < songSec) {
        continue;
      }
      const share = (beat.timeSec - songSec) / laneSec;
      if (share > 1) {
        break;
      }
      const fade = Math.min(1, (1 - share) * 3);
      const down = beat.indexInBar === 0;
      const half = down ? 0.035 : 0.02;
      this.#across(0, share - half, a);
      this.#across(this.#laneCount * 2, share - half, b);
      this.#across(this.#laneCount * 2, share + half, c);
      this.#across(0, share + half, d);
      const color = spot > 0 ? LINEAR.gold : LINEAR.white;
      const alpha = (down ? 0.45 : 0.2) * fade;
      this.#lanes.quad(a, b, c, d, color, alpha, alpha);
    }
  }

  /**
   * Gives the first note that a frame can show.
   *
   * @param frame The state of the frame.
   * @returns The index of the note.
   */
  #firstVisible(frame: FieldFrame): number {
    const notes = frame.chart.notes;
    const from = frame.songSec - frame.lookAheadSec * PAST_SHARE - this.#longestHold - 0.1;
    let low = 0;
    let high = notes.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((notes[mid]?.timeSec ?? Infinity) < from) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }

  /**
   * Adds a ribbon along the path of a note between two shares of its time.
   *
   * @param note The note.
   * @param from The share at the near end.
   * @param to The share at the far end.
   * @param half The half width, in meters, at the scale 1 of a gem.
   * @param batch The batch of the quads.
   * @param color The color.
   * @param nearAlpha The alpha at the near end.
   * @param farAlpha The alpha at the far end.
   */
  #ribbon(
    note: ChartNote,
    from: number,
    to: number,
    half: number,
    batch: QuadBatch,
    color: Color,
    nearAlpha: number,
    farAlpha: number,
  ): void {
    const { a, b, c, d } = scratch;
    const point = scratch.e;
    const next = scratch.f;
    // The part in the lane is straight, and the part in the flight needs more steps.
    const steps = to > LANE_SHARE ? 10 : 2;
    for (let s = 0; s < steps; s++) {
      const s0 = from + ((to - from) * s) / steps;
      const s1 = from + ((to - from) * (s + 1)) / steps;
      this.#pathPoint(note, s0, point);
      this.#pathPoint(note, s1, next);
      const side = sideOf(point, next, scratch.g);
      const w0 = half * this.#gemScale(s0);
      const w1 = half * this.#gemScale(s1);
      a.copy(point).addScaledVector(side, -w0);
      b.copy(point).addScaledVector(side, w0);
      c.copy(next).addScaledVector(side, w1);
      d.copy(next).addScaledVector(side, -w1);
      const alpha0 = (nearAlpha + (farAlpha - nearAlpha) * (s / steps)) * flightFade(s0);
      const alpha1 = (nearAlpha + (farAlpha - nearAlpha) * ((s + 1) / steps)) * flightFade(s1);
      batch.quad(a, b, c, d, color, alpha0, alpha1);
    }
  }

  /**
   * Draws the tails of the hold notes and the bands of the rolls along their paths (design 2.9).
   * A held tail glows, and the rest of a tail after an early release goes dim.
   *
   * @param frame The state of the frame.
   */
  #drawTails(frame: FieldFrame): void {
    const { chart, performance, songSec, lookAheadSec } = frame;
    for (let i = this.#firstVisible(frame); i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (!note || note.timeSec > songSec + lookAheadSec) {
        break;
      }
      if (note.kind === 'tap' || note.endSec < songSec) {
        continue;
      }
      const result = performance.resultOf(i);
      if (note.kind === 'roll') {
        if (result === null) {
          this.#drawRoll(frame, i, note);
        }
        continue;
      }
      const held = performance.heldNote(note.lane) === i;
      const hit = result !== null && result !== 'miss';
      const startSec = held ? songSec : hit ? performance.holdScoredTo(i) : note.timeSec;
      const from = Math.max(-PAST_SHARE, (startSec - songSec) / lookAheadSec);
      const to = Math.min(1, (note.endSec - songSec) / lookAheadSec);
      if (to <= from) {
        continue;
      }
      const lit = !hit || held;
      const color =
        !lit || result === 'miss'
          ? LINEAR.white
          : note.gold
            ? LINEAR.gold
            : this.#colorOf(note.lane);
      const alpha = !lit || result === 'miss' ? 0.2 : held ? 0.95 : 0.78;
      const half = this.#gemWidth * TAIL_HALF;
      this.#ribbon(note, from, to, half, this.#lanes, color, alpha, alpha * 0.55);
      if (lit && result !== 'miss') {
        const core = held ? 0.85 : 0.45;
        this.#ribbon(note, from, to, half * 0.28, this.#light, LINEAR.white, core, core * 0.4);
        if (held) {
          this.#ribbon(note, from, to, half * 1.9, this.#light, color, 0.3, 0.1);
        }
      }
    }
  }

  /**
   * Draws the band of a roll: a wide ribbon with one stripe for each tap that fills it. The band
   * turns gold when the taps fill it (design 2.9).
   *
   * @param frame The state of the frame.
   * @param index The index of the roll.
   * @param note The roll.
   */
  #drawRoll(frame: FieldFrame, index: number, note: ChartNote): void {
    const { songSec, lookAheadSec, performance } = frame;
    const from = Math.max(0, (note.timeSec - songSec) / lookAheadSec);
    const to = Math.min(1, (note.endSec - songSec) / lookAheadSec);
    if (to <= from) {
      return;
    }
    const full = performance.rollTaps(index) >= note.taps;
    const color = full || note.gold ? LINEAR.gold : this.#colorOf(note.lane);
    const half = this.#gemWidth * ROLL_HALF;
    this.#ribbon(note, from, to, half, this.#lanes, LINEAR.shade, 0.55, 0.3);
    this.#ribbon(note, from, to, half, this.#lanes, color, 0.32, 0.16);
    const tapSec = (note.endSec - note.timeSec) / Math.max(1, note.taps);
    for (let k = 0; k < note.taps; k++) {
      const s0 = Math.max(from, (note.timeSec + k * tapSec - songSec) / lookAheadSec);
      const s1 = Math.min(
        to,
        (note.timeSec + (k + STRIPE_SHARE) * tapSec - songSec) / lookAheadSec,
      );
      if (s1 <= s0) {
        continue;
      }
      this.#ribbon(note, s0, s1, half, this.#lanes, color, 0.85, 0.85);
      this.#ribbon(
        note,
        s0,
        s1,
        half * 0.8,
        this.#light,
        color,
        full ? 0.5 : 0.25,
        full ? 0.5 : 0.25,
      );
    }
  }

  /**
   * Gives the scale of a gem at a share of its path: small when it leaves the seat.
   *
   * @param share The share of the time that is left.
   * @returns The scale, from 0.45 to 1.
   */
  #gemScale(share: number): number {
    if (share <= LANE_SHARE) {
      return 1;
    }
    const t = (1 - share) / (1 - LANE_SHARE);
    return 0.45 + 0.55 * Math.min(1, t * 1.6);
  }

  /**
   * Draws the gems, from the seats to the pads.
   *
   * @param frame The state of the frame.
   */
  #drawGems(frame: FieldFrame): void {
    const { chart, performance, songSec, lookAheadSec, nowMs } = frame;
    const bounce = 1 + this.#beatBounce(frame);
    let used = 0;
    for (let i = this.#firstVisible(frame); i < chart.notes.length && used < POOL.gems; i++) {
      const note = chart.notes[i];
      if (!note || note.timeSec > songSec + lookAheadSec) {
        break;
      }
      const result = performance.resultOf(i);
      if (result !== null && result !== 'miss') {
        continue;
      }
      // The head of a roll waits on the pad to the end of the roll.
      const rolling = note.kind === 'roll' && result === null;
      const share = (note.timeSec - songSec) / lookAheadSec;
      const at = rolling ? Math.max(0, share) : share;
      if (at < -PAST_SHARE) {
        continue;
      }
      const gem = this.#gems[used];
      const glow = this.#glows[used];
      const glint = this.#glints[used];
      used++;
      if (!gem || !glow || !glint) {
        continue;
      }
      const texture = this.#textureOf(note, result === 'miss');
      if (gem.material.map !== texture) {
        gem.material.map = texture;
      }
      this.#pathPoint(note, at, gem.position);
      const pulseAge = (frame.nowMs - (this.#pulseMs[note.lane] ?? -Infinity)) / 1000;
      const pulse = rolling && pulseAge < LIFE.pulse ? 1 + 0.3 * (1 - pulseAge / LIFE.pulse) : 1;
      const pending = result === null;
      const scale = this.#gemScale(at) * pulse * (pending ? bounce : 1);
      const padX = (GEM_TEXTURE.width / (GEM_TEXTURE.width - 2 * GEM_TEXTURE.pad)) * this.#gemWidth;
      gem.scale.set(padX * scale, padX * scale * 0.5, 1);
      const enter = Math.min(1, (1 - at) * 8);
      const past = at < 0 ? 1 + at / PAST_SHARE : 1;
      gem.material.opacity = Math.max(0, enter * past * (result === 'miss' ? 0.55 : 1));
      gem.visible = true;
      glow.position.copy(gem.position);
      glow.scale.set(this.#gemWidth * 1.9 * scale, this.#gemWidth * 1.3 * scale, 1);
      glow.material.color.copy(note.gold ? LINEAR.gold : this.#colorOf(note.lane));
      glow.material.opacity = result === 'miss' ? 0 : 0.5 * enter * past;
      glow.visible = true;
      const color = note.gold ? LINEAR.gold : this.#colorOf(note.lane);
      this.#drawGlint(glint, gem.position, scale, i, nowMs, pending ? enter * past : 0);
      if (pending && note.kind === 'tap' && at > 0) {
        this.#trail(note, at, color);
      }
      const rate = GLITTER_PER_SEC * (note.gold ? 2 : 1);
      if (pending && at > 0 && Math.random() < frame.dtSec * rate) {
        const sparkle = note.gold ? LINEAR.gold : (this.#glitterColors[note.lane] ?? LINEAR.white);
        const { x, y, z } = gem.position;
        this.#sprinkle([x, y, z], 1, sparkle, 0.25);
      }
    }
    for (let i = used; i < POOL.gems; i++) {
      for (const sprite of [this.#gems[i], this.#glows[i], this.#glints[i]]) {
        if (sprite) {
          sprite.visible = false;
        }
      }
    }
  }

  /**
   * Gives the bounce of the gems at the last beat: a short swell that dies away, stronger on a
   * downbeat, so that the gems move with the music (design 2.9).
   *
   * @param frame The state of the frame.
   * @returns The extra scale, from 0 to about 0.1.
   */
  #beatBounce(frame: FieldFrame): number {
    const { beats, songSec } = frame;
    let low = 0;
    let high = beats.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((beats[mid]?.timeSec ?? Infinity) <= songSec) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    const beat = beats[low - 1];
    if (!beat) {
      return 0;
    }
    const strength = beat.indexInBar === 0 ? 0.1 : 0.055;
    return strength * Math.exp(-(songSec - beat.timeSec) / BEAT_BOUNCE_SEC);
  }

  /**
   * Shows the star glint at the upper left of a gem: it turns slowly and twinkles.
   *
   * @param glint The sprite of the glint.
   * @param at The middle of the gem.
   * @param scale The scale of the gem.
   * @param seed The index of the note, so that each glint twinkles at its own time.
   * @param nowMs The time of the frame, in milliseconds.
   * @param alpha The alpha of the gem, or 0 to hide the glint.
   */
  #drawGlint(
    glint: Sprite,
    at: Vector3,
    scale: number,
    seed: number,
    nowMs: number,
    alpha: number,
  ): void {
    if (alpha <= 0) {
      glint.visible = false;
      return;
    }
    const width = this.#gemWidth * scale;
    const twinkle = 0.5 + 0.5 * Math.sin(nowMs / 160 + seed * 2.3);
    glint.visible = true;
    glint.position.set(at.x - width * 0.3, at.y + width * 0.09, at.z);
    const size = width * (0.35 + 0.35 * twinkle);
    glint.scale.set(size, size, 1);
    glint.material.rotation = nowMs / 900 + seed * 0.7;
    glint.material.opacity = alpha * (0.45 + 0.55 * twinkle);
  }

  /**
   * Draws the comet trail behind a gem: a streak of light along its path that thins and fades
   * toward the seat (design 2.9).
   *
   * @param note The note.
   * @param at The share of the time that is left at the gem.
   * @param color The color of the gem.
   */
  #trail(note: ChartNote, at: number, color: Color): void {
    const { a, b, c, d } = scratch;
    const point = scratch.e;
    const next = scratch.f;
    const to = Math.min(1, at + TRAIL_SHARE);
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const s0 = at + ((to - at) * s) / steps;
      const s1 = at + ((to - at) * (s + 1)) / steps;
      if (s1 <= s0) {
        break;
      }
      this.#pathPoint(note, s0, point);
      this.#pathPoint(note, s1, next);
      const side = sideOf(point, next, scratch.g);
      const k0 = 1 - s / steps;
      const k1 = 1 - (s + 1) / steps;
      const w0 = this.#gemWidth * 0.16 * k0 * this.#gemScale(s0);
      const w1 = this.#gemWidth * 0.16 * k1 * this.#gemScale(s1);
      a.copy(point).addScaledVector(side, -w0);
      b.copy(point).addScaledVector(side, w0);
      c.copy(next).addScaledVector(side, w1);
      d.copy(next).addScaledVector(side, -w1);
      this.#light.quad(a, b, c, d, color, 0.42 * k0 * k0, 0.42 * k1 * k1);
    }
  }

  /**
   * Draws the flash of light that runs up a lane after a hit.
   *
   * @param nowMs The time of the frame.
   */
  #drawLaneFlashes(nowMs: number): void {
    const { a, b, c, d } = scratch;
    for (let lane = 0; lane < this.#laneCount; lane++) {
      const flash = this.#laneFlashes[lane];
      if (!flash) {
        continue;
      }
      const age = (nowMs - flash.startMs) / 1000;
      if (age > LIFE.laneFlash) {
        continue;
      }
      const fade = flash.level * (1 - age / LIFE.laneFlash) ** 2;
      const reach = Math.min(1, 0.25 + age * 5);
      this.#across(lane * 2 + 0.1, 0, a);
      this.#across(lane * 2 + 1.9, 0, b);
      this.#across(lane * 2 + 1.9, reach, c);
      this.#across(lane * 2 + 0.1, reach, d);
      this.#light.quad(a, b, c, d, this.#colorOf(lane), 0.45 * fade, 0);
    }
  }

  /**
   * Gives the texture of a gem.
   *
   * @param note The note.
   * @param missed True after a miss.
   * @returns The texture.
   */
  #textureOf(note: ChartNote, missed: boolean): CanvasTexture {
    const textures = this.#gemTextures;
    if (missed) {
      return textures.missed;
    }
    if (note.kind === 'roll') {
      return note.gold ? textures.rollGold : (textures.rollLanes[note.lane] ?? textures.rollGold);
    }
    return note.gold ? textures.gold : (textures.lanes[note.lane] ?? textures.gold);
  }

  /**
   * Sends sparks up from the pad of each held hold note.
   *
   * @param frame The state of the frame.
   */
  #sprayHolds(frame: FieldFrame): void {
    for (let lane = 0; lane < this.#laneCount; lane++) {
      const pad = this.#pads[lane];
      const note = frame.chart.notes[frame.performance.heldNote(lane)];
      if (!pad || !note) {
        this.#holdSparks[lane] = 0;
        continue;
      }
      let due = (this.#holdSparks[lane] ?? 0) + frame.dtSec * HOLD_SPARKS_PER_SEC;
      const color = note.gold ? LINEAR.gold : this.#colorOf(lane);
      while (due >= 1) {
        this.#spray(pad, 1, color, 0.55);
        due -= 1;
      }
      this.#holdSparks[lane] = due;
    }
  }

  /**
   * Shows the pads: pressed, or red for a moment after a miss.
   *
   * @param frame The state of the frame.
   */
  #drawPads(frame: FieldFrame): void {
    for (const [lane, pad] of this.#padSprites.entries()) {
      const [idle, pressed] = this.#padTextures[lane] ?? [];
      const map = frame.pressed[lane] === true ? pressed : idle;
      if (map && pad.material.map !== map) {
        pad.material.map = map;
      }
      const missAge = (frame.nowMs - (this.#missMs[lane] ?? -Infinity)) / 1000;
      if (missAge < LIFE.miss) {
        pad.material.color.copy(LINEAR.danger).lerp(LINEAR.white, missAge / LIFE.miss);
      } else {
        pad.material.color.setRGB(1, 1, 1);
      }
    }
  }

  /**
   * Draws the beam of light that rises from a pad after a hit, and the soft beam of a held lane.
   *
   * @param frame The state of the frame.
   */
  #drawBeams(frame: FieldFrame): void {
    const { a, b, c, d } = scratch;
    const { nowMs } = frame;
    for (let lane = 0; lane < this.#laneCount; lane++) {
      const beam = this.#beams[lane];
      const pad = this.#pads[lane];
      if (!beam || !pad) {
        continue;
      }
      const age = (nowMs - beam.startMs) / 1000;
      const hit = age > LIFE.beam ? 0 : beam.level * (1 - age / LIFE.beam);
      const held = frame.performance.heldNote(lane) >= 0 ? 0.4 + 0.12 * Math.sin(nowMs / 55) : 0;
      const level = Math.max(hit, held);
      if (level <= 0) {
        continue;
      }
      const color = this.#colorOf(lane);
      const half = this.#gemWidth * 0.5;
      a.set(pad.x - half, pad.y, pad.z);
      b.set(pad.x + half, pad.y, pad.z);
      c.set(pad.x + half * 0.6, pad.y + 1.4, pad.z - 0.4);
      d.set(pad.x - half * 0.6, pad.y + 1.4, pad.z - 0.4);
      this.#light.quad(a, b, c, d, color, 0.75 * level, 0);
      a.set(pad.x - half * 0.25, pad.y, pad.z);
      b.set(pad.x + half * 0.25, pad.y, pad.z);
      c.set(pad.x + half * 0.15, pad.y + 1.6, pad.z - 0.45);
      d.set(pad.x - half * 0.15, pad.y + 1.6, pad.z - 0.45);
      this.#light.quad(a, b, c, d, LINEAR.white, 0.8 * level, 0);
    }
  }

  /**
   * Draws the rings and the star flares at the pads, and the flashes at the seats.
   *
   * @param nowMs The time of the frame.
   */
  #drawEffects(nowMs: number): void {
    const show = (
      effects: Effect[],
      sprites: readonly Sprite[],
      life: number,
      kind: 'ring' | 'flash' | 'flare',
    ): void => {
      let kept = 0;
      for (const effect of effects) {
        if ((nowMs - effect.startMs) / 1000 < life) {
          effects[kept++] = effect;
        }
      }
      effects.length = kept;
      for (const [i, sprite] of sprites.entries()) {
        const effect = effects[i];
        if (!effect) {
          sprite.visible = false;
          continue;
        }
        const t = (nowMs - effect.startMs) / 1000 / life;
        const grow = 1 - (1 - t) ** 3;
        sprite.visible = true;
        sprite.position.set(...effect.position);
        sprite.material.color.copy(effect.color);
        if (kind === 'ring') {
          const size = this.#gemWidth * (0.6 + 0.9 * grow) * (effect.strong ? 1.15 : 1);
          sprite.scale.set(size, size * 0.55, 1);
          sprite.material.opacity = (effect.strong ? 1 : 0.7) * (1 - t);
        } else if (kind === 'flare') {
          const size = this.#gemWidth * (effect.strong ? 3.4 : 2.3) * (0.45 + 0.55 * grow);
          sprite.scale.set(size, size, 1);
          sprite.material.rotation = 0.25 + 0.9 * t;
          sprite.material.opacity = (effect.strong ? 1 : 0.7) * (1 - t) ** 1.6;
        } else {
          const size = (effect.strong ? 0.75 : 0.5) * (0.6 + 0.6 * grow);
          sprite.scale.set(size, size, 1);
          sprite.material.opacity = 0.55 * (1 - t) ** 1.5;
        }
      }
    };
    show(this.#rings, this.#ringSprites, LIFE.ring, 'ring');
    show(this.#flares, this.#flareSprites, LIFE.flare, 'flare');
    show(this.#flashes, this.#flashSprites, LIFE.flash, 'flash');
  }

  /**
   * Hides the gems and the effects of the play, for the menu.
   *
   * @param shown False to hide the whole field.
   */
  setShown(shown: boolean): void {
    this.scene.visible = shown;
  }

  /**
   * Measures the pads on the screen after a render, for the touch areas and the texts.
   *
   * @param camera The camera of the frame.
   * @param width The width of the canvas, in CSS pixels.
   * @param height The height of the canvas, in CSS pixels.
   */
  measure(camera: PerspectiveCamera, width: number, height: number): void {
    const toScreen = (point: Vector3): readonly [number, number] => {
      const p = scratch.d.copy(point).project(camera);
      return [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
    };
    const xs = this.#pads.map((pad) => toScreen(pad)[0]);
    const [, y] = toScreen(this.#pads[0] ?? scratch.a);
    const [, farY] = toScreen(this.#entries[0] ?? scratch.a);
    const laneWidth = Math.abs((xs[1] ?? 0) - (xs[0] ?? 0));
    this.#screen = { xs, y, laneWidth, farY };
  }
}

/**
 * Gives the lane under a point of the screen, for a touch (design 2.9). The lower part of the
 * screen, from the far end of the lanes down, holds the touch areas. The outer lanes reach the
 * edges of the screen.
 *
 * @param screen The places of the pads on the screen.
 * @param x The x of the point, in CSS pixels.
 * @param y The y of the point, in CSS pixels.
 * @returns The lane, or `null` above the touch areas.
 */
export function laneAt(screen: PadScreen, x: number, y: number): number | null {
  if (y < screen.farY - screen.laneWidth * 0.5) {
    return null;
  }
  let best = 0;
  let bestDistance = Infinity;
  for (const [lane, padX] of screen.xs.entries()) {
    const distance = Math.abs(x - padX);
    if (distance < bestDistance) {
      best = lane;
      bestDistance = distance;
    }
  }
  return best;
}
