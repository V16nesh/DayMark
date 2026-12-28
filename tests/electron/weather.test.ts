import { describe, expect, it, vi } from 'vitest'
import { findPlaces, isPlace, loadWeather, skyFor } from '../../electron/weather'

const reply = (body: unknown, status = 200) => vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }))
const place = { name: 'Testville', latitude: 12.345678, longitude: -98.765432 }
const good = {
  current: { temperature_2m: 3.6, weather_code: 63, is_day: 0 },
  daily: { temperature_2m_max: [5.4], temperature_2m_min: [-1.5] },
  hourly: { time: ['2026-12-24T21:00', '2026-12-24T22:00'], temperature_2m: [3.2, 2.8], precipitation_probability: [40, null] },
}

describe('weather', () => {
  it('reads a forecast', async () => {
    const w = await loadWeather(reply(good), place, new Date('2026-12-24T20:00:00Z'))
    expect(w).toEqual({
      temperature: 3.6, high: 5.4, low: -1.5, sky: 'rain', night: true, updatedAt: '2026-12-24T20:00:00.000Z',
      hours: [{ time: '21:00', temperature: 3.2, rain: 40 }, { time: '22:00', temperature: 2.8, rain: 0 }],
    })
  })
  it('sends only a rough position and never the name', async () => {
    const fetch = reply(good)
    await loadWeather(fetch, place)
    const url = fetch.mock.calls[0][0]
    expect(url).toContain('latitude=12.35')
    expect(url).not.toMatch(/12\.345|Testville/)
  })
  it('rejects broken answers', async () => {
    await expect(loadWeather(reply({}), place)).rejects.toThrow()
    await expect(loadWeather(reply(good, 503), place)).rejects.toThrow('503')
  })
  it('finds places, without repeating a region of the same name', async () => {
    const found = await findPlaces(reply({ results: [{ name: 'Berlin', admin1: 'Berlin', country: 'Germany', latitude: 52.5, longitude: 13.4 }, { name: 'Broken' }] }), ' Berlin ')
    expect(found).toEqual([{ name: 'Berlin, Germany', latitude: 52.5, longitude: 13.4 }])
    const none = reply({})
    expect(await findPlaces(none, 'a')).toEqual([])
    expect(none).not.toHaveBeenCalled()
  })
  it('knows the skies and valid places', () => {
    expect([0, 2, 3, 45, 61, 75, 80, 86, 95].map(skyFor)).toEqual(['clear', 'cloudy', 'overcast', 'fog', 'rain', 'snow', 'rain', 'snow', 'storm'])
    expect(isPlace(place)).toBe(true)
    expect(isPlace({ ...place, latitude: 'x' })).toBe(false)
    expect(isPlace(null)).toBe(false)
  })
})
