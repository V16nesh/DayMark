/*
 * The countdown as plain data. What is left is always worked out from the end
 * time, so a sleeping computer or a late timer cannot make it wrong.
 */
export type Phase = 'work' | 'break'

export interface Timer {
  phase: Phase
  /** Whole length of this phase in ms. */
  length: number
  /** What is left in ms while it stands still. */
  left: number
  /** Clock time at which it ends, or null while it stands still. */
  endsAt: number | null
}

const MINUTE = 60_000

export const ready = (phase: Phase, minutes: number): Timer =>
  ({ phase, length: minutes * MINUTE, left: minutes * MINUTE, endsAt: null })

/** Never below zero, and never above the length if the clock is set back. */
export const remaining = (t: Timer, now: number): number =>
  t.endsAt === null ? t.left : Math.max(0, Math.min(t.length, t.endsAt - now))

export const start = (t: Timer, now: number): Timer => (t.endsAt === null ? { ...t, endsAt: now + t.left } : t)

export const pause = (t: Timer, now: number): Timer => ({ ...t, left: remaining(t, now), endsAt: null })

export const untouched = (t: Timer): boolean => t.endsAt === null && t.left === t.length

/** Whole minutes of focus so far. A break earns none. */
export const focused = (t: Timer, now: number): number =>
  t.phase === 'work' ? Math.floor((t.length - remaining(t, now)) / MINUTE) : 0

/** What the clock shows: it reads 25:00 at the start and 0:00 only at the very end. */
export function readout(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
