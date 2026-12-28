import type { Air } from './day'
import { BOAT, FAR, GROVE, paintTemple, TEMPLE } from './temple'

/** Everything the picture depends on. Positions are in heights of the timeline, from its bottom left. */
export interface ValleyState {
  air: Air
  body: { x: number; y: number; moon: boolean; phase: number }
  /** One oil lamp on the river for every finished habit. */
  lights: { x: number; lit: number }[]
  /** All habits done: 0..1 */
  all: number
  clouds: number
  mist: number
  rain: number
  snow: number
  gust: number
  /** Fades the picture in. */
  shown: number
  /** Bottom left of the timeline and its height, as shares of the picture's height. */
  frame: { x: number; y: number; height: number }
}

export const MAX_LIGHTS = 6
/** Where the river begins, in heights of the timeline. */
export const SHORE = 0.25
const RINGS = 4
const PICTURES = ['templeColour', 'templeRelief', 'groveColour', 'groveRelief', 'farColour', 'boatColour', 'boatRelief'] as const

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`

const FRAGMENT = `#version 300 es
precision highp float;
out vec4 result;
uniform vec2 size;
uniform float time, daylight, isMoon, phase, all, clouds, mist, rain, snow, gust, shown;
uniform vec3 top, middle, horizon, light, frame;
uniform vec2 body;
uniform vec3 rings[${RINGS}];
uniform vec2 lights[${MAX_LIGHTS}];
uniform int lightCount;
uniform sampler2D ${PICTURES.join(', ')};
const float WATER = ${SHORE};
const vec3 FLAME = vec3(1., .70, .36);
// up: 1 while the sun or moon stands free in the sky, 0 once it is behind the temple wall, where the two change places.
// strength: of its light on the stone. Both meet in the same value there, so nothing jumps.
float dark, templeX, up, strength;

float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .55 + noise(p * 2.1 + 9.) * .3 + noise(p * 4.3 + 4.) * .15; }

// Long, calm hills
float hill(float x, float k) {
  return .5 + .30 * sin(x * .9 + k * 2.3) + .16 * sin(x * 2.1 + k * 5.1) + .06 * sin(x * 4.7 + k * 1.9);
}

vec3 sky(vec2 p) {
  float y = clamp((p.y - WATER) / (1. - WATER), 0., 1.2);
  vec3 c = mix(horizon, middle, smoothstep(0., .5, y));
  c = mix(c, top, smoothstep(.3, 1.05, y));
  float d = length(p - body);
  if (dark > .01) {
    // Stars
    vec2 g = p * 30.; vec2 id = floor(g); float s = hash(id);
    vec2 o = vec2(hash(id + 3.1), hash(id + 7.7)) * .7 + .15;
    c += vec3(.9, .94, 1.) * step(.84, s) * smoothstep(.10, .0, length(fract(g) - o)) * (.7 + .3 * sin(time * (.6 + s) + s * 60.)) * dark * smoothstep(.2, .7, y) * (.3 + s * .5) * (1. - clouds * .9);
  }
  c = mix(c, light, clamp((exp(-d * 2.6) * .36 + exp(-max(0., d - .06) * 9.) * .36) * mix(1., .62, isMoon) * (1. - clouds * .35) * up, 0., 1.));
  float r = .076, m = d / r, there = smoothstep(.27, .35, body.y);
  if (isMoon > .5) {
    vec2 q = (p - body) / r;
    vec3 n = vec3(q, sqrt(max(0., 1. - dot(q, q))));
    float a = phase * 6.28318;
    float l = smoothstep(-.1, .3, dot(n, vec3(sin(a), .1, -cos(a))));
    c = mix(c, mix(mix(middle, horizon, .4), vec3(.97, .98, 1.) * (.93 + .07 * smoothstep(.4, .6, noise(q * 2.2 + 4.))), l), smoothstep(1.04, .95, m) * (.42 + .58 * l) * there);
  } else c = mix(c, mix(vec3(1., .93, .82), vec3(1., .99, .96), daylight), smoothstep(1.05, .94, m) * there);
  float w = fbm(vec2(p.x * .8 - time * .008, p.y * 3.4 + 3.));
  c = mix(c, mix(horizon, vec3(1.), .25 * daylight), smoothstep(.66 - clouds * .36, 1. - clouds * .25, w) * smoothstep(.02, .4, y) * (.28 + .34 * clouds) * (1. - .88 * up * smoothstep(.19, .07, d)));
  return c;
}

vec4 look(sampler2D picture, vec2 q, vec2 cover) {
  // Wider windows than the picture see it mirrored.
  float x = cover.x - abs(mod(q.x + cover.x, 4. * cover.x) - 2. * cover.x) + cover.x;
  return texture(picture, vec2(x / (2. * cover.x), q.y / cover.y), -.6) * step(q.y, cover.y);
}

// Painted colour under the light of the hour. Lamps and floodlights come on in the dark.
vec3 shine(vec3 paint, vec3 relief, vec2 p, float flood) {
  vec3 n = normalize(vec3(relief.xy * 2. - 1., .7));
  vec3 l = normalize(vec3(clamp(body.x - p.x, -1.3, 1.3) * up, max(.12, body.y - WATER), .62));
  float direct = max(0., dot(n, l)) * strength * (1. - clouds * .55);
  vec3 air = mix(middle, horizon, .55);
  // Less blue than the sky itself, or the stone would look cold at noon
  air = mix(air, vec3(dot(air, vec3(.3, .5, .2))), .5 * daylight);
  vec3 c = paint * (air * mix(.50, .60, daylight) + mix(light, vec3(1., .93, .80), .6 * daylight) * direct * mix(.46, .70, daylight));
  c += paint * FLAME * flood * dark * (.72 * exp(-abs(p.y - WATER) * 4.2) + .10);
  float flicker = .93 + .07 * sin(time * 2.3 + p.x * 40. + p.y * 60.);
  return c + FLAME * relief.b * relief.b * dark * flicker * .95;
}

vec3 world(vec2 p) {
  vec3 c = sky(p);
  vec3 haze = mix(horizon, middle, .4);
  // Two lines of far hills
  for (int i = 0; i < 2; i++) {
    float k = float(i);
    float h = WATER + mix(.20, .11, k) * hill(p.x * mix(.8, 1.3, k) + k * 5., k + 1.) + mix(.05, .02, k);
    vec3 m = mix(haze, mix(top, middle, .5), .22 + .2 * k);
    m = mix(m, haze, smoothstep(h, WATER, p.y) * (.5 + mist * .4));
    c = mix(c, m, smoothstep(h + .004, h - .004, p.y));
  }
  vec2 q = vec2(p.x - templeX, p.y - WATER);
  float low = exp(-q.y * 9.);
  // Real fog drifts in banks and thins out toward the top of the towers
  float fog = max(0., mist - .8) * (.30 + 1.15 * exp(-q.y * 4.) * noise(vec2(p.x * 1.6 - time * .03, p.y * 7.)));
  c = mix(c, haze, clamp(fog * 1.1 * exp(-q.y * 1.5), 0., .8));

  vec4 far = look(farColour, q, vec2(${FAR.half}, ${FAR.tall}));
  if (far.a > .002) {
    vec3 m = far.rgb / far.a * (mix(middle, horizon, .5) * .62 + light * .34 * strength);
    c = mix(c, mix(m, haze, clamp(.52 + mist * .22 + low * .16 + fog, 0., .97)), far.a);
  }
  vec4 temple = look(templeColour, q, vec2(${TEMPLE.half}, ${TEMPLE.tall})) * step(abs(q.x), ${TEMPLE.half});
  vec4 templeR = look(templeRelief, q, vec2(${TEMPLE.half}, ${TEMPLE.tall}));
  if (temple.a > .002) {
    vec3 m = shine(temple.rgb / temple.a, templeR.rgb / max(templeR.a, .01), p, 1.);
    c = mix(c, mix(m, haze, clamp(mist * (.10 + low * .34) + fog, 0., .88)), temple.a);
  }
  // Palms move a little in the wind, more so the higher they stand.
  vec2 sway = q;
  sway.x += (sin(time * .7 + q.x * 2.4) + .5 * sin(time * 1.3 + q.x * 5.)) * (.006 + gust * .03 + rain * .008) * q.y * q.y * 5.;
  vec4 grove = look(groveColour, sway, vec2(${GROVE.half}, ${GROVE.tall}));
  vec4 groveR = look(groveRelief, sway, vec2(${GROVE.half}, ${GROVE.tall}));
  if (grove.a > .002) {
    vec3 m = shine(grove.rgb / grove.a, groveR.rgb / max(groveR.a, .01), p, .25);
    c = mix(c, mix(m, haze, clamp(mist * (.06 + low * .26) + fog * .8, 0., .8)), grove.a);
  }
  // Its glow spills over whatever stands in front.
  float d = length(p - body);
  return mix(c, light, exp(-d * 13.) * mix(.62, .34, isMoon) * (1. - clouds * .5) * up);
}

// Egrets on their way along the river
float birds(vec2 p) {
  float window = size.x / size.y / frame.z, wide = window + 1.6;
  // The corners belong to the greeting and the clock.
  float free = smoothstep(1., 1.3, p.x) * smoothstep(window - 1.1, window - 1.4, p.x);
  if (free <= 0.) return 0.;
  vec2 lead = vec2(mod(time * .045 + 1.1, wide) - .8, .80 + .05 * sin(time * .13));
  if (abs(p.x - lead.x) > .34 || abs(p.y - lead.y) > .16) return 0.;
  float seen = 0.;
  for (int i = 0; i < 7; i++) {
    float k = float(i), side = mod(k, 2.) * 2. - 1.;
    vec2 at = lead + vec2(-.032 * ceil(k / 2.) - .008 * hash(vec2(k, 2.)), side * .017 * ceil(k / 2.) + .006 * sin(time * .9 + k));
    vec2 q = (p - at) / .0125;
    float beat = sin(time * (4.2 + hash(vec2(k, 5.))) + k * 1.7);
    float wing = abs(q.x) * (.25 + .55 * beat) - q.x * q.x * .35 * beat;
    seen = max(seen, smoothstep(1.05, .8, abs(q.x)) * smoothstep(.34, .1, abs(q.y - wing) / (1.15 - .6 * abs(q.x))));
  }
  return seen * free;
}

void main() {
  // Heights of the timeline, from its bottom left
  vec2 p = (gl_FragCoord.xy / size.y - frame.xy) / frame.z;
  dark = 1. - smoothstep(.08, .5, daylight);
  up = smoothstep(.36, .62, body.y);
  strength = mix(.62, mix(1., .34, isMoon), up);
  templeX = (size.x / size.y * .5 - frame.x) / frame.z;
  vec3 c;
  float depth = WATER - p.y;
  // The river is deeper and quieter the closer it comes, so the glass above it stays readable
  vec3 deep = mix(top, middle, .18) * mix(.62, .74, daylight);
  if (depth <= 0.) {
    c = world(p);
    c = mix(c, mix(vec3(1.), light, .4), birds(p) * .8 * (1. - dark) * (1. - rain));
  } else {
    float persp = 1. / (depth + .12);
    float n = noise(vec2(p.x * 2.2 * sqrt(persp), persp * 3. + time * .16)) - .5;
    float n2 = noise(vec2(p.x * 5. * sqrt(persp) + 7., persp * 7. - time * .12)) - .5;
    float ripple = 0.;
    for (int i = 0; i < ${RINGS}; i++) {
      float age = time - rings[i].z; if (age > 4.) continue;
      vec2 r = (p - rings[i].xy) * vec2(1., 2.6); float d = length(r);
      ripple += sin((d - age * .17) * 80.) * exp(-abs(d - age * .17) * 22.) * exp(-age * 1.1);
    }
    float cover = smoothstep(-.12, .72, depth);
    c = deep;
    // Far down, under the cards, nothing is left to mirror.
    if (cover < .995) {
      // The current draws the picture out in long, slow lines
      float n3 = noise(vec2(p.x * 7. + time * .25, depth * 95. * sqrt(persp) * .4 - time * .5)) - .5;
      vec2 q = vec2(p.x + (n + n2 * .5) * .07 * depth + n3 * (.004 + .035 * depth), WATER + depth * .92 + (n + n2 * .5) * .09 * min(.5, depth) + ripple * .02);
      q.y = max(WATER, q.y);
      c = mix(world(q) * mix(.80, .76, daylight), deep, cover);
    }
    c += (light * .5 + .3) * ((n + .5 * n2) * .035 * exp(-depth) + ripple * .13);
    // Path of light under the sun or moon
    float path = exp(-pow(abs(p.x - body.x) / (.05 + depth * .16), 1.6)) * smoothstep(.1, .34, n + n2 * .5 + .2) * exp(-depth * 1.4);
    c = mix(c, light, path * .42 * (1. - clouds * .7) * up);
    float fine = noise(vec2(p.x * 9. * sqrt(persp), persp * 16. + time * .3));
    c = mix(c, mix(light, FLAME, dark * .7), all * smoothstep(.62, .95, fine) * smoothstep(-.1, .4, n) * exp(-depth * 2.2) * .5);
    // A thin bright line where the water meets the steps
    c = mix(c, mix(horizon, middle, .3), smoothstep(.022, 0., depth) * .35);
  }
  // Finished habits are oil lamps on the river: a clay bowl, a flame, and its light on the water
  for (int i = 0; i < lightCount; i++) {
    float lit = lights[i].y; if (lit < .004) continue;
    float k = float(i);
    vec2 q = p - vec2(lights[i].x + sin(time * .31 + k * 1.9) * .004, WATER - .045 + sin(time * .7 + k * 2.1) * .003);
    if (abs(q.x) > .3 || q.y > .3) continue;
    float flicker = 1. + .08 * sin(time * 9. + k * 4.) * sin(time * 5.3 + k);
    float d = length((q - vec2(0., .012)) * vec2(1., .9));
    c = mix(c, mix(FLAME, vec3(1.), .25), clamp(exp(-d * 17.) * .62 * lit * flicker, 0., 1.));
    if (q.y < -.008) c = mix(c, mix(FLAME, vec3(1.), .2), exp(-abs(q.x) * (75. - min(45., -q.y * 110.))) * exp(q.y * 9.) * .5 * lit * (.7 + .5 * (noise(vec2(p.x * 9., q.y * 52. + time)) - .2)));
    // Bowl
    float bowl = smoothstep(.0245, .0215, length(q * vec2(1., 1.9) - vec2(0., .004))) * smoothstep(.0045, .0025, q.y);
    c = mix(c, mix(vec3(.50, .24, .15), vec3(1., .62, .34), smoothstep(-.012, .003, q.y)) * mix(.7, 1., daylight), bowl * lit);
    // Flame
    vec2 f = (q - vec2(sin(time * 3.1 + k) * .0012 * (q.y * 60.), .004)) / vec2(.0074, .031 * flicker);
    float body2 = step(0., f.y) * smoothstep(1., .55, abs(f.x) / max(.02, sqrt(max(0., f.y)) * (1. - f.y) * 2.4)) * step(f.y, 1.);
    c = mix(c, mix(vec3(1., .97, .82), vec3(1., .74, .34), smoothstep(.25, 1., f.y)), body2 * lit);
  }
  // A boat takes a few minutes from one bank to the other
  float wide = size.x / size.y / frame.z + .5;
  vec2 b = p - vec2(mod(time * .012 + wide * .30, wide) - .25, .118 + .0025 * sin(time * .8));
  b = mat2(1., .02 * sin(time * .55), -.02 * sin(time * .55), 1.) * b;
  if (abs(b.x) < ${BOAT.half} && abs(b.y) < ${BOAT.tall}) {
    float under = step(b.y, 0.);
    vec2 q = vec2(b.x + under * (noise(vec2(p.x * 12., p.y * 90. + time)) - .5) * .02, abs(b.y));
    vec4 boat = look(boatColour, q, vec2(${BOAT.half}, ${BOAT.tall}));
    vec4 boatR = look(boatRelief, q, vec2(${BOAT.half}, ${BOAT.tall}));
    if (boat.a > .002) c = mix(c, mix(shine(boat.rgb / boat.a, boatR.rgb / max(boatR.a, .01), p, .5), deep, under * .45), boat.a * mix(1., .55, under));
  }
  float lantern = length(b - vec2(.107, .06));
  c = mix(c, FLAME, exp(-lantern * 24.) * .5 * dark);
  float grey = dot(c, vec3(.3, .55, .15));
  c = mix(c, vec3(grey) * vec3(.93, .99, 1.09), clouds * .42);
  // A soft shade in both upper corners keeps the greeting and the clock readable over bright clouds.
  float right = size.x / size.y / frame.z;
  float corner = smoothstep(.36, .78, p.y) * max(smoothstep(1.5, .35, p.x), smoothstep(right - 1.6, right - .5, p.x));
  float glare = smoothstep(.10, .42, dot(c, vec3(.25, .6, .15)));
  c *= 1. - corner * glare * vec3(.44, .37, .25);
  if (rain > .01) for (int i = 0; i < 2; i++) {
    float k = float(i) + 1.; vec2 g = vec2(p.x * 20. * k + p.y * (1.5 + gust * 6.) * k, p.y * 2.4 * k + time * (3.4 + k));
    float s = hash(floor(g) + k * 31.);
    c += vec3(.8, .88, 1.) * step(1. - rain * .4, s) * smoothstep(.05, .0, abs(fract(g.x) - .5)) * smoothstep(.0, .6, fract(g.y)) * smoothstep(1., .8, fract(g.y)) * .13 / k;
  }
  if (snow > .01) for (int i = 0; i < 3; i++) {
    float k = float(i) + 1.; vec2 g = p * (4. + k * 3.5); g.y += time * (.24 + .07 * k); g.x += sin(time * .35 + k * 2. + floor(g.y) * 1.7) * .3 - gust * k;
    vec2 id = floor(g); float s = hash(id + k * 13.);
    c = mix(c, vec3(1.), step(1. - snow * .5, s) * smoothstep(.075, .02, length(fract(g) - .5 - (vec2(hash(id), hash(id + 5.)) - .5) * .6)) * .5 / k);
  }
  c += (hash(gl_FragCoord.xy + fract(time) * 91.) - .5) / 200.;
  result = vec4(mix(vec3(.04, .065, .17), c, shown), 1.);
}`

/** Draws the sky, the temple and the river with WebGL. Null where WebGL 2 is missing; the timeline works without the picture. */
export class Valley {
  private gl!: WebGL2RenderingContext
  private at: Record<string, WebGLUniformLocation | null> = {}
  private readonly rings = new Float32Array(RINGS * 3).fill(-100)
  private nextRing = 0
  private lost = false

  static create(canvas: HTMLCanvasElement, restored: () => void): Valley | null {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' })
    if (!gl) return null
    const valley = new Valley()
    valley.gl = gl
    valley.build()
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      valley.lost = true
    })
    canvas.addEventListener('webglcontextrestored', () => {
      valley.build()
      valley.lost = false
      restored()
    })
    return valley
  }

  private build(): void {
    const { gl } = this
    const program = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'The sky shader did not compile')
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const p = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(p)
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
    this.hang(program)
    this.at = {}
    for (const name of ['size', 'time', 'daylight', 'isMoon', 'phase', 'all', 'clouds', 'mist', 'rain', 'snow', 'gust', 'shown', 'top', 'middle', 'horizon', 'light', 'body', 'frame', 'lights', 'rings', 'lightCount'])
      this.at[name] = gl.getUniformLocation(program, name)
  }

  /** Paints the temple and keeps it as textures; the shader only has to light it. */
  private hang(program: WebGLProgram): void {
    const { gl } = this
    const { temple, grove, far, boat } = paintTemple()
    const canvases = { templeColour: temple.colour, templeRelief: temple.relief, groveColour: grove.colour, groveRelief: grove.relief, farColour: far.colour, boatColour: boat.colour, boatRelief: boat.relief }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    PICTURES.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvases[name])
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.uniform1i(gl.getUniformLocation(program, name), unit)
    })
  }

  resize(width: number, height: number): void {
    const { canvas } = this.gl
    if (canvas.width === width && canvas.height === height) return
    canvas.width = width
    canvas.height = height
    this.gl.viewport(0, 0, width, height)
  }

  /** A stone in the river. */
  ring(x: number, y: number, time: number): void {
    this.rings.set([x, y, time], this.nextRing * 3)
    this.nextRing = (this.nextRing + 1) % RINGS
  }

  draw(time: number, s: ValleyState): void {
    if (this.lost) return
    const { gl, at } = this
    const { width, height } = gl.canvas
    const one = (name: string, value: number) => gl.uniform1f(at[name], value)
    gl.uniform2f(at.size, width, height)
    one('time', time)
    one('daylight', s.air.daylight)
    one('isMoon', s.body.moon ? 1 : 0)
    one('phase', s.body.phase)
    for (const name of ['all', 'clouds', 'mist', 'rain', 'snow', 'gust', 'shown'] as const) one(name, s[name])
    for (const name of ['top', 'middle', 'horizon', 'light'] as const) gl.uniform3fv(at[name], s.air[name])
    gl.uniform2f(at.body, s.body.x, s.body.y)
    gl.uniform3f(at.frame, s.frame.x, s.frame.y, s.frame.height)
    const lights = s.lights.slice(0, MAX_LIGHTS)
    gl.uniform1i(at.lightCount, lights.length)
    if (lights.length) gl.uniform2fv(at.lights, lights.flatMap((l) => [l.x, l.lit]))
    gl.uniform3fv(at.rings, this.rings)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
