// Installs the app that "npm run install-app" has just built, so that it opens with a click on its icon.
// Linux: an AppImage in ~/Applications and an entry in the app menu. Windows: opens the normal installer.
// Mac: the app in ~/Applications.
// "npm run remove-app" takes it away again. What you entered in Daymark stays in every case.
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const at = (path) => join(import.meta.dirname, '..', path)
const { version } = JSON.parse(readFileSync(at('package.json'), 'utf8'))
const remove = process.argv.includes('--remove')
const stop = (text) => {
  console.error(text)
  process.exit(1)
}

if (process.platform === 'win32') {
  if (remove) stop('In Windows, open Settings > Apps > Installed apps and remove Daymark there.')
  const setup = at(`dist/Daymark-${version}-windows-x64-setup.exe`)
  if (!existsSync(setup)) stop('The installer is missing. Run "npm run install-app".')
  // --silent is for the automatic test.
  if (spawnSync(setup, process.argv.includes('--silent') ? ['/S'] : [], { stdio: 'inherit' }).status !== 0) stop('The installer did not finish.')
  console.log('Done. Daymark is on your desktop and in the start menu.')
} else if (process.platform === 'linux') {
  const share = process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
  const program = join(homedir(), 'Applications/Daymark.AppImage')
  const entry = join(share, 'applications/daymark.desktop')
  const icons = { 'build/icon.svg': join(share, 'icons/hicolor/scalable/apps/daymark.svg'), 'build/icon.png': join(share, 'icons/hicolor/512x512/apps/daymark.png') }
  // Not every system has these; without them the menu notices by itself, only a little later.
  const tell = () => {
    spawnSync('update-desktop-database', [dirname(entry)], { stdio: 'ignore' })
    spawnSync('gtk-update-icon-cache', ['-f', '-t', join(share, 'icons/hicolor')], { stdio: 'ignore' })
  }
  if (remove) {
    for (const file of [program, entry, ...Object.values(icons)]) rmSync(file, { force: true })
    tell()
    console.log('Daymark is removed. Your data is still in ~/.config/Daymark.')
  } else {
    const built = at(`dist/Daymark-${version}-linux-x86_64.AppImage`)
    if (!existsSync(built)) stop('The app is missing. Run "npm run install-app".')
    for (const file of [program, entry, ...Object.values(icons)]) mkdirSync(dirname(file), { recursive: true })
    // Under another name first, so that an update works while Daymark is open.
    copyFileSync(built, `${program}.new`)
    chmodSync(`${program}.new`, 0o755)
    renameSync(`${program}.new`, program)
    for (const [from, to] of Object.entries(icons)) copyFileSync(at(from), to)
    const quoted = `"${program.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%')}"`
    writeFileSync(entry, `[Desktop Entry]
Type=Application
Name=Daymark
Comment=A calm calendar for your desktop
Exec=${quoted}
Icon=daymark
Terminal=false
Categories=Office;Calendar;
StartupWMClass=daymark
`)
    tell()
    console.log('Done. Daymark is in your app menu now.')
  }
} else if (process.platform === 'darwin') {
  const program = join(homedir(), 'Applications/Daymark.app')
  if (remove) {
    rmSync(program, { recursive: true, force: true })
    console.log('Daymark is removed. Your data is still in ~/Library/Application Support/Daymark.')
  } else {
    const built = [process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'mac-universal'].map((folder) => at(`dist/${folder}/Daymark.app`)).find(existsSync)
    if (!built) stop('The app is missing. Run "npm run install-app".')
    mkdirSync(dirname(program), { recursive: true })
    // ditto keeps the links and the signature inside the app. Copied first, so that a full disk doesn't cost the old version.
    rmSync(`${program}.new`, { recursive: true, force: true })
    if (spawnSync('ditto', [built, `${program}.new`], { stdio: 'inherit' }).status !== 0) stop('The app could not be copied.')
    rmSync(program, { recursive: true, force: true })
    renameSync(`${program}.new`, program)
    console.log('Done. Daymark is in the Applications folder of your home folder. Spotlight finds it too.')
  }
} else stop('Daymark has only been made for Linux, Windows and Mac.')
