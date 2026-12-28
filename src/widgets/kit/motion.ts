/*
 * Calm movement. Every animation here is finite, and none leaves anything
 * running or any style behind once it ends.
 */
const still = matchMedia('(prefers-reduced-motion: reduce)')

const SETTLE = 'cubic-bezier(0.16, 1, 0.3, 1)'

export function animate(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  return still.matches ? null : el.animate(frames, { easing: SETTLE, fill: 'backwards', ...options })
}

/** Fades in with a small rise, one after another. */
export function surface(elements: Iterable<Element>, delay = 0, step = 32): void {
  let i = 0
  for (const el of elements) {
    animate(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 480, delay: delay + Math.min(i++, 12) * step })
  }
}

/** A small press and release, for something just finished. */
export function press(el: Element): void {
  animate(el, [{ transform: 'scale(0.8)' }, { transform: 'scale(1.06)', offset: 0.5 }, { transform: 'none' }],
    { duration: 420, easing: 'ease-out' })
}

/** Runs a change that moves elements around, then glides each one from where it was. */
export function glide(elements: Iterable<HTMLElement>, change: () => void): void {
  const before = new Map([...elements].map((el) => [el, el.getBoundingClientRect().top]))
  change()
  for (const [el, top] of before) {
    const moved = el.isConnected ? top - el.getBoundingClientRect().top : 0
    if (moved) animate(el, [{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 320 })
  }
}

/** Calls back once the element has faded out. If it is still there after that, it can be seen again. */
export function leave(el: Element, then: () => void): void {
  const fade = animate(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.96)' }],
    { duration: 170, easing: 'ease-in', fill: 'both' })
  if (!fade) return then()
  const end = () => { then(); fade.cancel() }
  fade.finished.then(end, end)
}
