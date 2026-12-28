import { describe, expect, it } from 'vitest'
import { parseSaved } from '../../src/core/saved'
import { build, covers, firstDoc, flatten, merge, readDoc, record, uniqueIds, writeDoc, type SyncDoc } from '../../src/core/sync'
import type { SavedData } from '../../src/shared/types'

const day = '2027-01-14'
const event = (id: string, title: string) => ({ id, title, day, start: '09:00', end: '10:00', repeat: 'none', color: 'blue' })
/** Written out with its type and without a default value anywhere, so a field that is new in the app is missed here, and then in the sync. */
const everything: Required<SavedData> = {
  settings: { birthday: '03-04', place: { name: 'Here', latitude: 1, longitude: 2 }, fahrenheit: true, muted: true, autostart: true },
  habits: { habits: [{ id: 'ha', name: 'Read', icon: 'book', days: [1, 3], since: day, until: null, before: [{ until: '2027-01-20', days: [2] }] }, { id: 'hb', name: 'Walk', since: day, until: null }], done: { [day]: ['ha'] } },
  todos: { items: [{ id: 'ta', text: 'One', done: false, doneOn: null }, { id: 'tb', text: 'Two', done: true, doneOn: day }] },
  focus: { workMinutes: 40, breakMinutes: 10, log: { [day]: 50 } },
  events: { items: [{ id: 'ea', title: 'Dentist', day, start: '09:00', end: '10:00', lastDay: day, repeat: 'weekly', until: '2027-03-04', except: ['2027-01-21'], color: 'gold', place: 'There', notes: 'Bring it', remind: 30 }] },
  fitness: { weeklyMinutes: 200, workouts: [{ id: 'wa', day, kind: 'run', minutes: 30, effort: 3, note: 'Rain' }] },
  health: { waterGoal: 6, pounds: true, days: { [day]: { water: 3, sleep: 7.5, mood: 4, weight: 70 } }, medicines: [{ id: 'ma', name: 'Iron', dose: '1', times: ['08:00'], since: day, until: null, remind: true }], taken: { [day]: ['ma@08:00'] } },
  money: {
    currency: 'INR', budget: 50000, balance: { day, cents: -250 }, entries: [{ id: 'xa', day, cents: 1250, category: 'food', note: 'Lunch' }],
    regulars: [{ id: 'ra', name: 'Rent', cents: 60000, category: 'home', dayOfMonth: 1, since: day, until: null }], goals: [{ id: 'ga', name: 'Camera', target: 90000, saved: 1000 }],
  },
}
const full = () => parseSaved(structuredClone(everything))
/** A computer with its own data, as the app would run it. */
class Computer {
  data: SavedData
  doc: SyncDoc
  constructor(readonly name: string, start: SavedData, remote?: SyncDoc) {
    this.data = start
    this.doc = firstDoc(start, 's', name, remote)
    if (remote) this.take(remote)
  }
  change(edit: (d: SavedData) => void, now: number) {
    const next = structuredClone(this.data)
    edit(next)
    this.doc = record(this.doc, flatten(this.data), flatten(next), this.name, now)
    this.data = next
  }
  take(other: SyncDoc) { this.doc = merge(this.doc, other); this.data = build(this.doc, this.data) }
}
function pair() {
  const a = new Computer('a', full())
  const b = new Computer('b', parseSaved(null), a.doc)
  return { a, b, meet() { const x = a.doc; a.take(b.doc); b.take(x) } }
}
const shared = (d: SavedData) => ({ ...d, settings: { ...d.settings, muted: false, autostart: false } })

describe('sync', () => {
  it('carries every kind of data to a new computer', () => {
    const { a, b } = pair()
    expect(b.data).toEqual(shared(a.data))
    expect(a.data).toEqual(everything)
    expect(b.data).toEqual({ ...everything, settings: { ...everything.settings, muted: false, autostart: false } })
  })
  it('keeps what two computers did offline', () => {
    const { a, b, meet } = pair()
    a.change((d) => { d.events.items.push(...parseSaved({ events: { items: [event('ec', 'From a')] } }).events.items); d.habits.done[day] = [] }, 10)
    b.change((d) => { d.todos.items.unshift({ id: 'tn', text: 'From b', done: false, doneOn: null }); d.habits.done[day].push('hb'); d.health.days[day].water = 5 }, 20)
    meet()
    expect(shared(a.data)).toEqual(b.data)
    expect(b.data.events.items.map((e) => e.title)).toEqual(['Dentist', 'From a'])
    expect(b.data.todos.items.map((t) => t.id)).toEqual(['tn', 'ta', 'tb'])
    expect(b.data.habits.done).toEqual({ [day]: ['hb'] })
    expect(b.data.health.days[day]).toEqual({ water: 5, sleep: 7.5, mood: 4, weight: 70 })
  })
  it('lets the later change win, and removed things stay removed', () => {
    const { a, b, meet } = pair()
    a.change((d) => { d.events.items[0].title = 'Early' }, 1000)
    b.change((d) => { d.events.items[0].title = 'Late' }, 2000)
    a.change((d) => { d.todos.items.shift() }, 1000)
    meet()
    meet()
    expect(a.data.events.items[0].title).toBe('Late')
    expect(a.data.todos.items.map((t) => t.id)).toEqual(['tb'])
    expect(shared(a.data)).toEqual(b.data)
  })
  it('a wrong clock cannot make a new change lose', () => {
    const { a, b, meet } = pair()
    b.change((d) => { d.fitness.weeklyMinutes = 90 }, 9e12)
    meet()
    a.change((d) => { d.fitness.weeklyMinutes = 120 }, 1000)
    meet()
    expect(b.data.fitness.weeklyMinutes).toBe(120)
  })
  it('adds up focus minutes of one day', () => {
    const { a, b, meet } = pair()
    a.change((d) => { d.focus.log[day] = 75 }, 10)
    b.change((d) => { d.focus.log[day] = 100 }, 10)
    meet()
    meet()
    expect([a.data.focus.log[day], b.data.focus.log[day]]).toEqual([125, 125])
  })
  it('adds up what two computers put aside, or take out again', () => {
    const { a, b, meet } = pair()
    a.change((d) => { d.money.goals[0].saved += 500 }, 10)
    b.change((d) => { d.money.goals[0].saved -= 200 }, 10)
    b.change((d) => { d.money.goals[0].name = 'Better camera' }, 11)
    meet()
    expect(a.data.money.goals).toEqual([{ id: 'ga', name: 'Better camera', target: 90000, saved: 1300 }])
    expect(b.data.money).toEqual(a.data.money)
  })
  it('does not count twice when a computer joins with the same data again', () => {
    const { a } = pair()
    const again = new Computer('new', full(), a.doc)
    expect([again.data.focus.log[day], again.data.money.goals[0].saved]).toEqual([50, 1000])
  })
  it('gives the same in any order, any number of times', () => {
    const docs = ['a', 'b', 'c'].map((name, i) => {
      const c = new Computer(name, full())
      for (let n = 0; n < 40; n++) c.change((d) => {
        const at = (n * 7 + i * 3) % 5
        if (at === 0) d.events.items = d.events.items.length ? [] : parseSaved({ events: { items: [event('ea', `${name}${n}`)] } }).events.items
        else if (at === 1) d.health.days[day] = { water: ((n + i) % 9) + 1 }
        else if (at === 2) d.habits.done[day] = n % 2 ? ['ha', 'hb'] : ['hb']
        else if (at === 3) d.todos.items.reverse()
        else d.focus.log[day] = (d.focus.log[day] ?? 0) + 5
      }, 100 + ((n * 13) % 17))
      return c.doc
    })
    const text = (d: SyncDoc) => JSON.stringify([...d.keys].sort(([x], [y]) => (x < y ? -1 : 1)))
    const [a, b, c] = docs
    const one = merge(merge(a, b), c)
    expect(text(merge(c, merge(b, a)))).toBe(text(one))
    expect(text(merge(merge(b, c), merge(a, one)))).toBe(text(one))
    expect(merge(one, b)).toBe(one)
    expect(covers(one, a) && !covers(a, one)).toBe(true)
  })
  it('joins with own data: both are kept, and existing settings count', () => {
    const remote = firstDoc(full(), 's', 'a')
    const mine = parseSaved({ todos: { items: [{ id: 'tz', text: 'Mine', done: false }] }, fitness: { weeklyMinutes: 60 } })
    // A goal changed here before joining is no reason to lose the one everybody else has.
    const b = new Computer('b', mine, record(remote, new Map(), new Map([['set/weeklyMinutes', 200]]), 'a', 5e11))
    expect(b.data.todos.items.map((t) => t.text).sort()).toEqual(['Mine', 'One', 'Two'])
    expect(b.data.fitness.weeklyMinutes).toBe(200)
  })
  it('lets the copy win also where nobody has changed it since it was made', () => {
    const place = (name: string) => ({ name, latitude: 1, longitude: 2 })
    const remote = firstDoc(parseSaved({ settings: { place: place('Copy') } }), 's', 'a')
    const b = new Computer('b', parseSaved({ settings: { birthday: '03-04', place: place('Mine') } }), remote)
    expect(b.data.settings).toMatchObject({ birthday: '03-04', place: { name: 'Copy' } })
  })
  it('shows all habits of two computers, also when together they have more than one may add', () => {
    const habits = (name: string) => parseSaved({ habits: { habits: Array.from({ length: 8 }, (_, i) => ({ id: `h${name}${i}`, name: `${name} ${i}`, since: day, until: null })), done: {} } })
    const a = new Computer('a', habits('a'))
    const b = new Computer('b', habits('b'), a.doc)
    a.take(b.doc)
    for (const { data } of [a, b]) expect(data.habits.habits).toHaveLength(16)
  })
  it('replaces counted ids before joining, and finds the same habit by its name', () => {
    const old = parseSaved({
      habits: { habits: [{ id: 'h1', name: 'read', since: day, until: null }, { id: 'h2', name: 'Swim', since: day, until: null }], done: { [day]: ['h1', 'h2'] } },
      events: { items: [event('e1', 'Mine')] },
      health: { medicines: [{ id: 'm1', name: 'Zinc', dose: '', times: ['09:00'], since: day, until: null, remind: false }], taken: { [day]: ['m1@09:00'] } },
    })
    const next = uniqueIds(old, firstDoc(full(), 's', 'a'))
    expect(next.habits.habits[0].id).toBe('ha')
    expect(next.habits.habits[1].id).toMatch(/^h[a-z0-9]{12}$/)
    expect(next.habits.done[day]).toEqual(next.habits.habits.map((h) => h.id))
    expect(next.events.items[0].id).not.toBe('e1')
    expect(next.health.taken[day]).toEqual([`${next.health.medicines[0].id}@09:00`])
    expect(uniqueIds(next, null)).toEqual(next)
  })
  it('survives the way through a file, and drops damaged entries', () => {
    const { a } = pair()
    expect(readDoc(JSON.parse(JSON.stringify(writeDoc(a.doc))))).toEqual(a.doc)
    for (const raw of [null, 5, {}, { space: 's' }, { space: '', keys: [] }]) expect(readDoc(raw)).toBeNull()
    const kept = readDoc({ space: 's', keys: [null, ['k', -1, 'a', 1], ['k', 1.5, 'a', 1], ['k', 1, 5, 1], ['k', 1, 'a'], ['__proto__/x', 1, 'a', 1], ['event/x', 2, 'a', { title: 5 }]] })!
    expect([...kept.keys.keys()]).toEqual(['__proto__/x', 'event/x'])
    expect(build(kept, parseSaved(null))).toEqual(parseSaved(null))
  })
})
