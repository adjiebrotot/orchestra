/**
 * The shader of the hall shell (design 4.5, hall). The geometry is plain: flat faces with a kind,
 * a height on the face, and a normal. The fragment shader draws the panels, the pilasters, the
 * gilded trim, the seats, and the light of each pixel from the world position, so a small
 * triangle count gives a rich surface. The light is analytic: the glow of the stage, a cool
 * ambient from above, and a pool of light around each lamp of a row.
 */

import { SEE_FRAGMENT_HEAD, SEE_VERTEX_BODY, SEE_VERTEX_HEAD } from './see-through.ts';

/** The kinds of the faces of the shell. The geometry writes them, and the fragment shader reads them. */
export const HALL_KIND = {
  wall: 0,
  rail: 1,
  trim: 2,
  balconyFloor: 3,
  underside: 4,
  seat: 5,
  tread: 6,
  riser: 7,
  pipe: 8,
  organCase: 9,
} as const;

/**
 * The vertex shader of the shell, with the opacity of its bay ({@link SEE_VERTEX_HEAD}). The bays
 * between a camera outside the ring and the hall fade out.
 */
export const SHELL_VERTEX = /* glsl */ `
${SEE_VERTEX_HEAD}
attribute vec2 anchor;
attribute float kind;
attribute float local;
uniform vec2 uCenter;
uniform float uWallRadius;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vKind;
varying float vLocal;
void main() {
  vColor = color;
  vKind = kind;
  vLocal = local;
  vNormal = normal;
  ${SEE_VERTEX_BODY}
  // A camera outside the wall plane of a bay sees the outside of the hall, so the seats and the
  // balconies of the bay fade out over two meters, as the culled faces of the wall.
  vSee *= 1.0 - smoothstep(-2.0, 0.0, dot(cameraPosition.xz - uCenter, normalize(anchor - uCenter)) - uWallRadius);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** The fragment shader of the shell. */
export const SHELL_FRAGMENT = /* glsl */ `
${SEE_FRAGMENT_HEAD}
uniform vec2 uRing;
uniform float uUnit;
uniform float uFloorY;
uniform float uBays;
uniform float uWallHeight;
uniform vec3 uGlow;
uniform float uTop;
uniform vec3 uRows;
uniform vec2 uOrgan;
uniform vec2 uWindow;
uniform vec3 uMoon;
uniform vec2 uSpans[3];
uniform vec3 uWarm;
uniform vec3 uCool;
uniform vec3 uGold;
uniform vec3 uWood;
uniform vec3 uFabric;
uniform vec3 uPoolColor;
varying vec3 vColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vKind;
varying float vLocal;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// The light of the lit stage and of the room, as a color factor of the albedo.
vec3 roomLight(vec3 p, vec3 n) {
  vec3 to = vec3(-p.x, 0.25 * uUnit - p.y, -p.z);
  float d = length(to);
  float facing = max(0.0, dot(n, to) / d);
  float reach = uGlow.y * uUnit;
  float glow = uGlow.x / (1.0 + (d / reach) * (d / reach));
  float h = clamp((p.y - uFloorY) / (uWallHeight * uUnit), 0.0, 1.0);
  float fade = 1.0 + (uTop - 1.0) * h;
  vec3 ambient = uGlow.z * mix(uWarm, uCool, smoothstep(0.0, 0.5, h));
  return (ambient + glow * (0.3 + 0.7 * facing) * uWarm) * fade;
}

// The pool of light around the lamps of the three rows. dx is the distance along the row.
float lampPools(float y, float dx) {
  float sigma = 0.055 * uUnit;
  float pool = 0.0;
  for (int i = 0; i < 3; i++) {
    float dy = y - uRows[i];
    pool += exp(-(dx * dx + dy * dy * 0.6) / (sigma * sigma));
  }
  return pool;
}

void main() {
  int kind = int(vKind + 0.5);
  vec3 p = vWorld;
  vec3 n = normalize(vNormal);
  vec2 rel = p.xz - uRing;
  float r = length(rel);
  float theta = atan(rel.x, rel.y);
  float bay = theta / 6.2831853 * uBays;
  float cell = fract(bay) - 0.5;
  float arc = 6.2831853 * r / uBays;
  float dx = cell * arc;
  float a = p.y - uFloorY;
  vec3 albedo = vColor;
  vec3 glowAdd = vec3(0.0);
  float poolScale = 1.0;
  float relief = 1.0;

  if (kind == 0) {
    // The wall: pilasters at the bay edges with panels between them.
    float e = (0.5 - abs(cell)) * arc;
    float pw = 0.07 * uUnit;
    vec3 wood = uWood;
    if (e < pw) {
      float flute = 0.5 + 0.5 * cos(e / pw * 9.42478);
      albedo = wood * (1.1 + 0.4 * flute);
      float fillet = smoothstep(0.012 * uUnit, 0.0, abs(e - pw));
      albedo = mix(albedo, uGold * 0.9, fillet);
    } else {
      albedo = wood * 0.8;
      float m = 0.016 * uUnit;
      for (int i = 0; i < 3; i++) {
        vec2 span = uSpans[i];
        if (a > span.x && a < span.y) {
          float edge = min(min(a - span.x, span.y - a), e - pw);
          if (edge > m) {
            float slat = 0.5 + 0.5 * cos(dx * 52.0);
            albedo = wood * (0.55 + 0.35 * slat);
            float fillet = smoothstep(0.011 * uUnit, 0.0, abs(edge - m - 0.008 * uUnit));
            albedo = mix(albedo, uGold * 0.8, fillet);
            // The top of the recess is in shade, and the bottom takes the light.
            float t = (a - span.x) / (span.y - span.x);
            relief = 0.7 + 0.4 * (1.0 - t);
          }
        }
      }
      // A tall arched window in every second bay, with the cool light of the night outside. The
      // organ takes the bays behind the stage.
      float wx = abs(cell) * arc;
      float halfW = 0.15 * arc;
      float arch = uWindow.y - halfW;
      bool inside = wx < halfW && a > uWindow.x && (a < arch || wx * wx + (a - arch) * (a - arch) < halfW * halfW);
      float away = step(uOrgan.y + 0.2, abs(abs(theta) - 3.14159265));
      if (inside && away > 0.5 && mod(floor(bay), 2.0) < 0.5) {
        float t = (a - uWindow.x) / (uWindow.y - uWindow.x);
        float bar = max(step(abs(wx), 0.03 * uUnit * 0.4), step(abs(fract((a - uWindow.x) / (0.12 * uUnit)) - 0.5), 0.03));
        albedo = uGold * 0.25;
        glowAdd = uMoon * (0.5 + 0.7 * t) * (1.0 - 0.85 * bar);
        relief = 1.0;
      }
    }
  } else if (kind == 1) {
    // The front of a balcony: a gilded frame around a recessed panel in each bay.
    float w = abs(cell) * arc;
    float panel = sdBox(vec2(w, (vLocal - 0.5) * 0.04 * uUnit), vec2(0.5 * arc - 0.12, 0.012 * uUnit));
    albedo = mix(uWood * 1.3, uGold * 0.7, smoothstep(0.02, 0.0, panel));
    float baluster = 0.5 + 0.5 * cos(dx * 34.0);
    albedo *= 0.75 + 0.35 * baluster;
  } else if (kind == 2) {
    albedo = uGold;
    poolScale = 2.0;
  } else if (kind == 3) {
    albedo = uWood * 0.8;
  } else if (kind == 4) {
    albedo = vColor;
    poolScale = 1.5;
  } else if (kind == 5) {
    // A row of seats: cushions with rounded tops, an aisle every few seats.
    float seat = 0.62;
    float perBlock = 9.0;
    float block = perBlock * seat + 1.1;
    float s = theta * r + 3.0;
    float bs = mod(s, block);
    float index = floor(s / block) * perBlock + floor(bs / seat);
    if (bs > perBlock * seat) {
      // The aisle: dark steps with a small warm step light.
      float c = bs - perBlock * seat - 0.55;
      albedo = uWood * (0.35 + 0.15 * step(0.5, fract(vLocal * 3.0)));
      float dotLight = smoothstep(0.09, 0.03, length(vec2(c, (vLocal - 0.2) * 0.8)));
      glowAdd = vec3(2.4, 1.3, 0.55) * dotLight;
    } else {
      float sx = fract(bs / seat) - 0.5;
      float sy = vLocal - 0.5;
      float d = sdBox(vec2(sx * seat, sy * 0.8), vec2(0.5 * seat - 0.05, 0.4 - 0.05)) - 0.04;
      float body = smoothstep(0.02, -0.01, d);
      float tone = 0.8 + 0.4 * hash21(vec2(index, floor(vWorld.y * 3.0)));
      float pleat = 0.9 + 0.1 * cos(sx * 40.0);
      vec3 fabric = uFabric * tone * pleat;
      float rim = smoothstep(0.55, 0.9, vLocal);
      fabric *= 0.6 + 0.9 * rim * rim;
      albedo = mix(uFabric * 0.08, fabric, body);
    }
    poolScale = 0.6;
  } else if (kind == 6) {
    albedo = uFabric * 0.25;
  } else if (kind == 7) {
    albedo = uWood * 0.7;
    glowAdd = vec3(1.1, 0.6, 0.25) * 0.5 * smoothstep(0.82, 0.92, vLocal) * smoothstep(1.0, 0.94, vLocal);
  } else if (kind == 8) {
    // A pipe: bright metal, a dark mouth, and a facet that catches the light of the stage.
    vec3 view = normalize(cameraPosition - p);
    vec3 toStage = normalize(vec3(-p.x, 0.25 * uUnit - p.y, -p.z));
    float spec = pow(max(dot(n, normalize(view + toStage)), 0.0), 8.0);
    albedo = uGold * (0.7 + 1.6 * spec);
    float mouth = smoothstep(0.02, 0.0, abs(vLocal - 0.2) - 0.03);
    albedo = mix(albedo, uWood * 0.3, mouth);
    poolScale = 0.0;
  } else {
    albedo = uWood * 0.6;
    poolScale = 0.0;
  }

  vec3 light = roomLight(p, n) + uPoolColor * lampPools(p.y, dx) * poolScale;
  if (kind >= 8) {
    // The uplights at the foot of the organ.
    float organ = step(abs(abs(theta) - 3.14159265), uOrgan.y);
    light += uPoolColor * 1.6 * organ * exp(-max(p.y - uOrgan.x, 0.0) / (0.14 * uUnit));
  }
  vec3 color = albedo * light * relief + glowAdd;
  gl_FragColor = vec4(color, vSee);
  #include <colorspace_fragment>
}
`;
