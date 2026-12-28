/*
 * The sounds themselves, built only from noise and sine waves. Everything here
 * is scheduled on the audio clock and stops by itself, so a sound that is
 * started and forgotten still ends.
 */

/** A burst of filtered noise. */
interface Grain {
  at: number
  type: BiquadFilterType
  freq: number
  q: number
  peak: number
  attack: number
  /** Roughly the time until it can no longer be heard. */
  decay: number
}

const NOISE_SECONDS = 2
/** More than this at once is only mud, and costs CPU. */
const MAX_SOURCES = 72

export class Voices {
  private readonly noise: AudioBuffer
  private readonly live = new Set<AudioScheduledSourceNode>()

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly random: () => number = Math.random,
  ) {
    const length = Math.round(ctx.sampleRate * NOISE_SECONDS)
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = random() * 2 - 1
  }

  /** Hot metal cooling: one small, soft tink. */
  tick(): number {
    const now = this.ctx.currentTime
    this.ring(now, [[2140, 0.12, 0.26], [3485, 0.06, 0.16], [5270, 0.026, 0.09]])
    this.grain({ at: now, type: 'bandpass', freq: 3800, q: 0.8, peak: 0.09, attack: 0.001, decay: 0.014 })
    this.grain({ at: now + 0.02, type: 'highpass', freq: 5200, q: 0.5, peak: 0.022, attack: 0.03, decay: 0.2 })
    return 0.45
  }

  /** Taking a tick back: the same metal, damped by a finger. */
  untick(): number {
    const now = this.ctx.currentTime
    this.ring(now, [[1180, 0.1, 0.1], [1925, 0.045, 0.06]])
    this.grain({ at: now, type: 'bandpass', freq: 1500, q: 0.8, peak: 0.08, attack: 0.001, decay: 0.016 })
    return 0.3
  }

  /** The smallest click that still feels like metal. */
  tap(): number {
    const now = this.ctx.currentTime
    this.grain({ at: now, type: 'bandpass', freq: 2500, q: 1.1, peak: 0.2, attack: 0.0008, decay: 0.012 })
    this.tone(now, 860, 640, 0.07, 0.001, 0.022)
    return 0.1
  }

  /** A burner catching: low, warm, and in no hurry. */
  start(): number {
    const now = this.ctx.currentTime
    this.tone(now, 97, 98, 0.2, 0.3, 0.75)
    this.tone(now + 0.06, 146, 147, 0.12, 0.34, 0.65)
    this.tone(now + 0.14, 195, 196, 0.07, 0.36, 0.55)
    this.swish(now, 0.95, [140, 620, 190], 0.2, 0.36)
    return 2.4
  }

  /** A light coming on over the lake: a breath of air, then a thin glass touched twice, softly. */
  ignite(): number {
    const now = this.ctx.currentTime
    const glass = (at: number, root: number, level: number) => {
      for (const [ratio, peak, decay] of [[1, 0.075, 0.5], [2.32, 0.026, 0.3], [4.25, 0.009, 0.16]] as const) {
        this.tone(at, root * ratio, root * ratio, peak * level, 0.012, decay)
      }
    }
    this.swish(now, 0.4, [900, 2600, 1600], 0.03, 0.12)
    glass(now + 0.04, 1047, 1)
    glass(now + 0.17, 1568, 0.7)
    return 1.6
  }

  /** A struck bell, with a second, softer one a fifth above it. */
  done(): number {
    const now = this.ctx.currentTime
    const bell = (at: number, root: number, level: number, length: number) => this.ring(at, [
      [root / 2, 0.1 * level, length], [root, 0.24 * level, length * 0.9], [root * 2, 0.1 * level, length * 0.6],
      [root * 2.76, 0.07 * level, length * 0.36], [root * 4.07, 0.04 * level, length * 0.2], [root * 5.4, 0.025 * level, length * 0.12],
    ], 0.001)
    bell(now, 440, 1, 1.1)
    bell(now + 0.24, 660, 0.6, 1)
    this.grain({ at: now, type: 'bandpass', freq: 3200, q: 0.8, peak: 0.08, attack: 0.001, decay: 0.012 })
    return 2.9
  }

  /** Stops everything, including what is still scheduled. */
  cut(at: number): void {
    for (const source of this.live) source.stop(at)
  }

  private between(low: number, high: number): number {
    return low + (high - low) * this.random()
  }

  private grain(g: Grain): void {
    if (this.live.size >= MAX_SOURCES) return
    const filter = this.filter(g.type, g.freq, g.q)
    const source = this.ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    source.start(g.at, this.random() * NOISE_SECONDS)
    this.shape(source, filter, g.at, g.peak, g.attack, g.decay)
  }

  /** A sine that slides from one pitch to another. */
  private tone(at: number, from: number, to: number, peak: number, attack: number, decay: number): void {
    if (this.live.size >= MAX_SOURCES) return
    const source = this.ctx.createOscillator()
    source.frequency.setValueAtTime(from, at)
    source.frequency.exponentialRampToValueAtTime(to, at + attack + decay)
    source.start(at)
    this.shape(source, null, at, peak, attack, decay)
  }

  /** Struck metal: partials that do not line up, the high ones dying first. */
  private ring(at: number, partials: readonly (readonly [freq: number, peak: number, decay: number])[], detune = 0.015): void {
    for (const [freq, peak, decay] of partials) {
      const f = freq * this.between(1 - detune, 1 + detune)
      this.tone(at, f, f * 0.998, peak, 0.0015, decay)
    }
  }

  /** Moving air: noise whose filter opens and closes again. */
  private swish(at: number, length: number, [start, top, end]: [number, number, number], peak: number, peakAt: number): void {
    if (this.live.size >= MAX_SOURCES) return
    const filter = this.filter('lowpass', start, 0.7)
    filter.frequency.setValueAtTime(start, at)
    filter.frequency.exponentialRampToValueAtTime(top, at + peakAt)
    filter.frequency.exponentialRampToValueAtTime(end, at + length)
    const source = this.ctx.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + peakAt)
    gain.gain.linearRampToValueAtTime(0, at + length)
    source.connect(filter).connect(gain).connect(this.out)
    this.track(source, [filter, gain])
    source.start(at, this.random() * NOISE_SECONDS)
    source.stop(at + length + 0.01)
  }

  /** Loudness over time, and when to stop. The source must have been started: stop() throws otherwise. */
  private shape(
    source: AudioScheduledSourceNode, filter: BiquadFilterNode | null, at: number, peak: number, attack: number, decay: number,
  ): void {
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + attack)
    gain.gain.setTargetAtTime(0, at + attack, decay / 4)
    if (filter) source.connect(filter).connect(gain)
    else source.connect(gain)
    gain.connect(this.out)
    this.track(source, filter ? [filter, gain] : [gain])
    source.stop(at + attack + decay * 2.5)
  }

  private filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const filter = this.ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    filter.Q.value = q
    return filter
  }

  private track(source: AudioScheduledSourceNode, chain: AudioNode[]): void {
    this.live.add(source)
    source.onended = () => {
      this.live.delete(source)
      source.disconnect()
      for (const node of chain) node.disconnect()
    }
  }
}

/**
 * The way out to the speakers: no rumble or offset below 35 Hz, and peaks that
 * would clip are rounded off instead. Quiet sounds pass unchanged.
 */
export function buildOutput(ctx: BaseAudioContext): GainNode {
  const volume = ctx.createGain()
  const rumble = ctx.createBiquadFilter()
  rumble.type = 'highpass'
  rumble.frequency.value = 35
  const round = ctx.createWaveShaper()
  const KNEE = 0.6
  const CEILING = 0.94
  // The input is scaled by a quarter so that the curve covers peaks up to 4.
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 2048 - 1) * 4
    const size = Math.abs(x)
    const y = size <= KNEE ? size : KNEE + (CEILING - KNEE) * Math.tanh((size - KNEE) / (CEILING - KNEE))
    curve[i] = Math.sign(x) * y
  }
  round.curve = curve
  const quarter = ctx.createGain()
  quarter.gain.value = 0.25
  volume.connect(rumble).connect(quarter).connect(round).connect(ctx.destination)
  return volume
}
