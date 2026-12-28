import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const file = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'daymark.desktop')

function execLine(): string {
  const path = process.env.APPIMAGE || process.execPath
  return `Exec="${path.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%')}"`
}

export function getAutostart(): boolean {
  if (process.platform === 'linux') return existsSync(file())
  const entry = app.getLoginItemSettings()
  // The entry stays when it is switched off in the Task Manager, so its presence alone says little.
  return process.platform === 'win32' ? entry.executableWillLaunchAtLogin : entry.openAtLogin
}

export function setAutostart(on: boolean): void {
  // While developing this would register the bare Electron binary.
  if (!app.isPackaged) return
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: on })
  if (!on) return rmSync(file(), { force: true })
  mkdirSync(join(file(), '..'), { recursive: true })
  writeFileSync(file(), `[Desktop Entry]\nType=Application\nName=Daymark\nComment=A calm calendar for your desktop\n${execLine()}\nTerminal=false\n`)
}

/** A new version is a new file with a new name, so point the entry at the one that is running. */
export function refreshAutostart(): void {
  if (!app.isPackaged || process.platform !== 'linux' || !existsSync(file())) return
  const text = readFileSync(file(), 'utf8')
  const next = text.replace(/^Exec=.*$/m, () => execLine())
  if (next !== text) writeFileSync(file(), next)
}
