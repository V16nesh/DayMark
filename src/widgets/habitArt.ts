import type { HabitIcon } from '../shared/types'

/** One line drawing for each kind of habit. Fixed markup, nothing from outside. */
const ART: Record<HabitIcon, [name: string, path: string]> = {
  book: ['Book', 'M12 6.5C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500v13'],
  water: ['Water', 'M12 3.500c3.500 4.200 5.500 7 5.500 10a5.500 5.500 0 0 1-11 0c0-3 2-5.800 5.500-10z'],
  walk: ['Walking', 'M13 3.200a1.500 1.500 0 1 0 .01 0zM9.500 21l2-6-2.500-2.500 1.200-5L14 9l1.500 2.800 2.500.7M11.500 15l3 2 1 4M10.200 7.500 7.300 9.500 6.800 12.500'],
  stretch: ['Stretching', 'M12 3.500a1.700 1.700 0 1 0 .01 0zM4.500 4.500l4.500 6h6l4.500-6M9.500 10.500v4.500h5v-4.500M9.500 15 8 21M14.500 15l1.500 6'],
  dumbbell: ['Weights', 'M8 12h8M5.500 7.500v9M8 6v12M16 6v12M18.500 7.500v9M3 10.500v3M21 10.500v3'],
  bike: ['Cycling', 'M6 12.500a3.700 3.700 0 1 0 .01 0zM18 12.500a3.700 3.700 0 1 0 .01 0zM6 16.200 9.200 9h5.600l3.200 7.200M9.200 9l3.300 7.200L14.800 9M7.500 9h3M14.800 9l-.8-3h2.500'],
  moon: ['Sleep', 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z'],
  sun: ['Morning', 'M12 8a4 4 0 1 0 .01 0zM12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400'],
  leaf: ['Calm', 'M5 20C5 10 9.500 5 20 4.500 20 14 15.500 19 6.300 17M6.300 17c1.700-3.500 4.200-6 7.700-7.500'],
  heart: ['Heart', 'M12 20C5 15.500 3.500 12 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3-1.500 6.500-8.500 11z'],
  apple: ['Food', 'M12 8c-2-1.500-7-1.200-7 4.200 0 4.300 3 8.300 5 8.300.8 0 1.200-.4 2-.4s1.200.4 2 .4c2 0 5-4 5-8.300C19 6.800 14 6.500 12 8zM12 8c0-2 1-3.800 3-4.500'],
  pen: ['Writing', 'M4.500 19.500l1-4.500L16 4.500l3.500 3.500L9 18.500zM13.700 6.800l3.500 3.500'],
  music: ['Music', 'M9 18V6.500l10-2V16M6.500 15.500a2.500 2.500 0 1 0 .01 0zM16.500 13.500a2.500 2.500 0 1 0 .01 0z'],
  phone: ['Phone', 'M8 3.500h8A1.500 1.500 0 0 1 17.500 5v14a1.500 1.500 0 0 1-1.500 1.500H8A1.500 1.500 0 0 1 6.500 19V5A1.500 1.500 0 0 1 8 3.500zM11 17.500h2'],
  home: ['Home', 'M4 11.500 12 4.500l8 7M6.500 9.500v10h11v-10M10 19.500v-5h4v5'],
  coin: ['Money', 'M12 4a8 8 0 1 0 .01 0zM14.500 9.500c-.5-1-1.500-1.300-2.500-1.300-1.500 0-2.500.8-2.500 1.900 0 2.600 5.200 1.200 5.200 3.900 0 1.200-1.200 1.900-2.700 1.900-1.200 0-2.300-.5-2.800-1.500M12 6.800v10.400'],
}

export const habitArtName = (icon: HabitIcon): string => ART[icon][0]

/** Without a choice, a plain tick in a ring. */
export function habitArt(icon: HabitIcon | undefined): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('kit-icon')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', icon ? ART[icon][1] : 'M12 4a8 8 0 1 0 .01 0zM8.500 12.200l2.400 2.400 4.600-5')
  svg.append(path)
  return svg
}
