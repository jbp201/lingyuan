import type { Part, Vec3 } from './scene'

export type ProfilePoint = [number, number]
export type CurveKind = 'lathe' | 'pipe'

export const profiles: { name: string; points: ProfilePoint[] }[] = [
  {
    name: '药瓶',
    points: [
      [0.65, 0],
      [0.94, 0.07],
      [1, 0.19],
      [0.97, 0.53],
      [0.83, 0.65],
      [0.39, 0.81],
      [0.39, 0.91],
      [0.48, 0.93],
      [0.48, 1],
    ],
  },
  {
    name: '灯座',
    points: [
      [0.94, 0],
      [1, 0.07],
      [1, 0.16],
      [0.75, 0.24],
      [0.51, 0.47],
      [0.46, 0.72],
      [0.62, 0.88],
      [0.62, 1],
    ],
  },
  {
    name: '线轴',
    points: [
      [0.87, 0],
      [1, 0.05],
      [1, 0.13],
      [0.58, 0.17],
      [0.58, 0.83],
      [1, 0.87],
      [1, 0.95],
      [0.87, 1],
    ],
  },
]
export const paths: { name: string; points: Vec3[] }[] = [
  {
    name: '提手',
    points: [
      [-1, -1, 0],
      [-1, 0.4, 0],
      [-0.75, 0.9, 0],
      [0, 1, 0],
      [0.75, 0.9, 0],
      [1, 0.4, 0],
      [1, -1, 0],
    ],
  },
  {
    name: '悬索',
    points: [
      [-1, 1, 0],
      [-0.62, -0.39, 0],
      [0, -0.94, 0],
      [0.62, -0.39, 0],
      [1, 1, 0],
    ],
  },
  {
    name: '弯管',
    points: [
      [-1, -1, -0.8],
      [-1, 0.42, -0.8],
      [-0.68, 0.88, -0.8],
      [0.63, 0.88, -0.8],
      [1, 0.88, -0.5],
      [1, 0.88, 1],
    ],
  },
]

export function curveDefaults(kind: Part['kind']): Partial<Part> {
  if (kind === 'lathe')
    return {
      profile: profiles[0].points.map((p) => [...p]),
      size: [1, 1.4, 1],
      position: [0, 0.7, 0],
      sides: 24,
    }
  if (kind === 'pipe')
    return { path: paths[0].points.map((p) => [...p]), position: [0, 0.56, 0], radius: 0.055, sides: 10 }
  return {}
}

function rows(value: unknown, dimension: number) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 24)
    throw new Error('每条曲线需要 2 至 24 个控制点。')
  return value.map((point): number[] => {
    if (
      !Array.isArray(point) ||
      point.length !== dimension ||
      !point.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1)
    )
      throw new Error('控制点数值无效或超出控制框。')
    return point
  })
}

export function readProfile(input: unknown) {
  const points = rows(input, 2)
  if (points[0][1] !== 0 || points[points.length - 1][1] !== 1)
    throw new Error('车削轮廓从高度 0 起，到高度 1 结束。')
  return points.map(([r, y], i): ProfilePoint => {
    if (r < 0.01 || (i && y - points[i - 1][1] < 0.00099))
      throw new Error('半径比例应为 0.01 至 1，控制点高度依次递增，间隔至少为 0.001。')
    return [r, y]
  })
}

export function readPath(input: unknown) {
  const points = rows(input, 3)
  return points.map(([x, y, z], i): Vec3 => {
    if (i) {
      const [a, b, c] = points[i - 1]
      if (Math.hypot(x - a, y - b, z - c) < 0.005) throw new Error('相邻管线控制点过近，请将它们分开。')
      if (i > 1) {
        const [u, v, w] = points[i - 2]
        const dot = (x - a) * (a - u) + (y - b) * (b - v) + (z - c) * (c - w)
        if (dot < -0.99999 * Math.hypot(x - a, y - b, z - c) * Math.hypot(a - u, b - v, c - w))
          throw new Error('管线有原路折返点，请把中间点向侧面移动。')
      }
    }
    return [x, y, z]
  })
}
