/*
 * Paints a South Indian temple on a river bank, once, into pictures that the sky shader lights
 * afterwards. Lengths are in heights of the timeline, x from the middle of the great gopuram,
 * y up from the water. Every brush stroke goes onto two canvases: its colour, and its relief
 * (red: facing left or right, green: facing up, blue: lamp light after dark).
 */

/** What one picture covers: `half` to either side, and `tall` up from the water. */
export const TEMPLE = { half: 1.5, tall: 0.8, scale: 760 }
export const GROVE = { half: 2.9, tall: 0.64, scale: 400 }
export const BOAT = { half: 0.13, tall: 0.15, scale: 900 }
export const FAR = { half: 2.9, tall: 0.42, scale: 400 }

type Random = () => number
/** Always the same temple. */
const seeded = (seed: number): Random => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}

interface Relief {
  /** How round it is from left to right: -1..1 across the middle x and width. */
  round?: [x: number, width: number, bulge: number]
  up?: number
  glow?: number
}

const STONE = ['#b79f82', '#a98f73', '#c4ad8f']
/** The paint of the towers, a little faded by the sun. */
const PAINT = ['#ead9b5', '#e2c48c', '#d98f6d', '#7fb3a6', '#8fb6cf', '#dd9c9c', '#efe3c8', '#d9ac62']
const CREAM = '#f1e4c6'
const SHADE = '#6d4a3c'
const DARK = '#2c1c1a'
const GOLD = '#f0bf55'

class Painter {
  readonly colour: HTMLCanvasElement
  readonly relief: HTMLCanvasElement
  private readonly a: CanvasRenderingContext2D
  private readonly b: CanvasRenderingContext2D

  constructor({ half, tall, scale }: { half: number; tall: number; scale: number }) {
    const make = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(half * 2 * scale)
      canvas.height = Math.round(tall * scale)
      const ctx = canvas.getContext('2d')!
      ctx.setTransform(scale, 0, 0, -scale, half * scale, canvas.height)
      ctx.lineCap = 'round'
      return ctx
    }
    this.a = make()
    this.b = make()
    this.colour = this.a.canvas
    this.relief = this.b.canvas
  }

  private side(nx: number, { up = 0, glow = 0 }: Relief): string {
    const byte = (v: number) => Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, v)))
    return `rgb(${byte(nx)} ${byte(up)} ${Math.round(glow * 255)})`
  }

  private set(colour: string, relief: Relief): void {
    this.a.fillStyle = this.a.strokeStyle = colour
    let style: string | CanvasGradient = this.side(0, relief)
    if (relief.round) {
      const [x, width, bulge] = relief.round
      style = this.b.createLinearGradient(x - width / 2, 0, x + width / 2, 0)
      style.addColorStop(0, this.side(-bulge, relief))
      style.addColorStop(0.5, this.side(0, relief))
      style.addColorStop(1, this.side(bulge, relief))
    }
    this.b.fillStyle = this.b.strokeStyle = style
  }

  fill(path: Path2D, colour: string, relief: Relief = {}): void {
    this.set(colour, relief)
    this.a.fill(path)
    this.b.fill(path)
  }

  line(path: Path2D, width: number, colour: string, relief: Relief = {}): void {
    this.set(colour, relief)
    this.a.lineWidth = this.b.lineWidth = width
    this.a.stroke(path)
    this.b.stroke(path)
  }

  /** Middle x, foot y. */
  block(x: number, y: number, w: number, h: number, colour: string, relief: Relief = {}): void {
    const path = new Path2D()
    path.rect(x - w / 2, y, w, h)
    this.fill(path, colour, relief)
  }

  dot(x: number, y: number, rx: number, colour: string, relief: Relief = {}, ry = rx): void {
    const path = new Path2D()
    path.ellipse(x, y, rx, ry, 0, 0, 7)
    this.fill(path, colour, relief)
  }

  /** An opening with a round head. */
  arch(x: number, y: number, w: number, h: number, colour: string, relief: Relief = {}): void {
    const path = new Path2D()
    path.moveTo(x - w / 2, y)
    path.lineTo(x - w / 2, y + h - w / 2)
    path.arc(x, y + h - w / 2, w / 2, Math.PI, 0, true)
    path.lineTo(x + w / 2, y)
    this.fill(path, colour, relief)
  }

  /** A cornice: bends outward and down like a wet leaf, bright on top and dark below. */
  eave(x: number, y: number, w: number, h: number, colour: string): void {
    const out = h * 0.8
    const path = new Path2D()
    path.moveTo(x - w / 2, y + h)
    path.quadraticCurveTo(x - w / 2 - out, y + h * 0.7, x - w / 2 - out, y)
    path.lineTo(x + w / 2 + out, y)
    path.quadraticCurveTo(x + w / 2 + out, y + h * 0.7, x + w / 2, y + h)
    this.block(x, y - h * 0.38, w, h * 0.42, SHADE)
    this.fill(path, colour, { round: [x, w + 2 * out, 0.35], up: 0.6 })
  }

  finial(x: number, y: number, size: number): void {
    const relief: Relief = { round: [x, size * 0.5, 0.9], up: 0.2, glow: 0.1 }
    this.block(x, y, size * 0.16, size * 0.25, GOLD, relief)
    this.dot(x, y + size * 0.36, size * 0.2, GOLD, relief, size * 0.17)
    this.dot(x, y + size * 0.58, size * 0.11, GOLD, relief, size * 0.09)
    const path = new Path2D()
    path.moveTo(x - size * 0.06, y + size * 0.6)
    path.lineTo(x, y + size)
    path.lineTo(x + size * 0.06, y + size * 0.6)
    this.fill(path, GOLD, relief)
  }

  /** One of the hundreds of stucco figures: crown, arms, a long skirt. */
  figure(x: number, y: number, size: number, skin: string, cloth: string, pose: number): void {
    const relief: Relief = { round: [x, size * 0.4, 0.8], up: 0.1 }
    const skirt = new Path2D()
    skirt.moveTo(x - size * 0.15, y)
    skirt.lineTo(x - size * 0.09, y + size * 0.46)
    skirt.lineTo(x + size * 0.09, y + size * 0.46)
    skirt.lineTo(x + size * 0.15, y)
    this.fill(skirt, cloth, relief)
    const arms = new Path2D()
    arms.moveTo(x - size * 0.27, y + size * (0.42 + 0.3 * pose))
    arms.quadraticCurveTo(x - size * 0.2, y + size * 0.52, x, y + size * 0.63)
    arms.quadraticCurveTo(x + size * 0.2, y + size * 0.52, x + size * 0.27, y + size * (0.74 - 0.3 * pose))
    this.line(arms, size * 0.075, skin, relief)
    this.dot(x, y + size * 0.55, size * 0.105, skin, relief, size * 0.14)
    this.dot(x, y + size * 0.77, size * 0.08, skin, relief, size * 0.085)
    const crown = new Path2D()
    crown.moveTo(x - size * 0.08, y + size * 0.81)
    crown.lineTo(x, y + size * 1.04)
    crown.lineTo(x + size * 0.08, y + size * 0.81)
    this.fill(crown, GOLD, relief)
  }
}

type Kind = 'dome' | 'barrel' | 'horseshoe'

/** A miniature shrine: the building block of every storey. */
function shrine(p: Painter, x: number, y: number, w: number, h: number, kind: Kind, random: Random, open: boolean): void {
  const pick = () => PAINT[Math.floor(random() * PAINT.length)]
  const wall = h * 0.47
  const body = pick()
  p.block(x, y, w, wall, body, { round: [x, w, 0.55] })
  const niche = w * (open ? 0.5 : 0.56)
  p.arch(x, y, niche, wall * (open ? 0.94 : 0.9), open ? DARK : SHADE, { glow: open ? 0.95 : 0 })
  if (!open) p.figure(x, y + wall * 0.04, wall * 0.84, pick(), pick(), random())
  for (const side of [-1, 1]) {
    const at = x + side * w * 0.41
    p.block(at, y, w * 0.11, wall, CREAM, { round: [at, w * 0.11, 0.8] })
    p.block(at, y + wall * 0.86, w * 0.18, wall * 0.1, GOLD, { up: 0.3 })
  }
  p.eave(x, y + wall, w * 1.02, h * 0.13, random() < 0.6 ? CREAM : pick())
  p.dot(x, y + wall + h * 0.05, h * 0.042, SHADE, { up: 0.2 })
  const foot = y + h * 0.6
  const roof = pick()
  const tall = h * 0.36
  if (kind === 'horseshoe') {
    p.dot(x, foot + tall * 0.42, w * 0.44, roof, { round: [x, w, 0.7], up: 0.35 }, tall * 0.52)
    p.dot(x, foot + tall * 0.36, w * 0.25, SHADE, {}, tall * 0.33)
    p.dot(x, foot + tall * 0.34, w * 0.12, CREAM, {}, tall * 0.2)
    p.finial(x, foot + tall * 0.86, h * 0.24)
    return
  }
  const wide = kind === 'barrel' ? w * 1.04 : w * 0.96
  const path = new Path2D()
  path.moveTo(x - wide / 2, foot)
  path.bezierCurveTo(x - wide * 0.6, foot + tall * 0.6, x - wide * (kind === 'barrel' ? 0.44 : 0.3), foot + tall * 0.96, x - wide * (kind === 'barrel' ? 0.36 : 0.05), foot + tall)
  path.lineTo(x + wide * (kind === 'barrel' ? 0.36 : 0.05), foot + tall)
  path.bezierCurveTo(x + wide * (kind === 'barrel' ? 0.44 : 0.3), foot + tall * 0.96, x + wide * 0.6, foot + tall * 0.6, x + wide / 2, foot)
  p.fill(path, roof, { round: [x, wide, kind === 'barrel' ? 0.5 : 0.95], up: 0.45 })
  p.block(x, foot + tall * 0.1, wide * 0.96, tall * 0.1, CREAM, { up: 0.3 })
  p.dot(x, foot + tall * 0.42, tall * 0.3, CREAM, { up: 0.1 })
  p.dot(x, foot + tall * 0.4, tall * 0.18, SHADE)
  for (const k of kind === 'barrel' ? [-0.28, 0, 0.28] : [0]) p.finial(x + k * w, foot + tall * 0.94, h * 0.2)
}

/** The granite storeys at the foot, with the way in. */
function gateway(p: Painter, x: number, y: number, w: number, h: number): void {
  p.block(x, y, w * 1.05, h * 0.07, STONE[2], { up: 0.4 })
  p.block(x, y + h * 0.07, w * 1.02, h * 0.05, STONE[1])
  p.block(x, y + h * 0.12, w * 1.035, h * 0.04, STONE[2], { up: 0.5 })
  p.block(x, y + h * 0.16, w, h * 0.84, STONE[0])
  for (const [foot, tall] of [[0.16, 0.34], [0.6, 0.29]] as const) {
    const bays = 10
    for (let i = 0; i <= bays; i++) {
      const at = x + (i / bays - 0.5) * w * 0.95
      if (i < bays) {
        const middle = at + (w * 0.95) / bays / 2
        p.block(middle, y + h * foot, w * 0.055, h * tall, STONE[1])
        if (i % 2) p.arch(middle, y + h * (foot + 0.03), w * 0.032, h * tall * 0.7, SHADE)
      }
      p.block(at, y + h * foot, w * 0.022, h * tall, STONE[2], { round: [at, w * 0.022, 0.85] })
      p.block(at, y + h * (foot + tall - 0.035), w * 0.038, h * 0.035, STONE[2], { up: 0.3 })
    }
    p.eave(x, y + h * (foot + tall), w, h * 0.09, STONE[2])
  }
  // Frames inside frames, then the dark of the passage with lamps at its far end.
  for (const [k, colour] of [[0.25, STONE[2]], [0.215, STONE[1]], [0.18, STONE[2]]] as const) p.block(x, y, w * k, h * (0.66 + k * 0.6), colour, { round: [x, w * k, 0.3] })
  p.block(x, y, w * 0.145, h * 0.72, DARK, { glow: 0.55 })
  p.block(x, y, w * 0.08, h * 0.5, DARK, { glow: 1 })
}

interface Tower {
  x: number
  y: number
  width: number
  height: number
  tiers: number
  /** A long roof with a row of finials, or a golden dome over the inner shrine. */
  crown: 'roof' | 'dome'
  seed: number
}

function tower(p: Painter, { x, y, width, height, tiers, crown, seed }: Tower): void {
  const random = seeded(seed)
  const gate = height * (crown === 'roof' ? 0.235 : 0.2)
  gateway(p, x, y, width, gate)

  const top = height * (crown === 'roof' ? 0.845 : 0.7)
  const ratio = 0.94
  const first = ((top - gate) * (1 - ratio)) / (1 - ratio ** tiers)
  // The sides lean in with a slight hollow curve.
  const widthAt = (at: number) => width * (0.53 + 0.43 * (1 - (at - gate) / (top - gate)) ** 1.18)
  let foot = gate
  for (let i = 0; i < tiers; i++) {
    const h = first * ratio ** i
    const w = widthAt(foot)
    const base = y + foot
    p.block(x, base, w * 0.96, h * 1.1, SHADE)
    p.block(x, base + h * 0.02, w * 0.985, h * 0.06, CREAM, { up: 0.5 })
    p.eave(x, base + h * 0.48, w * 0.95, h * 0.11, PAINT[(i * 3) % PAINT.length])
    // From the corners inward; the middle one is open and comes last, in front.
    const plan: [number, number, Kind][] = [[0.355, 0.085, 'horseshoe'], [0.245, 0.12, 'barrel'], [0.14, 0.08, 'horseshoe'], [0.445, 0.11, 'dome']]
    for (const [at, , ] of plan) for (const side of [-1, 1]) {
      const between = x + side * (at - 0.055) * w
      p.figure(between, base + h * 0.6, h * 0.36, PAINT[Math.floor(random() * 8)], PAINT[Math.floor(random() * 8)], random())
    }
    for (const [at, wide, kind] of plan) for (const side of [-1, 1]) shrine(p, x + side * at * w, base + h * 0.05, wide * w, h * (kind === 'dome' ? 1.1 : 1), kind, random, false)
    shrine(p, x, base + h * 0.05, w * 0.17, h * 1.14, 'barrel', random, true)
    foot += h
  }

  const base = y + top
  const w = widthAt(top)
  if (crown === 'dome') {
    const h = height * 0.21
    p.block(x, base, w * 0.72, h * 0.3, CREAM, { round: [x, w * 0.72, 0.8] })
    for (const k of [-0.2, 0, 0.2]) p.arch(x + k * w, base + h * 0.03, w * 0.1, h * 0.24, DARK, { glow: 0.9 })
    p.eave(x, base + h * 0.28, w * 0.74, h * 0.1, GOLD)
    const path = new Path2D()
    path.moveTo(x - w * 0.42, base + h * 0.38)
    path.bezierCurveTo(x - w * 0.56, base + h * 0.78, x - w * 0.2, base + h * 0.98, x, base + h * 1.04)
    path.bezierCurveTo(x + w * 0.2, base + h * 0.98, x + w * 0.56, base + h * 0.78, x + w * 0.42, base + h * 0.38)
    p.fill(path, GOLD, { round: [x, w * 0.9, 1], up: 0.35, glow: 0.12 })
    for (const k of [-0.27, -0.14, 0, 0.14, 0.27]) {
      const rib = new Path2D()
      rib.moveTo(x + k * w * 1.4, base + h * 0.4)
      rib.quadraticCurveTo(x + k * w * 1.75, base + h * 0.75, x + k * w * 0.35, base + h * 1.01)
      p.line(rib, h * 0.016, '#b98431', { round: [x, w * 0.9, 1] })
    }
    p.dot(x, base + h * 0.6, h * 0.16, CREAM, { up: 0.2 }, h * 0.18)
    p.dot(x, base + h * 0.58, h * 0.09, SHADE, { glow: 0.4 }, h * 0.11)
    p.finial(x, base + h * 1.0, height * 0.1)
    return
  }

  const h = height * 0.1
  p.block(x, base, w * 0.9, h * 0.34, PAINT[6], { round: [x, w, 0.2] })
  for (let i = 0; i < 9; i++) if (i !== 4) p.figure(x + ((i - 4) / 9) * w * 0.92, base + h * 0.02, h * 0.36, PAINT[i % 8], PAINT[(i * 5 + 2) % 8], random())
  p.eave(x, base + h * 0.3, w * 0.94, h * 0.13, CREAM)
  const foot2 = base + h * 0.42
  const high = h * 0.62
  const roof = new Path2D()
  roof.moveTo(x - w * 0.49, foot2)
  roof.bezierCurveTo(x - w * 0.55, foot2 + high * 0.5, x - w * 0.52, foot2 + high * 0.9, x - w * 0.47, foot2 + high)
  roof.quadraticCurveTo(x, foot2 + high * 0.9, x + w * 0.47, foot2 + high)
  roof.bezierCurveTo(x + w * 0.52, foot2 + high * 0.9, x + w * 0.55, foot2 + high * 0.5, x + w * 0.49, foot2)
  p.fill(roof, '#d98f6d', { round: [x, w, 0.3], up: 0.4 })
  for (let i = -11; i <= 11; i++) {
    const rib = new Path2D()
    rib.moveTo(x + (i / 11) * w * 0.46, foot2 + high * 0.12)
    rib.lineTo(x + (i / 11) * w * 0.445, foot2 + high * 0.86)
    p.line(rib, w * 0.008, i % 2 ? CREAM : '#b96f52', { up: 0.4 })
  }
  p.block(x, foot2, w * 0.97, high * 0.13, GOLD, { up: 0.3 })
  p.block(x, foot2 + high * 0.8, w * 0.95, high * 0.1, CREAM, { up: 0.6 })
  // Horseshoe faces: a large one in the middle, one between, and the horns at both ends.
  for (const [k, size] of [[-0.25, 0.3], [0.25, 0.3], [0, 0.44]] as const) {
    p.dot(x + k * w, foot2 + high * 0.42, high * size * 1.08, '#7fb3a6', { round: [x + k * w, high * size * 2, 0.6], up: 0.3 }, high * size * 1.2)
    p.dot(x + k * w, foot2 + high * 0.4, high * size * 0.78, CREAM, { up: 0.1 }, high * size * 0.88)
    p.dot(x + k * w, foot2 + high * 0.36, high * size * 0.5, DARK, { glow: 0.8 }, high * size * 0.6)
  }
  for (const side of [-1, 1]) {
    const horn = new Path2D()
    horn.moveTo(x + side * w * 0.44, foot2)
    horn.quadraticCurveTo(x + side * w * 0.64, foot2 + high * 0.55, x + side * w * 0.5, foot2 + high * 1.5)
    horn.quadraticCurveTo(x + side * w * 0.47, foot2 + high * 0.95, x + side * w * 0.41, foot2 + high * 0.85)
    p.fill(horn, '#7fb3a6', { round: [x + side * w * 0.5, w * 0.16, 0.8], up: 0.2 })
    p.dot(x + side * w * 0.505, foot2 + high * 0.55, high * 0.11, GOLD, { up: 0.2, glow: 0.1 })
  }
  for (let i = -3; i <= 3; i++) p.finial(x + (i / 3) * w * 0.38, foot2 + high * 0.9, height * 0.062)
}

/** A hall of stone pillars, open to the river. */
function hall(p: Painter, x: number, y: number, w: number, h: number, pillars: number): void {
  p.block(x, y, w * 1.05, h * 0.13, STONE[2], { up: 0.4 })
  p.block(x, y + h * 0.13, w * 0.98, h * 0.6, DARK, { glow: 0.42 })
  for (let i = 0; i < pillars; i++) {
    const at = x + (i / (pillars - 1) - 0.5) * w * 0.94
    const wide = h * 0.1
    p.block(at, y + h * 0.13, wide * 1.5, h * 0.07, STONE[2], { up: 0.2 })
    p.block(at, y + h * 0.2, wide, h * 0.42, STONE[0], { round: [at, wide, 0.9] })
    p.block(at, y + h * 0.36, wide * 1.35, h * 0.07, STONE[2], { round: [at, wide, 0.6] })
    p.block(at, y + h * 0.62, wide * 2.3, h * 0.07, STONE[2], { up: 0.2 })
    p.block(at, y + h * 0.69, wide * 3, h * 0.05, STONE[1])
    if (i < pillars - 1) p.dot(at + (w * 0.47) / (pillars - 1), y + h * 0.53, h * 0.03, GOLD, { glow: 1 })
  }
  p.block(x, y + h * 0.72, w * 1.02, h * 0.07, STONE[0])
  p.eave(x, y + h * 0.78, w * 1.04, h * 0.1, STONE[2])
  for (let i = 0; i <= pillars; i++) p.dot(x + (i / pillars - 0.5) * w * 0.98, y + h * 0.92, h * 0.05, CREAM, { up: 0.4 }, h * 0.07)
}

/** The outer wall, striped red and white as on every temple in Tamil Nadu. */
function wall(p: Painter, from: number, to: number, y: number, h: number): void {
  const stripe = 0.0135
  const count = Math.round((to - from) / stripe)
  for (let i = 0; i < count; i++) p.block(from + (i + 0.5) * stripe, y, stripe * 1.04, h, i % 2 ? '#c4674f' : '#f0e6d4')
  p.block((from + to) / 2, y + h, to - from, h * 0.12, CREAM, { up: 0.7 })
  p.block((from + to) / 2, y + h * 0.94, to - from, h * 0.07, SHADE)
  // Bulls resting on the wall
  for (let x = from + 0.07; x < to - 0.04; x += 0.19) {
    const s = h * 0.3
    const face = x < 0 ? 1 : -1
    p.dot(x, y + h * 1.12 + s * 0.42, s * 0.75, CREAM, { round: [x, s * 1.5, 0.7], up: 0.4 }, s * 0.42)
    p.dot(x + face * s * 0.25, y + h * 1.12 + s * 0.85, s * 0.25, CREAM, { up: 0.6 })
    p.dot(x + face * s * 0.78, y + h * 1.12 + s * 0.95, s * 0.27, CREAM, { up: 0.4 }, s * 0.3)
  }
}

/** Broad steps down into the river. */
function steps(p: Painter, from: number, to: number, top: number): void {
  const count = 7
  for (let i = count - 1; i >= 0; i--) {
    const y = (top * i) / count
    const h = top / count
    const out = (count - 1 - i) * 0.011
    const x = (from + to) / 2
    const w = to - from + 2 * out
    p.block(x, y, w, h * 1.02, i % 2 ? '#8f7a66' : '#97816b')
    p.block(x, y + h * 0.58, w, h * 0.42, '#d5c0a2', { up: 0.9 })
  }
}

function person(p: Painter, x: number, y: number, cloth: string, top: string, lamp: boolean): void {
  const s = 0.0235
  const relief: Relief = { round: [x, s * 0.4, 0.7] }
  const robe = new Path2D()
  robe.moveTo(x - s * 0.17, y)
  robe.lineTo(x - s * 0.12, y + s * 0.55)
  robe.lineTo(x + s * 0.12, y + s * 0.55)
  robe.lineTo(x + s * 0.17, y)
  p.fill(robe, cloth, relief)
  p.dot(x, y + s * 0.62, s * 0.13, top, relief, s * 0.17)
  p.dot(x, y + s * 0.88, s * 0.095, '#4a2f25', relief, s * 0.11)
  if (lamp) p.dot(x + s * 0.24, y + s * 0.58, s * 0.09, GOLD, { glow: 1 })
}

const LEAVES = ['#567a45', '#6b8f4c', '#49693f', '#7d9d56']

/** A coconut palm: leaning trunk, hanging fronds. */
function palm(p: Painter, x: number, y: number, h: number, lean: number, seed: number): void {
  const random = seeded(seed)
  const topX = x + lean
  const topY = y + h
  for (let i = 0; i < 24; i++) {
    const t = i / 24
    const at = x + lean * t ** 1.8
    p.block(at, y + h * t, h * (0.034 - 0.014 * t), h / 23, i % 2 ? '#8d7760' : '#7b6652', { round: [at, h * 0.034, 0.8] })
  }
  const fronds = 15
  for (let i = 0; i < fronds; i++) {
    // From behind the crown to the front, spread like a fountain.
    const angle = Math.PI * (-0.12 + 1.24 * (((i * 7) % fronds) / (fronds - 1))) + (random() - 0.5) * 0.16
    const length = h * (0.36 + random() * 0.1)
    const droop = length * (0.42 + 0.3 * random())
    const endX = Math.cos(angle) * length
    const endY = Math.sin(angle) * length * 0.8 - droop
    const midX = Math.cos(angle) * length * 0.6
    const midY = Math.sin(angle) * length * 0.75 + length * 0.1
    const colour = LEAVES[Math.floor(random() * LEAVES.length)]
    const at = (t: number): [number, number] => [topX + 2 * (1 - t) * t * midX + t * t * endX, topY + 2 * (1 - t) * t * midY + t * t * endY]
    const leaflets = new Path2D()
    const spine = new Path2D()
    spine.moveTo(topX, topY)
    for (let k = 1; k <= 22; k++) {
      const [px, py] = at(k / 22)
      spine.lineTo(px, py)
      const long = length * 0.2 * Math.sin(Math.PI * (0.12 + 0.8 * (k / 22)))
      const [qx, qy] = at(Math.min(1, k / 22 + 0.04))
      for (const side of [-1, 1]) {
        leaflets.moveTo(px, py)
        leaflets.lineTo(qx + side * long * 0.35 * Math.abs(Math.sin(angle)) + (qx - px) * 1.2, qy - long * (side > 0 ? 0.95 : 0.35))
      }
    }
    const relief: Relief = { round: [topX, length * 2, 0.7], up: Math.sin(angle) * 0.6 }
    p.line(leaflets, h * 0.0085, colour, relief)
    p.line(spine, h * 0.008, '#8fa566', relief)
  }
  for (let i = 0; i < 5; i++) p.dot(topX + (i - 2) * h * 0.017, topY - h * (0.02 + 0.012 * (i % 2)), h * 0.017, i % 2 ? '#a5934e' : '#6f7d3c', { round: [topX, h * 0.09, 0.8] })
}

/** Dense round trees: mango, neem, banyan. */
function thicket(p: Painter, x: number, y: number, w: number, h: number, seed: number): void {
  const random = seeded(seed)
  for (let i = 0; i < 90; i++) {
    const t = i / 90
    const angle = random() * Math.PI
    const reach = Math.sqrt(random()) * (1 - t * 0.12)
    const px = x + Math.cos(angle) * reach * w * 0.5
    const py = y + Math.sin(angle) * reach * h * 0.86
    const r = h * (0.08 + random() * 0.1)
    // The crown is lighter the higher it stands.
    const high = (py - y) / h
    p.dot(px, py, r * 1.25, LEAVES[high > 0.5 ? (random() < 0.5 ? 1 : 3) : random() < 0.6 ? 2 : 0], { round: [x, w, 0.8], up: -0.3 + high * 1.1 }, r)
  }
}

/** A wooden river boat with a mat roof, a lantern, and someone at the pole. */
function paintBoat(): Painter {
  const p = new Painter(BOAT)
  const hull = new Path2D()
  hull.moveTo(-0.105, 0.036)
  hull.quadraticCurveTo(-0.08, 0.004, -0.045, 0)
  hull.lineTo(0.05, 0)
  hull.quadraticCurveTo(0.088, 0.004, 0.115, 0.044)
  hull.quadraticCurveTo(0.06, 0.02, 0, 0.0185)
  hull.quadraticCurveTo(-0.06, 0.019, -0.105, 0.036)
  p.fill(hull, '#7a4c33', { round: [0, 0.22, 0.4], up: 0.1 })
  const rim = new Path2D()
  rim.moveTo(-0.105, 0.036)
  rim.quadraticCurveTo(-0.06, 0.019, 0, 0.0185)
  rim.quadraticCurveTo(0.06, 0.02, 0.115, 0.044)
  p.line(rim, 0.004, '#d9a86c', { up: 0.8 })
  const roof = new Path2D()
  roof.moveTo(-0.048, 0.018)
  roof.bezierCurveTo(-0.05, 0.066, 0.036, 0.066, 0.036, 0.018)
  p.fill(roof, '#c79f62', { round: [-0.006, 0.085, 0.5], up: 0.5 })
  for (let i = 1; i < 6; i++) p.block(-0.048 + i * 0.014, 0.02, 0.0016, 0.03, '#9c7842', { up: 0.4 })
  p.arch(0.026, 0.018, 0.019, 0.028, DARK, { glow: 0.85 })
  // The one with the pole
  const robe = new Path2D()
  robe.moveTo(-0.083, 0.028)
  robe.lineTo(-0.0795, 0.052)
  robe.lineTo(-0.0705, 0.052)
  robe.lineTo(-0.067, 0.027)
  p.fill(robe, '#f3ece0', { round: [-0.075, 0.016, 0.7] })
  p.dot(-0.0745, 0.06, 0.0052, '#8d5a47', { round: [-0.0745, 0.01, 0.7] }, 0.0095)
  p.dot(-0.073, 0.0745, 0.0046, '#5a382b', { round: [-0.073, 0.009, 0.7] }, 0.0052)
  p.dot(-0.073, 0.0785, 0.0056, '#d96b4a', { up: 0.4 }, 0.0028)
  const pole = new Path2D()
  pole.moveTo(-0.1, 0.0)
  pole.lineTo(-0.056, 0.124)
  p.line(pole, 0.0026, '#b98f5a')
  const arm = new Path2D()
  arm.moveTo(-0.075, 0.066)
  arm.lineTo(-0.079, 0.058)
  p.line(arm, 0.004, '#8d5a47')
  // Lantern at the bow
  const hook = new Path2D()
  hook.moveTo(0.094, 0.034)
  hook.quadraticCurveTo(0.095, 0.07, 0.106, 0.068)
  p.line(hook, 0.0022, '#7a4c33')
  p.dot(0.107, 0.06, 0.0052, GOLD, { glow: 1 }, 0.0068)
  return p
}

export interface Pictures {
  temple: Painter
  boat: Painter
  /** Trees on the bank, in front; they sway. */
  grove: Painter
  /** Towers and trees far behind, in the haze. */
  far: Painter
}

export function paintTemple(): Pictures {
  const temple = new Painter(TEMPLE)
  const ground = 0.046
  // Trees inside the walls
  thicket(temple, -0.52, ground, 0.36, 0.17, 11)
  thicket(temple, 0.5, ground, 0.34, 0.16, 12)
  thicket(temple, 1.2, ground, 0.4, 0.17, 14)
  thicket(temple, -1.25, ground, 0.4, 0.15, 15)
  palm(temple, -0.4, ground, 0.22, -0.05, 21)
  palm(temple, 0.41, ground, 0.2, 0.05, 22)
  palm(temple, -0.62, ground, 0.18, 0.03, 23)
  tower(temple, { x: 0.84, y: ground, width: 0.17, height: 0.245, tiers: 3, crown: 'dome', seed: 77 })
  tower(temple, { x: -0.93, y: ground, width: 0.2, height: 0.31, tiers: 5, crown: 'roof', seed: 41 })
  // The flag mast
  temple.block(0.3, ground, 0.007, 0.23, GOLD, { round: [0.3, 0.007, 0.9], glow: 0.08 })
  for (let i = 0; i < 3; i++) temple.block(0.3 + 0.012, ground + 0.202 + i * 0.01, 0.024, 0.0035, GOLD, { glow: 0.08 })
  wall(temple, -1.36, -0.165, ground, 0.062)
  wall(temple, 0.165, 1.36, ground, 0.062)
  // Low enough to leave the sky above it to the sun and the moon
  tower(temple, { x: 0, y: ground, width: 0.345, height: 0.475, tiers: 9, crown: 'roof', seed: 5 })
  hall(temple, -0.47, ground * 0.86, 0.32, 0.105, 7)
  hall(temple, 0.56, ground * 0.86, 0.24, 0.095, 5)
  steps(temple, -1.36, 1.36, ground)
  const people: [number, number, string, string, boolean][] = [
    [-0.13, 5, '#f3ece0', '#a9705a', false], [-0.105, 5, '#c94f5d', '#c94f5d', true], [0.07, 6, '#e0a33c', '#e0a33c', false], [0.1, 3, '#f3ece0', '#8d5a47', false],
    [0.24, 2, '#3f8f86', '#3f8f86', true], [-0.27, 3, '#d9744f', '#d9744f', false], [-0.29, 3, '#f3ece0', '#f3ece0', false], [0.72, 4, '#b04a78', '#b04a78', true], [-0.7, 2, '#f3ece0', '#a9705a', false],
  ]
  for (const [x, step, cloth, top, lamp] of people) person(temple, x, (ground * (step + 1)) / 7, cloth, top, lamp)

  const grove = new Painter(GROVE)
  // Low enough at both sides to leave the sky free for the greeting and the clock
  const palms: [number, number, number][] = [
    [-2.72, 0.3, 0.06], [-2.4, 0.33, -0.05], [-2.12, 0.27, 0.07], [-1.76, 0.33, 0.05], [-1.6, 0.26, -0.05], [-1.4, 0.3, 0.05],
    [1.36, 0.31, -0.06], [1.56, 0.33, 0.06], [1.74, 0.27, -0.05], [2.05, 0.33, 0.05], [2.3, 0.27, -0.06], [2.62, 0.31, 0.04],
  ]
  for (const [i, x] of [-2.6, -2.05, -1.6, 1.58, 2.1, 2.65].entries()) thicket(grove, x, 0, 0.62, 0.15 + 0.03 * (i % 2), 60 + i)
  for (const [i, [x, h, lean]] of palms.entries()) palm(grove, x, 0.01, h * 0.84, lean, 100 + i * 7)
  for (const [i, x] of [-2.8, -2.45, -2.1, -1.75, -1.4, 1.42, 1.78, 2.12, 2.46, 2.8].entries()) thicket(grove, x, -0.006, 0.6, 0.06 + 0.014 * (i % 3), 80 + i)

  const far = new Painter(FAR)
  tower(far, { x: -1.52, y: 0.03, width: 0.14, height: 0.21, tiers: 5, crown: 'roof', seed: 91 })
  tower(far, { x: 1.32, y: 0.03, width: 0.16, height: 0.26, tiers: 7, crown: 'roof', seed: 92 })
  tower(far, { x: -0.62, y: 0.03, width: 0.11, height: 0.17, tiers: 5, crown: 'roof', seed: 93 })
  const random = seeded(3)
  for (let x = -2.9; x < 2.9; x += 0.17) {
    thicket(far, x + random() * 0.08, 0, 0.3, 0.055 + random() * 0.045, 200 + Math.floor(x * 50 + 160))
    if (random() < 0.45) palm(far, x + random() * 0.1, 0.03, 0.12 + random() * 0.07, (random() - 0.5) * 0.05, 400 + Math.floor(x * 50 + 160))
  }
  return { temple, grove, far, boat: paintBoat() }
}
