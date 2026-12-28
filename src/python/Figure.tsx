import { useRef, useState, type PointerEvent } from 'react'
import { Download, ImageDown, Table2 } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { baseName, tableFile } from './data'
import type { Figure as Model, PythonStudioProps } from './contracts'

type Props = Pick<PythonStudioProps, 'openTable' | 'saveFile'> & {
  figure: Model
  warn: (reason: unknown) => void
}
const palette = ['#6053df', '#029785', '#d66833', '#4285cc', '#ba4f88', '#928135']
const chart = { width: 540, height: 306, left: 76, top: 36, right: 516, bottom: 236 }
const plotWidth = chart.right - chart.left,
  plotHeight = chart.bottom - chart.top
function number(value: number) {
  if (Math.abs(value) >= 1e6 || (Math.abs(value) < 0.001 && value !== 0)) return value.toExponential(2)
  return Number(value.toPrecision(5)).toLocaleString('zh-CN', { maximumFractionDigits: 6 })
}
const tick = (value: string | number, max = 10) =>
  typeof value === 'number' ? number(value) : value.length > max ? value.slice(0, max - 1) + '…' : value
function range(values: number[], includeZero = false) {
  const min = includeZero ? Math.min(0, ...values) : Math.min(...values)
  const max = includeZero ? Math.max(0, ...values) : Math.max(...values)
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1]
  const span = max - min || Math.abs(max) * 0.3 || 1
  const unit = 10 ** Math.floor(Math.log10(span / 4))
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * unit >= span / 4) ?? 10) * unit
  if (!Number.isFinite(step) || !step) return [-1, 1]
  return [
    Math.floor((min - (min === max ? span / 2 : 0)) / step) * step,
    Math.ceil((max + (min === max ? span / 2 : 0)) / step) * step,
  ]
}
function png(svg: Blob): Promise<Uint8Array> {
  const url = URL.createObjectURL(svg)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图像编码失败。'))
    }
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = chart.width * 3
        canvas.height = chart.height * 3
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          (blob) =>
            blob
              ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject)
              : reject(new Error('图像编码失败。')),
          'image/png',
        )
      } catch (reason) {
        reject(reason)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    image.src = url
  })
}

export function Figure({ figure, saveFile, openTable, warn }: Props) {
  const { kind, labels, series, title } = figure
  const [focus, select] = useState<number>()
  const ref = useRef<SVGSVGElement>(null)
  const bars = kind === 'bar' || kind === 'histogram'
  const scatter = kind === 'scatter'
  const continuous =
    scatter || (!bars && labels.length > 1 && labels.every((label) => typeof label === 'number'))
  const ys = series.flatMap((row) => row.values.filter((n) => n !== null))
  const [low, high] = range(ys, bars)
  const [xmin, xmax] = range(continuous ? labels.map(Number) : [0, labels.length - 1])
  const slot = plotWidth / Math.max(1, labels.length)
  const x = (index: number) =>
    chart.left +
    (continuous
      ? ((Number(labels[index]) - xmin) / (xmax - xmin)) * plotWidth
      : bars || labels.length === 1
        ? (index + 0.5) * slot
        : (index / (labels.length - 1)) * plotWidth)
  const y = (n: number) => chart.bottom - ((n - low) / (high - low)) * plotHeight
  const ticks = Math.min(6, labels.length)
  const every = Array.from({ length: ticks }, (_, i) =>
    Math.round((i * (labels.length - 1)) / Math.max(1, ticks - 1)),
  )
  const step = (slot * 0.77) / Math.max(1, series.length)
  const run = (action: () => unknown) => void Promise.resolve().then(action).catch(warn)
  async function exportGraph(format: 'png' | 'svg') {
    if (!ref.current) return
    const clone = ref.current.cloneNode(true) as SVGSVGElement
    clone.querySelector('[data-chart-guide]')?.remove()
    const bytes = new TextEncoder().encode(new XMLSerializer().serializeToString(clone))
    const vector = format === 'svg'
    const data = vector ? bytes : await png(new Blob([bytes], { type: 'image/svg+xml' }))
    await saveFile(baseName(title) + '.' + format, vector ? 'image/svg+xml' : 'image/png', data)
  }
  const dataFile = () =>
    tableFile(title, [
      [figure.xTitle, ...series.map((row) => row.name)],
      ...labels.map((value, i) => [String(value), ...series.map((row) => String(row.values[i] ?? ''))]),
    ])
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - rect.x) * chart.width) / rect.width,
      py = ((event.clientY - rect.y) * chart.height) / rect.height
    if (px < chart.left - 8 || px > chart.right + 8 || py < chart.top - 6 || py > chart.bottom + 6) {
      select(undefined)
      return
    }
    let point = 0,
      best = Infinity
    for (let i = 0; i < labels.length; i++) {
      const value = series[0]?.values[i]
      const distance = (x(i) - px) ** 2 + (scatter && value != null ? (y(value) - py) ** 2 : 0)
      if (distance < best) {
        best = distance
        point = i
      }
    }
    select(point)
  }
  return (
    <article className="lyp-figure">
      <div className="lyp-result-heading">
        <strong title={title}>
          {{ line: '折线图', scatter: '散点图', bar: '柱状图', histogram: '直方图' }[kind]} ·{' '}
          {labels.length} 项
        </strong>
        {openTable && (
          <IconButton
            icon={Table2}
            label="图表数据转到表格"
            size={15}
            onClick={() => run(() => openTable(dataFile()))}
          />
        )}
        <IconButton
          icon={ImageDown}
          label="保存图表 PNG"
          size={15}
          onClick={() => run(() => exportGraph('png'))}
        />
        <IconButton
          icon={Download}
          label="保存图表 SVG"
          size={15}
          onClick={() => run(() => exportGraph('svg'))}
        />
      </div>
      <svg
        ref={ref}
        role="img"
        data-python-figure={kind}
        aria-label={title}
        width={chart.width}
        height={chart.height}
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        fontFamily="Arial, Microsoft YaHei, sans-serif"
        fontSize="13"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
          event.preventDefault()
          select(
            Math.max(0, Math.min(labels.length - 1, (focus ?? 0) + (event.key === 'ArrowRight' ? 1 : -1))),
          )
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') select(undefined)
        }}
        onPointerDown={inspect}
        onPointerMove={inspect}
      >
        <rect width="100%" height="100%" fill="#fff" />
        <text x={chart.left} y={20} fontSize="14" fontWeight="600" fill="#24283a">
          {tick(title, 24)}
        </text>
        <text x={chart.right} y={20} textAnchor="end" fill="#5a6176">
          {tick(figure.yTitle, 11)}
        </text>
        {[0, 1, 2, 3, 4].map((i) => {
          const value = low + ((high - low) * i) / 4
          return (
            <g key={i}>
              <line x1={chart.left} x2={chart.right} y1={y(value)} y2={y(value)} stroke="#e5e8ef" />
              <text x={chart.left - 8} y={y(value) + 4} textAnchor="end" fill="#626a83">
                {number(value)}
              </text>
            </g>
          )
        })}
        {low < 0 && high > 0 && (
          <line x1={chart.left} x2={chart.right} y1={y(0)} y2={y(0)} stroke="#9da5b7" />
        )}
        {series.map(({ name, values }, j) => {
          const color = palette[j % palette.length]
          const path = values
            .map((n, i) =>
              n === null ? '' : (i > 0 && values[i - 1] != null ? 'L' : 'M') + x(i) + ' ' + y(n),
            )
            .join(' ')
          return (
            <g key={name + j} fill={color}>
              {kind === 'line' && (
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.8}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {(bars || scatter || values.length <= 40) &&
                values.map((n, i) => {
                  if (n === null) return null
                  if (bars)
                    return (
                      <rect
                        key={i}
                        rx={kind === 'bar' ? Math.min(3, step * 0.25) : 0}
                        x={x(i) - (series.length * step) / 2 + j * step}
                        width={Math.max(0.5, step * 0.94)}
                        y={Math.min(y(n), y(0))}
                        height={Math.abs(y(n) - y(0))}
                      />
                    )
                  return (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(n)}
                      r={scatter ? 3.6 : 3.9}
                      opacity={scatter ? 0.73 : 1}
                      stroke="white"
                      strokeWidth={scatter ? 0.3 : 1.2}
                    />
                  )
                })}
            </g>
          )
        })}
        {(continuous ? [0, 1, 2, 3, 4] : every).map((i) => (
          <text
            key={i}
            x={continuous ? chart.left + (i * plotWidth) / 4 : x(i)}
            y={chart.bottom + 19}
            textAnchor="middle"
            fill="#626a83"
          >
            {continuous ? number(xmin + ((xmax - xmin) * i) / 4) : tick(labels[i], 7)}
          </text>
        ))}
        <text x={chart.right} y={chart.bottom + 39} textAnchor="end" fill="#626a83">
          {tick(figure.xTitle, 14)}
        </text>
        {series.map((item, j) => (
          <g
            key={item.name + j}
            transform={`translate(${30 + (j % 3) * 154},${271 + Math.floor(j / 3) * 19})`}
          >
            <circle cx={0} cy={0} r={5} fill={palette[j]} />
            <text x={12} y={4} fill="#3c4560">
              {tick(item.name, 10)}
            </text>
          </g>
        ))}
        {focus !== undefined && (
          <g data-chart-guide="">
            <line
              x1={x(focus)}
              x2={x(focus)}
              y1={chart.top}
              y2={chart.bottom}
              stroke="#7a819c"
              strokeDasharray="4 3"
            />
            {series.map(
              (item, j) =>
                item.values[focus] !== null && (
                  <circle
                    key={j}
                    cx={x(focus)}
                    cy={y(item.values[focus]!)}
                    r={5}
                    fill={palette[j]}
                    stroke="white"
                    strokeWidth={2}
                  />
                ),
            )}
          </g>
        )}
      </svg>
      <div className="lyp-point">
        {focus === undefined
          ? '在图中轻触或移动指针查看数值'
          : [labels[focus], ...series.map((row) => row.name + ' ' + (row.values[focus] ?? '缺失'))].join(
              ' · ',
            )}
      </div>
    </article>
  )
}
