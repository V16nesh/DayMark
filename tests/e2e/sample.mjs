// Made-up data for looking at the dashboard. Runs inside the page.
export function sample({ day, empty, sky = 'rain', all = false, own = false, body = false, drive = {} }) {
  const at = (n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const flat = (s) => s.replace(/[-:]/g, '')
  const ev = (n, title, a, b) => `BEGIN:VEVENT\r\nUID:${n}-${title}\r\nSUMMARY:${title}\r\n${a ? `DTSTART:${flat(at(n))}T${flat(a)}00\r\nDTEND:${flat(at(n))}T${flat(b)}00` : `DTSTART;VALUE=DATE:${flat(at(n))}\r\nDTEND;VALUE=DATE:${flat(at(n + 1))}`}\r\nEND:VEVENT\r\n`
  const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Personal\r\n${ev(0, 'Film the reel', '10:00', '11:30')}${ev(0, 'Lunch with Mira', '12:30', '13:30')}${ev(0, 'Dinner at home', '19:00', '21:00')}${ev(1, 'Day off', null)}${ev(3, 'Climbing gym', '18:00', '20:00')}${ev(7, 'New Year’s Eve party', '20:00', '23:30')}${ev(12, 'Dentist', '09:15', '10:00')}${ev(-3, 'Standup', '09:30', '09:45')}${ev(-6, 'Movie night', '20:00', '22:00')}END:VCALENDAR\r\n`
  const done = {}
  for (let i = 0; i < 35; i++) done[at(-i)] = ['a', 'b', 'c', 'd'].filter((_, k) => ((i * 7 + k * 5) % (k + 3) !== 1 && !(i === 0 && k > 1)) || (all && i === 0))
  const log = {}
  for (let i = 0; i < 8; i++) log[at(-i)] = [50, 100, 25, 75, 0, 125, 50, 90][i]
  const saved = empty ? null : {
    settings: { muted: false, birthday: null, autostart: false, place: { name: 'Testville', latitude: 1, longitude: 1 }, fahrenheit: false },
    habits: { habits: ['Read 10 pages', 'Workout', 'No sugar', 'Sleep by 11'].map((name, k) => ({ id: 'abcd'[k], name, since: at(-40), until: null })), done },
    todos: { items: [['Edit the reel', false], ['Pick a name for the app', false], ['Buy coffee', true], ['Call mum', false], ['Reply to comments', true]].map(([t, d], k) => ({ id: `t${k}`, text: t, done: d, doneOn: d ? at(0) : null })) },
    focus: { workMinutes: 25, breakMinutes: 5, log },
    events: { items: own ? [
      { id: 'e1', title: 'Gym', day: at(-10), start: '07:00', end: '08:00', repeat: 'weekdays', color: 'green', remind: 15 },
      { id: 'e2', title: 'Edit the video', day: at(0), start: '15:00', end: '17:00', color: 'gold' },
      { id: 'e3', title: 'Call Amma', day: at(1), start: '18:30', end: '19:00', color: 'rose' },
      { id: 'e4', title: 'Team lunch', day: at(-1), start: '12:30', end: '14:00', color: 'blue', place: 'Canteen' },
      { id: 'e5', title: 'Trip home', day: at(2), lastDay: at(4), start: null, color: 'violet' },
    ] : [] },
    ...(body && {
      fitness: { weeklyMinutes: 180, workouts: Array.from({ length: 30 }, (_, i) => i).filter((i) => i % 5 !== 1).map((i) => ({ id: `w${i}`, day: at(-i), kind: ['strength', 'run', 'yoga', 'ride', 'walk'][i % 5], minutes: 20 + ((i * 13) % 8) * 5, effort: 1 + (i % 3), note: '' })) },
      health: {
        waterGoal: 8, pounds: false,
        days: Object.fromEntries(Array.from({ length: 28 }, (_, i) => [at(-i), { water: i ? 4 + ((i * 3) % 6) : 5, sleep: 6 + ((i * 7) % 5) / 2, mood: 2 + ((i * 5) % 4), ...(i % 3 === 0 && { weight: 71 + ((i * 7) % 9) / 10 }) }])),
        medicines: [{ id: 'm1', name: 'Vitamin D', dose: '1 tablet', times: ['08:00', '20:00'], since: at(-20), until: null, remind: true }], taken: { [at(0)]: ['m1@08:00'] },
      },
    }),
  }
  const hours = Array.from({ length: 12 }, (_, i) => ({ time: `${String((15 + i) % 24).padStart(2, '0')}:00`, temperature: 6 - i * 0.6, rain: [0, 0, 10, 25, 60, 70, 40, 20, 10, 0, 0, 0][i] }))
  let onWeather = () => {}
  window.saves = []
  const none = () => {}
  window.daymark = {
    load: async () => ({ saved, revision: 1, drive: { available: true, status: 'off', email: null, syncedAt: null, problem: null, encrypted: false, ...drive }, autostart: false, feeds: empty ? [] : [{ id: 'f', name: 'Personal', syncedAt: new Date().toISOString(), problem: null, text }], canEncrypt: true, overlayBar: false }),
    save: (d) => window.saves.push(d), addFeed: async () => 'Sample data only.', removeFeed: async () => {}, notify: (title, text) => (window.notes ??= []).push([title, text]), sync: async () => {}, findPlace: async () => [], setAutostart: none, driveSignIn: async () => 'Sample data only.', driveUnlock: async () => 'Sample data only.', driveProtect: async () => 'Sample data only.', driveSignOut: async () => 'Sample data only.', driveCancel: none, driveSync: none, onDrive: (cb) => (window.driveState = cb), onData: (cb) => (window.dataArrived = cb), setFilm: none, menu: none, state: none, openCalendar: none, openHelp: none,
    weather: (p) => p && setTimeout(() => onWeather({ weather: { temperature: 6.4, high: 8.2, low: -0.6, sky, night: false, hours, updatedAt: new Date().toISOString() }, problem: null }), 50),
    onFeeds: none, onWeather: (cb) => (onWeather = cb), onWake: (cb) => (window.wakeUp = cb), onSaving: (cb) => (window.saving = cb), onCommand: none,
  }
}
