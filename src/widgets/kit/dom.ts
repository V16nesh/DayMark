import { surface } from './motion'

type Child = Node | string | null | false
type Props<K extends keyof HTMLElementTagNameMap> = {
  [P in keyof HTMLElementTagNameMap[K]]?: HTMLElementTagNameMap[K][P]
} & { attrs?: Record<string, string>; class?: string }

/** Builds an element. Strings become text nodes, so outside text can never become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props<K> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  const { attrs, class: className, ...rest } = props
  if (className) el.className = className
  Object.assign(el, rest)
  for (const [name, value] of Object.entries(attrs ?? {})) el.setAttribute(name, value)
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false))
  return el
}

const ICONS = {
  tick: 'M5 12.5l4.6 4.6L19 7.5',
  remove: 'M6 6l12 12M18 6L6 18',
  sync: 'M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4h-4',
  back: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3',
  add: 'M12 5v14M5 12h14',
  next: 'M9.500 6l6 6-6 6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
} as const

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('kit-icon')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', ICONS[name])
  path.setAttribute('pathLength', '1')
  svg.append(path)
  return svg
}

/** A button that asks once more before it acts, and forgets the question when you leave it. */
export function confirmButton(label: string, question: string, act: () => void): HTMLButtonElement {
  const text = h('span', { class: 'kit-ask' }, question)
  const button = h('button', { type: 'button', class: 'kit-quiet kit-remove', ariaLabel: label, title: label }, icon('remove'), text)
  const reset = () => {
    button.classList.remove('kit-asking')
    button.ariaLabel = label
  }
  button.addEventListener('click', () => {
    if (button.classList.contains('kit-asking')) return act()
    button.classList.add('kit-asking')
    button.ariaLabel = `${label}: ${question}`
  })
  button.addEventListener('blur', reset)
  button.addEventListener('pointerleave', reset)
  button.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !button.classList.contains('kit-asking')) return
    e.stopPropagation()
    reset()
  })
  return button
}

/** Makes the parent hold exactly these children, moving as little as possible so focus survives. */
export function arrange(parent: Element, children: Element[]): void {
  for (const old of [...parent.children]) if (!children.includes(old)) old.remove()
  children.forEach((child, i) => {
    if (parent.children[i] !== child) parent.insertBefore(child, parent.children[i] ?? null)
  })
}

/** A line under a form that says what happened. Screen readers hear it too. */
export function noteLine() {
  const el = h('p', { class: 'kit-note', attrs: { role: 'status' } })
  return {
    el,
    say(text: string, problem = false) {
      el.textContent = text
      el.classList.toggle('kit-problem', problem)
      if (text) surface([el])
    },
  }
}

/** Turns a label into a text field in place. Enter and leaving save what was changed, Escape does not. */
export function editable(label: HTMLButtonElement, field: HTMLInputElement, read: () => string, save: (text: string) => void): void {
  field.hidden = true
  let opened = ''
  const finish = (keep: boolean, refocus: boolean) => {
    if (field.hidden) return
    field.hidden = true
    label.hidden = false
    // Unchanged is not saved: another computer may have written something newer meanwhile.
    if (keep && field.value !== opened) save(field.value)
    if (refocus) label.focus()
  }
  label.addEventListener('click', () => {
    field.value = read()
    opened = field.value
    label.hidden = true
    field.hidden = false
    field.focus()
    field.select()
  })
  field.addEventListener('blur', () => finish(true, false))
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    finish(e.key === 'Enter', true)
  })
}

/** Runs each time the element comes into view. Costs nothing in between. */
export function onAppear(el: Element, run: () => void): void {
  let seen = false
  new IntersectionObserver((entries) => {
    const now = entries.at(-1)!.isIntersecting
    if (now && !seen) run()
    seen = now
  }).observe(el)
}
