import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Sound } from '../../src/sound/sound'

/** Just enough of WebAudio to see what is created, started and suspended. */
class FakeContext {
  static made: FakeContext[] = []
  static broken = false
  currentTime = 0
  sampleRate = 8000
  destination = {}
  state = 'running'
  sources: { stop: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }[] = []
  gains: Record<string, ReturnType<typeof vi.fn> | number>[] = []
  constructor() {
    if (FakeContext.broken) throw new Error('no audio device')
    FakeContext.made.push(this)
  }
  resume = vi.fn(async () => { this.state = 'running' })
  suspend = vi.fn(async () => { this.state = 'suspended' })
  private param() {
    const param = {
      value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn(),
    }
    return param
  }
  private node() {
    const node: any = {
      gain: this.param(), frequency: this.param(), Q: this.param(), type: '', curve: null, buffer: null, loop: false,
      connect: (to: unknown) => to, disconnect: vi.fn(), start: vi.fn(), onended: null,
      // Like the real one, which refuses to stop what was never started.
      stop: vi.fn(() => { if (!node.start.mock.calls.length) throw new Error('stop before start') }),
    }
    return node
  }
  private source = () => { const node = this.node(); this.sources.push(node); return node }
  createGain = () => { const node = this.node(); this.gains.push(node.gain); return node }
  createBiquadFilter = () => this.node()
  createWaveShaper = () => this.node()
  createOscillator = this.source
  createBufferSource = this.source
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
}

const everything = (s: Sound) => {
  for (const name of ['tick', 'untick', 'start', 'done', 'tap', 'ignite'] as const) s.cue(name)
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeContext.made = []
  FakeContext.broken = false
  vi.stubGlobal('AudioContext', FakeContext)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

async function started() {
  const sound = new Sound()
  await sound.resume()
  return { sound, ctx: FakeContext.made[0] }
}

describe('Sound', () => {
  it('is safe and silent before resume', () => {
    const sound = new Sound()
    everything(sound)
    sound.setMuted(true)
    sound.setMuted(false)
    expect(FakeContext.made).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('opens the audio system once', async () => {
    const { sound } = await started()
    await sound.resume()
    expect(FakeContext.made).toHaveLength(1)
  })

  it('carries on without a sound device', async () => {
    FakeContext.broken = true
    const sound = new Sound()
    await expect(sound.resume()).resolves.toBeUndefined()
    expect(() => everything(sound)).not.toThrow()
  })

  it('goes to sleep after a second of silence and leaves no timer behind', async () => {
    const { sound, ctx } = await started()
    sound.cue('tick')
    vi.advanceTimersByTime(1200)
    expect(ctx.suspend).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(ctx.suspend).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('wakes by itself on the next sound', async () => {
    const { sound, ctx } = await started()
    vi.advanceTimersByTime(3000)
    expect(ctx.state).toBe('suspended')
    sound.cue('tap')
    expect(ctx.state).toBe('running')
    vi.advanceTimersByTime(3000)
    expect(ctx.state).toBe('suspended')
  })

  it('mutes at once, stops every tail and starts nothing new', async () => {
    const { sound, ctx } = await started()
    everything(sound)
    const before = ctx.sources.length
    expect(before).toBeGreaterThan(0)
    sound.setMuted(true)
    for (const s of ctx.sources) expect(s.stop.mock.lastCall![0]).toBeLessThanOrEqual(0.01)
    everything(sound)
    expect(ctx.sources).toHaveLength(before)
    sound.setMuted(false)
    sound.cue('tick')
    expect(ctx.sources.length).toBeGreaterThan(before)
  })

  it('stays muted when it was muted before the first click', async () => {
    const sound = new Sound()
    sound.setMuted(true)
    await sound.resume()
    everything(sound)
    expect(FakeContext.made[0].sources).toHaveLength(0)
    expect((FakeContext.made[0].gains[0] as { value: number }).value).toBe(0)
  })

  it('limits how many sounds pile up', async () => {
    const { sound, ctx } = await started()
    for (let i = 0; i < 500; i++) { sound.cue('done'); sound.cue('ignite') }
    expect(ctx.sources.length).toBeLessThan(90)
  })
})
