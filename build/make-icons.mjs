// Draws every icon file from the SVGs next to it: node build/make-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const at = (name) => new URL(name, import.meta.url)
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const page = await browser.newPage()

async function draw(svg, size, change = (text) => text) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${change(readFileSync(at(svg), 'utf8'))}`)
  return page.screenshot({ omitBackground: true })
}

/** An .ico holding PNG pictures, which Windows has read since Vista. */
function ico(pictures) {
  const head = Buffer.alloc(6 + 16 * pictures.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pictures.length, 4)
  let offset = head.length
  pictures.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i
    // 0 stands for 256.
    head.writeUInt8(size % 256, entry)
    head.writeUInt8(size % 256, entry + 1)
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(png.length, entry + 8)
    head.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...pictures.map((p) => p.png)])
}

const pictures = []
for (const size of [16, 20, 24, 32, 48, 64, 128, 256]) pictures.push({ size, png: await draw(size <= 32 ? 'icon-small.svg' : 'icon.svg', size) })
writeFileSync(at('icon.ico'), ico(pictures))
writeFileSync(at('icon.png'), await draw('icon.svg', 1024))
writeFileSync(at('tray.png'), await draw('icon-small.svg', 32))
writeFileSync(at('tray@2x.png'), await draw('icon-small.svg', 64))
// Mac icons have more room around the tile: 824 of 1024 px. The tile in the SVG is 464 wide.
writeFileSync(at('icon-mac.png'), await draw('icon.svg', 1024, (text) => text.replace('viewBox="0 0 512 512"', 'viewBox="-32.3 -32.3 576.6 576.6"')))
// macOS colours this one itself. It knows it by the word "Template" in the name.
writeFileSync(at('trayTemplate.png'), await draw('tray-mac.svg', 18))
writeFileSync(at('trayTemplate@2x.png'), await draw('tray-mac.svg', 36))
await browser.close()
