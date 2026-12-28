import type { Theme } from './contracts'

export interface Palette {
  paper: string
  line: string
  edge: string
  ink: string
  muted: string
  grid: string
  focus: string
  colors: string[]
}

const light = {
  paper: '#ffffff',
  line: '#d9e0eb',
  edge: '#75829d',
  ink: '#19273c',
  muted: '#475772',
  grid: '#dce3ee',
  focus: '#4b55db',
}
export const palettes: Record<Theme, Palette> = {
  iris: { ...light, colors: ['#5246be', '#2078ab', '#127568', '#a55514', '#aa4068', '#57637f'] },
  ocean: {
    ...light,
    paper: '#f9fcff',
    focus: '#1557c5',
    colors: ['#1954ad', '#047b91', '#385472', '#9b521d', '#5f4aa7', '#187154'],
  },
  forest: {
    ...light,
    paper: '#fbfdf9',
    grid: '#dfebdc',
    focus: '#0b7566',
    edge: '#69877b',
    ink: '#183c32',
    colors: ['#176959', '#537230', '#36649b', '#925121', '#884673', '#2a4b4b'],
  },
  copper: {
    ...light,
    paper: '#fffcf8',
    grid: '#ede2d8',
    focus: '#964e2e',
    edge: '#99836b',
    ink: '#392f28',
    colors: ['#9b491f', '#875d13', '#3b624d', '#8f4053', '#4c5d88', '#55432d'],
  },
  mono: {
    ...light,
    ink: '#17191c',
    line: '#d2d3da',
    edge: '#676970',
    muted: '#4a4c50',
    focus: '#46495a',
    colors: ['#202327', '#3c4045', '#595d64', '#2a2e35', '#484f57', '#34383e'],
  },
  midnight: {
    paper: '#151d31',
    ink: '#f0f4ff',
    line: '#394662',
    edge: '#9caecb',
    muted: '#c2cee6',
    grid: '#283754',
    focus: '#c5bcff',
    colors: ['#aca3ff', '#88cbff', '#6fdec4', '#f0be84', '#ffa2be', '#bac9eb'],
  },
}

export function tint(a: string, b: string, amount: number): string {
  const pair = (i: number) => {
    const x = parseInt(a.slice(i, i + 2), 16),
      y = parseInt(b.slice(i, i + 2), 16)
    return Math.round(x + (y - x) * amount)
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + pair(1) + pair(3) + pair(5)
}
export const color = (p: Palette, tone: number) => p.colors[tone % p.colors.length]
export const onTone = (p: Palette) => (p === palettes.midnight ? '#111827' : '#ffffff')
