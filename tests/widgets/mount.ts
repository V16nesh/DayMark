import '../../src/app.css'
import { loadFonts } from '../../src/fonts/fonts'
import type { CreateWidget, Widget } from '../../src/shared/host'
import { emptyState, fullState, mockHost, someState, type MockHost, type MockState } from './mockHost'

/** Puts one real widget in a card over a mid-blue sky, the hardest one to read on. Browser only. */
export async function mount(
  create: CreateWidget, width: number, height: number, state: 'empty' | 'full' | 'some' | MockState,
): Promise<{ root: HTMLElement; host: MockHost; widget: Widget }> {
  await loadFonts()
  document.body.replaceChildren()
  document.body.style.cssText = 'margin:0;background:#7fa3cc'
  const root = document.createElement('section')
  root.className = 'widget'
  root.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;container-type:size`
  document.body.append(root)
  const host = mockHost(state === 'empty' ? emptyState() : state === 'full' ? fullState() : state === 'some' ? someState() : state)
  const widget = create(root, host)
  // The app tells every widget about every change, including the one that made it.
  host.notify = (change) => widget.refresh(change)
  return { root, host, widget }
}

/** Mounts something into an element that has its place in app.css, such as the composer or a page. */
export async function mountAs<T extends Widget>(
  create: (root: HTMLElement, host: MockHost) => T, id: string, className: string, state: 'empty' | 'full' | 'some' | MockState,
): Promise<{ root: HTMLElement; host: MockHost; widget: T }> {
  await loadFonts()
  document.body.replaceChildren()
  document.body.style.cssText = 'margin:0;background:#7fa3cc'
  const root = document.createElement('section')
  Object.assign(root, { id, className })
  document.body.append(root)
  const host = mockHost(state === 'empty' ? emptyState() : state === 'full' ? fullState() : state === 'some' ? someState() : state)
  const widget = create(root, host)
  host.notify = (change) => widget.refresh(change)
  return { root, host, widget }
}
