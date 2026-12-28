import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { it } from 'vitest'
import { hasChrome, openBrowser } from '../browser/browser'

/** Pictures of every widget, for looking at: WIDGET_SHOTS=/some/folder npx vitest run tests/widgets/shots */
const out = process.env.WIDGET_SHOTS
const sizes: Record<string, number[][]> = {
  habits: [[1000, 135], [650, 150], [556, 150], [270, 180], [340, 300], [520, 560]],
  settings: [[332, 455], [360, 640]],
}
const cards = [[330, 280], [640, 270], [270, 180], [520, 560], [610, 478]]
const wanted = (process.env.WIDGETS ?? 'events,habits,todo,settings').split(',')

it.skipIf(!out || !hasChrome)('takes pictures', async () => {
  mkdirSync(out!, { recursive: true })
  const { page, close } = await openBrowser(process.env.WIDGET_LOCALE)
  page.on('pageerror', (e) => console.log('page error:', e.message))
  // 10:40 on the made-up day, so "now" and "next" are always the same.
  await page.clock.setFixedTime(new Date(2027, 0, 14, 10, 40))
  for (const name of wanted) {
    for (const state of ['empty', 'full', ...(name === 'habits' ? ['some'] : [])]) {
      for (const [w, h] of sizes[name] ?? cards) {
        await page.setViewportSize({ width: w, height: h })
        await page.evaluate(`Promise.all([import('/tests/widgets/mount.ts'), import('/src/widgets/${name}.ts')])
          .then(([m, w]) => m.mount(w.create, ${w}, ${h}, '${state}')).then((x) => { window.mounted = x })`)
        await page.waitForTimeout(80)
        await page.waitForFunction('document.getAnimations().length === 0', null, { timeout: 5000 })
        await page.screenshot({ path: join(out!, `${name}-${state}-${w}x${h}.png`) })
      }
    }
  }
  await close()
}, 180_000)
