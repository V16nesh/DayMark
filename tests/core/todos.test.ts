import { describe, expect, it } from 'vitest'
import {
  addTodo, clearDone, emptyTodos, MAX_TODO_LENGTH, moveTodo, parseTodos, removeTodo, renameTodo, toggleTodo,
} from '../../src/core/todos'
import type { TodoData } from '../../src/shared/types'

const today = '2026-12-24'
const id = (data: TodoData, n: number) => data.items[n].id
const list = (...texts: string[]) => texts.reduce(addTodo, emptyTodos())
const order = (data: { items: { text: string }[] }) => data.items.map((t) => t.text).join('')

describe('to-dos', () => {
  it('adds tidy text to the end and ignores blanks', () => {
    const data = addTodo(list('a'), '  buy   milk ')
    expect(data.items[1]).toEqual({ id: expect.stringMatching(/^t./), text: 'buy milk', done: false, doneOn: null })
    expect(addTodo(data, ' \n ')).toBe(data)
    expect(addTodo(data, 'x'.repeat(999)).items[2].text).toHaveLength(MAX_TODO_LENGTH)
  })

  it('ticks with the date, unticks without it, and leaves the original alone', () => {
    const data = list('a')
    const done = toggleTodo(data, id(data, 0), today)
    expect(done.items[0]).toMatchObject({ done: true, doneOn: today })
    expect(toggleTodo(done, id(data, 0), today)).toEqual(data)
    expect(data.items[0].done).toBe(false)
  })

  it('moves items to an exact place', () => {
    const data = list('a', 'b', 'c', 'd')
    expect(order(moveTodo(data, id(data, 0), 2))).toBe('bcad')
    expect(order(moveTodo(data, id(data, 3), 0))).toBe('dabc')
    expect(order(moveTodo(data, id(data, 1), 99))).toBe('acdb')
    expect(order(moveTodo(data, id(data, 1), -5))).toBe('bacd')
    expect(moveTodo(data, id(data, 1), 1)).toBe(data)
  })

  it('renames, removes and clears finished ones', () => {
    const all = list('a', 'b', 'c')
    const data = toggleTodo(all, id(all, 1), today)
    expect(order(renameTodo(data, id(data, 0), 'z'))).toBe('zbc')
    expect(order(removeTodo(data, id(data, 0)))).toBe('bc')
    expect(order(clearDone(data))).toBe('ac')
  })

  it('returns the same object when there is nothing to do', () => {
    const data = list('a')
    for (const same of [renameTodo(data, id(data, 0), ' '), renameTodo(data, id(data, 0), 'a'), toggleTodo(data, 'x', today),
      removeTodo(data, 'x'), moveTodo(data, 'x', 0), clearDone(data)]) expect(same).toBe(data)
  })

  it('repairs saved data', () => {
    const good = { id: 't1', text: 'a', done: true, doneOn: today }
    expect(parseTodos(undefined)).toEqual({ items: [] })
    expect(parseTodos({ items: [good, good, null, { id: 't2', text: '' }, { id: 't3', text: 'b', done: 'yes', doneOn: 'x' }] }))
      .toEqual({ items: [good, { id: 't3', text: 'b', done: false, doneOn: null }] })
  })
})
