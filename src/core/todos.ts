import type { DayKey, Todo, TodoData } from '../shared/types'
import { parseKey } from './calendar'
import { newId } from './ids'

export const MAX_TODO_LENGTH = 200

export const emptyTodos = (): TodoData => ({ items: [] })

const tidy = (text: string) =>
  Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, MAX_TODO_LENGTH).join('').trimEnd()

const change = (data: TodoData, id: string, edit: (t: Todo) => Todo): TodoData =>
  data.items.some((t) => t.id === id) ? { items: data.items.map((t) => (t.id === id ? edit(t) : t)) } : data

/** Adds to the end. Blank text changes nothing. */
export function addTodo(data: TodoData, text: string): TodoData {
  const clean = tidy(text)
  if (!clean) return data
  return { items: [...data.items, { id: newId('t'), text: clean, done: false, doneOn: null }] }
}

export function renameTodo(data: TodoData, id: string, text: string): TodoData {
  const clean = tidy(text)
  const current = data.items.find((t) => t.id === id)
  if (!clean || !current || current.text === clean) return data
  return change(data, id, (t) => ({ ...t, text: clean }))
}

export const toggleTodo = (data: TodoData, id: string, today: DayKey): TodoData =>
  change(data, id, (t) => ({ ...t, done: !t.done, doneOn: t.done ? null : today }))

export const removeTodo = (data: TodoData, id: string): TodoData =>
  data.items.some((t) => t.id === id) ? { items: data.items.filter((t) => t.id !== id) } : data

/** Moves an item so that it ends up at this index. Out-of-range indexes go to the nearest end. */
export function moveTodo(data: TodoData, id: string, index: number): TodoData {
  const from = data.items.findIndex((t) => t.id === id)
  if (from < 0) return data
  const to = Math.max(0, Math.min(data.items.length - 1, Math.trunc(index)))
  if (to === from) return data
  const items = data.items.filter((t) => t.id !== id)
  items.splice(to, 0, data.items[from])
  return { items }
}

export const clearDone = (data: TodoData): TodoData =>
  data.items.some((t) => t.done) ? { items: data.items.filter((t) => !t.done) } : data

/** Keeps every item that makes sense, and drops the rest. */
export function parseTodos(raw: unknown): TodoData {
  const list = typeof raw === 'object' && raw !== null ? (raw as { items?: unknown }).items : null
  const items = new Map<string, Todo>()
  for (const item of Array.isArray(list) ? list : []) {
    const { id, text, done, doneOn } = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
    if (typeof id !== 'string' || !id || items.has(id) || typeof text !== 'string' || !tidy(text)) continue
    items.set(id, {
      id, text: tidy(text), done: done === true,
      doneOn: done === true && parseKey(doneOn) ? (doneOn as DayKey) : null,
    })
  }
  return { items: [...items.values()] }
}
