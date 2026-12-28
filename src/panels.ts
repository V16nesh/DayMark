import { standIn } from './standIn'

/** The glass windows over the dashboard: one at a time, and everything behind them waits. */
export function panels(veil: HTMLElement, behind: HTMLElement[], changed: () => void) {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let current: HTMLElement | null = null
  let before: HTMLElement | null = null

  function move(el: HTMLElement, open: boolean): Promise<unknown> {
    if (still.matches) return Promise.resolve()
    const shift = getComputedStyle(el).getPropertyValue('--from') || 'translateY(16px) scale(0.98)'
    return el.animate(el === veil ? { opacity: [0, 1] } : { opacity: [0, 1], transform: [shift, 'none'] }, {
      duration: open ? 380 : 170, easing: open ? 'cubic-bezier(0.2, 0.9, 0.25, 1)' : 'ease-in', fill: 'both', direction: open ? 'normal' : 'reverse',
    }).finished.catch(() => {})
  }
  const clear = (el: HTMLElement) => el.getAnimations().forEach((a) => a.cancel())

  const all = {
    current: () => current,
    /** @param focus gets the keyboard; otherwise the first button does. */
    show(el: HTMLElement, focus?: HTMLElement | null): void {
      if (current === el) return
      if (current) current.hidden = true
      else {
        before = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
        clear(veil)
        veil.hidden = false
        void move(veil, true)
      }
      current = el
      for (const b of behind) b.inert = true
      clear(el)
      el.hidden = false
      ;(focus ?? el.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
      void move(el, true)
      changed()
    },
    hide(): void {
      const el = current
      if (!el) return
      current = null
      for (const b of behind) b.inert = false
      // Saving may have rebuilt the page behind.
      if (before) (before.isConnected ? before : standIn(before))?.focus({ preventScroll: true })
      changed()
      void Promise.all([move(el, false), move(veil, false)]).then(() => {
        if (current !== el) el.hidden = true
        if (!current) veil.hidden = true
      })
    },
  }
  veil.addEventListener('click', all.hide)
  return all
}
