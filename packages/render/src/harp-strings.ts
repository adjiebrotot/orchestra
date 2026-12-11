import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from 'three';
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';

import type { HarpStrings } from '@pawchestra/core/models/instruments/hold.ts';

/** The look of the swing of the harp strings (design 4.5, 4.6). */
export const STRING_SWING = {
  /**
   * The factor of the swing over a real pluck (`StringLine.swing`). A swing of a few millimeters
   * shows only in a close shot, so the band is wider than the real swing.
   */
  strength: 1.5,
  /**
   * The factor of the coverage of each pixel. At 1 (the share of the time in which the wire
   * covers the pixel), a thin pale string on the pale harp almost disappears.
   */
  density: 1.5,
  /**
   * The largest opacity of a pixel of a band. Below 1, the overlapping bands of the bass strings
   * stay translucent and do not fill one solid area.
   */
  opacity: 0.4,
};

/** One segment border lies at the pluck point, where the triangle of the pluck has its apex. */
const BAND_SEGMENTS = 8;

/** In pixels. */
const bandViewHeight = { value: 900 };

const bandDensity = { value: 1 };

const bandOpacity = { value: 1 };

/**
 * Sets the height of the target of the scene pass, in pixels, so that each band is at least one
 * pixel wide (design 4.6).
 */
export function setBandViewHeight(pixels: number): void {
  bandViewHeight.value = Math.max(pixels, 1);
}

/**
 * Widens the band toward the camera to the wire radius plus the swing across the string,
 * rounding from the triangle of the pluck to the arc of the first mode.
 */
const BAND_VERTEX = /* glsl */ `
vec3 bandAlong = aBandWire.xyz;
float bandRadius = aBandWire.w;
float bandT = aBandPlace.y;
float bandPluck = aBandPlace.z;
float bandTriangle = bandT < bandPluck ? bandT / bandPluck : (1.0 - bandT) / (1.0 - bandPluck);
float bandForm = mix(bandTriangle, sin(PI * bandT), aBandSwing.y);
vec3 bandCamera = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vec3 bandSide = cross(bandAlong, bandCamera - position);
float bandSideLength = length(bandSide);
bandSide = bandSideLength > 1e-7 ? bandSide / bandSideLength : aBandAxis.xyz;
vec3 bandFront = cross(bandSide, bandAlong);
vec3 bandShort = cross(bandAlong, aBandAxis.xyz);
float bandSwing = aBandSwing.x * bandForm *
  length(vec2(dot(bandSide, aBandAxis.xyz), aBandAxis.w * dot(bandSide, bandShort)));
vec4 bandView = modelViewMatrix * vec4(position, 1.0);
float bandPixel = max(-bandView.z, 1e-4) * 2.0 / (projectionMatrix[1][1] * uBandViewHeight);
float bandHalf = max(bandRadius + bandSwing, 0.5 * bandPixel) + 0.75 * bandPixel;
bandHalf = aBandSwing.x > 0.0 ? bandHalf : 0.0;
vec3 bandPoint = position + bandSide * (bandHalf * aBandPlace.x);
vBandLateral = bandHalf * aBandPlace.x;
vBandHalfPixel = 0.5 * bandPixel;
vBandRadius = bandRadius;
vBandSwing = bandSwing;
vBandSide = mat3(modelViewMatrix) * bandSide;
vBandFront = mat3(modelViewMatrix) * bandFront;
vec3 objectNormal = bandFront;
`;

const BAND_VERTEX_HEAD = /* glsl */ `
attribute vec4 aBandWire;
attribute vec3 aBandPlace;
attribute vec4 aBandAxis;
attribute vec2 aBandSwing;
uniform float uBandViewHeight;
varying float vBandLateral;
varying float vBandHalfPixel;
varying float vBandRadius;
varying float vBandSwing;
varying vec3 vBandSide;
varying vec3 vBandFront;
`;

/**
 * A wire center on a sine swing of the amplitude `a` passes the lateral place `y` in the share
 * `1 / (pi sqrt(a^2 - y^2))` of the time.
 */
const BAND_FRAGMENT_HEAD = /* glsl */ `
uniform float uBandDensity;
uniform float uBandOpacity;
varying float vBandLateral;
varying float vBandHalfPixel;
varying float vBandRadius;
varying float vBandSwing;
varying vec3 vBandSide;
varying vec3 vBandFront;
float bandIntegral(float y, float a) {
  return abs(y) >= a ? 0.5 * PI * abs(y) : y * asin(y / a) + sqrt(a * a - y * y);
}
`;

/**
 * The share of the time in which the swinging wire covers the pixel, as a mean over the width of
 * the pixel.
 */
const BAND_COVERAGE = /* glsl */ `
{
  float h = max(vBandHalfPixel, 1e-7);
  float a = max(vBandSwing, 1e-4 * vBandRadius);
  float r = vBandRadius;
  float y = vBandLateral;
  float c = ((bandIntegral(y + h + r, a) - bandIntegral(y - h + r, a))
    - (bandIntegral(y + h - r, a) - bandIntegral(y - h - r, a))) / (2.0 * PI * h);
  c = clamp(c, 0.0, 1.0);
  if (c < 0.003) {
    discard;
  }
  diffuseColor.a *= min(c * uBandDensity, uBandOpacity);
}
`;

/** The normal of a round wire across the band. A wide swing spreads it toward the face. */
const BAND_NORMAL = /* glsl */ `
{
  float width = vBandRadius + vBandSwing;
  float resolved = smoothstep(0.75, 2.5, width / max(vBandHalfPixel, 1e-7));
  float across = clamp(vBandLateral / width, -1.0, 1.0) * mix(1.0, 0.3, vBandSwing / width) * resolved;
  normal = normalize(normalize(vBandSide) * across + normalize(vBandFront) * sqrt(max(0.0, 1.0 - across * across)));
}
`;

/**
 * Adds the band of a swinging string to a standard material (design 4.6). Call it in
 * `onBeforeCompile`, after the patch of the shared material.
 */
function addBand(shader: WebGLProgramParametersWithUniforms): void {
  const vertexChunks = [
    '#include <common>',
    '#include <beginnormal_vertex>',
    '#include <begin_vertex>',
  ];
  const fragmentChunks = [
    '#include <common>',
    '#include <color_fragment>',
    '#include <normal_fragment_maps>',
  ];
  if (
    !vertexChunks.every((chunk) => shader.vertexShader.includes(chunk)) ||
    !fragmentChunks.every((chunk) => shader.fragmentShader.includes(chunk))
  ) {
    throw new Error('The shader has no chunk of three.js that the band knows. Update addBand().');
  }
  shader.uniforms['uBandViewHeight'] = bandViewHeight;
  shader.uniforms['uBandDensity'] = bandDensity;
  shader.uniforms['uBandOpacity'] = bandOpacity;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${BAND_VERTEX_HEAD}`)
    .replace('#include <beginnormal_vertex>', BAND_VERTEX)
    .replace('#include <begin_vertex>', 'vec3 transformed = bandPoint;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${BAND_FRAGMENT_HEAD}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${BAND_COVERAGE}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${BAND_NORMAL}`);
}

const bandMaterials = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();

/**
 * Clones the shared material with alpha blend and no depth write, so that the depth passes and
 * the shadow map skip the bands.
 */
function bandMaterial(shared: MeshStandardMaterial): MeshStandardMaterial {
  let material = bandMaterials.get(shared);
  if (!material) {
    const band = shared.clone();
    band.transparent = true;
    band.depthWrite = false;
    band.onBeforeCompile = (shader, renderer) => {
      shared.onBeforeCompile(shader, renderer);
      addBand(shader);
    };
    // The program key of the shared material, plus the band patch: with the default key, the
    // source of this arrow, the bands of two shared materials would share one program.
    band.customProgramCacheKey = () => `${shared.customProgramCacheKey()} band`;
    material = band;
    bandMaterials.set(shared, band);
  }
  return material;
}

export interface StringBands {
  readonly strings: HarpStrings;
  /** A child of the player mesh that follows the bone of the strings. */
  readonly mesh: Mesh;
  readonly swing: BufferAttribute;
  /** The swing of each string in meters, and its round share. */
  readonly shown: Float32Array;
}

const BAND_VERTICES = 2 * (BAND_SEGMENTS + 1);

function bandRows(pluck: number): number[] {
  const below = BAND_SEGMENTS / 2;
  return Array.from({ length: BAND_SEGMENTS + 1 }, (_, k) =>
    k <= below ? (pluck * k) / below : pluck + ((1 - pluck) * (k - below)) / below,
  );
}

/**
 * Creates the bands of the strings of one harp player (design 4.6). Each band takes the color
 * and the finish of the first corner of its string in `geometry`, so that it has the color of
 * the string with its baked light.
 */
export function createStringBands(
  strings: HarpStrings,
  geometry: BufferGeometry,
  shared: MeshStandardMaterial,
): StringBands {
  const colors = geometry.getAttribute('color');
  const uvs = geometry.getAttribute('uv');
  if (!colors || !uvs) {
    throw new Error('The geometry of a harp player has no colors or no finish coordinates.');
  }

  const count = strings.lines.length * BAND_VERTICES;
  const position = new Float32Array(count * 3);
  const wire = new Float32Array(count * 4);
  const place = new Float32Array(count * 3);
  const axis = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const index: number[] = [];
  const along = new Vector3();
  const [ax, ay, az] = strings.swing;
  for (const [i, line] of strings.lines.entries()) {
    const corner = strings.corners[i] ?? 0;
    const bottom = new Vector3(...line.bottom);
    along.set(...line.top).sub(bottom);
    const length = along.length();
    along.divideScalar(length);
    for (const [k, t] of bandRows(line.pluck).entries()) {
      for (const side of [-1, 1]) {
        const v = i * BAND_VERTICES + 2 * k + (side > 0 ? 1 : 0);
        position.set(
          [
            ...bottom
              .clone()
              .addScaledVector(along, t * length)
              .toArray(),
          ],
          v * 3,
        );
        wire.set([along.x, along.y, along.z, line.radius], v * 4);
        place.set([side, t, line.pluck], v * 3);
        axis.set([ax, ay, az, strings.cross], v * 4);
        color.set([colors.getX(corner), colors.getY(corner), colors.getZ(corner)], v * 3);
        uv.set([uvs.getX(corner), uvs.getY(corner)], v * 2);
      }
      if (k > 0) {
        const a = i * BAND_VERTICES + 2 * (k - 1);
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }

  const bands = new BufferGeometry();
  bands.setAttribute('position', new BufferAttribute(position, 3));
  bands.setAttribute('aBandWire', new BufferAttribute(wire, 4));
  bands.setAttribute('aBandPlace', new BufferAttribute(place, 3));
  bands.setAttribute('aBandAxis', new BufferAttribute(axis, 4));
  bands.setAttribute('color', new BufferAttribute(color, 3));
  bands.setAttribute('uv', new BufferAttribute(uv, 2));
  const swing = new BufferAttribute(new Float32Array(count * 2), 2);
  swing.setUsage(DynamicDrawUsage);
  bands.setAttribute('aBandSwing', swing);
  bands.setIndex(index);

  const mesh = new Mesh(bands, bandMaterial(shared));
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  bands.setDrawRange(0, 0);
  return { strings, mesh, swing, shown: new Float32Array(strings.lines.length * 2) };
}

/**
 * Moves the bands of a harp player to `swings` (design 4.6) and returns the swing of each string
 * in meters. `matrices` holds 16 numbers for each bone, with the bone of the strings at `offset`.
 * The visibility of the mesh stays on, because the depth pass of the post effects hides and shows
 * the bands.
 */
export function updateStringBands(
  bands: StringBands,
  swings: Float32Array | null | undefined,
  matrices: Float32Array,
  offset: number,
): Float32Array {
  const { strings, mesh, swing, shown } = bands;
  bandDensity.value = STRING_SWING.density;
  bandOpacity.value = STRING_SWING.opacity;
  const out = swing.array;
  if (!(out instanceof Float32Array)) {
    return shown;
  }
  let from = Infinity;
  let to = -Infinity;
  let swinging = false;
  const lines = strings.lines;
  for (let i = 0; i < lines.length; i++) {
    const size = (swings?.[2 * i] ?? 0) * (lines[i]?.swing ?? 0) * STRING_SWING.strength;
    const round = swings?.[2 * i + 1] ?? 1;
    swinging ||= size > 0;
    if (size === shown[2 * i] && round === shown[2 * i + 1]) {
      continue;
    }
    shown[2 * i] = size;
    shown[2 * i + 1] = round;
    for (let v = i * BAND_VERTICES; v < (i + 1) * BAND_VERTICES; v++) {
      out[2 * v] = size;
      out[2 * v + 1] = round;
    }
    from = Math.min(from, i * BAND_VERTICES);
    to = Math.max(to, (i + 1) * BAND_VERTICES);
  }
  mesh.geometry.setDrawRange(0, swinging ? Infinity : 0);
  if (swinging) {
    mesh.matrix.fromArray(matrices, offset);
    mesh.matrixWorldNeedsUpdate = true;
  }
  if (from < to) {
    // A range that the renderer did not upload, for example of a hidden mesh, joins the new range.
    const pending = swing.updateRanges[0];
    if (pending) {
      from = Math.min(from, pending.start / 2);
      to = Math.max(to, (pending.start + pending.count) / 2);
      swing.clearUpdateRanges();
    }
    swing.addUpdateRange(from * 2, (to - from) * 2);
    swing.needsUpdate = true;
  }
  return shown;
}
