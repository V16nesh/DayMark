import { addDays, parseKey } from '../core/calendar'
import { formatDate, formatMonth } from '../core/format'
import {
  activeRegulars, balanceOn, forgetBalance, readBalance, setBalance, addEntry, addGoal, addRegular, changeEntry, changeRegular, leftPerDay, MAX_TEXT, monthItems, monthStart,
  monthSums, monthTotals, putAside, readAmount, removeEntry, removeGoal, removeRegular, setBudget, setCurrency, SPENDING,
  type MoneyItem,
} from '../core/money'
import type { CreateWidget } from '../shared/host'
import type { DayKey, MoneyCategory, MoneyGoal, MoneyRegular } from '../shared/types'
import { confirmButton, h, noteLine } from '../widgets/kit/dom'
import { press, surface } from '../widgets/kit/motion'
import { art, bars, button, card, choices, dayName, fill, keptWhere, PEN, stepper, sums, type Row } from './log'
import './money.css'

/* Shows what was entered. No advice, and no judging of what somebody spends. */

const LOOKS: Record<MoneyCategory, [label: string, drawing: string]> = {
  food: ['Groceries', '<path d="M4 10h16l-1.500 8.500a1.500 1.500 0 0 1-1.500 1.300H7a1.500 1.500 0 0 1-1.500-1.300zM8 10l3-6M16 10l-3-6M9.500 13.500v3M14.500 13.500v3"/>'],
  eatout: ['Eating out', '<path d="M7 4v16M4.500 4v4a2.500 2.500 0 0 0 5 0V4M17 20v-6h-2.500V8c0-2.500 1-4 2.500-4z"/>'],
  home: ['Home', '<path d="m4 11 8-6.500 8 6.500M6 9.500V19.500h12V9.500M10 19.500V14h4v5.500"/>'],
  transport: ['Transport', '<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M8 17v2.500M16 17v2.500M8.500 14h.010M15.500 14h.010"/>'],
  shopping: ['Shopping', '<path d="M6 8.500h12l1 11.500H5zM9 10.500V7a3 3 0 0 1 6 0v3.500"/>'],
  health: ['Health', '<path d="M12 20C5 15.500 3.500 12 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3-1.500 6.500-8.500 11z"/>'],
  fun: ['Fun', '<path d="M4 7.500h16v3a1.800 1.800 0 0 0 0 3.500v3H4v-3a1.800 1.800 0 0 0 0-3.500zM14 7.500v2M14 11.500v1.500M14 15v2"/>'],
  other: ['Other', '<circle cx="12" cy="12" r="8.500"/><path d="M8.300 12h.010M12 12h.010M15.700 12h.010"/>'],
  income: ['Received', '<path d="M12 4v10M8 10.500l4 4 4-4M4.500 15v3.500A1.500 1.500 0 0 0 6 20h12a1.500 1.500 0 0 0 1.500-1.500V15"/>'],
}
const CURRENCIES = ['EUR', 'USD', 'GBP', 'INR', 'CHF', 'AUD', 'CAD', 'SGD', 'LKR', 'MYR', 'AED', 'JPY', 'CNY', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'TRY']
const MONTHS = 6
const FIRST_ROWS = 10
const NO_AMOUNT = 'Please enter an amount, such as 12.50.'
const names = new Intl.DisplayNames(undefined, { type: 'currency' })

export const create: CreateWidget = (root, host) => {
  const data = () => host.money()
  const formats = new Map<string, Intl.NumberFormat>()
  /** An amount in the user's currency. Whole ones without ",00". */
  const money = (cents: number): string => {
    const { currency } = data()
    if (!formats.has(currency)) formats.set(currency, new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', trailingZeroDisplay: 'stripIfInteger' }))
    return formats.get(currency)!.format(cents / 100)
  }
  /** Without the symbol and in digits readAmount() knows, to go back into a field. */
  const plain = (cents: number) => new Intl.NumberFormat(undefined, { numberingSystem: 'latn', useGrouping: false, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)
  const symbol = () => new Intl.NumberFormat(undefined, { style: 'currency', currency: data().currency, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency')!.value
  const amountField = (label: string, value = '') =>
    h('input', { type: 'text', inputMode: 'decimal', ariaLabel: label, placeholder: 'Amount', autocomplete: 'off', maxLength: 16, value })

  // ---- the month that is shown -------------------------------------------------------
  /** How many months back. 0 is this one, also after it has changed. */
  let back = 0
  const month = () => monthStart(host.today(), -back)
  const monthName = (day: DayKey) => {
    const [year, number] = parseKey(day)!
    return `${formatMonth(number)}${year === parseKey(host.today())![0] ? '' : ` ${year}`}`
  }
  const lastDay = () => addDays(monthStart(month(), 1), -1)
  const which = stepper('One month earlier', 'One month later', (d) => {
    if (back - d < 0) return
    back -= d
    shown = FIRST_ROWS
    draw()
  }, true)
  which.el.classList.add('money-month')
  const currency = h('select', { ariaLabel: 'Currency', title: 'Currency. Amounts are not converted.' })
  currency.addEventListener('change', () => {
    host.setMoney(setCurrency(data(), currency.value))
    host.cue('tap')
  })
  function showCurrency(): void {
    const codes = CURRENCIES.includes(data().currency) ? CURRENCIES : [data().currency, ...CURRENCIES]
    if (currency.options.length !== codes.length) currency.replaceChildren(...codes.map((c) => h('option', { value: c }, `${c}, ${names.of(c) ?? c}`)))
    currency.value = data().currency
  }

  // ---- entering ---------------------------------------------------------------------
  type Spending = Exclude<MoneyCategory, 'income'>
  const fresh = () => ({ id: null as string | null, income: false, category: (data().entries.findLast((e) => e.category !== 'income')?.category ?? 'food') as Spending, day: null as DayKey | null })
  /** `day` is null for today, so it stays today past midnight. */
  let form: ReturnType<typeof fresh> = { id: null, income: false, category: 'food', day: null }
  const formDay = () => form.day ?? host.today()

  const direction = choices('Spent or received', [{ value: false, label: 'Spent' }, { value: true, label: 'Received' }], (income) => { form.income = income; showForm() })
  const sign = h('span', { class: 'money-sign', ariaHidden: 'true' })
  const amount = amountField('Amount')
  amount.placeholder = '0'
  const kinds = choices('What for?', SPENDING.map((c) => ({ value: c as Spending, label: LOOKS[c][0], drawing: LOOKS[c][1] })), (category) => { form.category = category; showForm() })
  kinds.el.classList.add('log-tiles')
  const when = stepper('One day earlier', 'One day later', (d) => {
    if (d > 0 && formDay() >= host.today()) return
    const day = addDays(formDay(), d)
    form.day = day === host.today() ? null : day
    showForm()
  }, true)
  const note = h('input', { type: 'text', ariaLabel: 'Note', placeholder: 'Note, if you like', maxLength: MAX_TEXT, autocomplete: 'off' })
  const submit = h('button', { type: 'submit', class: 'log-action' })
  const cancel = button('Cancel', 'log-second', () => { stopChanging(); amount.focus() })
  const problem = noteLine()
  const entry = h('form', { class: 'money-form' },
    h('div', { class: 'log-line money-top' }, h('label', { class: 'money-amount' }, sign, amount), direction.el),
    kinds.el, h('div', { class: 'log-line' }, when.el, note), problem.el, h('div', { class: 'log-line money-last' }, cancel, submit))
  const entryCard = card('money-entry', 'What did you spend?', null, entry)
  const entryTitle = entryCard.querySelector('h2')!
  amount.addEventListener('input', () => { if (problem.el.textContent) problem.say(''); showForm() })

  function showForm(): void {
    direction.mark(form.income)
    kinds.mark(form.category)
    kinds.el.hidden = form.income
    sign.textContent = symbol()
    when.show(dayName(formDay(), host.today()), true, formDay() < host.today())
    entryTitle.textContent = form.id ? 'Change this entry' : form.income ? 'What did you receive?' : 'What did you spend?'
    const cents = readAmount(amount.value)
    submit.textContent = form.id ? 'Save' : cents === null ? 'Add' : `Add ${money(cents)}`
    cancel.hidden = form.id === null
  }
  function stopChanging(): void {
    form = fresh()
    amount.value = note.value = ''
    problem.say('')
    showForm()
  }
  entry.addEventListener('submit', (e) => {
    e.preventDefault()
    const cents = readAmount(amount.value)
    if (cents === null) {
      problem.say(NO_AMOUNT, true)
      return amount.focus()
    }
    const { id } = form
    const day = formDay()
    const next = { day, cents, category: form.income ? 'income' as const : form.category, note: note.value }
    // Show the month it went into.
    const [now, then] = [parseKey(host.today())!, parseKey(day)!]
    back = Math.max(0, (now[0] - then[0]) * 12 + now[1] - then[1])
    host.setMoney(id ? changeEntry(data(), id, next) : addEntry(data(), next))
    host.cue('tick')
    press(submit)
    if (!id) {
      const el = rows.get(data().entries.at(-1)!.id)?.el
      if (el) surface([el])
    }
    stopChanging()
    amount.focus()
  })

  // ---- the balance --------------------------------------------------------------------
  const balanceBig = h('p', { class: 'log-big money-balance', attrs: { role: 'status' } })
  const balanceText = h('p', { class: 'log-aside' })
  const balancePlace = h('div', { class: 'money-balance-act' })
  const balanceButton = button('', 'log-second', () => {
    const field = amountField('What you have right now', data().balance ? plain(balanceOn(data(), host.today())!.now) : '')
    const say = noteLine()
    const close = () => { balancePlace.replaceChildren(balanceButton); showBalance(); balanceButton.focus() }
    const ask = h('form', { class: 'log-line' }, field, h('button', { type: 'submit', class: 'log-action' }, 'Save'),
      data().balance ? button('No balance', 'log-second', () => { host.setMoney(forgetBalance(data())); host.cue('untick'); close() }) : null,
      button('Cancel', 'log-second', close), say.el)
    ask.addEventListener('submit', (e) => {
      e.preventDefault()
      const cents = readBalance(field.value)
      if (cents === null) return say.say('Please enter an amount, such as 1500 or -20.', true)
      host.setMoney(setBalance(data(), cents, host.today()))
      host.cue('tick')
      close()
    })
    balancePlace.replaceChildren(ask)
    surface([ask])
    field.focus()
    field.select()
  })
  balancePlace.append(balanceButton)
  const balanceCard = h('section', { class: 'glass log-card money-balance-card', ariaLabel: 'Balance' },
    h('div', {}, h('h2', {}, 'Balance'), balanceBig, balanceText), balancePlace)

  function showBalance(): void {
    const balance = balanceOn(data(), host.today())
    balanceBig.hidden = !balance
    balanceButton.textContent = balance ? 'Correct it' : 'Enter your balance'
    if (!balance) balanceText.textContent = 'Enter once how much you have right now. Everything you add from then on changes it by itself.'
    else {
      balanceBig.textContent = money(balance.now)
      balanceText.textContent = balance.later === balance.now ? 'What you have now, from everything you entered.'
        : `${money(balance.later)} at the end of the month, after the regular payments still to come.`
    }
  }

  // ---- the month ----------------------------------------------------------------------
  const spent = h('p', { class: 'log-big money-spent' })
  const track = h('div', { class: 'money-track', attrs: { role: 'img' } }, h('i'), h('i'))
  const left = h('p', { class: 'money-left' })
  const facts = h('dl', { class: 'money-facts' })
  const budgetPlace = h('div', { class: 'log-line money-budget' })
  const monthCard = card('money-now', '', null, spent, track, left, facts, budgetPlace)
  const monthTitle = monthCard.querySelector('h2')!
  const budgetText = h('span', { class: 'log-label' })
  const budgetButton = button('', 'log-second', () => {
    const field = amountField('Budget for a month', data().budget === null ? '' : plain(data().budget!))
    const say = noteLine()
    const close = () => { budgetPlace.replaceChildren(budgetText, budgetButton); showMonth(); budgetButton.focus() }
    const ask = h('form', { class: 'log-line' }, field, h('button', { type: 'submit', class: 'log-action' }, 'Save'),
      data().budget === null ? null : button('No budget', 'log-second', () => { host.setMoney(setBudget(data(), null)); host.cue('untick'); close() }),
      button('Cancel', 'log-second', close), say.el)
    ask.addEventListener('submit', (e) => {
      e.preventDefault()
      const cents = readAmount(field.value)
      if (cents === null) return say.say('Please enter an amount, such as 800.', true)
      host.setMoney(setBudget(data(), cents))
      host.cue('tick')
      close()
    })
    budgetPlace.replaceChildren(ask)
    surface([ask])
    field.focus()
  })
  budgetPlace.append(budgetText, budgetButton)

  function showMonth(): void {
    const [all, today] = [data(), host.today()]
    const sum = monthSums(all, month(), today)
    const { budget } = all
    monthTitle.textContent = back === 0 ? 'This month' : monthName(month())
    monthCard.ariaLabel = monthTitle.textContent
    spent.replaceChildren(money(sum.spent), h('small', {}, budget === null ? ' spent' : ` spent of ${money(budget)}`))
    track.hidden = budget === null
    const share = leftPerDay(all, today)
    if (budget !== null) {
      const most = Math.max(budget, sum.spent + sum.ahead)
      const [now, ahead] = [...track.children] as HTMLElement[]
      now!.style.width = `${(sum.spent / most) * 100}%`
      ahead!.style.width = `${(sum.ahead / most) * 100}%`
      track.ariaLabel = `${money(sum.spent)} spent of ${money(budget)}${sum.ahead ? `, ${money(sum.ahead)} still to come` : ''}`
      const rest = budget - sum.spent - sum.ahead
      left.textContent = rest < 0 ? `${money(-rest)} more than your budget`
        : back === 0 && share ? `${money(rest)} left, ${money(share.perDay)} a day until ${formatDate(lastDay())}` : `${money(rest)} left`
    }
    left.hidden = budget === null
    const fact = (label: string, value: string) => h('div', {}, h('dt', {}, label), h('dd', {}, value))
    facts.replaceChildren(
      ...(sum.ahead ? [fact('Still to come', money(sum.ahead))] : []),
      ...(sum.income ? [fact('Received', money(sum.income)), fact('Received minus spent', money(sum.income - sum.spent))] : []))
    facts.hidden = facts.childElementCount === 0
    budgetText.textContent = budget === null ? 'A budget shows what is left for each day.' : 'Your budget for a month'
    budgetButton.textContent = budget === null ? 'Set a budget' : 'Change'
    budgetButton.ariaLabel = budget === null ? 'Set a budget' : 'Change the budget'
  }

  // ---- by category, and the last months -------------------------------------------------
  const categoryList = h('ul', { class: 'log-sums money-sums' })
  const categoryCard = card('money-categories', 'Where it went', null, categoryList)
  const monthText = h('span', { class: 'log-aside' })
  let totals: ReturnType<typeof monthTotals> = []
  const sayMonth = (i: number | null) => {
    const one = totals[i ?? MONTHS - 1]
    if (one) monthText.textContent = `${monthName(one.month)}, ${money(one.cents)}`
  }
  const months = bars(MONTHS, sayMonth)
  const budgetLine = h('i', { class: 'log-goal-line' }, h('span', {}, 'Budget'))
  const monthsCard = card('money-months', 'Month by month', monthText, h('div', { class: 'log-plot' }, months.el, budgetLine))

  function showTotals(): void {
    const [all, today] = [data(), host.today()]
    categoryList.replaceChildren(...sums(monthSums(all, month(), today).byCategory.map(({ category, cents }) =>
      ({ drawing: LOOKS[category][1], name: LOOKS[category][0], value: cents, text: money(cents) })), 'Nothing spent in this month.'))
    totals = monthTotals(all, month(), today, MONTHS)
    const most = Math.max(1, (all.budget ?? 0) * 1.15, ...totals.map((t) => t.cents))
    months.show(totals.map((t, i) => ({ value: t.cents, text: '', label: formatMonth(parseKey(t.month)![1]).slice(0, 3), now: i === MONTHS - 1 })), most,
      `Spent each month. ${totals.map((t) => `${monthName(t.month)}: ${money(t.cents)}`).join(', ')}.`)
    budgetLine.hidden = all.budget === null
    budgetLine.style.setProperty('--at', String((all.budget ?? 0) / most))
    sayMonth(null)
  }

  // ---- the list ---------------------------------------------------------------------------
  const rows = new Map<string, Row<MoneyItem>>()
  const list = h('ul', { class: 'log-list' })
  const listCount = h('span', { class: 'log-aside' })
  let shown = FIRST_ROWS
  const older = button('Show more', 'log-second', () => { shown += 40; showList() })
  const listCard = card('log-list-card', 'Entries', listCount, list, older)

  function makeRow(item: MoneyItem): Row<MoneyItem> {
    const [drawing, title, about, sum] = [h('span', { class: 'log-row-art' }), h('span', { class: 'log-row-title' }), h('span', { class: 'log-aside' }), h('span', { class: 'money-row-sum' })]
    let current = item
    const change = h('button', { type: 'button', class: 'kit-quiet', title: 'Change' }, art(PEN))
    change.addEventListener('click', () => {
      host.cue('tap')
      if (current.regular) {
        openRegular(data().regulars.find((r) => r.id === current.id)!)
        return regularCard.scrollIntoView({ block: 'nearest' })
      }
      const { category, id, day } = current
      form = { id, income: category === 'income', category: category === 'income' ? fresh().category : category, day: day === host.today() ? null : day }
      amount.value = plain(current.cents)
      note.value = current.note
      showForm()
      entryCard.scrollIntoView({ block: 'nearest' })
      amount.focus()
      amount.select()
    })
    const remove = confirmButton('Remove entry', 'Remove?', () => {
      host.cue('untick')
      const near = (el.nextElementSibling ?? el.previousElementSibling)?.querySelector<HTMLElement>('button:not([hidden])')
      if (form.id === current.id) stopChanging()
      host.setMoney(removeEntry(data(), current.id))
      ;(near ?? amount).focus()
    })
    const el = h('li', { class: 'log-row' }, drawing, h('div', { class: 'log-row-words' }, title, about), sum, change, remove)
    return {
      el,
      update(i) {
        current = i
        const label = LOOKS[i.category][0]
        drawing.replaceChildren(art(LOOKS[i.category][1]))
        title.textContent = i.note || label
        about.textContent = [i.day > host.today() ? formatDate(i.day) : dayName(i.day, host.today()), i.note ? label : '', i.regular ? 'every month' : '', i.ahead ? 'still to come' : ''].filter(Boolean).join(' · ')
        sum.textContent = i.category === 'income' ? `+${money(i.cents)}` : money(i.cents)
        el.classList.toggle('ahead', i.ahead)
        change.ariaLabel = `Change ${title.textContent}, ${money(i.cents)}`
        // A regular payment is stopped in its own card. One that has ended can no longer be changed.
        remove.hidden = i.regular
        change.hidden = i.regular && !activeRegulars(data()).some((r) => r.id === i.id)
      },
    }
  }
  function showList(): void {
    const items = monthItems(data(), month(), host.today())
    fill(list, rows, items.slice(0, shown), (i) => i.key, makeRow)
    listCount.textContent = items.length === 0 ? 'Nothing in this month' : `${items.length} in ${monthName(month())}`
    older.hidden = items.length <= shown
  }

  // ---- regular payments ----------------------------------------------------------------------
  const newRegular = button('Add', 'log-second', () => openRegular(null))
  newRegular.ariaLabel = 'Add a regular payment'
  const regularPlace = h('div')
  const regularText = h('p', { class: 'log-aside' })
  const regularList = h('ul', { class: 'log-list' })
  const regularRows = new Map<string, Row<MoneyRegular>>()
  const regularCard = card('money-regulars', 'Every month', newRegular, regularPlace, regularText, regularList)

  function openRegular(old: MoneyRegular | null): void {
    let [category, day] = [old?.category ?? 'home' as MoneyCategory, old?.dayOfMonth ?? 1]
    const name = h('input', { type: 'text', ariaLabel: 'Name', placeholder: 'Name, such as rent', maxLength: MAX_TEXT, autocomplete: 'off', value: old?.name ?? '' })
    const field = amountField('Amount each month', old ? plain(old.cents) : '')
    const what = h('select', { ariaLabel: 'Category' }, ...[...SPENDING, 'income' as const].map((c) => h('option', { value: c }, LOOKS[c][0])))
    what.value = category
    what.addEventListener('change', () => { category = what.value as MoneyCategory })
    const dayStep = stepper('One day earlier in the month', 'One day later in the month', (d) => { day = Math.min(31, Math.max(1, day + d)); showDay() })
    const showDay = () => dayStep.show(day === 31 ? 'Last day' : `Day ${day}`, day > 1, day < 31)
    showDay()
    const say = noteLine()
    const ask = h('form', { class: 'log-form' }, h('div', { class: 'log-fields' }, name, field, what), dayStep.el,
      old ? h('p', { class: 'log-aside' }, 'Payments that are already over keep their old amount.') : null, say.el,
      h('div', { class: 'log-line' }, h('button', { type: 'submit', class: 'log-action' }, old ? 'Save' : 'Add it'), button('Cancel', 'log-second', () => closeRegular())))
    ask.addEventListener('submit', (e) => {
      e.preventDefault()
      const cents = readAmount(field.value)
      if (!name.value.trim()) { say.say('Please give it a name.', true); return name.focus() }
      if (cents === null) { say.say(NO_AMOUNT, true); return field.focus() }
      const regular = { name: name.value, cents, category, dayOfMonth: day }
      const next = old ? changeRegular(data(), old.id, regular, host.today()) : addRegular(data(), regular, host.today())
      if (next === data()) return say.say('The list is full. Stop one you no longer need first.', true)
      host.setMoney(next)
      host.cue('tick')
      closeRegular()
    })
    regularPlace.replaceChildren(ask)
    newRegular.hidden = true
    showRegulars()
    surface([ask])
    name.focus()
  }
  function closeRegular(): void {
    regularPlace.replaceChildren()
    newRegular.hidden = false
    showRegulars()
    newRegular.focus()
  }
  function regularRow({ id }: MoneyRegular): Row<MoneyRegular> {
    const [drawing, title, about, sum] = [h('span', { class: 'log-row-art' }), h('span', { class: 'log-row-title' }), h('span', { class: 'log-aside' }), h('span', { class: 'money-row-sum' })]
    const change = h('button', { type: 'button', class: 'kit-quiet', title: 'Change' }, art(PEN))
    change.addEventListener('click', () => { host.cue('tap'); openRegular(data().regulars.find((r) => r.id === id)!) })
    const stop = confirmButton('Stop this payment', 'Stop?', () => {
      host.cue('untick')
      host.setMoney(removeRegular(data(), id, host.today()))
      host.say('Stopped from now on. What was already paid stays.')
      closeRegular()
    })
    return {
      el: h('li', { class: 'log-row' }, drawing, h('div', { class: 'log-row-words' }, title, about), sum, change, stop),
      update(r) {
        drawing.replaceChildren(art(LOOKS[r.category][1]))
        title.textContent = r.name
        about.textContent = r.dayOfMonth === 31 ? 'on the last day' : `on day ${r.dayOfMonth}`
        sum.textContent = r.category === 'income' ? `+${money(r.cents)}` : money(r.cents)
        change.ariaLabel = `Change ${r.name}`
      },
    }
  }
  function showRegulars(): void {
    const active = activeRegulars(data())
    fill(regularList, regularRows, active, (r) => r.id, regularRow)
    const total = active.filter((r) => r.category !== 'income').reduce((sum, r) => sum + r.cents, 0)
    regularText.textContent = active.length ? `${money(total)} go out every month. They are counted on their day by themselves.` : 'Rent, phone, subscriptions, salary: enter them once, and they are counted every month.'
    const open = regularPlace.childElementCount > 0
    regularText.hidden = open
    regularList.hidden = open || active.length === 0
  }

  // ---- savings goals ------------------------------------------------------------------------
  const newGoal = button('Add', 'log-second', () => openGoal())
  newGoal.ariaLabel = 'Add a savings goal'
  const goalPlace = h('div')
  const goalText = h('p', { class: 'log-aside' }, 'Saving for something? Give it a name and an amount, and watch it fill up.')
  const goalList = h('ul', { class: 'money-goals' })
  const goalRows = new Map<string, Row<MoneyGoal>>()
  const goalCard = card('money-goal-card', 'Saving for', newGoal, goalPlace, goalText, goalList)

  function openGoal(): void {
    const name = h('input', { type: 'text', ariaLabel: 'Name', placeholder: 'What for?', maxLength: MAX_TEXT, autocomplete: 'off' })
    const field = amountField('Amount to save')
    const say = noteLine()
    const close = () => { goalPlace.replaceChildren(); newGoal.hidden = false; showGoals(); newGoal.focus() }
    const ask = h('form', { class: 'log-form' }, h('div', { class: 'log-fields' }, name, field), say.el,
      h('div', { class: 'log-line' }, h('button', { type: 'submit', class: 'log-action' }, 'Add it'), button('Cancel', 'log-second', close)))
    ask.addEventListener('submit', (e) => {
      e.preventDefault()
      const cents = readAmount(field.value)
      if (!name.value.trim()) { say.say('Please give it a name.', true); return name.focus() }
      if (cents === null) { say.say(NO_AMOUNT, true); return field.focus() }
      const next = addGoal(data(), name.value, cents)
      if (next === data()) return say.say('The list is full. Remove a goal first.', true)
      host.setMoney(next)
      host.cue('tick')
      close()
    })
    goalPlace.replaceChildren(ask)
    newGoal.hidden = true
    showGoals()
    surface([ask])
    name.focus()
  }
  function goalRow({ id }: MoneyGoal): Row<MoneyGoal> {
    const [title, about, bar] = [h('span', { class: 'log-row-title' }), h('span', { class: 'log-aside' }), h('i')]
    const field = amountField('Amount to put aside')
    const say = noteLine()
    const move = (way: 1 | -1) => {
      const cents = readAmount(field.value)
      if (cents === null) { say.say(NO_AMOUNT, true); return field.focus() }
      say.say('')
      const before = data().goals.find((g) => g.id === id)!
      host.setMoney(putAside(data(), id, way * cents))
      const reached = before.saved < before.target && data().goals.find((g) => g.id === id)!.saved >= before.target
      host.cue(reached ? 'done' : way > 0 ? 'tick' : 'untick')
      if (reached) host.sparks(title, 16)
      field.value = ''
    }
    const ask = h('form', { class: 'log-line' }, field, h('button', { type: 'submit', class: 'log-second' }, 'Put aside'), button('Take out', 'kit-plain', () => move(-1)))
    ask.addEventListener('submit', (e) => { e.preventDefault(); move(1) })
    const remove = confirmButton('Remove goal', 'Remove?', () => {
      host.cue('untick')
      host.setMoney(removeGoal(data(), id))
      newGoal.focus()
    })
    return {
      el: h('li', {}, h('div', { class: 'money-goal-head' }, h('div', { class: 'log-row-words' }, title, about), remove), h('div', { class: 'money-track', ariaHidden: 'true' }, bar), ask, say.el),
      update(g) {
        title.textContent = g.name
        about.textContent = g.saved >= g.target ? `${money(g.saved)}, all there` : `${money(g.saved)} of ${money(g.target)}, ${money(g.target - g.saved)} to go`
        bar.style.width = `${Math.min(1, g.saved / g.target) * 100}%`
        remove.title = `Remove ${g.name}`
      },
    }
  }
  function showGoals(): void {
    const { goals } = data()
    fill(goalList, goalRows, goals, (g) => g.id, goalRow)
    goalText.hidden = goals.length > 0 || goalPlace.childElementCount > 0
    goalList.hidden = goals.length === 0
  }

  // ---- all together -----------------------------------------------------------------------------
  const kept = h('p', { class: 'log-fine' })
  const side = h('div', { class: 'money-side' }, categoryCard, monthsCard)
  root.append(
    h('header', { class: 'page-head money-head' }, h('h1', {}, 'Money'), which.el, currency),
    h('div', { class: 'log money' }, balanceCard, entryCard, monthCard, listCard, side, regularCard, goalCard,
      kept))

  function draw(): void {
    const { entries, regulars } = data()
    const some = entries.length + regulars.length > 0
    listCard.hidden = side.hidden = !some
    which.show(back === 0 ? 'This month' : monthName(month()), true, back > 0)
    showCurrency()
    kept.textContent = `Daymark is not connected to a bank. It only knows what you enter. ${keptWhere(host.drive())}`
    showBalance()
    showForm()
    showMonth()
    if (some) {
      showTotals()
      showList()
    }
    showRegulars()
    showGoals()
  }

  let started = false
  return {
    refresh(change) {
      // A hidden page does nothing. It catches up when it is shown.
      if (host.page() !== 'money') return
      if (change === 'page') {
        back = 0
        shown = FIRST_ROWS
        if (!started) form = fresh()
        started = true
      }
      if (change === 'page' || change === 'money' || change === 'day' || change === 'drive') draw()
    },
  }
}
