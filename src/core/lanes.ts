export interface Span { from: number; to: number }
export interface Placed { lane: number; lanes: number }

/** Puts spans that overlap side by side. The result has the order of the input. */
export function placeInLanes(spans: Span[]): Placed[] {
  const placed: Placed[] = spans.map(() => ({ lane: 0, lanes: 1 }))
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].from - spans[b].from || spans[b].to - spans[a].to)
  let group: number[] = []
  let ends: number[] = []
  const close = () => {
    for (const i of group) placed[i].lanes = ends.length
    group = []
    ends = []
  }
  for (const i of order) {
    const { from, to } = spans[i]
    if (ends.length && ends.every((end) => end <= from)) close()
    let lane = ends.findIndex((end) => end <= from)
    if (lane < 0) lane = ends.push(0) - 1
    ends[lane] = to
    placed[i].lane = lane
    group.push(i)
  }
  close()
  return placed
}
