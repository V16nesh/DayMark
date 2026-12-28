import './app.css'
import { bridge } from './bridge'
import { dayInfo, todayKey } from './core/calendar'
import { ownAgenda, remindersBetween, removeEvent, saveEvent } from './core/events'
import { dosesDue } from './core/health'
import { agendaFor } from './core/ics'
import { parseSaved } from './core/saved'
import { formatTime, formatWhen } from './core/format'
import { loadFonts } from './fonts/fonts'
import { panels } from './panels'
import { eventQuery } from './googleEvent'
import { create as calendarPage } from './pages/calendar'
import { create as fitnessPage } from './pages/fitness'
import { create as habitsPage } from './pages/habits'
import { create as healthPage } from './pages/health'
import { create as moneyPage } from './pages/money'
import type { Command, DriveState, FeedData, MenuState, WeatherState } from './shared/bridge'
import type { Change, CreateWidget, Host, Page, Widget } from './shared/host'
import type { AgendaItem, DayKey } from './shared/types'
import { Sound } from './sound/sound'
import { sparks } from './sparks'
import { create as clock } from './widgets/clock'
import { create as composerWidget } from './widgets/composer'
import { create as events } from './widgets/events'
import { create as focus } from './widgets/focus'
import { create as habitsWidget } from './widgets/habits'
import { create as month } from './widgets/month'
import { create as scene } from './widgets/scene'
import { create as settingsWidget } from './widgets/settings'
import { create as todo } from './widgets/todo'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const board = $('board')
const tools = $('tools')
const panel = $('settings')
const rail = $('rail')
const nav = $('nav')
const pages = $('pages')
const hint = $('hint')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// News can come while the window is still being built. The latest waits here.
let lateData: [saved: unknown, revision: number] | null = null
let lateDrive: DriveState | null = null
let onData = (raw: unknown, at: number) => { lateData = [raw, at] }
let onDrive = (state: DriveState) => { lateDrive = state }
bridge.onData((raw, at) => onData(raw, at))
bridge.onDrive((state) => onDrive(state))

const native = await bridge.load()
document.body.classList.toggle('overlay-bar', native.overlayBar)
await loadFonts()

// ---- state -------------------------------------------------------------------

const saved = parseSaved(native.saved)
let revision = native.revision
let drive = native.drive
let today = todayKey()
let selected = today
let settings = { ...saved.settings, autostart: native.autostart }
let habits = saved.habits
let todos = saved.todos
let focusData = saved.focus
let ownEvents = saved.events
let fitness = saved.fitness
let health = saved.health
let money = saved.money
let page: Page = 'today'
let feeds: FeedData[] = native.feeds
let weather: WeatherState = { weather: null, problem: null }
let film = false
let agendas = new Map<DayKey, AgendaItem[]>()

const sound = new Sound()
sound.setMuted(settings.muted)
const save = () => bridge.save({ settings, habits, todos, focus: focusData, events: ownEvents, fitness, health, money }, revision)
const info = (day: DayKey) => dayInfo(day, settings.birthday)

function agenda(day: DayKey): AgendaItem[] {
  let items = agendas.get(day)
  if (!items) {
    items = feeds
      .flatMap((f) => (f.text ? agendaFor(f.text, day).map((e): AgendaItem => ({ ...e, id: `${f.id}:${e.id}` })) : []))
      .concat(ownAgenda(ownEvents, day))
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title))
    agendas.set(day, items)
  }
  return items
}

// ---- what widgets can do -----------------------------------------------------

function setEvents(next: typeof ownEvents): void {
  if (next === ownEvents) return
  ownEvents = next
  agendas = new Map()
  save()
  changed('events')
}

const host: Host = {
  today: () => today,
  selected: () => selected,
  select: (day) => {
    if (day === selected) return
    selected = day
    changed('selected')
  },
  info,
  agenda,
  feeds: () => feeds.map(({ text: _text, ...f }) => f),
  canEncrypt: () => native.canEncrypt,
  addFeed: (address) => bridge.addFeed(address),
  removeFeed: (id) => bridge.removeFeed(id),
  syncNow: () => bridge.sync(),
  events: () => ownEvents,
  saveEvent: (event) => setEvents(saveEvent(ownEvents, event)),
  removeEvent: (id, only) => setEvents(removeEvent(ownEvents, id, only)),
  compose: (event = {}, on) => composer.open(event, on),
  newEvent: (draft) => bridge.openCalendar(eventQuery(draft)),
  openHelp: () => bridge.openHelp(),
  habits: () => habits,
  setHabits: (next) => {
    if (next === habits) return
    habits = next
    save()
    changed('habits')
  },
  todos: () => todos,
  setTodos: (next) => {
    if (next === todos) return
    todos = next
    save()
    changed('todos')
  },
  focus: () => focusData,
  setFocus: (next) => {
    if (next === focusData) return
    focusData = next
    save()
    changed('focus')
  },
  fitness: () => fitness,
  setFitness: (next) => {
    if (next === fitness) return
    fitness = next
    save()
    changed('fitness')
  },
  health: () => health,
  setHealth: (next) => {
    if (next === health) return
    health = next
    save()
    changed('health')
  },
  money: () => money,
  setMoney: (next) => {
    if (next === money) return
    money = next
    save()
    changed('money')
  },
  page: () => page,
  go,
  weather: () => weather.weather,
  weatherProblem: () => weather.problem,
  findPlace: (name) => bridge.findPlace(name),
  settings: () => settings,
  setSettings: (next) => {
    const before = settings
    settings = next
    save()
    if (next.muted !== before.muted) sound.setMuted(next.muted)
    if (next.autostart !== before.autostart) bridge.setAutostart(next.autostart)
    if (next.place !== before.place) {
      weather = { weather: null, problem: null }
      bridge.weather(next.place)
      changed('weather')
    }
    report()
    changed('settings')
  },
  drive: () => drive,
  driveSignIn: (password) => bridge.driveSignIn(password),
  driveUnlock: (password) => bridge.driveUnlock(password),
  driveProtect: (password) => bridge.driveProtect(password),
  driveSignOut: (erase) => bridge.driveSignOut(erase),
  driveCancel: () => bridge.driveCancel(),
  driveSync: () => bridge.driveSync(),
  openPanel: (root, focus) => windows.show(root, focus),
  closePanel: () => windows.hide(),
  say: (text) => say(text, 3200),
  showSettings: (open) => openSettings(open),
  cue: (name) => sound.cue(name),
  sparks: (at, count = 16) => sparks(at, count),
}

const widgets: Widget[] = []
function changed(change: Change): void {
  for (const w of widgets) w.refresh(change)
}
for (const [id, create] of Object.entries({ scene, clock, month, events, todo, habits: habitsWidget, focus, settings: settingsWidget, 'page-calendar': calendarPage, 'page-habits': habitsPage, 'page-fitness': fitnessPage, 'page-health': healthPage, 'page-money': moneyPage }) as [string, CreateWidget][])
  widgets.push(create($(id), host))
const composer = composerWidget($('composer'), host)
widgets.push(composer)

// ---- settings ----------------------------------------------------------------

const windows = panels($('veil'), [board, rail, pages], () => markTools())
const settingsOpen = () => windows.current() === panel
function openSettings(open: boolean): void {
  if (open) windows.show(panel)
  else if (settingsOpen()) windows.hide()
}

// ---- pages -------------------------------------------------------------------

const places: Record<Page, [label: string, art: string]> = {
  today: ['Today', '<circle cx="12" cy="13" r="4"/><path d="M12 4v2M4.500 13h-2M21.500 13h-2M6 7l1.300 1.300M18 7l-1.300 1.300M3 20h18"/>'],
  calendar: ['Calendar', '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.500 3v3.500M15.500 3v3.500"/>'],
  habits: ['Habits', '<circle cx="12" cy="12" r="8.500"/><path d="m8.300 12.200 2.600 2.600 4.800-5.400"/>'],
  fitness: ['Fitness', '<path d="M8 12h8M5.500 7.500v9M8 6v12M16 6v12M18.500 7.500v9M3 10.500v3M21 10.500v3"/>'],
  health: ['Health', '<path d="M12 20C5 15.500 3.500 12 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3-1.500 6.500-8.500 11z"/>'],
  money: ['Money', '<path d="M4 8.500A2.500 2.500 0 0 1 6.500 6H17v3M4 8.500V17a2.500 2.500 0 0 0 2.500 2.500H20V9H6.500"/><path d="M16.300 14.200h.010"/>'],
}
for (const [name, [label, art]] of Object.entries(places)) {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.page = name
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg><span>${label}</span>`
  b.addEventListener('click', () => {
    sound.cue('tap')
    go(name as Page)
  })
  nav.append(b)
}
function go(next: Page): void {
  windows.hide()
  if (film) run('film')
  if (next === page) return
  page = next
  showPage()
  changed('page')
}
function showPage(): void {
  board.classList.toggle('away', page !== 'today')
  board.inert = page !== 'today'
  for (const el of pages.querySelectorAll<HTMLElement>('.page')) {
    el.hidden = el.id !== `page-${page}`
    if (!el.hidden) {
      el.scrollTop = 0
      if (!reduced.matches) el.animate({ opacity: [0, 1], transform: ['translateY(12px)', 'none'] }, { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' })
    }
  }
  pages.hidden = page === 'today'
  for (const b of nav.querySelectorAll('button')) {
    if (b.dataset.page === page) b.setAttribute('aria-current', 'page')
    else b.removeAttribute('aria-current')
  }
}
showPage()

// ---- tools --------------------------------------------------------------------

const icons: Record<string, [label: string, art: string]> = {
  mute: ['Sound', '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>'],
  film: ['Film mode: 9:16 for recording', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10.500 18h3"/>'],
  settings: ['Settings', '<path d="M4 7h9M19 7h1M4 12h2M12 12h8M4 17h8M18 17h2"/><circle cx="16" cy="7" r="2.300"/><circle cx="9" cy="12" r="2.300"/><circle cx="15" cy="17" r="2.300"/>'],
}
for (const [name, [label, art]] of Object.entries(icons)) {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.name = name
  b.title = label
  b.setAttribute('aria-label', label)
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg>`
  b.addEventListener('click', () => run(name as Command))
  tools.append(b)
}
function markTools(): void {
  const on: Record<string, boolean> = { mute: !settings.muted, film, settings: settingsOpen() }
  for (const b of tools.querySelectorAll('button')) if (b.dataset.name! in on) b.setAttribute('aria-pressed', String(on[b.dataset.name!]))
}

let sayTimer = 0
function say(text: string | null, forMs = 0): void {
  clearTimeout(sayTimer)
  if (text) hint.textContent = text
  hint.classList.toggle('shown', !!text)
  if (text && forMs) sayTimer = window.setTimeout(() => say(null), forMs)
}

// ---- commands ----------------------------------------------------------------

const menuState = (): MenuState => ({ muted: settings.muted, film })
function report(): void {
  bridge.state(menuState())
  markTools()
}

function run(c: Command): void {
  if (c === 'settings') {
    sound.cue('tap')
    openSettings(!settingsOpen())
  } else if (c === 'mute') host.setSettings({ ...settings, muted: !settings.muted })
  else if (c === 'sync') void bridge.sync()
  else if (c === 'film') {
    if (!film) go('today')
    film = !film
    document.body.classList.toggle('film', film)
    bridge.setFilm(film)
    if (film) say('Press Esc to leave film mode.', 2200)
    report()
  }
}

// ---- pointer and keyboard ----------------------------------------------------

addEventListener('pointerdown', () => void sound.resume(), { capture: true })
addEventListener('keydown', (e) => {
  void sound.resume()
  if (e.defaultPrevented) return
  if (e.key === 'Escape') {
    if (windows.current()) windows.hide()
    else if (film) run('film')
    else if (page !== 'today') go('today')
    return
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
  if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return
  if (e.key === 'm') run('mute')
  else if (windows.current()) return
  else if (e.key === 'n') {
    // The title gets the keyboard at once, and would otherwise receive this very letter.
    e.preventDefault()
    composer.open({})
  }
  else if (/^[1-6]$/.test(e.key)) go((Object.keys(places) as Page[])[Number(e.key) - 1])
})
addEventListener('contextmenu', (e) => {
  if ((e.target as Element).closest('input, textarea')) return
  e.preventDefault()
  bridge.menu(menuState())
})

// ---- news from the desktop side ----------------------------------------------

onDrive = (next) => {
  drive = next
  changed('drive')
}
if (lateDrive) onDrive(lateDrive)
// Another computer changed something. Everything is shown anew, but nothing is saved: the desktop side has it already.
onData = (raw, at) => {
  const next = parseSaved(raw)
  const moved = JSON.stringify(next.settings.place) !== JSON.stringify(settings.place)
  revision = at
  settings = { ...next.settings, muted: settings.muted, autostart: settings.autostart }
  ;({ habits, todos, focus: focusData, events: ownEvents, fitness, health, money } = next)
  agendas = new Map()
  if (moved) {
    weather = { weather: null, problem: null }
    bridge.weather(settings.place)
  }
  for (const what of ['settings', 'habits', 'todos', 'focus', 'events', 'fitness', 'health', 'money', ...(moved ? ['weather'] : [])] as Change[]) changed(what)
}
if (lateData && lateData[1] > revision) onData(...(lateData as [unknown, number]))

bridge.onCommand(run)
bridge.onSaving((failed) => {
  if (failed) say("Your last changes aren't saved yet. Is the disk full? Trying again every few seconds.")
  else say('Everything is saved again.', 3000)
})
bridge.onWeather((next) => {
  // Keep showing the last good weather while there is trouble.
  weather = { weather: next.weather ?? (next.problem ? weather.weather : null), problem: next.problem }
  changed('weather')
})
bridge.onFeeds((next) => {
  const same = next.length === feeds.length && next.every((f, i) => f.text === feeds[i].text)
  feeds = next
  if (!same) {
    agendas = new Map()
    changed('events')
  }
  changed('feeds')
})
if (settings.place) bridge.weather(settings.place)

// ---- time --------------------------------------------------------------------

function checkDay(): void {
  const now = todayKey()
  if (now === today) return
  if (selected === today) selected = now
  today = now
  agendas = new Map()
  changed('day')
}
function untilMidnight(): void {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  // Timers stop while the computer sleeps, so look again every minute.
  setTimeout(() => (checkDay(), untilMidnight()), Math.min(60_000, next.getTime() - now.getTime() + 500))
}
untilMidnight()
addEventListener('focus', checkDay)
bridge.onWake(checkDay)
document.addEventListener('visibilitychange', checkDay)

// ---- reminders ----------------------------------------------------------------

let remindedUpTo = Date.now()
const reminded = new Set<string>()
function remind(): void {
  const now = Date.now()
  // After a long sleep, only what is less than half an hour late is still worth saying.
  const from = Math.min(now, Math.max(remindedUpTo, now - 30 * 60_000))
  remindedUpTo = now
  const news = [
    ...remindersBetween(ownEvents, from, now).map((r) => ({ key: r.key, title: r.title, text: [formatWhen(r.day, r.start, todayKey(new Date(now))), r.place].filter(Boolean).join(', ') })),
    ...dosesDue(health, from, now).map((d) => ({ key: d.key, title: d.name, text: [d.dose, formatTime(d.time)].filter(Boolean).join(', ') })),
  ].filter((n) => !reminded.has(n.key))
  for (const n of news) {
    reminded.add(n.key)
    bridge.notify(n.title, n.text)
    say(`${n.title}, ${n.text}`, 12_000)
  }
  // After starting with the computer nobody may have clicked anything yet, and then there is no sound so far.
  if (news.length) void sound.resume().then(() => sound.cue('done'))
}
setInterval(remind, 10_000)

// ---- opening -----------------------------------------------------------------

report()
if (!reduced.matches) {
  // The cards surface one after the other.
  board.querySelectorAll<HTMLElement>('.widget').forEach((w, i) =>
    w.animate({ opacity: [0, 1], transform: ['translateY(14px)', 'none'], filter: ['blur(10px)', 'blur(0)'] }, { duration: 700, delay: 260 + i * 85, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)', fill: 'backwards' }),
  )
}
if (import.meta.env.DEV || location.hash === '#check') Object.assign(window, { run, host })
