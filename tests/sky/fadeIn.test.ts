import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/* The picture fades in from the dark. A value below zero would show it inverted, with a black moon. */
describe.skipIf(!hasChrome)('the first pictures of the sky', () => {
  let page: Page
  let close = async () => {}
  beforeAll(async () => { ({ page, close } = await openBrowser()) }, 30_000)
  afterAll(() => close())

  it('only get brighter, also when a frame began before it was asked for', async () => {
    const shown = await page.evaluate(async () => {
      const load = (url: string) => new Function('url', 'return import(url)')(url)
      // On a busy computer the browser hands over the time at which a late frame should have begun.
      const real = window.requestAnimationFrame.bind(window)
      let late = 400
      window.requestAnimationFrame = (draw) => real((now) => { const by = late; late = 0; draw(now - by) })
      const { Valley } = await load('/src/sky/valley.ts')
      const values: number[] = []
      Valley.prototype.draw = (_time: number, state: { shown: number }) => void values.push(state.shown)
      const { mount } = await load('/tests/widgets/mount.ts')
      const { create } = await load('/src/widgets/scene.ts')
      await mount(create, 900, 330, 'some')
      while (values.length < 12) await new Promise((r) => setTimeout(r, 20))
      return values
    })
    expect(Math.min(...shown)).toBeGreaterThanOrEqual(0)
    expect(shown).toEqual([...shown].sort((a, b) => a - b))
  }, 20_000)
})
