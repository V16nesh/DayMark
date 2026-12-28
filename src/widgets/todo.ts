import './kit/kit.css'
import './todo.css'
import { addTodo, clearDone, MAX_TODO_LENGTH, moveTodo, removeTodo, renameTodo, toggleTodo } from '../core/todos'
import type { CreateWidget } from '../shared/host'
import type { Todo } from '../shared/types'
import { arrange, confirmButton, editable, h, icon } from './kit/dom'
import { animate, glide, leave, surface } from './kit/motion'

interface Row { el: HTMLElement; grip: HTMLButtonElement; update(todo: Todo): void; strike(animated: boolean): void }

export const create: CreateWidget = (root, host) => {
  const count = h('span', { class: 'kit-aside', attrs: { role: 'status' } })
  const clear = h('button', { type: 'button', class: 'kit-plain todo-clear' }, 'Clear finished')
  const field = h('input', { type: 'text', ariaLabel: 'New to-do', placeholder: 'Add something to do', maxLength: MAX_TODO_LENGTH, autocomplete: 'off' })
  const add = h('form', { class: 'todo-add' }, field)
  const list = h('ul', { class: 'todo-list kit-scroll' })
  const empty = h('div', { class: 'todo-empty' }, h('p', { class: 'kit-headline' }, 'Nothing to do'))
  root.append(h('div', { class: 'kit' },
    h('div', { class: 'kit-head' }, h('h2', { class: 'kit-title' }, 'To-do'), clear, count), add, list, empty))

  const rows = new Map<string, Row>()
  const elements = () => [...rows.values()].map((r) => r.el)
  let dragging = false

  add.addEventListener('submit', (e) => {
    e.preventDefault()
    const next = addTodo(host.todos(), field.value)
    if (next === host.todos()) return
    host.setTodos(next)
    field.value = ''
    host.cue('tap')
    refresh()
    const { el } = rows.get(next.items.at(-1)!.id)!
    el.scrollIntoView({ block: 'nearest' })
    surface([el])
  })

  clear.addEventListener('click', () => {
    host.cue('tap')
    field.focus()
    const finished = host.todos().items.filter((t) => t.done).map((t) => rows.get(t.id)!.el)
    let waiting = finished.length
    for (const el of finished) {
      leave(el, () => {
        if (--waiting > 0) return
        glide(elements().filter((r) => !finished.includes(r)), () => {
          host.setTodos(clearDone(host.todos()))
          refresh()
        })
      })
    }
  })

  function makeRow(id: string): Row {
    const tick = h('button', { type: 'button', class: 'todo-tick', attrs: { role: 'checkbox' } }, h('span', { class: 'todo-box' }), icon('tick'))
    const text = h('button', { type: 'button', class: 'todo-text' })
    const words = h('span')
    text.append(words)
    const edit = h('input', { type: 'text', class: 'todo-edit', ariaLabel: 'Change to-do', maxLength: MAX_TODO_LENGTH })
    const strokes = h('span', { class: 'todo-strokes', ariaHidden: 'true' })
    const body = h('div', { class: 'todo-body' }, text, edit, strokes)
    const grip = h('button', { type: 'button', class: 'kit-quiet todo-grip', title: 'Drag to reorder, or use the arrow keys' }, icon('grip'))
    const tools = h('span', { class: 'todo-tools' })
    const row = h('li', { class: 'todo-row' }, tick, body, tools)
    let current: Todo

    /** A thin line through every line of text, drawn one after another. */
    function strike(animated: boolean): void {
      strokes.replaceChildren()
      if (!current.done || text.hidden) return
      const origin = strokes.getBoundingClientRect()
      const lines = [...words.getClientRects()].filter((r) => r.width > 0)
      lines.forEach((r, i) => {
        const stroke = h('i')
        Object.assign(stroke.style, {
          left: `${r.left - origin.left}px`, width: `${r.width}px`, top: `${r.top - origin.top + r.height * 0.54}px`,
        })
        strokes.append(stroke)
        if (animated) {
          animate(stroke, [{ transform: 'scaleX(0)' }, { transform: 'none' }],
            { duration: 150 + r.width * 0.9, delay: i * 170, easing: 'cubic-bezier(0.4, 0.1, 0.3, 1)' })
        }
      })
    }

    editable(text, edit, () => current.text, (value) => {
      host.setTodos(renameTodo(host.todos(), id, value))
      refresh()
      strike(false)
    })
    text.addEventListener('click', () => strike(false))
    tick.addEventListener('click', () => {
      host.setTodos(toggleTodo(host.todos(), id, host.today()))
      refresh()
      strike(true)
      if (!current.done) return host.cue('untick')
      const finished = host.todos().items.every((t) => t.done)
      host.cue(finished ? 'done' : 'tick')
      host.sparks(tick, finished ? 60 : 8)
    })
    grip.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
      if (!step) return
      e.preventDefault()
      const at = host.todos().items.findIndex((t) => t.id === id)
      move(id, at + step)
      grip.focus()
      row.scrollIntoView({ block: 'nearest' })
    })
    grip.addEventListener('pointerdown', (e) => drag(e, id, row, grip))

    const remove = () => {
      const next = (row.nextElementSibling ?? row.previousElementSibling)?.querySelector<HTMLElement>('.todo-tick')
      row.inert = true
      leave(row, () => {
        glide(elements().filter((r) => r !== row), () => {
          host.setTodos(removeTodo(host.todos(), id))
          refresh()
        })
        ;(next ?? field).focus()
      })
    }

    return {
      el: row, grip, strike,
      update(todo) {
        if (current?.text !== todo.text) {
          words.textContent = tick.ariaLabel = todo.text
          text.ariaLabel = `Change ${todo.text}`
          grip.ariaLabel = `Move ${todo.text}`
          tools.replaceChildren(confirmButton(`Remove ${todo.text}`, 'Remove?', remove), grip)
        }
        current = todo
        tick.ariaChecked = String(todo.done)
        row.classList.toggle('todo-done', todo.done)
        if (!todo.done) strokes.replaceChildren()
      },
    }
  }

  function move(id: string, index: number): void {
    const next = moveTodo(host.todos(), id, index)
    if (next === host.todos()) return
    glide(elements(), () => {
      host.setTodos(next)
      refresh()
    })
  }

  function drag(e: PointerEvent, id: string, row: HTMLElement, grip: HTMLElement): void {
    if (e.button !== 0 || dragging) return
    dragging = true
    e.preventDefault()
    grip.focus({ preventScroll: true })
    grip.setPointerCapture(e.pointerId)
    const all = [...list.children] as HTMLElement[]
    const from = all.indexOf(row)
    const tops = all.map((el) => el.offsetTop)
    const height = row.offsetHeight
    const startScroll = list.scrollTop
    let to = from
    row.classList.add('todo-held')
    for (const el of all) if (el !== row) el.classList.add('todo-shift')

    const onMove = (ev: PointerEvent) => {
      const box = list.getBoundingClientRect()
      if (ev.clientY < box.top + 24) list.scrollTop -= 8
      else if (ev.clientY > box.bottom - 24) list.scrollTop += 8
      const lowest = tops[all.length - 1] + all[all.length - 1].offsetHeight - height
      const at = Math.max(tops[0], Math.min(lowest, tops[from] + ev.clientY - e.clientY + list.scrollTop - startScroll))
      row.style.transform = `translateY(${at - tops[from]}px)`
      const middle = at + height / 2
      to = all.filter((el, i) => i !== from && tops[i] + el.offsetHeight / 2 < middle).length
      all.forEach((el, i) => {
        if (i === from) return
        const shift = i > from && i <= to ? -height : i < from && i >= to ? height : 0
        el.style.transform = shift ? `translateY(${shift}px)` : ''
      })
    }
    const onEnd = (ev: PointerEvent) => {
      grip.removeEventListener('pointermove', onMove)
      grip.removeEventListener('pointerup', onEnd)
      grip.removeEventListener('pointercancel', onEnd)
      dragging = false
      // Measured where they are now, so everything settles from there.
      glide(all, () => {
        row.classList.remove('todo-held')
        for (const el of all) {
          el.classList.remove('todo-shift')
          el.style.transform = ''
        }
        if (ev.type === 'pointerup') host.setTodos(moveTodo(host.todos(), id, to))
        refresh()
      })
      grip.focus({ preventScroll: true })
    }
    grip.addEventListener('pointermove', onMove)
    grip.addEventListener('pointerup', onEnd)
    grip.addEventListener('pointercancel', onEnd)
  }

  function refresh(): void {
    // The list must not change under the pointer. The end of the drag refreshes it.
    if (dragging) return
    const { items } = host.todos()
    for (const id of [...rows.keys()]) if (!items.some((t) => t.id === id)) rows.delete(id)
    for (const todo of items) {
      const isNew = !rows.has(todo.id)
      if (isNew) rows.set(todo.id, makeRow(todo.id))
      rows.get(todo.id)!.update(todo)
    }
    arrange(list, items.map((t) => rows.get(t.id)!.el))
    const open = items.filter((t) => !t.done).length
    const text = items.length === 0 ? '' : open === 0 ? 'All done' : `${open} left`
    if (count.textContent !== text) count.textContent = text
    clear.hidden = open === items.length
    list.hidden = items.length === 0
    empty.hidden = items.length > 0
  }

  // The lines follow the text when the widget changes size.
  new ResizeObserver(() => { for (const row of rows.values()) row.strike(false) }).observe(list)
  refresh()
  surface([add, empty, ...list.children], 80, 45)
  return {
    refresh(change) {
      if (change === 'todos') {
        refresh()
        for (const row of rows.values()) row.strike(false)
      }
    },
  }
}
