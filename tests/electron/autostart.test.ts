import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const login = vi.hoisted(() => ({ openAtLogin: true, executableWillLaunchAtLogin: true }))
vi.mock('electron', () => ({ app: { isPackaged: true, getLoginItemSettings: () => login } }))
const { getAutostart, refreshAutostart, setAutostart } = await import('../../electron/autostart')

describe.skipIf(process.platform !== 'linux')('autostart on Linux', () => {
  let dir: string
  const entry = () => readFileSync(join(dir, 'autostart/daymark.desktop'), 'utf8')
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'daymark-autostart-'))
    vi.stubEnv('XDG_CONFIG_HOME', dir)
    vi.stubEnv('APPIMAGE', '/apps/Daymark-1.0.AppImage')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  it('follows the app to a new file after an update, and keeps the rest of the entry', () => {
    setAutostart(true)
    writeFileSync(join(dir, 'autostart/daymark.desktop'), `${entry()}X-Mine=1\n`)
    vi.stubEnv('APPIMAGE', '/apps/$new 100%/Daymark-1.1.AppImage')
    refreshAutostart()
    expect(entry()).toContain('Exec="/apps/\\$new 100%%/Daymark-1.1.AppImage"\n')
    expect(entry()).toContain('X-Mine=1')
    expect(entry()).not.toContain('1.0')
  })

  it('does not switch itself on', () => {
    mkdirSync(join(dir, 'autostart'))
    refreshAutostart()
    expect(getAutostart()).toBe(false)
  })
})

it('on Windows, switched off in the Task Manager counts as off', () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }))
  expect(getAutostart()).toBe(true)
  login.executableWillLaunchAtLogin = false
  expect(getAutostart()).toBe(false)
  vi.unstubAllGlobals()
})

it('on a Mac, follows the login items', () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'darwin' } }))
  login.executableWillLaunchAtLogin = false
  expect(getAutostart()).toBe(true)
  login.openAtLogin = false
  expect(getAutostart()).toBe(false)
  vi.unstubAllGlobals()
})
