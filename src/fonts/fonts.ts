import instrumentUrl from './InstrumentSans.ttf?url'

/** SIL OFL 1.1; the licence file sits beside it. */
const TEXT = 'Daymark Text'

let loading: Promise<void> | null = null

async function load(): Promise<void> {
  const face = new FontFace(TEXT, `url("${instrumentUrl}")`, { weight: '400 700', stretch: '75% 100%' })
  document.fonts.add(await face.load())
}

/** Call once at the start. If the font cannot load, the system's own is used. */
export function loadFonts(): Promise<void> {
  loading ??= load().catch((error: unknown) => {
    loading = null
    console.warn('daymark: the font did not load, using sans-serif', error)
  })
  return loading
}
