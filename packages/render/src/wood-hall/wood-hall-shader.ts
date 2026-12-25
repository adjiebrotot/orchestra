import { WOOD_GRAIN_GLSL } from '../stage.ts';
import { WOOD_KIND } from './wood-hall-mesh.ts';
import { WOOD_TIERS } from './wood-hall-tiers.ts';

/**
 * The light on a wall of slats from the lamps at its foot: the albedo of the gap, the strength of
 * the light (a factor of `uWash`), and the height in hall units at which it falls to 1/e. The
 * light starts at the gallery floor.
 */
const SLAT_LIGHT = { gap: 0.2, wash: 2.0, reach: 0.9 } as const;

/** The broad grain of a wall: the strength, and the width and length of a band in meters. */
const WALL_GRAIN = { strength: 0.42, width: 1.3, length: 18 } as const;
/**
 * The boards of the audience floor and of the treads of the tiers, in meters: the width and the
 * length of a board, the width of a seam, and the largest change of the color of a board by its
 * tone, its grain, and its seam, as a factor. The boards of the floor run toward the stage, and
 * the boards of a tread run along its arc.
 */
const FLOOR_BOARDS = {
  width: 0.12,
  length: 2.2,
  seam: 0.005,
  tone: 0.07,
  grain: 0.08,
  seamDark: 0.55,
} as const;
const GALLERY_FLOOR = WOOD_TIERS.count * WOOD_TIERS.rise;

/** The shader of the wood hall (design 4.5, wood hall). The mesh takes no scene light. */
export const WOOD_HALL_VERTEX = /* glsl */ `
attribute float kind;
attribute float share;
attribute float edge;
attribute float across;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vKind;
varying float vShare;
varying float vEdge;
varying float vAcross;
void main() {
  vColor = color;
  vKind = kind;
  vShare = share;
  vEdge = edge;
  vAcross = across;
  vUv = uv;
  vNormal = normal;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const WOOD_HALL_FRAGMENT = /* glsl */ `
uniform float uUnit;
// The place of the light of the stage, in meters.
uniform vec3 uStage;
uniform vec3 uGlow;
// The reach of the glow in hall units, its wrap around a face, the strength of the light from
// below, and the height in hall units at which that light falls to 1/e.
uniform vec4 uLight;
uniform vec3 uSky;
uniform vec3 uAmbient;
// The strength and the exponent of the sheen of the wood, and the strength of its rim.
uniform vec3 uSheen;
// The strength of the veneer bands of a shell, of the fine grain near the camera, and of the fine
// lines along a ribbon.
uniform vec3 uGrain;
// The color of the wash of a tall shell, and its reach in hall units.
uniform vec4 uWash;
// The part of the light at the floor, and the height of this shade in meters.
uniform vec2 uContact;
// The foot and the top of the mouth of a pipe above its foot, in meters.
uniform vec2 uMouth;
// The color of the gold highlight of a pipe, in linear values.
uniform vec3 uGold;
// The place of the main highlight across a pipe, its width, the part of the light that the bronze
// body keeps at the edge of a pipe, and the strength of the second highlight on the other side.
uniform vec4 uPipe;
// The light of the hidden lamps on the plaster at the floor, and the part of it at the top of the
// wall.
uniform vec4 uPlaster;
// The color of a lamp, in linear values.
uniform vec3 uLamp;
// The light of a cove lamp at its edge, and its reach in hall units.
uniform vec4 uCove;
// The light that the room gives back to a seat, from any side.
uniform vec3 uFill;
// The width of the lit strip of a cove lamp, in meters.
uniform float uBand;
// The strength of that strip on a canopy leaf, and how many times wider it is there.
uniform vec2 uLeafRim;
// The light structure of a ribbon, across its width from 0 at the foot to 1 at the top: the fall
// of the lit band at the foot, the strength of that band, where the dark far side starts, and the
// light that the far side keeps.
uniform vec4 uRibbon;
// The part of the light that a canopy leaf keeps at its far edge.
uniform float uLeafFar;
// The part of the light that a ribbon keeps on a face that turns away from the stage, and the
// range of the cosine to the stage over which the face goes from dark to lit.
uniform vec3 uTurn;
// The light structure of a big wall across its width, from 0 at the lit edge to 1 at the far edge:
// the fall of the lit band, its strength, where the far side starts, and the light that the far
// side keeps.
uniform vec4 uWall;
// The pale core color of the lit edge of a wall, and how many times wider than a cove strip it is.
uniform vec4 uWallLine;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vKind;
varying float vShare;
varying float vEdge;
varying float vAcross;

${WOOD_GRAIN_GLSL}
// The veneer of a shell, from 0 to 1: broad bands along the shell with clear edges, and fine
// lines that show only near the camera.
float veneer(vec2 uv) {
  float broad = woodNoise(vec2(uv.x * 0.14, uv.y * 4.0));
  float band = woodNoise(vec2(uv.x * 0.32 + broad * 1.5, uv.y * 13.0));
  float fine = woodOctave(vec2(uv.x * 1.1, uv.y * 48.0));
  return smoothstep(0.2, 0.8, broad) * 0.35 + smoothstep(0.2, 0.8, band) * 0.45 + fine * 0.2;
}

// The color factor of narrow boards at the place p, in meters, along the boards and then across
// them. The boards have staggered end joints, a thin seam, and a tone and a grain for each board. A
// seam is never thinner than a pixel, and the fine grain fades out with the pixel footprint.
float boardOctave(vec2 q) {
  vec2 w = fwidth(q);
  float fade = smoothstep(0.12, 0.3, max(w.x, w.y));
  return fade >= 1.0 ? 0.5 : mix(woodNoise(q), 0.5, fade);
}

float boardsFactor(vec2 p) {
  float across = p.y / ${FLOOR_BOARDS.width.toFixed(3)};
  float row = floor(across);
  float along = p.x / ${FLOOR_BOARDS.length.toFixed(2)} + 9.0 * woodHash(vec2(row, 5.1));
  float tone = woodHash(vec2(row, floor(along)));
  float edgeAcross = min(fract(across), 1.0 - fract(across)) * ${FLOOR_BOARDS.width.toFixed(3)};
  float edgeAlong = min(fract(along), 1.0 - fract(along)) * ${FLOOR_BOARDS.length.toFixed(2)};
  float halfSeam = ${(FLOOR_BOARDS.seam / 2).toFixed(4)};
  float wide = max(halfSeam, 0.75 * max(fwidth(p.x), fwidth(p.y)));
  float seamAcross = 1.0 - smoothstep(0.5 * wide, wide, edgeAcross);
  float seamAlong = 1.0 - smoothstep(0.5 * wide, wide, edgeAlong);
  float seam = max(seamAcross, seamAlong) * (halfSeam / wide);
  vec2 offset = vec2(tone * 53.0, tone * 17.0);
  float lines = boardOctave(vec2(p.x * 0.9 + offset.x, p.y * 140.0 + offset.y));
  float fine = boardOctave(vec2(p.x * 2.2 + offset.x, p.y * 380.0 + offset.y));
  float figure = boardOctave(vec2(p.x * 0.5 + offset.y, p.y * 11.0 + offset.x));
  float grain = clamp((lines - 0.5) * 1.1 + (fine - 0.5) * 0.6 + (figure - 0.5) * 0.9, -1.0, 1.0);
  return (1.0 + ${FLOOR_BOARDS.tone.toFixed(2)} * (2.0 * tone - 1.0)) *
    (1.0 + ${FLOOR_BOARDS.grain.toFixed(2)} * grain) *
    (1.0 - ${FLOOR_BOARDS.seamDark.toFixed(2)} * seam);
}

void main() {
  int kind = int(vKind + 0.5);
  if (kind == ${WOOD_KIND.lamp}) {
    // The share of a lamp face sets its brightness.
    gl_FragColor = vec4(uLamp * vShare, 1.0);
    #include <colorspace_fragment>
    return;
  }
  vec3 n = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 toStage = uStage - vWorld;
  float away = length(toStage);
  vec3 l = toStage / away;
  float reach = uLight.x * uUnit;
  float fall = 1.0 / (1.0 + away * away / (reach * reach));
  float facing = clamp((dot(n, l) + uLight.y) / (1.0 + uLight.y), 0.0, 1.0);
  float key = facing * fall * vShare;
  // The lit stage and the floor light each face that turns down, most near the floor.
  float below = (0.5 - 0.5 * n.y) * exp(-max(vWorld.y, 0.0) / (uLight.w * uUnit));
  vec3 light = uGlow * (key + uLight.z * below * fall * (0.4 + 0.6 * vShare));
  light += uSky * (0.5 + 0.5 * n.y) * smoothstep(0.0, 1.2 * uUnit, vWorld.y);
  light += uAmbient;

  // The light of a cove lamp falls off with the distance along the surface from its edge.
  light += uCove.rgb * exp(-vEdge / (uCove.w * uUnit));
  float strip = 0.0;

  vec3 albedo = vColor;
  vec3 gloss = vec3(0.0);
  bool wall = kind == ${WOOD_KIND.wall};
  if (kind == ${WOOD_KIND.sail} || kind == ${WOOD_KIND.leaf} || wall) {
    light += uWash.rgb * exp(-vUv.y / (uWash.w * uUnit));
    if (kind == ${WOOD_KIND.leaf}) {
      light *= mix(1.0, uLeafFar, smoothstep(0.0, 1.0, vAcross));
    } else if (wall) {
      light *= mix(1.0, uWall.w, smoothstep(uWall.z, 0.6, vAcross));
      light += uCove.rgb * uWall.y * exp(-vAcross / uWall.x);
    } else {
      light *= mix(1.0, uRibbon.w, smoothstep(uRibbon.z, 0.55, vAcross));
      light += uCove.rgb * uRibbon.y * exp(-vAcross / uRibbon.x);
      light *= mix(uTurn.x, 1.0, smoothstep(uTurn.y, uTurn.z, dot(n, l)));
    }
    float lines = sin(vUv.y * 150.0 + 4.0 * woodNoise(vec2(vUv.x * 0.06, vUv.y * 2.0)));
    albedo *= 1.0 + uGrain.z * lines;
    // A shell is darker at the floor, where it meets the stage.
    light *= mix(uContact.x, 1.0, smoothstep(-0.4, uContact.y, vWorld.y));
    albedo *= mix(1.0 - uGrain.x, 1.0 + 0.4 * uGrain.x, veneer(vUv));
    albedo *= 1.0 + uGrain.y * woodGrain(vec3(vUv.x, 0.0, vUv.y));
    if (wall) {
      float bend = woodNoise(vec2(vUv.x / ${WALL_GRAIN.length.toFixed(1)}, 7.0));
      float band = woodNoise(vec2(
        vUv.x / ${WALL_GRAIN.length.toFixed(1)} + bend,
        vUv.y / ${WALL_GRAIN.width.toFixed(1)}
      ));
      albedo *= 1.0 + ${WALL_GRAIN.strength.toFixed(2)} * (smoothstep(0.2, 0.8, band) - 0.5);
    }
    vec3 h = normalize(l + view);
    float lobe = pow(max(dot(n, h), 0.0), uSheen.y);
    // The rounding of the dot product can give more than 1, and a power of a negative base is not a
    // number.
    float rim = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 4.0);
    gloss = uGlow * (uSheen.x * lobe * fall * vShare) + albedo * light * (uSheen.z * rim);
    bool leaf = kind == ${WOOD_KIND.leaf};
    float reach = leaf ? uBand * uLeafRim.y : (wall ? uBand * uWallLine.w : uBand);
    float width = max(reach, fwidth(vEdge) * 1.5);
    strip = (1.0 - smoothstep(0.5 * width, width, vEdge)) * (reach / width);
    strip *= leaf ? uLeafRim.x : 1.0;
    if (wall) {
      gl_FragColor = vec4(albedo * light + gloss + uWallLine.rgb * strip, 1.0);
      #include <colorspace_fragment>
      return;
    }
  } else if (kind == ${WOOD_KIND.plaster}) {
    float high = smoothstep(0.0, 1.2 * uUnit, vWorld.y);
    light += uPlaster.rgb * mix(1.0, uPlaster.w, high) * (0.45 + 0.55 * vShare);
  } else if (kind == ${WOOD_KIND.slat}) {
    // Vertical slats of different width, with a dark gap between them. The lamps at the foot of
    // the wall light them from below.
    float cell = vUv.x / 0.16;
    float id = floor(cell);
    float f = fract(cell);
    float h = woodHash(vec2(id, 3.7));
    float width = 0.6 + 0.3 * h;
    float fill = smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(width - 0.08, width, f));
    albedo *= mix(${SLAT_LIGHT.gap.toFixed(2)}, 0.8 + 0.4 * woodHash(vec2(id, 9.1)), fill);
    light += uWash.rgb * ${SLAT_LIGHT.wash.toFixed(1)} *
      exp(-max(vWorld.y - ${GALLERY_FLOOR.toFixed(3)} * uUnit, 0.0) / (${SLAT_LIGHT.reach.toFixed(2)} * uUnit));
  } else if (kind == ${WOOD_KIND.floor}) {
    albedo *= boardsFactor(vec2(vWorld.z, vWorld.x));
  } else if (kind == ${WOOD_KIND.tread}) {
    albedo *= boardsFactor(vUv);
  } else if (kind == ${WOOD_KIND.seat}) {
    // A seat is darker at its foot, where the next row hides the light.
    albedo *= mix(0.4, 1.0, smoothstep(0.0, 0.75, vUv.y));
    light += uFill * (0.5 + 0.5 * n.y);
  } else if (kind == ${WOOD_KIND.pipe}) {
    // Bronze metal: a darker body that is darkest at the two edges of a pipe, and a narrow gold
    // highlight along one side.
    float across = max(dot(n, view), 0.0);
    albedo *= uPipe.z + (1.0 - uPipe.z) * across * across * across;
    float side = (vUv.x - uPipe.x) / uPipe.y;
    float other = (vUv.x + uPipe.x) / uPipe.y;
    float lobes = exp(-side * side) + uPipe.w * exp(-other * other);
    gloss = uGold * (lobes * fall * vShare);
    float mouth = step(abs(vUv.x), 0.5) * step(uMouth.x, vUv.y) * step(vUv.y, uMouth.y);
    gloss += uGold * (0.45 * mouth * fall * vShare);
  }
  gl_FragColor = vec4(albedo * light + gloss + uLamp * strip, 1.0);
  #include <colorspace_fragment>
}
`;
