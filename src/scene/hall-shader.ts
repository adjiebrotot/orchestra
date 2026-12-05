/**
 * The shader of the hall shell (design 4.5, hall). The geometry is plain: flat faces with a kind,
 * a height on the face, and a normal. All faces stand on the axes of the room, so the fragment
 * shader finds the wall and the place along it from the normal and the world position. It draws
 * the panels, the pilasters, the gilded trim, the seats, and the light of each pixel, so a small
 * triangle count gives a rich surface. The light is analytic: the glow of the stage, a cool
 * ambient from above, and a pool of light around each lamp of a row.
 */

import { HASH_GLSL } from './hash-glsl.ts';
import { SEE_FRAGMENT_HEAD, SEE_VERTEX_BODY, SEE_VERTEX_HEAD } from './see-through.ts';

/** The kinds of the faces of the shell. The geometry writes them, and the fragment shader reads them. */
export const HALL_KIND = {
  wall: 0,
  rail: 1,
  trim: 2,
  balconyFloor: 3,
  underside: 4,
  seat: 5,
  carpet: 6,
  seatTop: 10,
  seatBack: 11,
  column: 12,
  stageWall: 13,
  ornament: 14,
  apron: 15,
  ceiling: 16,
  chandelier: 17,
  gilt: 18,
  slat: 19,
  boxFront: 20,
  curtain: 21,
  frieze: 22,
  dentil: 23,
  capital: 24,
  velvet: 25,
  cove: 27,
  lip: 28,
  crown: 29,
  trophy: 30,
} as const;

/**
 * The kinds of faces that never hide a player: they stand on a wall or on the ceiling, so they
 * take no part in the see-through test ({@link SeeThrough}) and stay solid in each view.
 */
const SOLID_KINDS: ReadonlySet<number> = new Set([
  HALL_KIND.wall,
  HALL_KIND.stageWall,
  HALL_KIND.crown,
  HALL_KIND.ceiling,
  HALL_KIND.chandelier,
  HALL_KIND.cove,
]);

/**
 * The offset that marks a face of any kind as fixed: a face with the kind `HALL_KIND.x + FIXED_KIND`
 * has the look of its kind, but it never hides a player. The wall mounted ornaments have it.
 */
export const FIXED_KIND = 100;

/**
 * Tells if a face stays solid in each view and takes no part in the see-through test.
 *
 * @param kind The kind of the face, with the offset {@link FIXED_KIND} or without it.
 * @returns True for a fixed face.
 */
export function isFixedKind(kind: number): boolean {
  return kind >= FIXED_KIND || SOLID_KINDS.has(kind);
}

/** The size of the array of the chandeliers of the fragment shader. */
export const CHANDELIER_SLOTS = 6;

/** The size of the array of the lamp slots of the fragment shader. */
export const LAMP_SLOTS = 8;

/**
 * The width of the band along each wall, as a part of the half width of the room: a part inside it
 * belongs to the wall ({@link OUTSIDE_FADE}). The band holds the balconies, the columns, and the
 * lamps. It leaves the rows of the stalls out.
 */
const WALL_BAND = 0.2;

/**
 * The GLSL of the view of a part from outside the room: the opacity of a part, from the place of
 * the camera. A part that stands within {@link WALL_BAND} of a wall belongs to that wall. It fades
 * out when the camera is beyond the plane of the wall, as the culled faces of the wall. The fade
 * runs between `from` and `to` meters of the camera from the plane, and a negative value is inside
 * the room. A part in the middle of the room does not fade: a seat that hides a player becomes
 * see-through by its bay ({@link SeeThrough}).
 */
export const OUTSIDE_FADE = /* glsl */ `
uniform vec4 uRoom;
float outsideFade(vec2 anchor, float from, float to) {
  vec2 q = anchor - uRoom.xy;
  bool atSide = abs(q.x) * uRoom.w > abs(q.y) * uRoom.z;
  float depth = atSide ? uRoom.z - abs(q.x) : uRoom.w - abs(q.y);
  float band = ${WALL_BAND} * uRoom.z;
  float beyond = atSide
    ? (cameraPosition.x - uRoom.x) * (q.x >= 0.0 ? 1.0 : -1.0) - uRoom.z
    : (cameraPosition.z - uRoom.y) * (q.y >= 0.0 ? 1.0 : -1.0) - uRoom.w;
  float outside = 1.0 - smoothstep(from, to, beyond);
  return mix(1.0, outside, 1.0 - smoothstep(0.8 * band, band, depth));
}
`;

/**
 * The vertex shader of the shell, with the opacity of its bay ({@link SEE_VERTEX_HEAD}). The parts
 * near the wall that a camera outside the room has crossed fade out ({@link OUTSIDE_FADE}), and
 * the ceiling stays, because a camera above it sees through its culled face.
 */
export const SHELL_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
${OUTSIDE_FADE}
attribute vec2 anchor;
attribute float kind;
attribute float local;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vKind;
varying float vLocal;
varying float vAcross;
void main() {
  vColor = color;
  vKind = kind;
  vLocal = local;
  vNormal = normal;
  // The place across a vertical quad, from -1 at one edge to 1 at the other: the sign at each
  // corner, from the middle of the quad (its anchor), interpolates to a straight ramp.
  vAcross = sign(dot(position.xz - anchor, vec2(-normal.z, normal.x)));
  ${SEE_VERTEX_BODY}
  if (mod(kind, ${FIXED_KIND}.0) < ${HALL_KIND.ceiling}.0 - 0.5) {
    vSee *= outsideFade(anchor, -2.0, 0.0);
  }
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** The fragment shader of the shell. */
export const SHELL_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
uniform vec4 uRoom;
uniform vec2 uBay;
uniform float uUnit;
uniform float uSeat;
uniform float uFloorY;
uniform float uWallHeight;
uniform vec4 uGlow;
uniform vec3 uSeatEdge;
uniform float uSeatGlow;
uniform vec3 uLampWash;
uniform float uBoxWash;
uniform float uApronSpill;
uniform float uGlint;
uniform vec2 uCeilingLight;
uniform float uEndWash;
uniform float uTop;
uniform vec3 uRows;
uniform vec2 uCoffer;
uniform vec2 uChand[${CHANDELIER_SLOTS}];
uniform vec4 uSlots[${LAMP_SLOTS}];
uniform vec4 uSlotSize;
uniform vec3 uSlotLens;
uniform vec2 uWindow;
uniform vec3 uMoon;
uniform vec2 uSpans[3];
uniform vec3 uWarm;
uniform vec3 uCool;
uniform vec3 uGold;
uniform vec3 uWood;
uniform vec3 uPlaster;
uniform vec3 uShell;
uniform vec4 uStageWall;
uniform vec2 uStageBand;
uniform vec2 uFront;
uniform vec2 uArc;
uniform vec3 uFabric;
uniform vec3 uPoolColor;
uniform vec3 uAo;
uniform vec3 uMat;
uniform vec4 uWoodTone;
uniform vec4 uOrder;
uniform vec3 uBands;
uniform vec4 uSplay;
uniform float uPlain;
uniform vec2 uBox;
uniform vec4 uSlatWash;
uniform vec2 uSlatReach;
uniform vec2 uBeam;
uniform vec2 uCrown;
uniform vec3 uTrophy;
uniform vec4 uCrownLight;
uniform sampler2D uNames;
uniform vec4 uNameGrid;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vKind;
varying float vLocal;
varying float vAcross;

${HASH_GLSL}
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// The part of a pixel inside a shape, from the distance d to its edge (negative inside), with a
// soft edge of one pixel, so that a small carved form stays sharp in a close view.
float aa(float d) {
  return clamp(0.5 - d / max(fwidth(d), 1e-5), 0.0, 1.0);
}

// The distance from p to the segment from a to b.
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

// A festoon of laurel: a stem that sags from its two ends to its middle, with pairs of leaves along
// it that grow toward the middle. q is the place from the middle of the line between the two ends,
// in meters, hw the half span, and sag the drop of the middle. The result is the part of the point
// that is gilded.
float laurelFestoon(vec2 q, float hw, float sag) {
  float pitch = 0.013 * uUnit;
  float cover = 0.0;
  for (int i = -1; i <= 1; i++) {
    float k = floor(q.x / pitch) + float(i);
    float kx = (k + 0.5) * pitch;
    float u = clamp(kx / hw, -1.0, 1.0);
    float ky = -sag * (1.0 - u * u);
    float slope = 2.0 * sag * u / hw;
    float size = 0.55 + 0.55 * (1.0 - u * u);
    vec2 axes = vec2(0.0105, 0.0042) * uUnit * size;
    for (int j = 0; j < 2; j++) {
      // A pair of leaves at each step: one turns up and one turns down from the stem, and each
      // points along the stem toward the middle of the festoon.
      float toward = q.x > 0.0 ? 3.14159 : 0.0;
      float ang = atan(slope) + toward + (j == 0 ? 0.6 : -0.6);
      vec2 c = vec2(q.x - kx, q.y - ky) - 0.8 * axes.x * vec2(cos(ang), sin(ang));
      vec2 l = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * c;
      cover = max(cover, aa((length(l / axes) - 1.0) * axes.y));
    }
  }
  float u = clamp(q.x / hw, -1.0, 1.0);
  float stem = abs(q.y + sag * (1.0 - u * u)) - 0.0018 * uUnit;
  return max(cover, aa(stem));
}

// A trumpet from its mouthpiece a to the rim of its bell b: a thin tube that flares into a bell
// over the last part of its length, with a straight rim. The result is the distance to its
// outline.
float trumpet(vec2 q, vec2 a, vec2 b) {
  vec2 ba = b - a;
  float len = length(ba);
  vec2 dir = ba / len;
  float along = dot(q - a, dir);
  float across = abs(dot(q - a, vec2(-dir.y, dir.x)));
  float t = clamp(along / len, 0.0, 1.0);
  float r = 0.01 + 0.055 * pow(smoothstep(0.7, 1.0, t), 2.2);
  float tube = max(max(across - r, along - len), -along);
  float knob = length(q - a) - 0.016;
  float rim = max(abs(along - len + 0.008) - 0.008, across - r - 0.008);
  return min(min(tube, knob), rim);
}

// The gilded trophy of music on the panel of the crown (design 4.5, hall): a lyre on two crossed
// trumpets, hung from a cord and a ribbon with a bow, with a drop of laurel leaves under it. q is
// the place on the panel, with its half height as the unit and its middle at 0. The result is the
// part of the point that is gilded. No part closes into a wreath or a ring.
float trophy(vec2 q) {
  vec2 m = vec2(abs(q.x), q.y);
  // The bow: a knot, two loops, and two tails that fall out to the sides.
  float d = length(q - vec2(0.0, 0.8)) - 0.032;
  vec2 loop = (m - vec2(0.1, 0.81)) / vec2(0.085, 0.048);
  d = min(d, (abs(length(loop) - 1.0) - 0.36) * 0.048);
  float tail = sdSegment(m, vec2(0.02, 0.78), vec2(0.25 + 0.02 * sin(m.y * 30.0), 0.6)) - 0.016;
  d = min(d, tail);
  // The cord from the knot to the lyre.
  d = min(d, sdSegment(q, vec2(0.0, 0.77), vec2(0.0, 0.47)) - 0.008);
  // The two crossed trumpets behind the lyre.
  d = min(d, trumpet(q, vec2(-0.27, -0.66), vec2(0.27, 0.3)));
  d = min(d, trumpet(q, vec2(0.27, -0.66), vec2(-0.27, 0.3)));
  // The lyre: a sound box, two arms that swell out and turn in with a scroll at each tip, a yoke,
  // and five strings.
  d = min(d, sdBox(q - vec2(0.0, -0.37), vec2(0.1, 0.045)) - 0.03);
  float t = clamp((m.y + 0.32) / 0.76, 0.0, 1.0);
  float armX = 0.085 + 0.16 * sin(3.14159 * 0.85 * t) - 0.05 * t;
  float slope = (0.16 * 3.14159 * 0.85 * cos(3.14159 * 0.85 * t) - 0.05) / 0.76;
  float arm = abs(m.x - armX) / sqrt(1.0 + slope * slope) - (0.03 - 0.014 * t);
  arm = max(arm, max(-0.32 - m.y, m.y - 0.44));
  d = min(d, arm);
  d = min(d, abs(length(m - vec2(0.155, 0.47)) - 0.03) - 0.011);
  d = min(d, sdSegment(q, vec2(-0.15, 0.36), vec2(0.15, 0.36)) - 0.016);
  float strings = abs(fract(q.x / 0.032 + 0.5) - 0.5) * 0.032 - 0.0035;
  d = min(d, max(strings, max(abs(q.x) - 0.07, max(-0.33 - q.y, q.y - 0.36))));
  // The drop of laurel under the lyre: a stem with a pair of leaves at each step, and a bud.
  d = min(d, sdSegment(q, vec2(0.0, -0.42), vec2(0.0, -0.86)) - 0.008);
  float k = clamp(floor((-0.46 - q.y) / 0.075 + 0.5), 0.0, 5.0);
  vec2 c = vec2(m.x - 0.03, q.y + 0.46 + k * 0.075 + 0.012);
  vec2 leaf = mat2(0.8, 0.6, -0.6, 0.8) * c;
  d = min(d, (length(leaf / vec2(0.042, 0.016)) - 1.0) * 0.016);
  d = min(d, length(q - vec2(0.0, -0.89)) - 0.022);
  // A pendant of laurel hangs from the end of each tail of the ribbon, down the side of the panel,
  // and ends with a bud. The two pendants never meet, so they make no wreath.
  float px = 0.27 + 0.025 * sin((q.y - 0.5) * 4.0);
  d = min(d, max(abs(m.x - px) - 0.006, max(-0.18 - q.y, q.y - 0.62)));
  float pk = clamp(floor((0.5 - q.y) / 0.07 + 0.5), 0.0, 9.0);
  vec2 pc = vec2(m.x - px, q.y - 0.5 + pk * 0.07);
  for (int j = 0; j < 2; j++) {
    float ang = j == 0 ? -0.75 : -2.39;
    vec2 off = pc - 0.034 * vec2(cos(ang), sin(ang));
    vec2 pl = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * off;
    d = min(d, (length(pl / vec2(0.04, 0.015)) - 1.0) * 0.015);
  }
  d = min(d, length(m - vec2(px, -0.21)) - 0.018);
  return aa(d);
}

// The place along a slat wall from its inner end at the wall behind the stage. The two walls
// mirror each other.
float splayAlong(vec3 p) {
  vec2 run = vec2(uRoom.x + uRoom.z - uSplay.x, uSplay.z);
  return dot(vec2(abs(p.x - uRoom.x) - uSplay.x, p.z - uSplay.y), normalize(run));
}

// The light of the lit stage and of the room, as a color factor of the albedo.
vec3 roomLight(vec3 p, vec3 n) {
  vec3 to = vec3(-p.x, 0.25 * uUnit - p.y, -p.z);
  float d = length(to);
  float facing = max(0.0, dot(n, to) / d);
  float reach = uGlow.y * uUnit;
  float glow = uGlow.x / (1.0 + (d / reach) * (d / reach)) * exp(-d / (uGlow.w * uUnit));
  float h = clamp((p.y - uFloorY) / (uWallHeight * uUnit), 0.0, 1.0);
  float fade = 1.0 + (uTop - 1.0) * h;
  vec3 ambient = uGlow.z * mix(uWarm, uCool, smoothstep(0.0, 0.5, h));
  return (ambient + glow * (0.3 + 0.7 * facing) * uWarm) * fade;
}

// The soft wash of the lamps of the three rows on the wall around them: the light of a row reaches
// farther up than down, so the upper order, the box fronts, and the walls above them read as warm
// forms in a soft fall of the light. uLampWash holds the strength and the reach up and down.
float lampWash(float y) {
  float wash = 0.0;
  for (int i = 0; i < 3; i++) {
    float dy = y - uRows[i];
    float reach = (dy > 0.0 ? uLampWash.y : uLampWash.z) * uUnit;
    wash += exp(-abs(dy) / reach);
  }
  return uLampWash.x * wash;
}

// The light of the lamps of the three rows. dx is the distance along the row. A sconce on the wall
// (the first row) throws a scallop of light up the wall from the open top of its shade, and a
// shorter one down from its foot: each is narrow at the shade and opens out with the distance,
// with a soft curved edge, and a small soft core lies around the shade. A face that is not the
// wall, such as the front of a balcony, takes a soft round pool from it. A lamp on a rail stands
// in front of the wall, so its light is a soft round pool.
float lampPools(float y, float dx, bool wall) {
  float sigma = 0.055 * uUnit;
  float dy = y - uRows[0];
  if (!wall) {
    dy = 1e3;
  }
  float d = abs(dy);
  float width = 0.01 * uUnit + (dy > 0.0 ? 0.45 : 0.7) * d;
  float edge = smoothstep(width, 0.5 * width, abs(dx));
  float reach = (dy > 0.0 ? 1.8 : 0.9) * sigma;
  float pool = 1.7 * edge * exp(-d / reach) * smoothstep(0.0, 0.12 * sigma, d);
  pool += 0.45 * exp(-(dx * dx + dy * dy) / (0.3 * sigma * sigma));
  for (int i = wall ? 1 : 0; i < 3; i++) {
    float rise = y - uRows[i];
    pool += exp(-(dx * dx + rise * rise * 0.6) / (sigma * sigma));
  }
  return pool;
}

// A door of two leaves with a gilded frame. across is the distance from the middle of the door and
// a the height above the floor. The result has the color in rgb, and the part of the door in a:
// 1 on the leaves, 0.5 on the frame, and 0 outside.
vec4 doorLeaves(float across, float a) {
  float doorW = uStageWall.w;
  float doorH = uStageWall.z;
  if (across < doorW && a < doorH) {
    vec3 color = uWood * 0.5;
    float inset = min(0.4 * doorW - abs(across - 0.5 * doorW), min(a - 0.03 * uUnit, doorH - 0.05 * uUnit - a));
    color = mix(color, uWood * 0.85, smoothstep(0.0, 0.01 * uUnit, inset));
    color = mix(color, uGold * 0.6, smoothstep(0.005 * uUnit, 0.0, abs(inset - 0.012 * uUnit)));
    color = mix(color, vec3(0.03), smoothstep(0.006 * uUnit, 0.0, across));
    return vec4(color, 1.0);
  }
  if (across < doorW + 0.025 * uUnit && a < doorH + 0.02 * uUnit) {
    return vec4(uGold * 0.8, 0.5);
  }
  return vec4(0.0);
}

// Tells if a face belongs to a side wall, which runs along z. A level face belongs to the wall
// that it is nearest to, in parts of the half width and the half length of the room.
bool onSideWall(vec3 p, vec3 n) {
  if (abs(n.x) > 0.5) {
    return true;
  }
  if (abs(n.z) > 0.5) {
    return false;
  }
  return abs(p.x - uRoom.x) * uRoom.w > abs(p.z - uRoom.y) * uRoom.z;
}

// Mixes in the gold by a part f, and takes note of the part of the point that is gilded metal.
vec3 gild(vec3 base, vec3 gold, float f, inout float metal) {
  metal = max(metal, clamp(f, 0.0, 1.0));
  return mix(base, gold, f);
}

// A classical rosette: six round petals around a round boss with a groove between them, so that it
// reads as a flower and never as a star. q is the place from its middle and radius its outer
// radius, in the same unit. The result is the part of the point that is gilded.
float rosette(vec2 q, float radius) {
  float sector = 6.28318 / 6.0;
  float k = floor(atan(q.y, q.x) / sector + 0.5) * sector;
  float r = length(q);
  float petal = length(q - 0.62 * radius * vec2(cos(k), sin(k))) - 0.36 * radius;
  float flower = aa(min(petal, r - 0.3 * radius));
  return flower * (1.0 - 0.7 * aa(abs(r - 0.34 * radius) - 0.03 * radius));
}

// The attic over the entablature: a plain ivory pier over each pilaster, and a recessed ivory
// panel in each bay with a gilded bead and a gilded wreath tied with a ribbon. dx is the place
// across the bay from its middle, arc the width of the bay, and a the height above the floor.
vec3 atticPanel(float dx, float arc, float a, inout float metal, out float relief) {
  float h = uOrder.w - uOrder.z;
  float t = clamp((a - uOrder.z) / h, 0.0, 1.0);
  float e = 0.5 * arc - abs(dx);
  float pier = 0.034 * uUnit;
  float inner = min(min(e - pier - 0.012 * uUnit, a - uOrder.z - 0.022 * uUnit), uOrder.w - a - 0.016 * uUnit);
  vec3 color = uPlaster * (e < pier ? 1.0 : 0.92);
  relief = 1.0;
  if (inner > 0.0) {
    color = uPlaster * 0.78;
    relief = 0.8 + 0.25 * (1.0 - t);
    vec2 q = vec2(dx, a - 0.5 * (uOrder.z + uOrder.w));
    float r = length(q);
    float angle = atan(q.y, q.x);
    float ring = aa(abs(r - 0.26 * h) - (0.025 + 0.025 * (0.5 + 0.5 * cos(angle * 18.0))) * h);
    float rose = rosette(q, 0.085 * h);
    float ribbon = aa(abs(q.y + 0.04 * h * sin(abs(q.x) / h * 9.0)) - 0.012 * h) * step(0.28 * h, abs(q.x)) * step(abs(q.x), 0.62 * h);
    color = gild(color, uGold, max(max(ring, rose), ribbon), metal);
  }
  color = gild(color, uGold * 0.85, aa(abs(inner) - 0.0035 * uUnit), metal);
  return color;
}

// The gilded carving of the band of a box front: a raised panel on each side and a cartouche at
// the middle. The cartouche has a gilded frame around a red field with a gilded rosette, a leaf at
// its top and its foot, and a C scroll at each side. In each panel, a gilded scroll of leaves runs
// from the cartouche: a stem that waves, with a leaf at each turn that points up and down by turns.
// dx is the distance from the middle of the box, and y the height from the middle of the band, in
// meters. The result is the part of the point that is gilded. field is 1 in the red field of the
// cartouche, and panel is the distance into the raised panel, less than 0 outside it.
float boxCarving(float dx, float y, out float field, out float panel) {
  float hb = uBox.x;
  float x = abs(dx);
  float edge = 0.5 * uBay.x - uBox.y;
  float start = 0.04 * uUnit;
  float gilt = 0.0;
  panel = min(min(x - start, edge - 0.012 * uUnit - x), 0.5 * hb - 0.007 * uUnit - abs(y));
  if (panel > 0.0) {
    float period = 0.95 * hb;
    float sx = (x - start) / period;
    float stem = 0.14 * hb * sin(6.28318 * sx);
    float slope = 0.14 * 6.28318 * hb / period * cos(6.28318 * sx);
    gilt = aa(abs(y - stem) / sqrt(1.0 + slope * slope) - 0.03 * hb);
    float k = floor(sx * 2.0 + 0.5);
    float turn = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 c = vec2((sx - 0.5 * k) * period - 0.08 * hb, y - turn * 0.17 * hb);
    float tilt = turn * 0.7;
    vec2 leaf = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * c;
    gilt = max(gilt, aa(length(leaf / vec2(0.15 * hb, 0.06 * hb)) - 1.0));
    gilt *= smoothstep(edge - 0.014 * uUnit, edge - 0.04 * uUnit, x);
  }
  gilt = max(gilt, aa(abs(panel) - 0.0016 * uUnit));
  vec2 q = vec2(dx / (0.022 * uUnit), y / (0.42 * hb));
  float r = length(q);
  field = step(r, 0.78);
  gilt = max(gilt, aa(abs(r - 0.86) - 0.09));
  gilt = max(gilt, rosette(q, 0.37));
  gilt = max(gilt, aa(length(vec2(q.x * 2.4, abs(q.y) - 1.02)) - 0.2));
  vec2 cs = vec2(abs(q.x) - 1.2, q.y * 1.1);
  gilt = max(gilt, aa(abs(length(cs) - 0.36) - 0.08) * step(-0.12, cs.x));
  return gilt;
}

void main() {
  int kind = int(mod(vKind + 0.5, ${FIXED_KIND}.0));
  vec3 p = vWorld;
  vec3 n = normalize(vNormal);
  bool side = onSideWall(p, n) || kind == ${HALL_KIND.boxFront} || kind == ${HALL_KIND.curtain};
  // The place along the wall, from its start: z from the wall behind the stage on a side wall,
  // and x from the left wall on a wall at an end. A bay is one pilaster and one panel.
  float arc = side ? uBay.x : uBay.y;
  float along = side ? p.z - (uRoom.y - uRoom.w) : p.x - (uRoom.x - uRoom.z);
  float bay = along / arc;
  float cell = fract(bay) - 0.5;
  float dx = cell * arc;
  float a = p.y - uFloorY;
  vec3 albedo = vColor;
  vec3 glowAdd = vec3(0.0);
  float poolScale = 1.0;
  float relief = 1.0;
  // The soft dark in a corner, as a factor of the light: 1 in the open.
  float ao = 1.0;
  // The part of the point that is gilded metal, the normal for its shine, and the part that is
  // velvet.
  float metal = 0.0;
  vec3 sn = n;
  float velvet = 0.0;
  if (length(vColor - uGold) < 0.02) {
    metal = 1.0;
  }

  if (kind == ${HALL_KIND.wall}) {
    // The wall: a wooden wainscot with raised panels, cream plaster above it, pilasters at the
    // bay edges, and panels between them.
    float e = (0.5 - abs(cell)) * arc;
    float pw = 0.0225 * uUnit;
    float wainscot = uSpans[0].x;
    // The part of the wall between two slabs that holds the point, and the distance to its ends.
    float lo = 1e3;
    float hi = 1e3;
    for (int i = 0; i < 3; i++) {
      vec2 span = uSpans[i];
      if (a > span.x && a < span.y) {
        lo = a - span.x;
        hi = span.y - a;
      }
    }
    // The corner with the floor, and the corner under a slab or under the ceiling.
    ao = (1.0 - uAo.x * exp(-a / (uAo.y * uUnit))) * (1.0 - uAo.x * exp(-hi / (uAo.y * uUnit)));
    if (a < wainscot) {
      albedo = uWood * 0.9;
      float frame = min(min(a - 0.02 * uUnit, wainscot - 0.02 * uUnit - a), e - pw - 0.03 * uUnit);
      if (frame > 0.0) {
        albedo = uWood * 1.1;
        albedo = gild(albedo, uGold * 0.6, smoothstep(0.006 * uUnit, 0.0, abs(frame - 0.008 * uUnit)), metal);
        relief = 0.85 + 0.25 * (1.0 - a / wainscot);
      }
      albedo = gild(albedo, uGold * 0.7, smoothstep(0.012 * uUnit, 0.0, abs(a - wainscot)), metal);
    } else if (e < pw) {
      float flute = 0.5 + 0.5 * cos(e / pw * 9.42478);
      albedo = uPlaster * (0.95 + 0.2 * flute);
      float fillet = smoothstep(0.012 * uUnit, 0.0, abs(e - pw));
      albedo = gild(albedo, uGold * 0.9, fillet, metal);
      // A gilded capital under each slab and a gilded base on it.
      float capital = smoothstep(0.036 * uUnit, 0.03 * uUnit, hi) + smoothstep(0.016 * uUnit, 0.012 * uUnit, lo);
      albedo = gild(albedo, uGold * 0.85, min(capital, 1.0), metal);
    } else {
      // A field of wood: a raised panel in each part of the bay between two slabs, framed by a
      // darker rail and stile with a gilded bead. The grain changes its tone from board to board.
      float board = floor((along + 0.37 * arc) / (0.03 * uUnit));
      float grain = 1.0 + 0.5 * uWoodTone.x * (2.0 * hash2(vec2(board, 7.9)) - 1.0);
      albedo = uShell * 0.62 * grain;
      float m = 0.016 * uUnit;
      for (int i = 0; i < 3; i++) {
        vec2 span = uSpans[i];
        float spanTop = i == 2 ? min(span.y, uOrder.y) : span.y;
        if (a > span.x && a < spanTop) {
          float edge = min(min(a - span.x, spanTop - a), e - pw);
          if (edge > m) {
            albedo = uShell * 0.95 * grain;
            albedo = gild(albedo, uGold * 0.8, aa(abs(edge - m - 0.004 * uUnit) - 0.0025 * uUnit), metal);
            // The top of the recess is in shade, and the bottom takes the light.
            float t = (a - span.x) / (spanTop - span.x);
            relief = 0.75 + 0.35 * (1.0 - t) * smoothstep(m, m + 0.012 * uUnit, edge);
            // The back of a box of the first balcony: a red curtain with deep folds, a pelmet at
            // the top with a gilded fringe, and a gilded cord at the foot.
            if (i == 1) {
              float fold = 0.5 + 0.5 * cos(dx / (0.012 * uUnit) * 0.5);
              float pelmet = smoothstep(0.86, 0.88, t);
              albedo = uFabric * (0.45 + 0.75 * fold) * (1.0 - 0.45 * pelmet);
              albedo = gild(albedo, uGold * 0.85, smoothstep(0.012, 0.0, abs(t - 0.86)) + smoothstep(0.018, 0.0, abs(t - 0.04)), metal);
              relief = 0.9 + 0.2 * fold;
            }
          }
        }
      }
      // A tall arched window in every second bay, with a frame, a grid of small panes, and the warm
      // light behind the glass. The wall behind the stage has no window.
      float wx = abs(cell) * arc;
      float halfW = 0.27 * arc;
      float arch = uWindow.y - halfW;
      float outline = a < arch ? halfW - wx : halfW - length(vec2(wx, a - arch));
      float inner = min(outline, a - uWindow.x);
      float frameW = 0.014 * uUnit;
      bool behindStage = !side && n.z > 0.5;
      float away = behindStage ? 0.0 : 1.0;
      // The bays of the slat walls and of the boxes have no window.
      away *= side && floor(bay) < uPlain ? 0.0 : 1.0;
      if (inner > -frameW && a > uWindow.x - frameW && away > 0.5 && mod(floor(bay), 2.0) < 0.5) {
        if (inner > 0.0) {
          float t = (a - uWindow.x) / (uWindow.y - uWindow.x);
          // Small panes of near-square glass between thin glazing bars, as the sash windows of
          // the secular buildings of the 18th and 19th century. The grid runs on into the arch
          // head, where the arch cuts it. Where a pane is smaller than a few pixels, the bars
          // fade to their mean cover, so that the grid makes no moire.
          vec2 pane = vec2(0.5 * halfW, 0.6 * halfW);
          vec2 g = vec2(cell * arc + halfW, a - uWindow.x) / pane;
          vec2 gap = (0.5 - abs(fract(g) - 0.5)) * pane;
          float bar = 0.0025 * uUnit;
          float bars = aa(min(gap.x, gap.y) - bar);
          float cover = 1.0 - (1.0 - 2.0 * bar / pane.x) * (1.0 - 2.0 * bar / pane.y);
          bars = mix(bars, cover, clamp(3.0 * max(fwidth(g.x), fwidth(g.y)) - 0.5, 0.0, 1.0));
          albedo = uGold * 0.25;
          glowAdd = uMoon * (0.5 + 0.7 * t) * (1.0 - 0.85 * bars);
          albedo = gild(albedo, uGold * 0.7, bars, metal);
          relief = 1.0;
          // A red curtain hangs at each side of the window and along its arch.
          float hang = max(smoothstep(0.58 * halfW, 0.62 * halfW, wx), smoothstep(0.2 * halfW, 0.16 * halfW, outline));
          if (hang > 0.0) {
            float fold = 0.5 + 0.5 * cos(wx / (0.012 * uUnit) * 0.5);
            albedo = mix(albedo, uFabric * (0.45 + 0.75 * fold), hang);
            glowAdd *= 1.0 - hang;
          }
        } else {
          // The frame of cream plaster with a gilded edge, and a sill.
          float f = -inner / frameW;
          albedo = gild(uPlaster * 1.05, uGold * 0.85, smoothstep(0.55, 0.75, f) * smoothstep(1.0, 0.85, f), metal);
          relief = 1.0;
        }
      }
    }
    // The wall at the audience end has a door in the same bays as the stage wall.
    if (!side && n.z < -0.5 && a < uStageWall.z + 0.03 * uUnit) {
      float fromMiddle = abs(floor(bay) - 0.5 * (floor(2.0 * uRoom.z / arc + 0.5) - 1.0));
      if (abs(fromMiddle - uStageWall.y) < 0.5) {
        vec4 door = doorLeaves(abs(cell * arc), a);
        if (door.a > 0.0) {
          albedo = door.rgb;
          relief = door.a > 0.75 ? 0.9 : 1.0;
        }
      }
    }
    // The attic over the entablature.
    if (a > uOrder.z) {
      albedo = atticPanel(dx, arc, a, metal, relief);
      ao = 1.0;
    }
  } else if (kind == ${HALL_KIND.stageWall}) {
    // The panelled wall behind the stage: a dado of dark wood, light boards with a tall framed
    // panel in each bay, and a gilded frieze with dentils at the top.
    float h = uStageWall.x;
    float e = (0.5 - abs(cell)) * arc;
    float below = h - a;
    float board = (p.x - uRoom.x + uRoom.z) / (0.012 * uUnit);
    float tone = 1.0 + 0.7 * uWoodTone.x * (2.0 * hash2(vec2(floor(board), 3.7)) - 1.0);
    float seam = smoothstep(0.0, 0.08, fract(board)) * smoothstep(1.0, 0.92, fract(board));
    float dado = 0.075 * uUnit;
    float cornice = uStageBand.x;
    float frieze = uStageBand.y;
    albedo = uShell * tone * (0.8 + 0.2 * seam);
    ao = 1.0 - uAo.x * exp(-max(p.y, 0.0) / (uAo.y * uUnit));
    if (a < dado) {
      albedo = uWood * tone * (0.7 + 0.3 * seam);
      float frame = min(min(a - 0.015 * uUnit, dado - 0.015 * uUnit - a), e - 0.06 * uUnit);
      if (frame > 0.0) {
        albedo = uWood * (0.85 + 0.2 * tone);
        albedo = gild(albedo, uGold * 0.6, smoothstep(0.008 * uUnit, 0.0, abs(frame - 0.006 * uUnit)), metal);
        relief = 0.8 + 0.3 * (1.0 - a / dado);
      }
    } else if (below < cornice) {
      albedo = uPlaster * 0.8;
    } else if (below < cornice + frieze) {
      // The frieze: a row of ivory dentils with a dark gap between two dentils over a fascia of
      // wood with a gilded bead, and a gilded fillet at its top and at its foot. Stripes of the
      // full height of the frieze read as a cheap pattern.
      float fromTop = below - cornice;
      float t = fromTop / frieze;
      if (t < 0.45) {
        float tooth = aa((abs(fract(p.x / (0.02 * uUnit)) - 0.5) - 0.33) * 0.02 * uUnit);
        albedo = mix(uWood * 0.35, uPlaster * (0.72 + 0.3 * (1.0 - t / 0.45)), tooth);
      } else {
        albedo = uShell * 0.75;
        albedo = gild(albedo, uGold * 0.8, aa(abs(t - 0.66) * frieze - 0.003 * uUnit), metal);
      }
      albedo = gild(albedo, uGold * 0.85, aa(min(fromTop, frieze - fromTop) - 0.003 * uUnit), metal);
    } else {
      float panel = min(min(a - dado - 0.025 * uUnit, below - cornice - frieze - 0.03 * uUnit), e - 0.06 * uUnit);
      if (panel > 0.0) {
        albedo = uShell * (0.85 + 0.2 * tone) * 1.1;
        albedo = gild(albedo, uGold * 0.8, smoothstep(0.008 * uUnit, 0.0, abs(panel - 0.01 * uUnit)), metal);
        float t = (a - dado) / (h - cornice - frieze - dado);
        relief = 0.75 + 0.35 * (1.0 - t);
      }
    }
  } else if (kind == ${HALL_KIND.crown}) {
    // The crown of the room: the wall behind the stage over the stage wall, between the slat
    // walls, on the bays of the crown (uCrown). The belt, the pedestals, the pilasters, the niches,
    // and the panel of the trophy are geometry. The attic stands over the order on the same bays.
    float cb = uCrown.y;
    float cx = p.x - uRoom.x;
    float cdx = (fract(cx / cb + 0.5) - 0.5) * cb;
    float ce = 0.5 * cb - abs(cdx);
    float pier = 0.042 * uUnit;
    float beltFoot = uOrder.x - uBands.z;
    if (a > uOrder.z) {
      albedo = atticPanel(cdx, cb, a, metal, relief);
    } else if (a > beltFoot) {
      // The upper order: a field of wood in each bay with a raised panel, a gilded bead at its
      // edge, and a fine gilded line inside it, as the fields of the side walls. The top of the
      // panel is in shade, and its foot takes the light.
      float board = floor((cx + 0.37 * cb) / (0.03 * uUnit));
      float grain = 1.0 + 0.5 * uWoodTone.x * (2.0 * hash2(vec2(board, 7.9)) - 1.0);
      float lo = uOrder.x + 0.02 * uUnit;
      float hi = uOrder.y - 0.02 * uUnit;
      float inner = min(min(a - lo, hi - a), ce - pier - 0.012 * uUnit);
      albedo = uShell * 0.7 * grain;
      if (inner > 0.0) {
        float t = (a - lo) / (hi - lo);
        albedo = uShell * 1.05 * grain;
        relief = 0.78 + 0.32 * (1.0 - t);
        albedo = gild(albedo, uGold * 0.75, aa(abs(inner - 0.02 * uUnit) - 0.0015 * uUnit), metal);
      }
      albedo = gild(albedo, uGold * 0.9, aa(abs(inner) - 0.003 * uUnit), metal);
      // A gilded festoon of laurel in each bay under the capitals: it hangs from a rosette at each
      // pilaster and sags to the middle of the bay, and ribbons fall from the rosettes.
      float top = uOrder.y - 0.035 * uUnit;
      float hw = 0.5 * cb - pier;
      float festoon = laurelFestoon(vec2(cdx, a - top), hw, 0.05 * uUnit) * step(abs(cdx), hw);
      vec2 rose = vec2(ce - pier, a - top - 0.004 * uUnit);
      float knot = rosette(rose, 0.014 * uUnit);
      float wave = 0.004 * uUnit * sin(a / (0.02 * uUnit));
      float ribbon = aa(abs(ce - pier + 0.004 * uUnit + wave) - 0.0028 * uUnit);
      ribbon *= step(top - 0.12 * uUnit, a) * step(a, top);
      albedo = gild(albedo, uGold * 0.95, max(max(festoon, knot), ribbon), metal);
    } else {
      // The podium between the cornice of the stage wall and the belt: dark wood with a raised
      // field of red in each bay, framed by a gilded bead, with a fine gilded scroll of leaves and
      // a rosette at each turn, as the scroll of the frieze.
      float lo = uStageWall.x + 0.03 * uUnit;
      float hi = beltFoot - 0.03 * uUnit;
      float h = hi - lo;
      float inner = min(min(a - lo, hi - a), ce - pier - 0.02 * uUnit);
      albedo = uWood * 1.3;
      relief = 0.9;
      if (inner > 0.0) {
        float v = (a - lo) / h;
        float period = 0.55 * h;
        float x = cx / period;
        float stem = 0.5 + 0.2 * sin(6.28318 * x);
        float slope = 0.2 * 6.28318 * h / period * cos(6.28318 * x);
        float gilt = aa(abs(v - stem) * h / sqrt(1.0 + slope * slope) - 0.014 * h);
        float k = floor(x * 2.0);
        float up = mod(k, 2.0) < 0.5 ? -1.0 : 1.0;
        vec2 c = vec2(cx - (k + 0.5) * 0.5 * period, (v - 0.5 - up * 0.1) * h);
        gilt = max(gilt, aa(abs(length(c) - 0.13 * h) - 0.016 * h) * step(0.0, -up * c.y + 0.1 * h));
        gilt = max(gilt, rosette(c, 0.075 * h));
        vec2 lf = vec2(cx - (k + 0.25) * 0.5 * period, (v - stem - up * 0.07) * h);
        gilt = max(gilt, aa((length(lf / vec2(0.07 * h, 0.028 * h)) - 1.0) * 0.028 * h));
        gilt *= step(0.06 * h, inner);
        albedo = gild(uFabric * 0.62, uGold, gilt, metal);
        relief = 0.85 + 0.25 * (1.0 - v);
      }
      albedo = gild(albedo, uGold * 0.9, aa(abs(inner) - 0.004 * uUnit), metal);
      albedo = gild(albedo, uGold * 0.7, aa(abs(inner - 0.035 * h) - 0.0016 * uUnit), metal);
    }
  } else if (kind == ${HALL_KIND.trophy}) {
    // The panel of the trophy: a recessed field of ivory with a fine gilded line near its frame,
    // and the gilded trophy of music carved in relief on it, as the carved panels of the music
    // rooms of the 18th century. The trophy is found also a little above and below each point,
    // so that its carving has a bright top edge and a darker foot, and it throws a soft shade on
    // the field under it and to its right.
    vec2 q = vec2(p.x - uRoom.x, a - uTrophy.y) / uTrophy.z;
    float e = 0.01;
    float g = trophy(q);
    float above = trophy(q + vec2(0.0, e));
    float below = trophy(q - vec2(0.0, e));
    float shade = trophy(q + vec2(-1.6 * e, 2.2 * e));
    vec3 field = uPlaster * (0.78 - 0.32 * max(shade - g, 0.0));
    float border = min(uTrophy.x / uTrophy.z - abs(q.x), 1.0 - abs(q.y));
    field *= 0.8 + 0.2 * smoothstep(0.0, 0.08, border);
    field = gild(field, uGold * 0.8, aa(abs(border - 0.045) - 0.006), metal);
    vec3 gold = uGold * (0.82 + 0.5 * max(g - above, 0.0) - 0.4 * max(g - below, 0.0));
    albedo = gild(field, gold, g, metal);
    relief = 1.0;
    poolScale = 0.4;
  } else if (kind == ${HALL_KIND.apron}) {
    // The panelled skirt of the stage, between the plinth (uFront.y) and the foot of the lip
    // (uFront.x). The place along the curved front is the length of the arc from the stage axis.
    // Each panel is a raised field with a bevel that is light at its top and dark at its foot, a
    // shadow line around it, and a fine gilded line inside the bevel. A plain rail runs over the
    // panels, with a gilded line at its foot.
    float s = uArc.y * atan(p.x, p.z - uArc.x);
    float pitch = 0.06 * uUnit;
    float side = (0.5 - abs(fract(s / pitch) - 0.5)) * pitch - 0.045;
    float top = uFront.x - 0.06 - a;
    float low = a - uFront.y - 0.035;
    float field = min(min(top, low), side);
    albedo = vColor * 0.8;
    if (field > 0.0) {
      float bevel = 0.022;
      float slope = top < min(low, side) ? 1.25 : (low < side ? 0.6 : 0.85);
      relief = field < bevel ? slope : 1.0;
      albedo = vColor * (field < bevel ? 0.95 : 1.1);
      albedo = gild(albedo, uGold * 0.8, aa(abs(field - bevel - 0.008) - 0.0025), metal);
    }
    albedo *= 1.0 - 0.6 * aa(abs(field) - 0.003);
    albedo = gild(albedo, uGold * 0.8, aa(abs(uFront.x - 0.02 - a) - 0.003), metal);
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.lip}) {
    // The round lip of polished wood at the edge of the stage: a warm wood that mirrors the lit
    // boards of the stage behind it, so that a bright line runs along the round where the mirror
    // of the view meets the boards. The boards are much brighter than the room, so the mirror
    // takes the warm color and not the light of the room.
    albedo = vColor * (0.7 + 0.3 * max(n.y, 0.0));
    vec3 view = normalize(cameraPosition - p);
    vec3 mirror = reflect(-view, sn);
    vec3 toBoards = normalize(vec3(-p.x, -p.y, 0.25 * uUnit - p.z) * vec3(1.0, 0.0, 1.0) + vec3(0.0, 0.08, 0.0));
    float lobe = max(dot(mirror, toBoards), 0.0);
    glowAdd = vColor * uWarm * (0.35 * max(n.y, 0.0) + 2.4 * pow(lobe, 6.0));
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.carpet}) {
    // A red carpet with a gilded border and a lattice of diamonds.
    vec2 g = fract(p.xz / 0.55) - 0.5;
    float diamond = smoothstep(0.36, 0.3, abs(g.x) + abs(g.y));
    float across = min(vLocal, 1.0 - vLocal);
    albedo = uFabric * (0.6 + 0.4 * diamond);
    albedo = gild(albedo, uGold * 0.6, smoothstep(0.035, 0.02, abs(across - 0.07)), metal);
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.seat} || kind == ${HALL_KIND.seatTop} || kind == ${HALL_KIND.seatBack}) {
    // A seat. The backrest of each seat is a fan from its middle, so the local value is 1 at the
    // middle and 0 at the outline. Its front is red velvet, padded toward the middle, in a frame
    // of wood with a gilded bead on the inner edge of the frame. Its rear, which the audience sees,
    // is red velvet with a thin rim of wood and a gilded bead, and a faint warm edge. The cushion is
    // red velvet with an arm rest of wood on each side. The seats of a row stand in a line along x,
    // or along z on a side balcony.
    float across = abs(n.x) > 0.5 ? p.z : p.x;
    float edgeX = min(fract(across / uSeat), 1.0 - fract(across / uSeat));
    if (kind == ${HALL_KIND.seatTop}) {
      albedo = vColor * 0.9;
      albedo = mix(albedo, uWood * 0.8, smoothstep(0.1, 0.07, edgeX));
      velvet = 1.0;
      ao = 1.0 - uAo.z * 0.5 * smoothstep(0.1, 0.0, edgeX);
    } else if (kind == ${HALL_KIND.seat}) {
      float frame = aa(vLocal - 0.16);
      float bead = aa(abs(vLocal - 0.17) - 0.012);
      albedo = vColor * (0.62 + 0.45 * smoothstep(0.18, 0.75, vLocal));
      albedo = mix(albedo, uWood * 0.85, frame);
      albedo = gild(albedo, uGold, bead, metal);
      velvet = 1.0 - frame;
      // A faint warm edge on the frame, so that the rows of the empty house read. It falls with the
      // distance from the stage, so the rows near the camera fall into a deep shade.
      glowAdd = uSeatEdge * frame * exp(-length(vec3(p.x, p.y - 0.25 * uUnit, p.z)) / (uGlow.w * uUnit));
    } else {
      float rim = aa(vLocal - 0.05);
      albedo = vColor * (0.7 + 0.35 * smoothstep(0.08, 0.6, vLocal));
      albedo = mix(albedo, uWood * 0.85, rim);
      albedo = gild(albedo, uGold, aa(abs(vLocal - 0.065) - 0.01), metal);
      velvet = 1.0 - rim;
      // The warm edge takes the red of the velvet, so that the rows read as red velvet.
      vec3 edge = mix(uSeatEdge, uSeatEdge.r * vColor / max(vColor.r, 1e-3), 0.6);
      glowAdd = edge * smoothstep(0.5, 0.05, vLocal) * exp(-length(vec3(p.x, p.y - 0.25 * uUnit, p.z)) / (uGlow.w * uUnit));
    }
    // The red cloth takes a soft fall of the warm light, so that a seat reads as rich red velvet
    // and not as a black slab. The fall ends with the distance from the stage, as the edge does.
    glowAdd += albedo * uWarm * uSeatGlow * exp(-length(vec3(p.x, p.y - 0.25 * uUnit, p.z)) / (uGlow.w * uUnit));
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.trim}) {
    // The front of a balcony: ivory plaster with a band of gilded rosettes along the slab, a red
    // panel with a gilded frame in each bay, and a gilded band under the cap of the rail.
    float height = uSpans[1].x - uSpans[0].y;
    float h = vLocal * height;
    float e = (0.5 - abs(cell)) * arc;
    float frame = min(min(h - 0.34 * height, 0.82 * height - h), e - 0.1 * uUnit);
    if (vLocal > 0.82) {
      float flute = 0.5 + 0.5 * cos(dx * 70.0);
      albedo = uGold * (0.5 + 0.3 * flute);
      metal = 1.0;
    } else if (frame > 0.0) {
      albedo = uFabric * (1.1 + 0.3 * vLocal);
      albedo = gild(albedo, uGold * 0.9, smoothstep(0.012 * uUnit, 0.0, abs(frame - 0.01 * uUnit)), metal);
    } else {
      albedo = uPlaster * 0.85;
      if (vLocal < 0.3) {
        // A rosette of eight petals in each step of 0.04 hall units along the front.
        vec2 q = vec2((fract(along / (0.035 * uUnit)) - 0.5) * 0.035 * uUnit, (vLocal - 0.15) * height);
        float r = length(q) / (0.011 * uUnit);
        float petal = 0.55 + 0.45 * cos(atan(q.y, q.x) * 8.0);
        float rose = smoothstep(1.0, 0.8, r) * (0.6 + 0.4 * petal * smoothstep(0.0, 0.5, r));
        albedo = gild(albedo, uGold, rose, metal) * (0.7 + 0.3 * smoothstep(0.0, 0.05, vLocal));
      }
    }
  } else if (kind == ${HALL_KIND.boxFront}) {
    // The carved band of the front of a box (boxCarving()). The carving stands out of the ivory:
    // the light comes from above and a little from the side, so each gilded part has a bright top
    // edge, a darker foot, and a thin shadow line on the ivory under it. The red field of the
    // cartouche lies deeper, so its top edge is in the shade of the frame. The top of the band
    // takes more light than its foot.
    float y = (vLocal - 0.5) * uBox.x;
    float o = 0.0022 * uUnit;
    float field;
    float panel;
    float fieldAbove;
    float panelAbove;
    float fieldBelow;
    float panelBelow;
    float gilt = boxCarving(dx, y, field, panel);
    float above = boxCarving(dx - 0.4 * o, y + o, fieldAbove, panelAbove);
    float below = boxCarving(dx + 0.4 * o, y - o, fieldBelow, panelBelow);
    albedo = uPlaster * (panel > 0.0 ? 0.97 : 0.88);
    albedo *= 1.0 - 0.3 * step(0.0, panelAbove) * step(panel, 0.0);
    if (field > 0.5) {
      albedo = uFabric * 0.9 * (1.0 - 0.45 * (1.0 - fieldAbove));
    }
    albedo *= 1.0 - 0.6 * above * (1.0 - gilt);
    albedo = gild(albedo, uGold, gilt, metal);
    relief = (0.88 + 0.2 * vLocal) * (1.0 + gilt * (0.35 * (1.0 - above) - 0.3 * (1.0 - below)));
  } else if (kind == ${HALL_KIND.curtain}) {
    // The inside of a box. The back wall has a dado of dark wood with a gilded bead, and over it a
    // field of dark red damask in a frame of dark wood with a gilded bead. A small lamp of brass and
    // glass stands at the middle of the field, with a soft warm halo on the damask around it. The
    // partitions are damask in the shade. The lattice of the damask fades out where it is smaller
    // than a pixel. The local height runs from the floor of the box to its ceiling.
    float h = dot(p.xz, vec2(-n.z, n.x));
    vec2 q = vec2(h, a) / (0.018 * uUnit);
    float lattice = max(aa(abs(fract(q.x + q.y) - 0.5) - 0.05), aa(abs(fract(q.x - q.y) - 0.5) - 0.05));
    lattice *= smoothstep(0.35, 0.1, length(fwidth(q)));
    albedo = uFabric * (0.42 + 0.16 * lattice);
    if (abs(n.x) > 0.7) {
      float stile = 0.5 * arc - abs(dx) - 0.028 * uUnit;
      float dado = 0.3;
      bool field = stile > 0.0 && vLocal > dado + 0.04 && vLocal < 0.9;
      if (!field) {
        float raised = step(0.012 * uUnit, 0.5 * arc - abs(dx)) * step(0.06, vLocal) * step(vLocal, dado - 0.05);
        albedo = uShell * (0.4 + 0.15 * raised);
      }
      float bead = max(aa(abs(vLocal - dado) - 0.005), aa(abs(stile) - 0.0018 * uUnit) * step(dado, vLocal) * step(vLocal, 0.9));
      albedo = gild(albedo, uGold * 0.8, bead, metal);
      vec2 l = vec2(dx, (vLocal - 0.62) * 0.2 * uUnit);
      float r = length(l);
      albedo = gild(albedo, uGold, aa(r - 0.01 * uUnit), metal);
      glowAdd = vec3(0.2, 0.06, 0.02) * exp(-r * r / (0.0016 * uUnit * uUnit)) * (field ? 1.0 : 0.5);
      glowAdd += vec3(2.4, 1.5, 0.75) * aa(r - 0.0055 * uUnit);
    } else {
      glowAdd = vec3(0.05, 0.018, 0.006) * smoothstep(0.1, 0.8, vLocal);
    }
    ao = 1.0 - uAo.x * smoothstep(0.3, 0.0, vLocal);
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.velvet}) {
    // Red velvet: the drapes of the boxes and the cushions on their rails. The folds are real
    // geometry, so the light of the room shades them, and the pile shines at the edges.
    albedo = vColor;
    velvet = 1.0;
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.rail}) {
    albedo = uGold * 0.8;
    metal = 1.0;
  } else if (kind == ${HALL_KIND.column}) {
    // A fluted shaft: seven flutes across each face between two plain fillets at its edges, and
    // the foot is in shade.
    float t = (abs(vAcross) - 0.86) / 0.86;
    float flute = abs(n.y) > 0.5 || t > 0.0 ? 1.0 : 0.5 + 0.5 * cos(t * 3.5 * 6.28318);
    albedo = vColor * (0.55 + 0.3 * flute) * (0.7 + 0.4 * smoothstep(0.0, 0.3, vLocal));
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.capital}) {
    // A Corinthian capital of gilding: two rows of acanthus leaves with a dark rib, a volute at
    // each top corner, and a flower at the middle of the top, on a dark ground of gold.
    albedo = uGold * 0.3;
    metal = 1.0;
    if (abs(n.y) < 0.5) {
      float u = vAcross;
      float v = vLocal;
      float low = (fract((u + 1.0 / 3.0) * 1.5) - 0.5) / 1.5;
      float high = (fract(u * 1.5) - 0.5) / 1.5;
      float lowW = 0.26 * sqrt(max(0.0, 1.0 - pow((v - 0.22) / 0.34, 2.0)));
      float highW = 0.22 * sqrt(max(0.0, 1.0 - pow((v - 0.55) / 0.3, 2.0)));
      float leafLow = aa(abs(low) - lowW);
      float leafHigh = aa(abs(high) - highW) * (1.0 - leafLow);
      float rib = aa(abs(leafLow > 0.5 ? low : high) - 0.025);
      vec2 q = vec2(abs(u) - 0.78, v - 0.8);
      float volute = max(aa(abs(length(q) - 0.13) - 0.04), aa(length(q) - 0.045));
      float flower = aa(length(vec2(u, (v - 0.86) * 1.4)) - 0.11);
      float leaf = max(leafLow, leafHigh);
      albedo = mix(albedo, uGold * (0.8 + 0.35 * v), leaf);
      albedo = mix(albedo, uGold * 0.45, rib * leaf * 0.7);
      albedo = mix(albedo, uGold * 1.15, max(volute, flower));
    }
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.frieze}) {
    // The frieze of the entablature: ivory with a gilded running scroll, and in the middle of each
    // bay a tablet with the name of a composer in gilded capitals. The wall behind the stage has a
    // gilded wreath with a rosette in place of a name, so that the wall over the stage stays calm.
    // A slat wall has bays of its own.
    float fa = along;
    float farc = arc;
    bool splay = abs(n.x) > 0.2 && abs(n.z) > 0.2;
    if (splay) {
      fa = splayAlong(p);
      farc = uSplay.w;
    }
    float h = uBands.y;
    float v = clamp((a - uBands.x) / h, 0.0, 1.0);
    float fdx = (fract(fa / farc) - 0.5) * farc;
    float gilt = 0.0;
    float tablet = min(0.4 * farc, 0.4 * h * uNameGrid.y);
    bool named = uNameGrid.w > 0.5 && (splay || n.z < 0.5) && abs(n.y) < 0.5;
    if (named && abs(fdx) < tablet) {
      // The name: the bays count from the stage, the slat walls first, then the two side walls in
      // turn, then the wall at the audience end. The text reads from left to right for a viewer
      // who faces the wall.
      float k = floor(fa / farc);
      float right = p.x > uRoom.x ? 1.0 : 0.0;
      float index = n.z < -0.5 ? 2.0 * uNameGrid.z + k : 2.0 * k + right;
      index = mod(index, uNameGrid.x);
      vec3 run = splay ? vec3(sign(p.x - uRoom.x) * (uRoom.x + uRoom.z - uSplay.x), 0.0, uSplay.z)
        : (onSideWall(p, n) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));
      float reading = sign(dot(run, vec3(n.z, 0.0, -n.x)));
      float tu = 0.5 + reading * fdx / (2.0 * tablet);
      float tv = 0.5 + (v - 0.5) * h * uNameGrid.y / (2.0 * tablet);
      float ink = 0.0;
      if (tv > 0.0 && tv < 1.0) {
        ink = texture2D(uNames, vec2(tu, 1.0 - (index + 1.0 - tv) / uNameGrid.x)).a;
      }
      // A sunken field with a gilded bead around it.
      float inside = min(tablet - abs(fdx), 0.38 * h - abs(v - 0.5) * h);
      float bead = aa(abs(inside - 0.03 * h) - 0.018 * h);
      gilt = max(ink, bead);
      relief = inside > 0.03 * h ? 0.92 : 1.0;
    } else if (abs(fdx) < 0.62 * h) {
      vec2 q = vec2(fdx, (v - 0.5) * h);
      float r = length(q);
      float angle = atan(q.y, q.x);
      float leaves = 0.5 + 0.5 * cos(angle * 16.0);
      float ring = aa(abs(r - 0.33 * h) - (0.035 + 0.035 * leaves) * h);
      gilt = max(ring, rosette(q, 0.14 * h));
    } else {
      float period = 1.5 * h;
      float x = fa / period;
      float wave = sin(6.28318 * x);
      float stem = 0.5 + 0.2 * wave;
      float slope = 0.2 * 6.28318 * h / period * cos(6.28318 * x);
      gilt = aa(abs(v - stem) * h / sqrt(1.0 + slope * slope) - 0.03 * h);
      float k = floor(x * 2.0);
      float up = mod(k, 2.0) < 0.5 ? -1.0 : 1.0;
      vec2 c = vec2(fa - (k + 0.5) * 0.5 * period, (v - 0.5 - up * 0.06) * h);
      gilt = max(gilt, aa(abs(length(c) - 0.15 * h) - 0.025 * h) * step(0.0, -up * c.y + 0.12 * h));
      gilt = max(gilt, aa(length(c) - 0.05 * h));
    }
    albedo = gild(vColor * 0.88, uGold, gilt, metal);
    relief *= 0.85 + 0.2 * v;
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.dentil}) {
    // A band of dentils: small square blocks with a dark gap between two blocks, lit on the face
    // and shaded at the foot.
    float tooth = 1.0;
    if (abs(n.y) < 0.5) {
      float s = dot(p.xz, vec2(-n.z, n.x)) / (0.016 * uUnit);
      tooth = aa(abs(fract(s) - 0.5) - 0.3);
    }
    albedo = vColor * mix(0.28, 1.0, tooth) * (0.75 + 0.35 * vLocal);
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.ornament}) {
    // A moulded block of a profile: its own color, light on its top, and shade at the foot of a
    // side, so that a stack of blocks reads as a moulding.
    float lit = abs(n.y) > 0.5 ? (n.y > 0.0 ? 1.15 : 0.5) : 0.65 + 0.45 * vLocal;
    albedo = vColor * lit;
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.gilt}) {
    // Carved gilding: a lattice of rosettes on each face, bright on the raised parts, with a
    // light top and a shaded foot, as the frame of the stage end.
    vec2 q = abs(n.z) > 0.5 ? p.xy : (abs(n.x) > 0.5 ? p.zy : p.xz);
    float cell = 0.03 * uUnit;
    vec2 g = fract(q / cell) - 0.5;
    float rose = smoothstep(0.44, 0.16, length(g));
    float leaf = 0.5 + 0.5 * cos((q.x + q.y) / cell * 6.28318);
    float lit = abs(n.y) > 0.5 ? (n.y > 0.0 ? 1.2 : 0.55) : 0.75 + 0.35 * vLocal;
    albedo = vColor * (0.42 + 0.6 * rose + 0.12 * leaf) * lit;
    relief = 0.9 + 0.15 * rose;
    poolScale = 0.5;
  } else if (kind == ${HALL_KIND.slat}) {
    // A slat wall at the stage end, as fine joinery between the pilasters of its bays: a dado of
    // raised panels, then framed fields of dense, fine vertical slats of rich orange brown wood with
    // a narrow groove between two slats. A rail and a stile of the same wood, a little darker, frame
    // each field, with a fine shadow line at its edge. Two fields stand under the belt of the order,
    // two over it, and the attic stands over the entablature.
    // A hidden lamp along the foot of the wall lights it from below, and the light fades with the
    // height.
    float s = splayAlong(p);
    float bayW = uSplay.w;
    float sdx = (fract(s / bayW) - 0.5) * bayW;
    float e = 0.5 * bayW - abs(sdx);
    float dado = uSpans[0].x;
    float beltFoot = uOrder.x - uBands.z;
    // The field that holds the point: its foot and its top, as heights above the floor.
    float lo = a < beltFoot ? dado : uOrder.x;
    float hi = a < beltFoot ? beltFoot : uOrder.y;
    float mid = 0.5 * (lo + hi);
    if (a < mid) {
      hi = mid;
    } else {
      lo = mid;
    }
    float rail = 0.014 * uUnit;
    float stile = 0.04 * uUnit;
    float frame = min(e - stile, min(a - lo, hi - a) - rail);
    float slat = dot(p.xz, vec2(-n.z, n.x)) / (0.009 * uUnit);
    // Where a slat is smaller than a few pixels, its tone, its groove, and its band blend to their
    // mean, so that the fine slats do not shimmer as stripes.
    float blur = clamp(2.5 * fwidth(slat) - 0.5, 0.0, 1.0);
    float tone = 1.0 + 0.5 * (1.0 - blur) * uWoodTone.x * (2.0 * hash2(vec2(floor(slat), 5.1)) - 1.0);
    // The hue of a slat moves only toward red, so that no slat turns olive or gray in the dark.
    float hue = uWoodTone.y * mix(hash2(vec2(floor(slat), 9.3)), 0.5, blur);
    float groove = smoothstep(0.0, 0.1, fract(slat)) * smoothstep(1.0, 0.9, fract(slat));
    groove = mix(groove, 0.85, blur);
    albedo = vColor * tone * vec3(1.0 + hue, 1.0 - 0.4 * hue, 1.0 - hue) * (0.6 + 0.4 * groove);
    relief = 0.8;
    if (frame < 0.0) {
      // The rail or the stile: the same wood, a little darker, lit at its top edge.
      albedo = vColor * 0.72 * (1.0 + 0.2 * aa(abs(a - hi + rail) - 0.002 * uUnit));
      relief = 0.85;
      groove = 0.8;
    }
    albedo *= 1.0 - 0.45 * aa(abs(frame) - 0.002 * uUnit);
    if (a < dado) {
      // The dado: a raised panel of dark wood in each bay, with a gilded bead.
      float panel = min(min(a - 0.018 * uUnit, dado - 0.022 * uUnit - a), e - stile);
      albedo = uWood * (panel > 0.0 ? 1.1 : 0.8);
      albedo = gild(albedo, uGold * 0.6, aa(abs(panel) - 0.0025 * uUnit), metal);
      albedo = gild(albedo, uGold * 0.75, aa(abs(a - dado + 0.004 * uUnit) - 0.003 * uUnit), metal);
      relief = panel > 0.0 ? 0.85 + 0.25 * (1.0 - a / dado) : 0.9;
      groove = 0.5;
    }
    float cove = exp(-a / (uWoodTone.w * uUnit));
    glowAdd = vec3(0.9, 0.36, 0.07) * uWoodTone.z * cove * (0.35 + 0.65 * groove) * tone;
    // The light of the lit floor grazes up the wall, and the light of the ceiling falls down it,
    // so the slats read as wood in a warm light and not as a dark wall. A part of the wash is a
    // deep orange, so that a stronger wash makes the wood more golden and not paler.
    float top = uWallHeight * uUnit;
    float wash = uSlatWash.x * exp(-a / (uSlatReach.x * uUnit))
      + uSlatWash.y * exp(-(top - a) / (uSlatReach.y * uUnit))
      + uSlatWash.z;
    glowAdd += (albedo * uWarm + vec3(0.9, 0.36, 0.07) * 0.3 * (0.35 + 0.65 * groove)) * wash;
    // Each slat is polished and a little round: a wide soft band of its face catches the light, a
    // little more on one slat than on the next, in the orange of the wood. Where a slat is smaller
    // than a few pixels, the band blends to its mean.
    float band = mix(exp(-pow((fract(slat) - 0.4) / 0.24, 2.0)), 0.42, blur);
    float catchLight = 0.75 + 0.25 * mix(hash2(vec2(floor(slat), 3.7)), 0.5, blur);
    glowAdd += vec3(1.0, 0.38, 0.06) * uSlatWash.w * band * catchLight * (wash + cove);
    ao = 1.0 - uAo.x * exp(-max(p.y, 0.0) / (uAo.y * uUnit));
    if (a > uOrder.z) {
      albedo = atticPanel(sdx, bayW, a, metal, relief);
      glowAdd = vec3(0.0);
      ao = 1.0;
    }
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.ceiling}) {
    // The ceiling: coffers with beams between them, a gilded fillet around each recess, and a
    // gilded rosette with a boss in the middle of each coffer. The beams are geometry under the
    // plane of the ceiling (uBeam): ivory, with a gilded bead along each lower edge and a fine
    // gilded line along the middle of the foot.
    vec2 f = fract((p.xz - vec2(uRoom.x - uRoom.z, uRoom.y - uRoom.w)) / uCoffer) - 0.5;
    vec2 e = (0.5 - abs(f)) * uCoffer;
    float edge = min(e.x, e.y);
    float rib = 0.03 * uUnit;
    float under = uBeam.y - p.y;
    if (under > 0.002 * uUnit) {
      bool foot = n.y < -0.5;
      albedo = uPlaster * (foot ? 0.95 : 0.78);
      float bead = foot ? rib - edge : uBeam.x - under;
      albedo = gild(albedo, uGold, smoothstep(0.007 * uUnit, 0.003 * uUnit, bead), metal);
      albedo = gild(albedo, uGold, foot ? aa(edge - 0.0025 * uUnit) : 0.0, metal);
    } else if (edge < rib) {
      albedo = uPlaster * 0.95;
      albedo = gild(albedo, uGold, smoothstep(0.011 * uUnit, 0.005 * uUnit, edge), metal);
    } else {
      float recess = smoothstep(rib, rib + 0.05 * uUnit, edge);
      albedo = uPlaster * (0.4 + 0.35 * recess);
      float fillet = smoothstep(0.008 * uUnit, 0.0, abs(edge - rib - 0.012 * uUnit));
      float rosette = smoothstep(0.012 * uUnit, 0.0, abs(length(f * uCoffer) - 0.1 * uUnit));
      float boss = smoothstep(0.034 * uUnit, 0.026 * uUnit, length(f * uCoffer));
      albedo = gild(albedo, uGold, max(max(fillet, rosette), boss), metal);
    }
    // The slots of the lamps: a narrow dark recess in a coffer, with the lens of the lamp at its
    // middle. The lens shows only to a camera in front of the lamp, and it is dim.
    float slot = 0.0;
    vec3 lens = vec3(0.0);
    for (int i = 0; i < ${LAMP_SLOTS}; i++) {
      vec4 s = uSlots[i];
      vec2 d = p.xz - s.xy;
      slot = max(slot, 1.0 - smoothstep(0.0, 0.006 * uUnit, sdBox(d, uSlotSize.xy)));
      vec3 axis = vec3(s.z, -sqrt(max(1.0 - dot(s.zw, s.zw), 0.0)), s.w);
      float front = smoothstep(0.3, 0.9, dot(normalize(cameraPosition - vec3(s.x, p.y, s.y)), axis));
      lens += uSlotLens * front * (1.0 - smoothstep(0.0, uSlotSize.z, length(d)));
    }
    albedo = mix(albedo, uPlaster * uSlotSize.w, slot);
    metal *= 1.0 - slot;
    glowAdd += lens * slot;
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.chandelier}) {
    albedo = uGold;
    metal = 1.0;
    poolScale = 0.0;
  } else if (kind == ${HALL_KIND.cove}) {
    // The cove between the cornice of the walls and the ceiling: ivory that takes more light toward
    // its top, with a gilded bead along its foot and its top. The gilded ribs are geometry with the
    // color of the gold.
    bool rib = length(vColor - uGold) < 0.02;
    albedo = rib ? uGold * (0.75 + 0.3 * vLocal) : uPlaster * (0.62 + 0.3 * vLocal);
    albedo = gild(albedo, uGold * 0.9, aa(min(vLocal, 1.0 - vLocal) - 0.035), metal);
    poolScale = 0.0;
  } else {
    albedo = vColor;
    poolScale = 0.0;
  }

  vec3 light = roomLight(p, n) + uPoolColor * (lampPools(p.y, dx, kind == ${HALL_KIND.wall}) + lampWash(p.y)) * poolScale;
  if (kind == ${HALL_KIND.stageWall}) {
    // The warm wash of the lamps on the stage end: the wall behind the players glows, so that it
    // ranks below the players and above the side walls.
    light += uWarm * uEndWash;
  }
  float fromEnd = p.z - (uRoom.y - uRoom.w);
  if (fromEnd < 0.12 * uUnit && abs(p.x - uRoom.x) < uCrown.x + 0.01 * uUnit && a > uStageWall.x - 0.01 * uUnit) {
    // The light of the crown: a base, a warm grazing light from hidden lamps on the cornice of the
    // stage wall that falls with the height, and a soft pool on the panel of the trophy, so that
    // the crown glows as the head of the room and its relief reads.
    float rise = exp(-max(a - uStageWall.x, 0.0) / (uCrownLight.z * uUnit));
    vec2 d = vec2((p.x - uRoom.x) / (1.6 * uTrophy.x), (a - uTrophy.y) / (1.3 * uTrophy.z));
    float pool = exp(-dot(d, d));
    light += uWarm * (uCrownLight.x + uCrownLight.y * rise + uCrownLight.w * pool);
  }
  if (kind == ${HALL_KIND.boxFront} || kind == ${HALL_KIND.trim}) {
    // The warm wash of the sconces and the spill of the stage on the fronts of the boxes and of the
    // balconies, so that the ivory reads as warm ivory and the gold catches the light. The wash
    // falls a little with the distance from the stage, so the fronts nearest to it glow most.
    float spill = exp(-length(vec3(p.x, p.y - 0.25 * uUnit, p.z)) / (2.0 * uGlow.w * uUnit));
    light += vec3(1.2, 0.5, 0.07) * uBoxWash * (0.5 + 0.5 * spill);
  }
  if (kind == ${HALL_KIND.apron}) {
    // The warm spill of the lit stage on its skirt, so that the panels and the gilded bead read
    // as the lit stage edge of the target image.
    light += vec3(1.2, 0.55, 0.18) * uApronSpill;
  }
  if (kind == ${HALL_KIND.ceiling} || kind == ${HALL_KIND.cove}) {
    // The faint warm base of the ceiling and of its cove, and the pool of light of each chandelier.
    light += uWarm * uCeilingLight.x;
    float sigma = 0.3 * uUnit;
    for (int i = 0; i < ${CHANDELIER_SLOTS}; i++) {
      vec2 d = p.xz - uChand[i];
      light += uPoolColor * uCeilingLight.y * exp(-dot(d, d) / (sigma * sigma));
    }
  }
  if (kind == ${HALL_KIND.chandelier}) {
    light = vec3(1.2, 0.8, 0.45);
  }
  vec3 color = albedo * light * relief * ao + glowAdd;
  if (metal > 0.0 || velvet > 0.0) {
    vec3 view = normalize(cameraPosition - p);
    float grazing = 1.0 - max(dot(sn, view), 0.0);
    // Gilded metal has a dark base and reflects the lit stage as a highlight that moves with the
    // view: a wide soft lobe and a tight bright one around the mirror direction of the stage.
    vec3 mirror = reflect(-view, sn);
    vec3 toStage = normalize(vec3(-p.x, 0.5 * uUnit - p.y, -p.z));
    float lobe = max(dot(mirror, toStage), 0.0);
    float sheen = 0.3 * pow(lobe, 4.0) + 1.6 * pow(lobe, 40.0);
    vec3 shine = uGold * light * (uMat.x * pow(grazing, 3.0) + uMat.y * sheen);
    // The gilding also catches the lamps of the chandeliers: a tight lobe toward the ring of each
    // one, so that the carved gilding, the capitals, and the rails sparkle as the camera moves.
    float glint = 0.0;
    for (int i = 0; i < ${CHANDELIER_SLOTS}; i++) {
      vec3 toRing = vec3(uChand[i].x, uFloorY + uUnit, uChand[i].y) - p;
      glint = max(glint, pow(max(dot(mirror, normalize(toRing)), 0.0), 36.0));
    }
    shine += uGold * uGlint * glint;
    color = mix(color, color * 0.75 + shine, metal);
    // Velvet is brighter at the edges, where the pile is seen at a flat angle.
    color += velvet * uMat.z * albedo * light * pow(grazing, 2.0);
  }
  gl_FragColor = vec4(color, vSee);
  #include <colorspace_fragment>
}
`;
