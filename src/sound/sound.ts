import type { Cue } from '../shared/host'
import { buildOutput, Voices } from './voices'

/** Silence after the last sound before the audio system is put to sleep. */
const REST_MS = 1000

/**
 * All the sounds of the calendar. Every method is safe to call at any time:
 * before resume(), while muted, or on a computer without any audio output,
 * nothing is played and nothing is created.
 */
export class Sound {
  private ctx: AudioContext | null = null
  private volume: GainNode | null = null
  private voices: Voices | null = null
  private muted = false
  private asleep = false
  private quietAt = 0
  private timer: ReturnType<typeof setTimeout> | null = null

  /** Browsers only allow sound after a click or key press, so call this from one. */
  async resume(): Promise<void> {
    if (this.ctx) return
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      const volume = buildOutput(ctx)
      volume.gain.value = this.muted ? 0 : 1
      this.voices = new Voices(ctx, volume)
      this.volume = volume
      this.ctx = ctx
      this.stayAwake(0)
      await ctx.resume()
    } catch {
      // No audio device: the calendar works without sound.
    }
  }

  /** Silences at once, tails included. */
  setMuted(muted: boolean): void {
    if (muted === this.muted) return
    this.muted = muted
    if (!this.ctx || !this.volume) return
    const now = this.ctx.currentTime
    const gain = this.volume.gain
    gain.cancelScheduledValues(now)
    // A few milliseconds, because an instant cut is itself a click.
    gain.setValueAtTime(muted ? 1 : 0, now)
    gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.008)
    // Otherwise a long tail could come back when sound is turned on again.
    if (muted) this.voices?.cut(now + 0.01)
  }

  /** Short sounds for actions on the dashboard. */
  cue(name: Cue): void {
    this.play((v) => v[name]())
  }

  private play(sound: (voices: Voices) => number): void {
    if (!this.ctx || !this.voices || this.muted) return
    if (this.asleep) {
      this.asleep = false
      // The audio clock stood still, so what is scheduled now plays on waking.
      this.ctx.resume().catch(() => {})
    }
    this.stayAwake(sound(this.voices) * 1000)
  }

  private stayAwake(ms: number): void {
    this.quietAt = Math.max(this.quietAt, performance.now() + ms + REST_MS)
    if (this.timer === null) this.timer = setTimeout(this.rest, this.quietAt - performance.now())
  }

  /** One timer that moves itself along, instead of a new one for every frame. */
  private readonly rest = (): void => {
    this.timer = null
    const wait = this.quietAt - performance.now()
    if (wait > 1) {
      this.timer = setTimeout(this.rest, wait)
      return
    }
    this.asleep = true
    this.ctx?.suspend().catch(() => {})
  }
}
