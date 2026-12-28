import type { Sky } from '../shared/types'

/* Weather as thin lines on a grid of 24. Fixed markup only. */
const rays = (x: number, y: number, from: number, to: number, angles: number[]) =>
  angles.map((a) => `<path d="M${x} ${y - from}V${y - to}" transform="rotate(${a} ${x} ${y})"/>`).join('')

const SUN = `<circle cx="12" cy="12" r="4.1"/>${rays(12, 12, 7, 9.2, [0, 45, 90, 135, 180, 225, 270, 315])}`
const MOON = '<path d="M20 14.3A8.3 8.3 0 1 1 9.7 4 6.5 6.5 0 0 0 20 14.3z"/>'
const CLOUD = '<path d="M7.2 19.5a4.2 4.2 0 0 1-.5-8.37 5.6 5.6 0 0 1 10.9 1.4 3.5 3.5 0 0 1-.4 6.97z"/>'
const HIGH = `<g transform="translate(0 -4)">${CLOUD}</g>`
// The part of the sun, the moon or a second cloud that shows beside the cloud in front.
const SUN_BEHIND = `<path d="M13.1 5.9a3.6 3.6 0 0 1 6.4 3.3"/>${rays(16.4, 7.6, 5.2, 6.8, [-45, 0, 45, 90])}`
const MOON_BEHIND = '<path d="M13.4 5.6A5 5 0 0 1 16.6 2.6a4.2 4.2 0 0 0 5.2 5.7 5 5 0 0 1-2 2.5"/>'
const CLOUD_BEHIND = '<path d="M11.4 5.7a4.3 4.3 0 0 1 7.8 2.3 3 3 0 0 1 1.7 4.9"/>'

export function skyArt(sky: Sky, night: boolean): string {
  const art: Record<Sky, string> = {
    clear: night ? MOON : SUN,
    cloudy: (night ? MOON_BEHIND : SUN_BEHIND) + CLOUD,
    overcast: CLOUD_BEHIND + CLOUD,
    fog: '<path d="M6 7h11M3.5 11h15M6.5 15h14M5 19h10"/>',
    rain: `${HIGH}<path d="M8.5 18.5l-.8 2.6M12.5 18.5l-.8 2.6M16.5 18.5l-.8 2.6"/>`,
    snow: `${HIGH}<path d="M8 19v.01M12 21.5v.01M16 19v.01" stroke-width="2.2"/>`,
    storm: `${HIGH}<path d="M12.8 17l-2.3 3h3l-1.8 2.6"/>`,
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${art[sky]}</svg>`
}

export function skyWord(sky: Sky, night: boolean): string {
  const words: Record<Sky, string> = {
    clear: night ? 'Clear night' : 'Sunny', cloudy: 'Partly cloudy', overcast: 'Overcast', fog: 'Foggy',
    rain: 'Rain', snow: 'Snow', storm: 'Thunderstorm',
  }
  return words[sky]
}
