import { memo, useId, useMemo, lazy, Suspense } from 'react'
import type { Deck, SlideTheme } from '../model'
import { slideLayout } from './layout'
import { containsEquation } from './math-text'
const Equation = lazy(() => import('./Equation'))
import { themes } from './outline'
import { canvasFamily, hasDesign } from './themes/catalog'
import { unitRun } from './themes/readability'
import { printNumber, type ChartData } from './data'
import { plotFrame } from './chart-geometry'
import {
  abbreviate,
  tableRow,
  reveal,
  seriesColors,
  cellLines,
  type CellStyle,
  type Piece,
} from './typography'

function Plot({
  chart: c,
  width: w,
  height: h,
  theme,
}: {
  chart: ChartData
  width: number
  height: number
  theme: SlideTheme
}) {
  const colors = seriesColors[theme],
    style = themes[theme]
  const horizontal = c.kind === 'bars',
    line = c.kind === 'line'
  const {
    left,
    right,
    top,
    bottom,
    ticks,
    legends,
    catSize: labelSize,
    labels: chartLabels,
    limit,
    valueSize,
    values,
    band,
  } = plotFrame(c, w, h, theme)
  const range = c.max - c.min
  const fraction = (value: number) => (value - c.min) / range
  const toX = (value: number) => left + (right - left) * fraction(value)
  const toY = (value: number) => bottom - (bottom - top) * fraction(value)
  const length = c.labels.length
  const spacing = (horizontal ? bottom - top : right - left) / length
  return (
    <g>
      {legends.map(({ text: name, x }, i) => {
        return (
          <g key={i}>
            {line && hasDesign(theme) ? (
              <>
                <line x1={x} x2={x + 23} y1={16} y2={16} stroke={colors[i]} strokeWidth={3.5} />
                <circle cx={x + 11.5} cy={16} r={5} fill={colors[i]} />
              </>
            ) : (
              <rect x={x} y={8} width={22} height={12} fill={colors[i]} rx={2} />
            )}
            <text x={x + 32} y={22} fontWeight={600} fill={style.ink} fontSize={18}>
              {name}
            </text>
          </g>
        )
      })}
      {ticks.map(({ value, text }, i) => {
        return (
          <g key={i}>
            <line
              x1={horizontal ? toX(value) : left}
              x2={horizontal ? toX(value) : right}
              y1={horizontal ? top : toY(value)}
              y2={horizontal ? bottom : toY(value)}
              stroke={value === 0 ? style.ink : style.brand}
              strokeOpacity={value === 0 ? 0.33 : 0.16}
              strokeWidth={value === 0 ? 2 : 1}
            />
            <text
              x={horizontal ? toX(value) : left - 18}
              y={horizontal ? bottom + 31 : toY(value) + 6}
              textAnchor={horizontal ? 'middle' : 'end'}
              fontSize={17}
              fill={style.ink}
            >
              {text}
            </text>
          </g>
        )
      })}
      {c.labels.map((label, i) => {
        const x = horizontal ? left - 17 : left + spacing * (i + 0.5),
          y = horizontal ? top + spacing * (i + 0.5) + 6 : bottom + 30
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor={horizontal ? 'end' : 'middle'}
            fill={style.ink}
            fontSize={labelSize}
          >
            {abbreviate(label, limit)}
          </text>
        )
      })}
      {c.series.map((series, i) => {
        const points = series.values.map((v, j) => [left + spacing * (j + 0.5), toY(v)])
        return (
          <g key={i}>
            {line && (
              <polyline
                points={points.map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke={colors[i]}
                strokeWidth={4.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {series.values.map((v, j) => {
              const center = (horizontal ? top : left) + spacing * (j + 0.5) + band.shift(i)
              const end = horizontal ? toX(v) : toY(v)
              const label = values[i]?.[j]
              const positive = v >= 0
              return (
                <g key={j}>
                  <title>
                    {series.name} · {c.labels[j]}　{label ?? printNumber(v, c.percent)}
                  </title>
                  {line ? (
                    <circle
                      cx={points[j][0]}
                      cy={points[j][1]}
                      r={6.3}
                      fill={colors[i]}
                      stroke={style.base}
                      strokeWidth={2}
                    />
                  ) : horizontal ? (
                    <rect
                      x={Math.min(toX(0), end)}
                      y={center - band.width / 2}
                      width={Math.abs(end - toX(0))}
                      height={band.width}
                      fill={colors[i]}
                    />
                  ) : (
                    <rect
                      x={center - band.width / 2}
                      y={Math.min(toY(0), end)}
                      width={band.width}
                      height={Math.abs(toY(0) - end)}
                      fill={colors[i]}
                    />
                  )}
                  {chartLabels && (
                    <text
                      fill={style.ink}
                      fontSize={valueSize}
                      fontWeight={620}
                      x={horizontal ? end + (positive ? 11 : -11) : center}
                      y={horizontal ? center + 6 : line || positive ? end - 17 : end + 26}
                      textAnchor={horizontal ? (positive ? 'start' : 'end') : 'middle'}
                    >
                      {label}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
    </g>
  )
}

function DataTable({ table, theme }: { table: CellStyle; theme: SlideTheme }) {
  const { grid, widths, size } = table
  const palette = themes[theme]
  return (
    <g>
      {[grid.header, ...grid.rows].map((row, i) => {
        const { y, height: rowHeight, ink, fill, academic, top, bottom } = tableRow(table, i, theme)
        const w = widths.reduce((n, v) => n + v, 0)
        return (
          <g key={i}>
            {row.map((value, j) => {
              const x = widths.slice(0, j).reduce((n, w) => n + w, 0)
              const width = widths[j]
              const lines = cellLines(table, value, j)
              const max = Math.max(1, Math.floor((rowHeight - 8) / (size * 1.25)))
              const visible = lines.slice(0, max)
              return (
                <g key={j}>
                  <rect x={x} y={y} width={width} height={rowHeight} fill={fill} />
                  {!academic && (
                    <path
                      d={`M${x} ${y + rowHeight} h${width}`}
                      stroke={palette.brand}
                      strokeOpacity={0.16}
                      fill="none"
                    />
                  )}
                  {visible.map((str, n) => (
                    <text
                      key={n}
                      x={table.align[j] === 'right' ? x + width - 14 : x + 14}
                      y={y + rowHeight / 2 + size * 0.35 + (n - (visible.length - 1) / 2) * size * 1.25}
                      fontSize={size}
                      fontWeight={!i || !j ? 620 : 430}
                      textAnchor={table.align[j] === 'right' ? 'end' : 'start'}
                      fill={ink}
                    >
                      {n === max - 1 && lines.length > max ? str.slice(0, -1) + '…' : str}
                    </text>
                  ))}
                </g>
              )
            })}
            {top > 0 && (
              <line
                x1={0}
                x2={w}
                y1={y + top / 2}
                y2={y + top / 2}
                stroke={palette.brand}
                strokeWidth={top}
              />
            )}
            {bottom > 0 && (
              <line
                x1={0}
                x2={w}
                y1={y + rowHeight - bottom / 2}
                y2={y + rowHeight - bottom / 2}
                stroke={palette.brand}
                strokeWidth={bottom}
              />
            )}
          </g>
        )
      })}
    </g>
  )
}

function CoverShade({ piece: p }: { piece: Piece }) {
  const id = 'shade-' + useId().replace(/[^a-z0-9_-]/gi, '')
  return (
    <g>
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0" stopColor={p.color} stopOpacity={p.opacity} />
          <stop offset={p.fade} stopColor={p.color} stopOpacity={p.opacity} />
          <stop offset="1" stopColor={p.color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} fill={'url(#' + id + ')'} />
    </g>
  )
}

function Part({ piece: p, theme }: { piece: Piece; theme: SlideTheme }) {
  const { x, y, w, h, color, shape } = p
  if (p.fade !== undefined) return <CoverShade piece={p} />
  if (shape === 'ellipse')
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={color} />
  if (shape === 'rect') return <rect x={x} y={y} width={w} height={h} fill={color} opacity={p.opacity} />
  if (shape === 'image')
    return (
      <image
        href={p.value}
        x={x}
        y={y}
        width={w}
        height={h}
        preserveAspectRatio={p.crop ? 'xMidYMid slice' : 'xMidYMid meet'}
      />
    )
  if (p.chart)
    return (
      <g transform={`translate(${x} ${y})`}>
        <Plot chart={p.chart} width={w} height={h} theme={theme} />
      </g>
    )
  if (p.table)
    return (
      <g transform={`translate(${x} ${y})`}>
        <DataTable table={p.table} theme={theme} />
      </g>
    )
  if (p.value && containsEquation(p.value))
    return (
      <Suspense fallback={null}>
        <Equation piece={p} />
      </Suspense>
    )
  const size = p.size || 24
  const rows = p.rows || [p.value]
  const measure = unitRun(p, theme)
  const axis = p.align === 'center' ? x + w / 2 : p.align === 'right' ? x + w : x
  return (
    <g
      fill={color}
      fontSize={size}
      fontWeight={p.bold ? 700 : 400}
      textAnchor={p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start'}
    >
      {rows.map((str, n) => (
        <text
          key={n}
          x={axis}
          y={y + h / 2 + size * 0.35 + (n - (rows.length - 1) / 2) * size * (p.leading ?? 1.27)}
        >
          {measure ? (
            <>
              {measure.number}
              <tspan fontSize={measure.px} fontWeight={400}>
                {measure.unit}
              </tspan>
            </>
          ) : (
            str
          )}
        </text>
      ))}
    </g>
  )
}

export const Canvas = memo(
  function Canvas({ deck, page, step }: { deck: Deck; page: number; step?: number }) {
    const slide = deck.slides[page]
    const total = deck.slides.length
    const parts = useMemo(
      () => slideLayout(slide, deck.theme, page + 1, total),
      [slide, deck.theme, page, total],
    )
    const visible = reveal(parts, slide, step)
    return (
      <svg
        role="img"
        aria-label={slide.title || '空白页'}
        className="lyx-slide"
        style={{ fontFamily: canvasFamily(slide.theme || deck.theme) }}
        viewBox="0 0 1280 720"
        xmlns="http://www.w3.org/2000/svg"
      >
        {visible.map((part, i) => (
          <Part key={i} piece={part} theme={slide.theme || deck.theme} />
        ))}
      </svg>
    )
  },
  (a, b) =>
    a.page === b.page &&
    a.step === b.step &&
    a.deck.theme === b.deck.theme &&
    a.deck.slides.length === b.deck.slides.length &&
    a.deck.slides[a.page] === b.deck.slides[b.page],
)
