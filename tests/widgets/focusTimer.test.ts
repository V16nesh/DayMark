import { describe, expect, it } from 'vitest'
import { focused, pause, readout, ready, remaining, start, untouched } from '../../src/widgets/focusTimer'

const MIN = 60_000

describe('focus timer', () => {
  it('counts from the clock, however late it is asked', () => {
    const t = start(ready('work', 25), 1000)
    expect(remaining(t, 1000)).toBe(25 * MIN)
    expect(remaining(t, 1000 + 10 * MIN)).toBe(15 * MIN)
    expect(remaining(t, 1000 + 500 * MIN)).toBe(0)
  })

  it('keeps what is left through a pause of any length', () => {
    const paused = pause(start(ready('work', 25), 0), 5 * MIN)
    expect(remaining(paused, 999 * MIN)).toBe(20 * MIN)
    expect(untouched(paused)).toBe(false)
    expect(remaining(start(paused, 1000 * MIN), 1001 * MIN)).toBe(19 * MIN)
  })

  it('does not grow when the clock is set back', () => {
    expect(remaining(start(ready('work', 25), 100 * MIN), 0)).toBe(25 * MIN)
  })

  it('does not start twice', () => {
    const t = start(ready('work', 25), 0)
    expect(start(t, 5 * MIN)).toBe(t)
  })

  it('credits whole minutes of focus and nothing for a break', () => {
    expect(focused(start(ready('work', 25), 0), 7.9 * MIN)).toBe(7)
    expect(focused(start(ready('work', 25), 0), 80 * MIN)).toBe(25)
    expect(focused(start(ready('break', 5), 0), 5 * MIN)).toBe(0)
  })

  it('reads like a clock', () => {
    expect([25 * MIN, 25 * MIN - 1, 59_000, 1, 0, 90 * MIN].map(readout)).toEqual(['25:00', '25:00', '0:59', '0:01', '0:00', '90:00'])
  })
})
