/**
 * A silver fern drawn from four affine maps, live on the GPU.
 *
 * Every point walks its own random sequence of maps in the vertex shader, so there is no
 * geometry to load and any prefix of the points is a valid, thinner picture. That is what
 * lets the renderer change the point count while it runs. Points accumulate in a half-float
 * buffer and are tone-mapped afterwards, the way fractal flames are.
 *
 * The walk goes outermost map first. That keeps track of how far up the stem each point
 * sits, so the frond can uncoil from its base the way a real koru does.
 */

export type Affine = [a: number, b: number, c: number, d: number, e: number, f: number];

/** x' = ax + by + e, y' = cx + dy + f */
export const BASE_MAPS: { stem: Affine; climb: Affine; left: Affine; right: Affine } = {
  stem: [0, 0, 0, 0.13, 0, 0],
  climb: [0.868, 0.03, -0.03, 0.868, 0, 1.32],
  left: [0.13, -0.33, 0.17, 0.2, 0, 1.3],
  right: [-0.12, 0.34, 0.18, 0.21, 0, 0.62],
};

export interface FernState {
  /** Where the base of the stem sits, in CSS pixels, and how many pixels one fern unit covers. */
  x: number;
  y: number;
  scale: number;
  /** Lean of the whole frond, in radians, clockwise. */
  roll: number;
  yaw: number;
  /** 0 is a tight koru, 1 is an open frond. */
  unfurl: number;
  /** 0 is the fern, 1 is the portrait. */
  morph: number;
  /** Portrait rectangle in CSS pixels: left, top, width, height. */
  rect: [number, number, number, number];
  /** Position along the stem to pick out, 0 base to 1 tip, and how strongly. */
  band: number;
  bandMix: number;
  alpha: number;
}

export interface FernControls {
  /** Extra turn per step up the stem. */
  curl: number;
  /** Length of the leaflets. */
  spread: number;
  /** Shrink per step up the stem. */
  climb: number;
}

export const DEFAULT_CONTROLS: FernControls = { curl: 0, spread: 1, climb: 0 };

const POINT_VERTEX = `#version 300 es
precision highp float;
precision highp int;
uniform vec4 uLinear[4];
uniform vec2 uShift[4];
uniform vec2 uRes;
uniform vec4 uView;
uniform vec4 uPose;
uniform vec4 uRect;
uniform vec4 uTint;
uniform vec4 uPointer;
uniform float uTime, uMorph, uExposure, uPixel, uWind, uCurl;
uniform sampler2D uPhoto;
out vec3 vColor;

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

void main() {
  state = uint(gl_VertexID) * 1664525u + 1013904223u;
  rnd();
  float seed = rnd(), seed2 = rnd();
  float unfurl = uPose.z;

  mat3 M = mat3(1.);
  vec3 P = vec3(0.);
  float steps = 0., level = 0., order = 0., side = 0., along = 0.;
  float front = mix(-1., 34., unfurl * unfurl * (3. - 2. * unfurl));
  float localFront = front;

  for (int i = 0; i < 24; i++) {
    float r = rnd();
    if (r < .80) {
      float coil = smoothstep(0., 5., steps - localFront);
      float sway = uWind * .011 * sin(uTime * .8 + steps * .3 + order * 1.7 + level * .4);
      vec3 shift = vec3(uShift[1] * mix(1., .58, coil), 0.);
      P += M * shift;
      M = M * rotZ(-coil * .47 * (order < .5 ? 1. : side) + sway - uCurl * (order < .5 ? 1. : side)) * rotX(.012 + .01 * order) * embed(uLinear[1]) * mix(1., 1.075, coil);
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
      float turn = order < .5 ? 1. : side;
      float length = uShift[1].y * mix(1.02, .58, bend);
      // Mitre each segment into the next so the coil reads as one smooth stem.
      float width = (seed - .5) * mix(.05, .17, smoothstep(0., 5., steps + seed2 - localFront)) * mix(1., .93, seed2);
      vec2 stem = rotZ(turn * bend * .235 * (1. - 2. * seed2))[0].xy * width;
      stem += vec2(-turn * bend * length * .235 * seed2 * (1. - seed2), seed2 * length);
      P += M * vec3(stem, (seed - .5) * .04);
      order = -1.;
      break;
    }
  }
  if (order >= 0.) P += M * vec3((seed - .5) * .06, seed2 * .1, 0.);

  // Fern space to pixels.
  mat3 pose = rotZ(-uPose.x) * rotY(uPose.y);
  vec3 q = pose * P;
  float persp = 1. / (1. - q.z * .055);
  vec2 fern = uView.xy + vec2(q.x, -q.y) * uView.z * persp;

  vec3 n = normalize(pose * (M * vec3(0., 0., 1.)) + 1e-5);
  float facing = abs(n.z);
  float sheen = pow(1. - abs(dot(n, normalize(vec3(.35, .25, .9)))), 1.4);

  // Portrait: the same points, redrawn as the engraved lines of a banknote.
  vec2 uv = vec2(seed, seed2);
  float rows = 104.;
  float row = floor(uv.y * rows);
  float lum0 = texture(uPhoto, vec2(uv.x, (row + .5) / rows)).r;
  float wave = sin(uv.x * 26. + row * .22) * .22;
  float across = (rnd() - .5) * (.16 + lum0 * .78);
  uv.y = (row + .5 + across + wave - lum0 * .9 + .45) / rows;
  vec2 face = uRect.xy + uv * uRect.zw;
  float ink = smoothstep(.03, .9, lum0);

  float delay = clamp(uMorph * 1.9 - .55 * seed - .35 * (1. - uv.y), 0., 1.);
  float e = delay * delay * (3. - 2. * delay);
  float arc = sin(3.14159 * e);
  vec2 swirl = vec2(sin(fern.y * .006 + seed * 6.3 + uTime * .3), cos(fern.x * .007 + seed2 * 6.3)) * arc * min(uRes.x, 900.) * .11;
  vec2 px = mix(fern, face, e) + swirl;

  // The pointer carries light and pushes the frond aside a little.
  vec2 away = px - uPointer.xy;
  float reach = max(uView.z * 2.6, 120.);
  float near = exp(-dot(away, away) / (reach * reach)) * uPointer.z;
  px += normalize(away + .001) * near * reach * .05 * (1. - .7 * e);

  float focus = abs(q.z) * (1. - e);
  float size = uPixel * (1. + focus * .22);
  gl_Position = vec4(px / uRes * 2. - 1., 0., 1.);
  gl_Position.y = -gl_Position.y;
  gl_PointSize = size;

  float band = exp(-pow((level - uTint.x) / 1.15, 2.));
  float shade = order < 0. ? 1.6 : (.1 + 1.15 * facing * facing);
  float weight = shade * mix(1., mix(.3, 2.6, band), uTint.y);
  weight = mix(weight, ink * 2.6, e);

  vec3 silver = mix(vec3(.70, .78, .80), vec3(.96, .98, 1.), facing);
  vec3 paua = film(facing * 1.35 + along * .035 + level * .02 + uTime * .025);
  // On the silver section the canvas is inverted, so the picked-out part is drawn in the complement of the accent.
  paua = mix(paua, vec3(.98, .46, .42), uTint.y);
  float shimmer = clamp(sheen * .5 * (1. - e) + near * 1.15 + arc * .8 + band * uTint.y * .55, 0., 1.);
  vColor = mix(silver, paua * 1.35, shimmer * .85) * weight * (1. + near * 1.3);
  vColor *= uExposure * uTint.z / (size * size);
}`;

const POINT_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 color;
void main() { color = vec4(vColor, 1.); }`;

const SCREEN_VERTEX = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const SCREEN_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uAccum;
uniform vec2 uRes;
uniform float uGain;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texelFetch(uAccum, ivec2(gl_FragCoord.xy), 0).rgb * uGain;
  vec3 glow = (textureLod(uAccum, uv, 3.).rgb + textureLod(uAccum, uv, 4.5).rgb * .8 + textureLod(uAccum, uv, 6.).rgb * .6) * uGain;
  c += glow * .045;
  float l = max(max(c.r, c.g), max(c.b, 1e-5));
  // Log density keeps the thin tips visible beside the crowded stem.
  float mapped = log(1. + 2.2 * l) / log(1. + 2.2 * 9.);
  c = c / l * pow(clamp(mapped, 0., 1.), 1.08);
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
    throw new Error(`Fern shader: ${gl.getProgramInfoLog(program)}\n${log}`);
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

/** The four maps after the visitor's controls are applied. */
export function currentMaps(controls: FernControls) {
  const { stem, climb, left, right } = BASE_MAPS;
  const shrink = 1 + controls.climb;
  const turn = -controls.curl;
  const [a, b, c, d] = climb;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const spread = (m: Affine): Affine => [m[0] * (0.6 + 0.4 * controls.spread), m[1] * controls.spread, m[2] * (0.6 + 0.4 * controls.spread), m[3] * controls.spread, m[4], m[5]];
  return [
    stem,
    [(cos * a - sin * c) * shrink, (cos * b - sin * d) * shrink, (sin * a + cos * c) * shrink, (sin * b + cos * d) * shrink, climb[4], climb[5]],
    spread(left),
    spread(right),
  ] as [Affine, Affine, Affine, Affine];
}

export class Fern {
  readonly canvas: HTMLCanvasElement;
  readonly maxPoints: number;
  points: number;
  controls: FernControls = { ...DEFAULT_CONTROLS };
  wind = 1;
  gust = 0;
  pointer = { x: -9999, y: -9999, strength: 0 };
  private gl: WebGL2RenderingContext;
  private dots;
  private screen;
  private target: WebGLFramebuffer;
  private accum: WebGLTexture;
  private photo: WebGLTexture;
  private ratio = 1;
  private slow = 0;
  private ceiling = Infinity;
  private frames: number[] = [];
  private capped = 0;
  private trial: { points: number; pace: number; settled: boolean } | null = null;
  private blank = false;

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
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  setPortrait(image: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  }

  resize(width: number, height: number, dpr: number) {
    const { gl } = this;
    // Past roughly four million pixels the eye gains nothing here and the fill cost doubles.
    const ratio = Math.min(dpr, 2, Math.sqrt(4_200_000 / (width * height)));
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    this.ratio = ratio;
    this.blank = false;
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    gl.bindTexture(gl.TEXTURE_2D, this.accum);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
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
    const pace = this.frames.sort((a, b) => a - b)[7];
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
    } else if (pace < 18.5) {
      this.points = Math.round(Math.min(this.maxPoints, this.ceiling, this.points * 1.18));
      this.ceiling *= 1.002;
    }
  }

  render(state: FernState, time: number) {
    const { gl, ratio } = this;
    const { width, height } = this.canvas;
    if (state.alpha < 0.004) {
      if (!this.blank) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.blank = true;
      }
      return;
    }
    this.blank = false;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);

    const { at, program } = this.dots;
    gl.useProgram(program);
    const maps = currentMaps({ ...this.controls, curl: 0 });
    gl.uniform4fv(at('uLinear'), maps.flatMap(([a, b, c, d]) => [a, b, c, d]));
    gl.uniform2fv(at('uShift'), maps.flatMap(m => [m[4], m[5]]));
    gl.uniform2f(at('uRes'), width, height);
    gl.uniform4f(at('uView'), state.x * ratio, state.y * ratio, state.scale * ratio, 0);
    gl.uniform4f(at('uPose'), state.roll, state.yaw, state.unfurl, 0);
    gl.uniform4f(at('uRect'), ...(state.rect.map(v => v * ratio) as [number, number, number, number]));
    gl.uniform4f(at('uTint'), state.band * 17, state.bandMix, state.alpha, 0);
    gl.uniform4f(at('uPointer'), this.pointer.x * ratio, this.pointer.y * ratio, this.pointer.strength, 0);
    gl.uniform1f(at('uTime'), time);
    gl.uniform1f(at('uMorph'), state.morph);
    gl.uniform1f(at('uWind'), this.wind);
    gl.uniform1f(at('uCurl'), this.controls.curl + this.gust);
    // Fewer points are drawn larger so the picture keeps its density.
    gl.uniform1f(at('uPixel'), Math.max(1, ratio * 0.72) * Math.min(1.7, Math.max(1, Math.sqrt(600_000 / this.points))));
    const area = state.scale * state.scale * 15 * (1 - state.morph) + state.rect[2] * state.rect[3] * 0.62 * state.morph;
    gl.uniform1f(at('uExposure'), area * ratio * ratio / this.points);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    gl.uniform1i(at('uPhoto'), 0);
    gl.drawArrays(gl.POINTS, 0, this.points);

    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.accum);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.screen.program);
    gl.uniform1i(this.screen.at('uAccum'), 0);
    gl.uniform2f(this.screen.at('uRes'), width, height);
    gl.uniform1f(this.screen.at('uGain'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
