import type { Bridge, NativeState } from './shared/bridge'

declare global {
  interface Window {
    daymark?: Bridge
  }
}

/** Stand-in for the desktop side, so the dashboard also runs in a plain browser while developing. */
function browserBridge(): Bridge {
  const none = () => {}
  return {
    load: async (): Promise<NativeState> => ({ saved: JSON.parse(localStorage.getItem('daymark') ?? 'null'), revision: 0, drive: { available: false, status: 'off', email: null, syncedAt: null, problem: null, encrypted: false }, autostart: false, feeds: [], canEncrypt: true, overlayBar: false }),
    save: (data) => localStorage.setItem('daymark', JSON.stringify(data)),
    driveSignIn: async () => 'Signing in only works in the desktop app.',
    driveUnlock: async () => null,
    driveProtect: async () => null,
    driveSignOut: async () => null,
    driveCancel: none,
    driveSync: none,
    onDrive: none,
    onData: none,
    addFeed: async () => 'Calendars can only be connected in the desktop app.',
    removeFeed: async () => {},
    sync: async () => {},
    findPlace: async () => [],
    setAutostart: none,
    setFilm: none,
    menu: none,
    state: none,
    openCalendar: none,
    openHelp: none,
    notify: none,
    weather: none,
    onFeeds: none,
    onWeather: none,
    onWake: none,
    onSaving: none,
    onCommand: none,
  }
}

export const bridge: Bridge = window.daymark ?? browserBridge()
