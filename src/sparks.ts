/** A few flecks of light that fly up from an element and are gone. Costs nothing in between. */
export function sparks(at: Element, count: number): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const from = at.getBoundingClientRect()
  const layer = Object.assign(document.createElement('div'), { className: 'sparks' })
  layer.style.cssText = `left:${from.x + from.width / 2}px;top:${from.y + from.height / 2}px`
  const flights = Array.from({ length: Math.min(count, 60) }, () => {
    const fleck = document.createElement('i')
    const size = 2 + Math.random() * 3.5
    fleck.style.cssText = `width:${size}px;height:${size}px`
    layer.append(fleck)
    const angle = Math.random() * Math.PI * 2
    const reach = 24 + Math.random() * 90
    const [x, y] = [Math.cos(angle) * reach, Math.sin(angle) * reach - 26]
    return () => fleck.animate(
      { transform: ['none', `translate(${x}px, ${y}px)`, `translate(${x * 1.15}px, ${y + 34}px) scale(0.2)`], opacity: [1, 0.9, 0] },
      { duration: 550 + Math.random() * 550, easing: 'cubic-bezier(0.15, 0.8, 0.4, 1)', fill: 'forwards' },
    ).finished
  })
  document.body.append(layer)
  void Promise.allSettled(flights.map((fly) => fly())).then(() => layer.remove())
}
