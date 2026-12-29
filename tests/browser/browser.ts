import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright-core'
import { createServer } from 'vite'

const CHROME = process.env.CHROME_PATH
  ?? (process.platform === 'win32' ? `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`
    : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')
export const hasChrome = existsSync(CHROME)

/** Serves the source to a real Chrome, because canvas text needs a real font engine. */
export async function openBrowser(locale = 'en-GB'): Promise<{ page: Page; close(): Promise<void> }> {
  const root = fileURLToPath(new URL('../..', import.meta.url))
  const server = await createServer({
    root, configFile: false, logLevel: 'error', appType: 'custom',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    plugins: [{
      name: 'blank-page',
      configureServer: (s) => {
        s.middlewares.use('/blank', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html>') })
      },
    }],
  })
  await server.listen()
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--autoplay-policy=no-user-gesture-required'] })
  const page = await browser.newPage({ locale })
  await page.goto(`${server.resolvedUrls!.local[0]}blank`)
  return { page, close: async () => { await browser.close(); await server.close() } }
}
