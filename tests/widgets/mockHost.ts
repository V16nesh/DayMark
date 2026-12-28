import { addDays, dayInfo } from '../../src/core/calendar'
import { emptyEvents, ownAgenda, removeEvent, saveEvent } from '../../src/core/events'
import { emptyFitness } from '../../src/core/fitness'
import { emptyHealth } from '../../src/core/health'
import { emptyMoney } from '../../src/core/money'
import { addHabit, emptyHabits, toggleHabit } from '../../src/core/habits'
import { addTodo, emptyTodos, toggleTodo } from '../../src/core/todos'
import type { DriveState } from '../../src/shared/bridge'
import type { Change, Cue, EventDraft, FeedInfo, Host, Page } from '../../src/shared/host'
import type { AgendaItem, DayKey, EventData, FitnessData, FocusData, HabitData, HealthData, MoneyData, OwnEvent, Place, Settings, TodoData, Weather } from '../../src/shared/types'

/** Everything here is made up. Runs in the browser, so tests can use real widgets without the app. */
export const TODAY: DayKey = '2027-01-14'

export interface MockState {
  today: DayKey
  selected: DayKey
  events: Record<DayKey, AgendaItem[]>
  feeds: FeedInfo[]
  own: EventData
  fitness: FitnessData
  health: HealthData
  money: MoneyData
  page: Page
  habits: HabitData
  todos: TodoData
  focus: FocusData
  weather: Weather | null
  settings: Settings
  drive: DriveState
  /** False: this system has no key storage. */
  canEncrypt: boolean
}

export interface MockHost extends Host {
  state: MockState
  /** Every call that leaves the widget, for checking. */
  calls: { cues: Cue[]; drafts: EventDraft[]; sparks: number; settingsOpen: boolean[]; syncs: number; addresses: string[]; composed: [Partial<OwnEvent>, DayKey | undefined][]; panels: boolean[]; said: string[]; drive: [string, unknown?][] }
  /** Set by the test page: passes a change on to the widgets. */
  notify(change: Change): void
  /** The copy in Drive changes by itself. */
  setDrive(next: Partial<DriveState>): void
  /** The user finished in the browser. */
  finishSignIn(): void
  failSignIn(): void
}

const item = (id: string, title: string, start: string | null = null, end: string | null = null): AgendaItem => ({ id, title, start, end })

export function emptyState(): MockState {
  return {
    today: TODAY, selected: TODAY, events: {}, feeds: [], own: emptyEvents(), fitness: emptyFitness(), health: emptyHealth(), money: emptyMoney(), page: 'today', habits: emptyHabits(), todos: emptyTodos(),
    focus: { workMinutes: 25, breakMinutes: 5, log: {} }, weather: null,
    settings: { place: null, fahrenheit: false, muted: false, birthday: null, autostart: false },
    drive: { available: true, status: 'off', email: null, syncedAt: null, problem: null, encrypted: false }, canEncrypt: true,
  }
}

export function fullState(): MockState {
  const day = (n: number) => addDays(TODAY, n)
  const events: Record<DayKey, AgendaItem[]> = {
    [day(0)]: [
      item('e1', 'Breakfast with Robin', '08:00', '08:45'), item('e2', 'Planning for the garden project', '10:00', '11:30'),
      item('e3', 'Dentist', '13:15', '14:00'), item('e4', 'Choir practice in the old town hall, bring the blue folder', '19:00', '21:00'),
    ],
    [day(1)]: [item('e5', 'Library books due'), item('e6', 'Lunch', '12:30', '13:30')],
    [day(9)]: [item('e8', 'Train', '07:52', '10:20')],
    [day(16)]: [item('e9', 'Quiz night', '20:00')],
  }
  for (let n = 4; n < 9; n++) events[day(n)] = [item('e7', 'Skiing')]

  let habits = emptyHabits()
  const names = ['Read ten pages', 'Walk the dog', 'Practise the violin every single evening', 'Drink water', 'No phone in bed', 'Stretch']
  names.forEach((name, i) => { habits = addHabit(habits, name, day(-34 + i * 5)) })
  habits.habits.forEach((h, i) => {
    for (let n = -34 + i * 5; n <= 0; n++) {
      if (n > -4 - i || (n * 7 + i * 3) % 5 !== 0) if (n < 0 || i % 2 === 0) habits = toggleHabit(habits, h.id, day(n))
    }
  })
  let todos = ['Water the plants', 'Return the drill to Kim', 'Write the invitation for the summer party and ask everyone what they can bring',
    'Buy stamps', 'Fix the squeaky door', 'Call the bike shop', 'Sort the photos', 'Book the train'].reduce(addTodo, emptyTodos())
  todos = [1, 2].map((i) => todos.items[i].id).reduce((data, id) => toggleTodo(data, id, TODAY), todos)
  const own = [
    { title: 'Yoga', day: day(-7), start: '17:30', end: '18:30', repeat: 'weekly' as const, color: 'rose' as const, place: 'Old gym' },
    { title: 'Call the bank', day: day(1), start: '09:15', end: '09:30', color: 'gold' as const },
    { title: 'Weekend by the sea', day: day(2), start: null, lastDay: day(3), color: 'green' as const },
  ].reduce(saveEvent, emptyEvents())
  return {
    ...emptyState(), events, own, habits, todos,
    feeds: [
      { id: 'f1', name: 'Home', syncedAt: '2027-01-14T10:02:00', problem: null },
      { id: 'f2', name: 'Choir and concerts', syncedAt: '2027-01-14T09:58:00', problem: null },
    ],
    focus: { workMinutes: 25, breakMinutes: 5, log: { [day(-1)]: 75, [TODAY]: 50 } },
    weather: {
      temperature: 3, high: 6, low: -1, sky: 'fog', night: false, updatedAt: '2027-01-14T10:00:00',
      hours: Array.from({ length: 12 }, (_, i) => ({ time: `${String((11 + i) % 24).padStart(2, '0')}:00`, temperature: 3 + Math.round(Math.sin(i / 2) * 3), rain: i * 6 })),
    },
    settings: { place: { name: 'Exampleton, Northshire', latitude: 50, longitude: 8 }, fahrenheit: false, muted: false, birthday: '06-14', autostart: true },
  }
}

/** Three habits, all done today: the add tile is there as well. */
export function someState(): MockState {
  const state = fullState()
  const habits = state.habits.habits.slice(0, 3)
  const done = { ...state.habits.done, [TODAY]: habits.map((h) => h.id) }
  return { ...state, habits: { habits, done } }
}

export function mockHost(state: MockState): MockHost {
  const calls: MockHost['calls'] = { cues: [], drafts: [], sparks: 0, settingsOpen: [], syncs: 0, addresses: [], composed: [], panels: [], said: [], drive: [] }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  /** Asks "Google": the browser stays open until the test calls finish(), or the user cancels. */
  let answer: (ok: boolean | null) => void = () => {}
  const setDrive = (next: Partial<DriveState>) => { state.drive = { ...state.drive, ...next }; host.notify('drive') }
  const upload = async () => {
    setDrive({ status: 'syncing', problem: null })
    await wait(60)
    setDrive({ status: 'ok', syncedAt: new Date().toISOString() })
  }
  const host: MockHost = {
    drive: () => state.drive,
    setDrive,
    finishSignIn: () => answer(true),
    failSignIn: () => answer(null),
    async driveSignIn(password) {
      calls.drive.push(['signIn', password])
      const before = state.drive.status
      setDrive({ status: 'signing-in', problem: null })
      const finished = await new Promise<boolean | null>((r) => { answer = r })
      if (!finished) { setDrive({ status: before }); return finished === null ? 'Google didn’t answer.' : null }
      setDrive({ email: 'robin@example.test', encrypted: password !== null })
      await upload()
      return null
    },
    async driveUnlock(password) {
      calls.drive.push(['unlock', password])
      await wait(60)
      if (password === 'wrong') {
        const problem = 'That password doesn\'t open the copy in Google Drive.'
        setDrive({ status: 'password', problem })
        return problem
      }
      setDrive({ encrypted: true })
      await upload()
      return null
    },
    async driveProtect(password) { calls.drive.push(['protect', password]); await upload(); setDrive({ encrypted: true }); return null },
    async driveSignOut(erase) {
      calls.drive.push(['signOut', erase])
      await wait(60)
      setDrive({ status: 'off', email: null, syncedAt: null, problem: null, encrypted: false })
      return null
    },
    driveCancel: () => { calls.drive.push(['cancel']); answer(false) },
    driveSync: () => { calls.drive.push(['sync']); void upload() },
    state, calls,
    notify: () => {},
    today: () => state.today,
    selected: () => state.selected,
    select(day) { state.selected = day; host.notify('selected') },
    info: (day) => dayInfo(day, state.settings.birthday),
    agenda: (day) => [...(state.events[day] ?? []), ...ownAgenda(state.own, day)].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
    events: () => state.own,
    saveEvent(event) { state.own = saveEvent(state.own, event); host.notify('events') },
    removeEvent(id, only) { state.own = removeEvent(state.own, id, only); host.notify('events') },
    compose: (event = {}, on) => { calls.composed.push([event, on]) },
    fitness: () => state.fitness,
    setFitness(next) { state.fitness = next; host.notify('fitness') },
    health: () => state.health,
    setHealth(next) { state.health = next; host.notify('health') },
    money: () => state.money,
    setMoney(next) { state.money = next; host.notify('money') },
    page: () => state.page,
    go(page) { state.page = page; host.notify('page') },
    openPanel(root, focus) { root.hidden = false; (focus ?? root.querySelector('button'))?.focus(); calls.panels.push(true) },
    closePanel: () => { calls.panels.push(false) },
    say: (text) => { calls.said.push(text) },
    feeds: () => state.feeds,
    canEncrypt: () => state.canEncrypt,
    async addFeed(address) {
      calls.addresses.push(address)
      await wait(60)
      if (!address.startsWith('https://')) return 'That doesn’t look like a calendar address.'
      state.feeds = [...state.feeds, { id: `f${state.feeds.length + 1}`, name: 'New calendar', syncedAt: new Date().toISOString(), problem: null }]
      host.notify('feeds')
      return null
    },
    async removeFeed(id) { state.feeds = state.feeds.filter((f) => f.id !== id); host.notify('feeds') },
    async syncNow() { calls.syncs++; await wait(120); host.notify('feeds') },
    newEvent: (draft) => { calls.drafts.push(draft) },
    openHelp: () => {},
    habits: () => state.habits,
    setHabits(next) { state.habits = next; host.notify('habits') },
    todos: () => state.todos,
    setTodos(next) { state.todos = next; host.notify('todos') },
    focus: () => state.focus,
    setFocus(next) { state.focus = next; host.notify('focus') },
    weather: () => state.weather,
    weatherProblem: () => null,
    async findPlace(name): Promise<Place[]> {
      await wait(60)
      return name.toLowerCase().startsWith('x') ? [] : [
        { name: 'Exampleton, Northshire', latitude: 50, longitude: 8 }, { name: 'Exampleton-on-Sea, Southshire', latitude: 51, longitude: 1 },
      ]
    },
    settings: () => state.settings,
    setSettings(next) { state.settings = next; host.notify('settings') },
    showSettings: (open) => { calls.settingsOpen.push(open) },
    cue: (name) => { calls.cues.push(name) },
    sparks: () => { calls.sparks++ },
  }
  return host
}
