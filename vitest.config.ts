import { defineConfig } from 'vitest/config'

// Many tests drive a real Chrome, and the Macs of GitHub are sometimes several times slower than usual.
export default defineConfig({ test: { testTimeout: 20_000 } })
