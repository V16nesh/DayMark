import type { Place, Sky, Weather } from '../src/shared/types'

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>
const TIMEOUT = 15_000

/** WMO weather codes, as Open-Meteo reports them. */
export function skyFor(code: number): Sky {
  if (code <= 1) return 'clear'
  if (code === 2) return 'cloudy'
  if (code === 3) return 'overcast'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'rain'
}

export function isPlace(p: unknown): p is Place {
  const { name, latitude, longitude } = (p ?? {}) as Place
  return typeof name === 'string' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180
}

async function json(fetch: Fetch, url: URL): Promise<Record<string, any>> {
  const res = await fetch(url.href, { signal: AbortSignal.timeout(TIMEOUT) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as Record<string, any>
}

export async function findPlaces(fetch: Fetch, name: string): Promise<Place[]> {
  const query = name.trim().slice(0, 80)
  if (query.length < 2) return []
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.search = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' }).toString()
  const { results } = await json(fetch, url)
  if (!Array.isArray(results)) return []
  return results
    .map((r) => ({
      name: [r.name, r.admin1 !== r.name && r.admin1, r.country].filter((s) => typeof s === 'string' && s).join(', '),
      latitude: r.latitude,
      longitude: r.longitude,
    }))
    .filter(isPlace)
}

/** Always in Celsius, not rounded; the dashboard converts. */
export async function loadWeather(fetch: Fetch, place: Place, now = new Date()): Promise<Weather> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    // Two decimals is about a kilometre: enough for weather, not a home address.
    latitude: place.latitude.toFixed(2),
    longitude: place.longitude.toFixed(2),
    current: 'temperature_2m,weather_code,is_day',
    hourly: 'temperature_2m,precipitation_probability',
    daily: 'temperature_2m_max,temperature_2m_min',
    forecast_hours: '12',
    forecast_days: '1',
    timezone: 'auto',
  }).toString()
  const d = await json(fetch, url)
  const number = (v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Unexpected answer')
    return v
  }
  const times: unknown[] = d.hourly?.time ?? []
  return {
    temperature: number(d.current?.temperature_2m),
    high: number(d.daily?.temperature_2m_max?.[0]),
    low: number(d.daily?.temperature_2m_min?.[0]),
    sky: skyFor(number(d.current?.weather_code)),
    night: d.current?.is_day === 0,
    hours: times.slice(0, 12).map((t, i) => ({
      time: String(t).slice(11, 16),
      temperature: number(d.hourly.temperature_2m[i]),
      rain: Math.round(d.hourly.precipitation_probability?.[i] ?? 0),
    })),
    updatedAt: now.toISOString(),
  }
}
