import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/*
 * Renders each sound in a real Chrome and measures the samples.
 * To listen to them: SOUND_WAVS=/some/folder npx vitest run tests/sound
 */
const RATE = 48000
const SECONDS = 4
/** Called for each frame at 60 Hz. */
const SOUNDS: Record<string, { calls: string; endsBy: number }> = {
  tick: { calls: 'if (f === 0) v.tick()', endsBy: 0.8 },
  untick: { calls: 'if (f === 0) v.untick()', endsBy: 0.4 },
  tap: { calls: 'if (f === 0) v.tap()', endsBy: 0.2 },
  start: { calls: 'if (f === 0) v.start()', endsBy: 2.2 },
  ignite: { calls: 'if (f === 0) v.ignite()', endsBy: 1.6 },
  done: { calls: 'if (f === 0) v.done()', endsBy: 2.9 },
  // The worst case: everything at the same moment.
  all: { calls: 'if (f === 0) { v.tick(); v.untick(); v.tap(); v.start(); v.ignite(); v.done() }', endsBy: 2.9 },
}

function wav(samples: Float32Array): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2)
  out.write('RIFF', 0); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22)
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34)
  out.write('data', 36); out.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2))
  return out
}

describe.skipIf(!hasChrome)('sounds rendered in Chrome', () => {
  let page: Page
  let close = async () => {}
  const rendered = new Map<string, Float32Array>()

  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    for (const [name, { calls }] of Object.entries(SOUNDS)) {
      const bytes = await page.evaluate(async ({ calls, rate, seconds }) => {
        // Built from text, because Vitest rewrites a plain import() into one the page does not know.
        const { Voices, buildOutput } = await new Function('return import("/src/sound/voices.ts")')()
        const ctx = new OfflineAudioContext(1, rate * seconds, rate)
        let seed = 7
        const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
        const v = new Voices(ctx, buildOutput(ctx), random)
        const frame = new Function('v', 'f', calls)
        frame(v, 0)
        for (let f = 1; f < 60 * (seconds - 0.1); f++) {
          void ctx.suspend(f / 60).then(() => { frame(v, f); return ctx.resume() })
        }
        const samples = (await ctx.startRendering()).getChannelData(0)
        const raw = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)
        let text = ''
        for (let i = 0; i < raw.length; i += 8192) text += String.fromCharCode(...raw.subarray(i, i + 8192))
        return btoa(text)
      }, { calls, rate: RATE, seconds: SECONDS })
      const raw = Buffer.from(bytes, 'base64')
      rendered.set(name, new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)))
    }
    const folder = process.env.SOUND_WAVS
    if (folder) {
      mkdirSync(folder, { recursive: true })
      for (const [name, samples] of rendered) writeFileSync(join(folder, `${name}.wav`), wav(samples))
    }
  }, 60_000)
  afterAll(() => close())

  const peak = (s: Float32Array) => s.reduce((max, x) => Math.max(max, Math.abs(x)), 0)

  it.each(Object.keys(SOUNDS))('%s is audible, clean and ends', (name) => {
    const s = rendered.get(name)!
    const end = Math.round(SOUNDS[name].endsBy * RATE)
    const body = s.subarray(0, end)
    const mean = body.reduce((sum, x) => sum + x, 0) / body.length
    const rms = Math.sqrt(body.reduce((sum, x) => sum + x * x, 0) / body.length)
    if (process.env.SOUND_WAVS) {
      console.log(name.padEnd(11), `peak ${peak(s).toFixed(3)}  rms ${rms.toFixed(4)}  mean ${mean.toExponential(1)}  tail ${peak(s.subarray(end)).toExponential(1)}`)
    }
    expect(s.every(Number.isFinite)).toBe(true)
    expect(peak(s), 'loud enough to hear').toBeGreaterThan(0.05)
    expect(peak(s), 'below clipping').toBeLessThan(0.95)
    expect(Math.abs(mean), 'no offset').toBeLessThan(0.002)
    expect(Math.abs(s[0]), 'starts from silence').toBeLessThan(0.01)
    expect(peak(s.subarray(end)), 'has ended').toBeLessThan(0.0005)
  })
})
