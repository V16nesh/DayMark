import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../src/shared/bridge'

const bridge: Bridge = {
  load: () => ipcRenderer.invoke('load'),
  save: (data, revision) => ipcRenderer.send('save', data, revision),
  driveSignIn: (password) => ipcRenderer.invoke('drive:in', password),
  driveUnlock: (password) => ipcRenderer.invoke('drive:unlock', password),
  driveProtect: (password) => ipcRenderer.invoke('drive:protect', password),
  driveSignOut: (erase) => ipcRenderer.invoke('drive:out', erase),
  driveCancel: () => ipcRenderer.send('drive:cancel'),
  driveSync: () => ipcRenderer.send('drive:sync'),
  setAutostart: (on) => ipcRenderer.send('autostart', on),
  setFilm: (on) => ipcRenderer.send('film', on),
  menu: (state) => ipcRenderer.send('menu', state),
  state: (state) => ipcRenderer.send('state', state),
  addFeed: (address) => ipcRenderer.invoke('feed:add', address),
  removeFeed: (id) => ipcRenderer.invoke('feed:remove', id),
  sync: () => ipcRenderer.invoke('feed:sync'),
  openCalendar: (query) => ipcRenderer.send('open:calendar', query),
  openHelp: () => ipcRenderer.send('open:help'),
  notify: (title, text) => ipcRenderer.send('notify', { title, text }),
  findPlace: (name) => ipcRenderer.invoke('place:find', name),
  weather: (place) => ipcRenderer.send('weather', place),
  onDrive: (cb) => void ipcRenderer.on('drive', (_e, state) => cb(state)),
  onData: (cb) => void ipcRenderer.on('data', (_e, saved, revision) => cb(saved, revision)),
  onFeeds: (cb) => void ipcRenderer.on('feeds', (_e, feeds) => cb(feeds)),
  onWeather: (cb) => void ipcRenderer.on('weather', (_e, state) => cb(state)),
  onWake: (cb) => void ipcRenderer.on('woke', () => cb()),
  onSaving: (cb) => void ipcRenderer.on('saving', (_e, failed) => cb(failed)),
  onCommand: (cb) => void ipcRenderer.on('command', (_e, c) => cb(c)),
}
contextBridge.exposeInMainWorld('daymark', bridge)
