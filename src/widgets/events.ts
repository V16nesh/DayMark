import './kit/kit.css'
import './events.css'
import { formatDate, formatEventTime, twelveHour } from '../core/format'
import type { CreateWidget } from '../shared/host'
import type { AgendaItem } from '../shared/types'
import { h, icon, noteLine } from './kit/dom'
import { surface } from './kit/motion'
import {
  dayEntries, dayName, syncedText, upcoming, whenText, type Entry,
} from './upcoming'

/** The selected day first, then the next thirty. */
export const create: CreateWidget = (root, host) => {
  const synced = h('span', { class: 'kit-aside events-synced' })
  const add = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'New event', title: 'New event' }, icon('add'))
  const sync = h('button', { type: 'button', class: 'kit-quiet', ariaLabel: 'Sync now', title: 'Sync now' }, icon('sync'))
  const title = h('button', { type: 'button', class: 'kit-open', title: 'Open the calendar', onclick: () => host.go('calendar') }, 'Events')
  const compose = () => host.compose({ day: host.selected() })

  const connect = () => h('button', { type: 'button', class: 'kit-plain kit-link events-connect', onclick: () => host.showSettings(true) }, 'Connect Google Calendar')
  const invite = h('div', { class: 'events-invite' },
    h('p', { class: 'kit-headline' }, 'Nothing planned yet'),
    h('div', { class: 'events-first' }, h('button', { type: 'button', class: 'kit-primary', onclick: compose }, 'New event'), connect()))

  const leadLabel = h('p', { class: 'events-lead-label' })
  const leadTitle = h('p', { class: 'events-lead-title' })
  const leadText = h('span')
  const backToToday = h('button', { type: 'button', class: 'kit-link', onclick: () => host.select(host.today()) }, 'Back to today')
  const change = h('button', { type: 'button', class: 'kit-link', onclick: () => { if (leading?.own) host.compose({ id: leading.own }, leading.first) } }, 'Change')
  const lead = h('div', { class: 'events-lead' }, leadLabel, leadTitle, h('p', { class: 'events-lead-when' }, leadText, backToToday, change))
  const list = h('div', { class: `kit-scroll${twelveHour ? ' events-twelve' : ''}`, tabIndex: 0, attrs: { role: 'region', 'aria-label': 'Coming events' } })
  const status = noteLine()
  status.el.classList.add('events-status')
  const later = h('div', { class: 'events-later' }, connect())
  const agenda = h('div', { class: 'events-agenda' }, lead, list, later, status.el)
  root.append(h('div', { class: 'kit events-kit' }, h('div', { class: 'kit-head' }, h('h2', { class: 'kit-title' }, title), synced, add, sync), invite, agenda))

  let leading: AgendaItem | null = null
  let printed = ''
  let shownTitle = ''
  let syncing = false
  let clock: ReturnType<typeof setTimeout> | undefined

  add.addEventListener('click', compose)
  sync.addEventListener('click', async () => {
    if (syncing) return
    syncing = true
    host.cue('tap')
    showStatus()
    try { await host.syncNow() } catch { /* Each calendar reports its own problem. */ }
    syncing = false
    refresh()
  })

  function showStatus(): void {
    const feeds = host.feeds()
    const trouble = feeds.find((f) => f.problem)
    // The oldest sync is the honest one when there are several calendars.
    const oldest = feeds.map((f) => f.syncedAt).sort((a, b) => (a ?? '').localeCompare(b ?? ''))[0] ?? null
    synced.textContent = syncing ? 'Syncing…' : syncedText(oldest, new Date())
    sync.title = `Sync now. ${synced.textContent}`
    sync.classList.toggle('events-syncing', syncing)
    sync.ariaDisabled = String(syncing)
    const text = trouble && !syncing ? `${trouble.name}: ${trouble.problem}` : ''
    if (status.el.textContent !== text) status.say(text, true)
  }

  /** The user's own events have a dot in their colour and open on a click. The others can only be read. */
  function row(entry: Entry): HTMLElement {
    const { item } = entry
    const { own, first } = item
    const dot = own ? h('span', { class: 'events-dot' }) : null
    dot?.style.setProperty('--dot', `var(--event-${item.color ?? 'blue'})`)
    const parts = [
      h('span', { class: 'events-time' },
        h('span', { class: 'events-range' }, formatEventTime(item)),
        h('span', { class: 'events-start' }, formatEventTime(item, false))),
      dot,
      h('span', { class: 'events-name' }, item.title,
        entry.until ? h('span', { class: 'events-until' }, ` until ${formatDate(entry.until)}`) : null,
        item.place ? h('span', { class: 'events-place' }, item.place) : null),
    ]
    const className = `events-item events-${entry.state}`
    return h('li', {}, own
      ? h('button', { type: 'button', class: `${className} events-own`, onclick: () => host.compose({ id: own }, first) }, ...parts)
      : h('div', { class: className }, ...parts))
  }

  function say(label: string, text: string, when: string, on: boolean): void {
    leadLabel.textContent = label
    leadText.textContent = when
    lead.classList.toggle('events-on', on)
    if (text === shownTitle) return
    shownTitle = leadTitle.title = text
    leadTitle.textContent = text
    surface([leadTitle])
  }

  function refresh(): void {
    const connected = host.feeds().length > 0
    // The invitation is only for a calendar with nothing in it at all.
    const bare = !connected && host.events().items.length === 0
    if (bare !== !invite.hidden && root.contains(document.activeElement) && document.activeElement !== title) title.focus()
    invite.hidden = !bare
    agenda.hidden = add.hidden = bare
    sync.hidden = synced.hidden = !connected
    later.hidden = connected
    if (bare) return

    const now = new Date()
    const today = host.today()
    const day = host.selected()
    const next = upcoming(host.agenda, today, now)
    // Today's timeline is above, so the list leaves out what is over and what already leads.
    let groups = next.groups
      .map((g) => ({ ...g, entries: g.entries.filter((e) => e !== next.lead && e.state !== 'past') }))
      .filter((g) => g.entries.length > 0)
    backToToday.hidden = day === today
    if (day === today) {
      const { lead: first } = next
      leading = first?.item ?? null
      if (first) say(first.state === 'now' ? 'Now' : 'Next', first.item.title, whenText(first, today, now), first.state === 'now')
      else say('Clear', 'Nothing planned', 'Your next 30 days are wide open.', false)
    } else {
      const entries = dayEntries(host.agenda, day)
      const count = entries.length
      leading = null
      say(formatDate(day), dayName(day, today), count === 0 ? 'Nothing planned' : count === 1 ? '1 event' : `${count} events`, false)
      groups = [{ day, entries }, ...next.groups.filter((g) => g.day !== day)].filter((g) => g.entries.length > 0)
    }
    change.hidden = !leading?.own
    showStatus()

    const print = JSON.stringify([today, day, groups])
    if (print === printed) return
    const sameDay = printed.startsWith(JSON.stringify([today, day]).slice(0, -1))
    printed = print
    const { scrollTop } = list
    list.replaceChildren(...groups.map((g) => h('section', { class: 'events-day' },
      h('h3', {}, dayName(g.day, today), h('span', {}, formatDate(g.day))),
      h('ul', {}, ...g.entries.map(row)))))
    list.scrollTop = sameDay ? scrollTop : 0
    if (!sameDay) surface([...list.querySelectorAll('h3, li')].slice(0, 12), 80)
  }

  /** "In 25 min" has to stay true, so look again on the minute while the window can be seen. */
  function everyMinute(): void {
    clearTimeout(clock)
    if (document.hidden) return
    clock = setTimeout(() => { refresh(); everyMinute() }, 60_050 - (Date.now() % 60_000))
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh()
    everyMinute()
  })

  refresh()
  everyMinute()
  if (!invite.hidden) surface(invite.children, 80, 60)
  return {
    refresh(change) {
      if (change === 'day' || change === 'events' || change === 'feeds' || change === 'selected') refresh()
    },
  }
}
