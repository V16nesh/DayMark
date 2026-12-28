import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/* Draws the temple by the river in a real Chrome and looks at single pixels. */
describe.skipIf(!hasChrome)('the background', () => {
  let page: Page
  let close = async () => {}
  const problems: string[] = []
  beforeAll(async () => {
    ({ page, close } = await openBrowser())
    page.on('pageerror', (e) => problems.push(e.message))
  }, 30_000)
  afterAll(() => close())

  /** Brightness (red, green, blue) at places given in heights of the timeline from its bottom left. */
  const look = (hour: number, spots: [number, number][], lit = 0) => page.evaluate(async ({ hour, spots, lit }) => {
    const load = (url: string) => new Function('url', 'return import(url)')(url)
    const { Valley } = await load('/src/sky/valley.ts')
    const { airAt, bodyAt } = await load('/src/sky/day.ts')
    const win = window as any
    if (!win.valley) {
      win.canvas = document.createElement('canvas')
      win.valley = Valley.create(win.canvas, () => {})
      win.valley.resize(800, 500)
    }
    const sun = { rise: 6.5, set: 19 }
    const body = bodyAt(hour, sun)
    win.valley.draw(1, {
      air: airAt(hour, sun), body: { x: 0.4, y: 0.6, moon: body.moon, phase: 0.3 }, lights: [{ x: 0.5, lit }], all: 0,
      clouds: 0, mist: 0.3, rain: 0, snow: 0, gust: 0, shown: 1, frame: { x: 0, y: 0.6, height: 0.4 },
    })
    const gl = win.canvas.getContext('webgl2') as WebGL2RenderingContext
    return spots.map(([x, y]) => {
      const pixel = new Uint8Array(4)
      gl.readPixels(Math.round((x * 0.4) * 500), Math.round((0.6 + y * 0.4) * 500), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return [...pixel.slice(0, 3)]
    })
  }, { hour, spots, lit })

  // The great tower stands in the middle: 800 / 500 / 0.4 / 2 = 2 heights from the left.
  const GATE: [number, number] = [2, 0.33]
  const SKY: [number, number] = [1.45, 0.92]

  it('has a dark gateway by day and a lamp in it by night', async () => {
    const [[day], [night]] = [await look(12, [GATE]), await look(23, [GATE])]
    expect(Math.max(...day!)).toBeLessThan(110)
    expect(night![0]).toBeGreaterThan(170)
    expect(night![0]).toBeGreaterThan(night![2]! + 50)
  }, 20_000)

  it('has a blue sky at noon and a dark one at night', async () => {
    const [[day], [night]] = [await look(12, [SKY]), await look(23, [SKY])]
    expect(day![2]).toBeGreaterThan(day![0]! + 40)
    expect(Math.max(...night!)).toBeLessThan(90)
  }, 20_000)

  it('lights an oil lamp on the river for a finished habit', async () => {
    const flame: [number, number] = [0.5, 0.222]
    const [[off], [on]] = [await look(23, [flame]), await look(23, [flame], 1)]
    expect(on![0]).toBeGreaterThan(off![0]! + 80)
    expect(problems).toEqual([])
  }, 20_000)
})
