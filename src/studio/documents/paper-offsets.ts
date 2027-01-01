// HTML textareas use a single LF for each line break. Saved manuscripts
// and comparison ranges retain their source offsets, including CRLF.
export function paperOffsets(source: string) {
  const ends: number[] = []
  for (let i = source.indexOf('\r\n'); i >= 0; i = source.indexOf('\r\n', i + 2)) ends.push(i + 2)
  function count(at: number, view: boolean) {
    let low = 0,
      high = ends.length
    while (low < high) {
      const mid = (low + high) >>> 1
      const boundary = ends[mid] - (view ? mid + 1 : 0)
      if (boundary <= at) low = mid + 1
      else high = mid
    }
    return low
  }
  return {
    toView: (at: number) => at - count(at, false),
    toSource: (at: number) => at + count(at, true),
  }
}
