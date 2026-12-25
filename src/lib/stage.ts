/**
 * The first screen: one cloud of points that takes three shapes, live on the GPU.
 *
 * 1. A silver fern, grown from four affine maps. Every point walks its own random sequence of
 *    maps in the vertex shader, outermost map first, so the fronds can uncoil from their base.
 * 2. The bird-call network: every line is one of its 43,624 trained weights.
 * 3. The Voice32 board, layer by layer, from its fabrication files.
 *
 * Any prefix of the points is a valid, thinner picture, which lets the renderer change the point
 * count while it runs. Points accumulate in a half-float buffer and are tone-mapped afterwards.
 * Points out of focus are drawn larger and fainter. The black water is a second read of the same buffer.
 */

type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];

/** x' = ax + by + e, y' = cx + dy + f, for the stem, the climb, the left and the right leaflet. */
const MAPS: Affine[] = [
  [0, 0, 0, 0.13, 0, 0],
  [0.868, 0.03, -0.03, 0.868, 0, 1.32],
  [0.13, -0.33, 0.17, 0.2, 0, 1.3],
  [-0.12, 0.34, 0.18, 0.21, 0, 0.62],
];

export const FERN = 0, NETWORK = 1, BOARD = 2;

/** Where a shape sits, in CSS pixels, how many pixels one unit covers, and how it is turned. */
export interface Pose { x: number; y: number; scale: number; yaw: number; pitch: number; roll: number }

export interface StageState {
  poses: [Pose, Pose, Pose];
  from: number;
  to: number;
  /** 0 is the shape in `from`, 1 the shape in `to`. */
  mix: number;
  /** 0 is a tight koru, 1 is an open frond. */
  unfurl: number;
  /** 0 is a single frond, 1 the whole crown. */
  crown: number;
  /** 0 is the shape, 1 is the portrait, drawn in `rect`: left, top, width, height in CSS pixels. */
  portrait: number;
  rect: [number, number, number, number];
  /** Position along the stem to pick out, 0 base to 1 tip, and how strongly. */
  band: number;
  bandMix: number;
  /** Height of the water line in CSS pixels and how visible the water is. */
  horizon: number;
  water: number;
  alpha: number;
}

const POINT_VERTEX = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform vec4 uLinear[4];
uniform vec2 uShift[4];
uniform vec2 uRes;
uniform vec4 uView[3];
uniform vec3 uTurn[3];
uniform vec3 uEnergy;
uniform vec4 uRect;
uniform vec4 uTint;
uniform vec4 uPointer;
uniform vec2 uWater, uRibbon;
uniform ivec2 uShape;
uniform float uTime, uMix, uUnfurl, uCrown, uPortrait, uPortraitEnergy, uPixel, uWind, uCurl;
uniform sampler2D uPhoto;
uniform sampler2D uLines;
uniform usampler2D uSlots;
out vec3 vColor;
out float vSize;

struct Dot { vec2 px; float z; vec3 color; };

uint state;
float rnd() {
  state = state * 747796405u + 2891336453u;
  uint w = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((w >> 22u) ^ w) * 2.3283064365386963e-10;
}
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 embed(vec4 m) { return mat3(m.x, m.z, 0., m.y, m.w, 0., 0., 0., sqrt(abs(m.x * m.w - m.y * m.z))); }

// Interference in a thin film: the same physics that colours paua shell.
vec3 film(float x) { return vec3(.42, .60, .78) + vec3(.44, .32, .24) * cos(6.28318 * (x * vec3(1., 1.18, 1.42) + vec3(.55, .1, .02))); }
// Paua again, without the grey: deep blue through teal and green to violet.
vec3 paua(float x) { return max(vec3(0.), vec3(.30, .55, .66) + vec3(.42, .42, .36) * cos(6.28318 * (x * vec3(1., .8, .9) + vec3(.62, .02, .86)))); }

Dot place(vec3 q, int shape, vec3 color) {
  float persp = 1. / max(.12, 1. - q.z * .066);
  return Dot(uView[shape].xy + vec2(q.x, -q.y) * uView[shape].z * persp, q.z, color);
}
// The board turns on its own plane, like a plate; the others turn upright.
mat3 turn(int shape) {
  if (shape == 2) return rotX(uTurn[2].y) * rotZ(uTurn[2].x);
  return rotZ(-uTurn[shape].z) * rotX(uTurn[shape].y) * rotY(uTurn[shape].x);
}

Dot fern(float seed, float seed2) {
  // The crown: the first frond stands in front, the others fan out around it.
  int frond = gl_VertexID % 20 < 9 ? 0 : 1 + gl_VertexID % 6;
  float lit = 1.;
  mat3 lean = mat3(1.);
  float late = 0.;
  if (frond > 0 && uCrown > 0.) {
    float k = float(frond);
    float a = k * 1.0472 + .5;
    lean = rotZ(-sin(a) * (.62 + .1 * sin(k * 5.))) * rotX(cos(a) * .55 + .1) * rotY(k * 2.1) * (.62 + .16 * fract(k * .618));
    lit = 1.05;
    late = .07 * k;
  }
  float unfurl = clamp((uUnfurl - late) / (1. - late), 0., 1.);

  mat3 M = mat3(1.);
  vec3 P = vec3(0.);
  float steps = 0., level = 0., order = 0., side = 0., along = 0.;
  float front = mix(-1., 34., unfurl * unfurl * (3. - 2. * unfurl));
  float localFront = front;

  for (int i = 0; i < 24; i++) {
    float r = rnd();
    if (r < .80) {
      float coil = smoothstep(0., 5., steps - localFront);
      float sway = uWind * .011 * sin(uTime * .8 + steps * .3 + order * 1.7 + level * .4 + float(frond) * 2.);
      vec3 shift = vec3(uShift[1] * mix(1., .58, coil), 0.);
      P += M * shift;
      M = M * rotZ(-coil * .47 * (order < .5 ? 1. : side) + sway - uCurl * (order < .5 ? 1. : side)) * rotX(.012 + .01 * order + uCrown * (order < .5 ? .05 : 0.)) * embed(uLinear[1]) * mix(1., 1.075, coil);
      steps += 1.;
      if (order < .5) level = steps; else if (order < 1.5) along = steps;
    } else if (r < .985) {
      bool isLeft = r < .8925;
      int k = isLeft ? 2 : 3;
      float open = smoothstep(-2.5, 6., localFront - steps);
      P += M * vec3(uShift[k], 0.);
      float flutter = (.16 + uWind * .34) * sin(uTime * .95 - level * .42 + (isLeft ? 0. : .8) + order * 2.);
      M = M * rotY((isLeft ? .34 : -.34) + flutter) * embed(uLinear[k]) * mix(.12, 1., open);
      side = (isLeft ? -1. : 1.) * (order < .5 ? 1. : side);
      localFront = (localFront - steps) * .9;
      steps = 0.;
      order += 1.;
    } else {
      // The stem: collapse to a line and stop.
      float bend = smoothstep(0., 5., steps - localFront);
      float way = order < .5 ? 1. : side;
      float length = uShift[1].y * mix(1.02, .58, bend);
      // Mitre each segment into the next so the coil reads as one smooth stem.
      float width = (seed - .5) * mix(.05, .17, smoothstep(0., 5., steps + seed2 - localFront)) * mix(1., .93, seed2);
      vec2 stem = rotZ(way * bend * .235 * (1. - 2. * seed2))[0].xy * width;
      stem += vec2(-way * bend * length * .235 * seed2 * (1. - seed2), seed2 * length);
      P += M * vec3(stem, (seed - .5) * .04);
      order = -1.;
      break;
    }
  }
  if (order >= 0.) P += M * vec3((seed - .5) * .06, seed2 * .1, 0.);

  mat3 pose = turn(0) * lean;
  vec3 q = pose * P;
  vec3 n = normalize(pose * (M * vec3(0., 0., 1.)) + 1e-5);
  float facing = abs(n.z);
  float sheen = pow(1. - abs(dot(n, normalize(vec3(.35, .25, .9)))), 1.4);

  float band = exp(-pow((level - uTint.x) / 1.15, 2.));
  float shade = order < 0. ? 1.6 : (.1 + 1.15 * facing * facing);
  float weight = shade * mix(1., mix(.3, 2.6, band), uTint.y);
  vec3 silver = mix(vec3(.70, .78, .80), vec3(.96, .98, 1.), facing);
  vec3 shell = mix(film(facing * 1.35 + along * .035 + level * .02 + uTime * .025), vec3(.98, .46, .42), uTint.y);
  vec3 plain = mix(silver, shell * 1.35, clamp(sheen * .5 + band * uTint.y * .55, 0., 1.) * .85) * weight;

  // On the first screen the whole crown is paua, with light climbing each stem.
  float climb = exp(-pow((level - mod(uTime * 3.2 + float(frond) * 4.7, 34.)) / 1.5, 2.));
  vec3 rich = paua(level * .055 + along * .05 + facing * .55 + float(frond) * .13 + uTime * .03) * (.35 + 1.5 * facing);
  rich += vec3(.95, .98, 1.) * (sheen * .30 + (order < 0. ? .9 : 0.)) + vec3(1., .82, .55) * climb * 2.2;
  return place(q, 0, mix(plain, rich * lit, uCrown) * uEnergy.x);
}

Dot lines(int shape, float t, float across) {
  bool network = shape == 1;
  uint slot = network ? (uint(gl_VertexID) * 162013u) & 262143u : 262144u + ((uint(gl_VertexID) * 81007u) & 131071u);
  int line = int(texelFetch(uSlots, ivec2(slot & 1023u, slot >> 10u), 0).r);
  ivec2 at = ivec2((line & 255) * 2, line >> 8);
  vec4 a = texelFetch(uLines, at, 0), b = texelFetch(uLines, at + ivec2(1, 0), 0);
  float kind = b.w;
  vec3 color;
  if (network) {
    vec3 p = mix(a.xyz, b.xyz, t);
    float wave = mod(uTime * 2.1, 17.) - 8.;
    float pulse = exp(-pow((p.x - wave) / .55, 2.));
    if (kind > 1.5) {
      float angle = across * 6.28318;
      p += vec3(0., cos(angle), sin(angle)) * a.w * sqrt(t);
      color = vec3(.85, .95, 1.) * (.8 + 5. * pulse);
    } else {
      p.y += across * a.w;
      float strength = abs(kind);
      color = (kind > 0. ? mix(vec3(.03, .30, .62), vec3(.16, 1., .78), strength) : mix(vec3(.26, .08, .66), vec3(1., .26, .62), strength)) * (.42 + strength);
      color += (vec3(1., .86, .62) + color) * pulse * (.5 + strength) * 1.5;
    }
    return place(turn(1) * p, 1, color * uEnergy.y);
  }
  vec3 along = b.xyz - a.xyz;
  vec3 p = a.xyz + along * t;
  if (length(along.xy) > 1e-4) p.xy += normalize(vec2(-along.y, along.x)) * across * a.w;
  // A signal spreads from the microcontroller through the copper.
  float reach = length(p.xy - vec2(1.4, -.2));
  float pulse = exp(-pow((reach - mod(uTime * 1.9, 11.)) / .5, 2.));
  int k = int(kind + .5);
  if (k == 0) color = vec3(.06, .34, .38);
  else if (k == 1) color = vec3(.10, .62, .74) * (.8 + 4. * pulse);
  else if (k == 2) color = vec3(1., .62, .26) * (.9 + 4. * pulse);
  else if (k == 3) color = vec3(1., .78, .44) * (1.1 + 2. * pulse);
  else if (k == 4) color = vec3(.86, .95, 1.) * 1.1;
  else if (k == 5) color = vec3(.42, .55, 1.) * 1.3;
  else if (k == 6) color = vec3(.20, .85, .80) * 1.2;
  else color = vec3(.10, .17, .42) * .8;
  return place(turn(2) * p, 2, color * uEnergy.z);
}

Dot shape(int which, float seed, float seed2) {
  if (which == 0) return fern(seed, seed2);
  return lines(which, seed, seed2 - .5);
}

void main() {
  state = uint(gl_VertexID) * 1664525u + 1013904223u;
  rnd();
  float seed = rnd(), seed2 = rnd(), seed3 = rnd();

  Dot dot0;
  float arc = 0.;
  if (uMix <= 0.) dot0 = shape(uShape.x, seed, seed2);
  else {
    Dot a = shape(uShape.x, seed, seed2), b = shape(uShape.y, seed, seed2);
    // The change sweeps across, and every point takes its own way.
    // Between two shapes every point passes through one twisting ribbon of fine strands.
    float strand = (floor(seed3 * 72.) + .5) / 72., wild = fract(strand * 43.7);
    float start = .34 * clamp(1. - a.px.y / uRes.y, 0., 1.) + .22 * strand + .06 * seed;
    float e = clamp((uMix - start * .6) / .62, 0., 1.);
    arc = sin(3.14159 * e);
    float run = fract(seed + uTime * .05), u = run * 6.;
    float twist = u * .8 + uTime * .55;
    vec2 ribbon = vec2(mix(uRibbon.x, uRibbon.y, run), .5 + .17 * sin(u * .9 - uTime * .7) + (strand - .5) * .62 * cos(twist) + .05 * sin(u * 2.3 + wild * 6.3 + uTime));
    ribbon *= vec2(uRes.x, uWater.x);
    float ends = smoothstep(0., .22, run) * smoothstep(1., .8, run);
    float leave = smoothstep(0., .52, e), land = smoothstep(.48, 1., e);
    dot0.px = mix(mix(a.px, ribbon, leave), b.px, land);
    dot0.z = mix(mix(a.z, (strand - .5) * 7. * sin(twist), leave), b.z, land);
    vec3 silk = (paua(strand * .7 + run * 1.1 + uTime * .06) + vec3(.75, .30, .12) * pow(abs(sin(twist + strand * 2.)), 5.)) * (.4 + 1.1 * abs(sin(twist + strand))) * ends * uEnergy.x * 1.5;
    dot0.color = mix(mix(a.color, silk, leave), b.color, land);
  }
  vec2 px = dot0.px;
  vec3 color = dot0.color;
  float z = dot0.z, face = 0.;

  // Portrait: the same points, redrawn as the engraved lines of a banknote.
  if (uPortrait > 0.) {
    vec2 uv = vec2(seed, seed2);
    float rows = 104.;
    float row = floor(uv.y * rows);
    float lum = texture(uPhoto, vec2(uv.x, (row + .5) / rows)).r;
    float wave = sin(uv.x * 26. + row * .22) * .22;
    uv.y = (row + .5 + (seed3 - .5) * (.16 + lum * .78) + wave - lum * .9 + .45) / rows;
    float delay = clamp(uPortrait * 1.9 - .55 * seed - .35 * (1. - uv.y), 0., 1.);
    face = delay * delay * (3. - 2. * delay);
    float turnArc = sin(3.14159 * face);
    vec2 swirl = vec2(sin(px.y * .006 + seed * 6.3 + uTime * .3), cos(px.x * .007 + seed2 * 6.3)) * turnArc * min(uRes.x, 900.) * .11;
    vec3 ink = mix(vec3(.96, .98, 1.), paua(uv.x * .6 + seed * .3) * 1.35, turnArc * .7) * smoothstep(.03, .9, lum) * 2.6 * uPortraitEnergy;
    px = mix(px, uRect.xy + uv * uRect.zw, face) + swirl;
    color = mix(color, ink, face);
  }

  // The pointer carries light and pushes the points aside a little.
  vec2 away = px - uPointer.xy;
  float reach = uRes.y * .16;
  float near = exp(-dot(away, away) / (reach * reach)) * uPointer.z;
  px += normalize(away + .001) * near * reach * .1 * (1. - .7 * face);
  color *= 1. + near * 1.1;

  float blur = pow(abs(z - .4), 1.35) * .16 * uTint.w * (1. - face);
  float size = uPixel * (1. + blur);
  size = min(size, uRes.y * .016);
  gl_Position = vec4(px / uRes * 2. - 1., 0., 1.);
  gl_Position.y = -gl_Position.y;
  gl_PointSize = size;
  vSize = size;
  // Nothing shows below the water line except what the water reflects.
  float dry = 1. - uWater.y * step(uWater.x, px.y);
  vColor = color * uTint.z * dry / (size * size);
  if (dry <= 0.) gl_Position = vec4(2., 2., 0., 1.);
}`;

const POINT_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vColor;
in float vSize;
out vec4 color;
void main() {
  float round = 1.;
  if (vSize > 2.5) { vec2 p = gl_PointCoord * 2. - 1.; round = 1.27 * (1. - smoothstep(.8, 1., dot(p, p))); }
  color = vec4(vColor * round, 1.);
}`;

const SCREEN_VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const SCREEN_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uAccum;
uniform vec2 uRes;
uniform vec2 uWater;
uniform vec3 uPointer;
uniform float uTime, uBloom;
out vec4 color;
vec3 glow(vec2 uv) { return textureLod(uAccum, uv, 3.).rgb + textureLod(uAccum, uv, 4.5).rgb * .8 + textureLod(uAccum, uv, 6.).rgb * .7 + textureLod(uAccum, uv, 7.5).rgb * .6; }
void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec3 c = texelFetch(uAccum, ivec2(gl_FragCoord.xy), 0).rgb;
  c += glow(gl_FragCoord.xy / uRes) * uBloom;
  float deep = (px.y - uWater.x) / uRes.y;
  if (uWater.y > 0. && deep > 0.) {
    // Waves shorten towards the horizon, and the reflection breaks up towards the viewer.
    float far = 1. / (deep + .035);
    float x = (px.x / uRes.x - .5) * far;
    float wave = sin(far * 2.6 + uTime * 1.1 + sin(x * .55 + uTime * .3) * 1.6) + .6 * sin(far * 5.3 - uTime * 1.5 + x * .8) + .4 * sin(x * 2.3 + far * 1.4 + uTime * .8);
    vec2 to = (px - uPointer.xy) / uRes.y * vec2(1., 3.2);
    float ring = length(to);
    wave += uPointer.z * 2.4 * sin(ring * 70. - uTime * 5.) * exp(-ring * 9.);
    vec2 mirror = vec2(px.x + wave * deep * uRes.y * .045, uWater.x - deep * uRes.y * 1.25 + wave * deep * uRes.y * .16);
    vec2 uv = vec2(mirror.x, uRes.y - mirror.y) / uRes;
    float lod = 1.2 + 9. * deep;
    vec3 back = textureLod(uAccum, uv, lod).rgb * .55 + textureLod(uAccum, uv + vec2(0., .012), lod + 1.5).rgb * .45 + glow(uv) * uBloom * 1.3;
    back *= .62 * exp(-deep * 4.2) * (1. + .22 * wave);
    c = mix(c, back, uWater.y);
  }
  float l = max(max(c.r, c.g), max(c.b, 1e-5));
  // Log density keeps the thin tips visible beside the crowded stem. The brightest parts burn towards white.
  float mapped = log(1. + 2.2 * l) / log(1. + 2.2 * 9.);
  vec3 hue = mix(c / l, vec3(1.), smoothstep(3., 16., l) * .75);
  c = hue * pow(clamp(mapped, 0., 1.), 1.08);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  color = vec4(c + grain / 255., 1.);
}`;

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getAttachedShaders(program)!.map(shader => gl.getShaderInfoLog(shader)).join('\n');
    throw new Error(`Stage shader: ${gl.getProgramInfoLog(program)}\n${log}`);
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    at: (name: string) => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
      return cache.get(name)!;
    },
  };
}

/** A line in space: from, to, width, and a tone (signed weight) or kind. */
type Line = [x1: number, y1: number, z1: number, width: number, x2: number, y2: number, z2: number, tone: number];
interface Drawing { lines: Line[]; share: number[] }

const LAYERS = [16, 24, 48, 96, 128, 160, 11];

/** Neurons sit on rings, one ring per layer, and every weight is the line between the two neurons it joins. */
export function networkLines(weights: Int8Array): Drawing {
  const lines: Line[] = [], share: number[] = [];
  const x = (layer: number) => (layer - 3) * 2.05;
  const node = (layer: number, i: number) => {
    const n = LAYERS[layer], angle = (i / n) * Math.PI * 2 + layer * 0.35;
    const radius = n === 11 ? 1.15 : 0.55 + Math.sqrt(n) * 0.235;
    return [x(layer), Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  };
  let at = 0;
  // Filters: nine weights each, drawn as short spokes on their own neuron.
  const spokes = (layer: number) => {
    for (let i = 0; i < LAYERS[layer]; i++) for (let k = 0; k < 9; k++) {
      const [px, py, pz] = node(layer, i), w = weights[at++] / 127, r = Math.hypot(py, pz);
      const out = 1 + (0.1 + 0.22 * Math.abs(w)) / r;
      const shift = (k - 4) * 0.035;
      lines.push([px + shift, py, pz, 0.01, px + shift, py * out, pz * out, w * 0.8]);
      share.push(0.06 + 0.3 * Math.abs(w));
    }
  };
  const joins = (layer: number) => {
    for (let o = 0; o < LAYERS[layer + 1]; o++) for (let i = 0; i < LAYERS[layer]; i++) {
      const w = weights[at++] / 127, a = node(layer, i), b = node(layer + 1, o);
      lines.push([...a, 0.008, ...b, w]);
      share.push(Math.abs(w) ** 3.4 * 3);
    }
  };
  spokes(0);
  for (let layer = 0; layer < 5; layer++) { spokes(layer); joins(layer); }
  joins(5);
  LAYERS.forEach((n, layer) => { for (let i = 0; i < n; i++) { const p = node(layer, i); lines.push([...p, n === 11 ? 0.09 : 0.04, ...p, 2]); share.push(n === 11 ? 9 : 1.6); } });
  return { lines, share };
}

/** Unpacks public/data/board.bin; the format is described in scripts/build-stage-data.py. */
export function boardLines(data: Int16Array): Drawing {
  const lines: Line[] = [], share: number[] = [];
  const density = [0.75, 1.1, 1.3, 1.2, 1.1, 1.2, 1.4, 0.05];
  const add = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, width: number, kind: number) => {
    lines.push([(x1 - 31.75) / 8, (y1 - 39.37) / 8, z1 / 8, width / 8, (x2 - 31.75) / 8, (y2 - 39.37) / 8, z2 / 8, kind]);
    share.push((Math.hypot(x2 - x1, y2 - y1, z2 - z1) + 0.15) * density[kind] * (kind === 7 ? width : 0.6 + width));
  };
  for (let i = 0; i < data.length; i += 7) {
    const [x1, y1, x2, y2, width] = Array.from(data.subarray(i, i + 5), v => v / 100);
    // Layers are pulled apart so that each can be seen.
    const z = (data[i + 5] / 10) * 1.9, kind = data[i + 6];
    if (kind === 8) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, b = ((k + 1) / 16) * Math.PI * 2;
      add(x1 + Math.cos(a) * x2, y1 + Math.sin(a) * x2, z, x1 + Math.cos(b) * x2, y1 + Math.sin(b) * x2, z, width, 3);
    } else if (width < 0) add(x1, y1, z, x2, y2, z - width * 1.9, 0, kind);
    else add(x1, y1, z, x2, y2, z, width, kind);
  }
  return { lines, share };
}

/** Hands each line a run of slots in proportion to its share, and never fewer than one. */
function allot(target: Uint16Array, offset: number, size: number, first: number, share: number[]) {
  const total = share.reduce((sum, v) => sum + v, 0), free = size - share.length;
  let slot = 0, sum = 0;
  share.forEach((v, i) => {
    sum += v;
    const end = Math.min(size, i + 1 + Math.round((sum / total) * free));
    target.fill(first + i, offset + slot, offset + end);
    slot = end;
  });
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  readonly maxPoints: number;
  points: number;
  wind = 1;
  gust = 0;
  /** True once the network and the board can be drawn. */
  ready = false;
  pointer = { x: -9999, y: -9999, strength: 0 };
  private gl: WebGL2RenderingContext;
  private dots;
  private screen;
  private target: WebGLFramebuffer;
  private accum: WebGLTexture;
  private photo: WebGLTexture;
  private lines: WebGLTexture;
  private slots: WebGLTexture;
  private ratio = 1;
  private slow = 0;
  private ceiling = Infinity;
  private frames: number[] = [];
  private capped = 0;
  private trial: { points: number; pace: number; settled: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement, options: { maxPoints: number; startPoints: number }) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) throw new Error('WebGL 2 with half-float targets is unavailable');
    this.gl = gl;
    this.canvas = canvas;
    this.maxPoints = options.maxPoints;
    this.points = options.startPoints;
    this.dots = compile(gl, POINT_VERTEX, POINT_FRAGMENT);
    this.screen = compile(gl, SCREEN_VERTEX, SCREEN_FRAGMENT);
    this.target = gl.createFramebuffer()!;
    this.accum = gl.createTexture()!;
    this.photo = gl.createTexture()!;
    this.lines = gl.createTexture()!;
    this.slots = gl.createTexture()!;
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    this.filter(gl.LINEAR);
    this.upload(new Float32Array(8), 2, 1, new Uint16Array(1), 1, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  private filter(mode: number, min = mode) {
    const { gl } = this;
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, mode], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  }

  private upload(lines: Float32Array, w: number, h: number, slots: Uint16Array, sw: number, sh: number) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.lines);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, lines);
    this.filter(gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, this.slots);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, sw, sh, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, slots);
    this.filter(gl.NEAREST);
  }

  setDrawings(network: Drawing, board: Drawing) {
    const all = [...network.lines, ...board.lines];
    if (all.length > 65536) throw new Error('Too many lines for 16-bit slots');
    const rows = Math.ceil(all.length / 256), data = new Float32Array(rows * 256 * 8);
    all.forEach((line, i) => data.set(line, i * 8));
    const slots = new Uint16Array(1024 * 384);
    allot(slots, 0, 262144, 0, network.share);
    allot(slots, 262144, 131072, network.lines.length, board.share);
    this.upload(data, 512, rows, slots, 1024, 384);
    this.ready = true;
  }

  setPortrait(image: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    this.filter(gl.LINEAR);
  }

  resize(width: number, height: number, dpr: number) {
    const { gl } = this;
    // Past roughly four million pixels the eye gains nothing here and the fill cost doubles.
    const ratio = Math.min(dpr, 2, Math.sqrt(4_200_000 / (width * height)));
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    this.ratio = ratio;
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    gl.bindTexture(gl.TEXTURE_2D, this.accum);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    this.filter(gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.accum, 0);
  }

  /**
   * Trade points for frame rate. Growth stops at the last count that proved too heavy.
   * If halving the points does not speed anything up, the browser is pacing the frames itself
   * (low-power mode, a covered window), so the points come back and that pace becomes normal.
   */
  adapt(frameMs: number) {
    this.frames.push(frameMs);
    if (this.frames.length < 15) return;
    // The mean, not the median: an overloaded GPU delivers short frames in bursts with long gaps between.
    const pace = this.frames.reduce((sum, v) => sum + Math.min(v, 250), 0) / this.frames.length;
    this.frames = [];
    if (this.trial) {
      // The first window still holds frames from before the change.
      if (!this.trial.settled) { this.trial.settled = true; return; }
      if (pace > this.trial.pace * 0.88) {
        this.points = this.trial.points;
        this.capped = pace;
      } else this.ceiling = this.trial.points * 0.92;
      this.trial = null;
      this.slow = 0;
      return;
    }
    this.slow = pace > Math.max(21, this.capped * 1.25) ? this.slow + 1 : 0;
    if (this.slow > 1 && this.points > 60_000) {
      this.trial = { points: this.points, pace, settled: false };
      this.points = Math.max(60_000, Math.round(this.points * 0.5));
    } else if (pace < 18) {
      this.points = Math.round(Math.min(this.maxPoints, this.ceiling, this.points * 1.18));
      this.ceiling *= 1.002;
    }
  }

  render(state: StageState, time: number) {
    const { gl, ratio } = this;
    const { width, height } = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);

    const { at, program } = this.dots;
    gl.useProgram(program);
    gl.uniform4fv(at('uLinear'), MAPS.flatMap(([a, b, c, d]) => [a, b, c, d]));
    gl.uniform2fv(at('uShift'), MAPS.flatMap(m => [m[4], m[5]]));
    gl.uniform2f(at('uRes'), width, height);
    gl.uniform4fv(at('uView'), state.poses.flatMap(p => [p.x * ratio, p.y * ratio, p.scale * ratio, 0]));
    gl.uniform3fv(at('uTurn'), state.poses.flatMap(p => [p.yaw, p.pitch, p.roll]));
    // Light per point, so that a shape keeps its brightness at any size and any point count.
    const [fern, network, board] = state.poses.map(p => (p.scale * ratio) ** 2 / this.points);
    gl.uniform3f(at('uEnergy'), fern * (15 + 24 * state.crown), network * 62, board * 52);
    gl.uniform1f(at('uPortraitEnergy'), state.rect[2] * state.rect[3] * 0.62 * ratio * ratio / this.points);
    gl.uniform4f(at('uRect'), ...(state.rect.map(v => v * ratio) as [number, number, number, number]));
    gl.uniform4f(at('uTint'), state.band * 17, state.bandMix, state.alpha, state.crown);
    gl.uniform4f(at('uPointer'), this.pointer.x * ratio, this.pointer.y * ratio, this.pointer.strength, 0);
    gl.uniform2f(at('uWater'), state.horizon * ratio, state.water);
    gl.uniform2f(at('uRibbon'), width > height ? 0.36 : -0.1, 1.08);
    gl.uniform2i(at('uShape'), state.from, state.to);
    gl.uniform1f(at('uTime'), time);
    gl.uniform1f(at('uMix'), state.mix);
    gl.uniform1f(at('uUnfurl'), state.unfurl);
    gl.uniform1f(at('uCrown'), state.crown);
    gl.uniform1f(at('uPortrait'), state.portrait);
    gl.uniform1f(at('uWind'), this.wind);
    gl.uniform1f(at('uCurl'), this.gust);
    // Fewer points are drawn larger so the picture keeps its density.
    gl.uniform1f(at('uPixel'), Math.max(1, ratio * 0.72) * Math.min(1.7, Math.max(1, Math.sqrt(600_000 / this.points))));
    for (const [unit, name, texture] of [[0, 'uPhoto', this.photo], [1, 'uLines', this.lines], [2, 'uSlots', this.slots]] as const) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at(name), unit);
    }
    gl.drawArrays(gl.POINTS, 0, this.points);

    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.accum);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const screen = this.screen;
    gl.useProgram(screen.program);
    gl.uniform1i(screen.at('uAccum'), 0);
    gl.uniform2f(screen.at('uRes'), width, height);
    gl.uniform2f(screen.at('uWater'), state.horizon * ratio, state.water);
    gl.uniform3f(screen.at('uPointer'), this.pointer.x * ratio, this.pointer.y * ratio, this.pointer.strength);
    gl.uniform1f(screen.at('uTime'), time);
    gl.uniform1f(screen.at('uBloom'), 0.045 + 0.075 * state.crown);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
