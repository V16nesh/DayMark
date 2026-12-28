import { expect, it } from 'vitest'
import { emptyEvents, saveEvent } from '../../src/core/events'
import { addWorkout, emptyFitness } from '../../src/core/fitness'
import { addHabit, emptyHabits } from '../../src/core/habits'
import { addMedicine, emptyHealth } from '../../src/core/health'
import { newId } from '../../src/core/ids'
import { addTodo, emptyTodos } from '../../src/core/todos'

it('never gives the same id on two computers that start from the same data', () => {
  const day = '2027-01-14'
  const make: Record<string, () => string> = {
    h: () => addHabit(emptyHabits(), 'Read', day).habits[0].id,
    t: () => addTodo(emptyTodos(), 'Read').items[0].id,
    e: () => saveEvent(emptyEvents(), { title: 'Read', day }).items[0].id,
    w: () => addWorkout(emptyFitness(), { day, kind: 'run', minutes: 30, effort: 2, note: '' }).workouts[0].id,
    m: () => addMedicine(emptyHealth(), { name: 'Iron', dose: '', times: ['08:00'], remind: true }, day).medicines[0].id,
  }
  for (const [letter, one] of Object.entries(make)) {
    const [here, there] = [one(), one()]
    expect(here).toMatch(new RegExp(`^${letter}[0-9a-z]{12}$`))
    expect(there).not.toBe(here)
  }
  expect(new Set(Array.from({ length: 20_000 }, () => newId('x'))).size).toBe(20_000)
})

it('keeps the counted ids that are already saved', () => {
  const old = { items: [{ id: 't1', text: 'a', done: false, doneOn: null }] }
  expect(addTodo(old, 'b').items[0]).toBe(old.items[0])
})
