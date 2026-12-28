import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

const CLIENT = process.env.DAYMARK_GOOGLE_CLIENT ?? 'google-client.json'
/** The end-to-end test builds a copy of its own. */
const OUT = process.env.DAYMARK_OUT ?? 'out'

/**
 * The Google sign-in client, as downloaded from the Google Cloud console. It is not part of the
 * source code; without it the app works as usual, only without signing in. docs/google-sign-in.md has the steps.
 */
function googleClient(): { id: string; secret: string } | null {
  if (!existsSync(CLIENT)) return null
  const file = JSON.parse(readFileSync(CLIENT, 'utf8'))
  // Google puts it under 'installed'; a file with the bare fields is as good.
  const installed = file.installed ?? file
  if (!installed?.client_id) throw new Error('google-client.json has to be the file of a client of the type "Desktop app".')
  return { id: installed.client_id, secret: installed.client_secret ?? '' }
}

export default defineConfig({
  main: { define: { GOOGLE_CLIENT: JSON.stringify(googleClient()) }, build: { rollupOptions: { input: { main: resolve("electron/main.ts") } }, outDir: `${OUT}/main` } },
  preload: {
    build: {
      rollupOptions: { input: resolve('electron/preload.ts'), output: { format: 'cjs', entryFileNames: 'preload.cjs' } },
      outDir: `${OUT}/preload`,
    },
  },
  renderer: { root: 'src', build: { rollupOptions: { input: resolve('src/index.html') }, outDir: resolve(`${OUT}/renderer`) } },
})
