export function describe(numbers: number[]) {
  if (!numbers.length) return null
  const sorted = numbers.slice().sort((a, b) => a - b)
  let n = 0
  let sum = 0
  let mean = 0
  let squares = 0
  for (const value of numbers) {
    sum += value
    const diff = value - mean
    mean += diff / ++n
    squares += diff * (value - mean)
  }
  const quantile = (p: number) => {
    const at = (n - 1) * p
    const l = Math.floor(at)
    return sorted[l] + (at - l) * (sorted[Math.ceil(at)] - sorted[l])
  }
  const q1 = quantile(0.25)
  const q3 = quantile(0.75)
  const fence = 1.5 * (q3 - q1)
  return {
    count: n,
    sum,
    mean,
    median: quantile(0.5),
    min: sorted[0],
    max: sorted[n - 1],
    q1,
    q3,
    variance: n >= 2 ? squares / (n - 1) : null,
    sd: n >= 2 ? Math.sqrt(squares / (n - 1)) : null,
    populationSd: Math.sqrt(squares / n),
    outliers: sorted.filter((x) => x < q1 - fence || x > q3 + fence),
  }
}

export function association(points: [number, number][]) {
  let mx = 0,
    my = 0,
    xx = 0,
    yy = 0,
    xy = 0,
    count = 0
  for (const [x, y] of points) {
    const dx = x - mx
    const dy = y - my
    count++
    mx += dx / count
    my += dy / count
    xx += dx * (x - mx)
    yy += dy * (y - my)
    xy += dx * (y - my)
  }
  if (count < 2 || xx <= 0 || yy <= 0) return null
  const correlation = Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)))
  return { count, correlation, r2: correlation ** 2, slope: xy / xx, intercept: my - (xy / xx) * mx }
}
