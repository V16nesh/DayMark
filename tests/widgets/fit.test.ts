import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/* Every widget, empty and full, from the smallest to the largest size. Each widget has its own page, side by side. */
const SMALL_TO_LARGE = [[270, 180], [330, 280], [340, 300], [460, 220], [520, 560], [640, 270]]
const sizes: Record<string, number[][]> = {
  events: [...SMALL_TO_LARGE, [400, 360], [408, 480], [556, 440], [610, 478], [900, 700]], habits: [...SMALL_TO_LARGE, [556, 150], [650, 150], [1000, 135], [695, 124], [790, 124]], todo: SMALL_TO_LARGE, settings: [[332, 455], [360, 532], [360, 640]],
}

describe.skipIf(!hasChrome)('widgets fit their place and stand still when idle', () => {
  let first: Page
  let close: () => Promise<void>
  beforeAll(async () => { ({ page: first, close } = await openBrowser()) }, 30_000)
  afterAll(() => close?.())

  it.concurrent.each(Object.keys(sizes))('%s', async (name) => {
    const context = await first.context().browser()!.newContext({ locale: 'en-GB', viewport: { width: 1040, height: 720 } })
    try {
      // Most of the time goes into waiting for entrances to finish, so all sizes wait together.
      await Promise.all(sizes[name].map(async ([w, h]) => {
        const page = await context.newPage()
        const problems: string[] = []
        page.on('pageerror', (e) => problems.push(e.message))
        await page.goto(first.url())
        await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
        for (const state of ['empty', 'full']) {
          await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/src/widgets/${name}.ts')])
            .then(([m, x]) => m.mount(x.create, ${w}, ${h}, '${state}')).then(() => {})`)
          const spill = await page.evaluate(`[...document.querySelectorAll('.kit *')].filter((el) => {
            if (el.closest('.kit-scroll, .habits-tiles') && !el.matches('.kit-scroll, .habits-tiles')) return false
            if (el.closest('svg, .habits-veil') || !el.checkVisibility()) return false
            const r = el.getBoundingClientRect()
            return r.right > ${w} + 0.5 || r.bottom > ${h} + 0.5 || r.left < -0.5
          }).map((el) => el.className || el.tagName)`) as string[]
          if (spill.length > 0) throw new Error(`${name} ${state} at ${w}x${h} spills: ${spill.join(', ')}`)
          await page.waitForFunction('document.getAnimations().length === 0', null, { timeout: 8000 })
        }
        if (problems.length > 0) throw new Error(problems.join('\n'))
      }))
    } finally { await context.close() }
  }, 30_000)
})
