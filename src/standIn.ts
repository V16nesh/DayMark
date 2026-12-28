/*
 * Pages rebuild their elements when something changes. A button that had the keyboard is then
 * gone, although the same thing is still on the page. `data-focus` says what a button stands for:
 * 'item id|day' for an event, with `data-own` for one of the user's own, or '|day' for a day.
 */

/** The element that took the place of this one: the same event on this day, the same event elsewhere, or the day. */
export function standIn(gone: HTMLElement, within: ParentNode = document): HTMLElement | null {
  const { focus, own } = gone.dataset
  if (!focus) return null
  const all = [...within.querySelectorAll<HTMLElement>('[data-focus]')]
  return all.find((e) => e.dataset.focus === focus) ?? all.find((e) => !!own && e.dataset.own === own)
    ?? all.find((e) => e.dataset.focus === focus.slice(focus.lastIndexOf('|'))) ?? null
}
