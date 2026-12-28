import { useRef, useState, type PointerEvent } from 'react'
import { Download, ImageDown, Table2 } from 'lucide-react'
import { IconButton } from '../ui/primitives'
import { baseName, tableFile } from './data'
import type { Figure as Model, PythonStudioProps } from './contracts'

type Props = Pick<PythonStudioProps, 'openTable' | 'saveFile'> & {
  figure: Model
  warn: (reason: unknown) => void
  printable?: boolean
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

export function Figure({ figure, saveFile, openTable, warn, printable = false }: Props) {
  const { kind, labels, series, title } = figure
  const [focus, select] = useState<number>()
  const [chosen, choose] = useState(0)
  const ref = useRef<SVGSVGElement>(null)
  const bars = kind === 'bar' || kind === 'histogram'
  const scatter = kind === 'scatter'
  const dual = kind === 'dots' || kind === 'paired'
  const continuous =
    scatter || (!bars && !dual && labels.length > 1 && labels.every((label) => typeof label === 'number'))
  const ys = series.flatMap((row) => row.values.filter((n) => n !== null))
  const reference =
    scatter && figure.guide
      ? [Math.min(...labels.map(Number)), Math.max(...labels.map(Number))]
          .map((value) => ({ x: value, y: figure.guide![0] + figure.guide![1] * value }))
          .filter((point) => Number.isFinite(point.y))
      : []
  ys.push(...reference.map((point) => point.y))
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
  const groupX = (group: number) => chart.left + plotWidth * (group ? 0.73 : 0.27)
  const pointX = (group: number, i: number) =>
    groupX(group) + (kind === 'dots' ? (((i * 43 + group * 17) % 107) / 106 - 0.5) * 90 : 0)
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
    tableFile(
      title,
      kind === 'dots'
        ? [
            ['组别', figure.yTitle],
            ...series.flatMap((row) =>
              row.values.flatMap((n) => (n === null ? [] : [[row.name, String(n)]])),
            ),
          ]
        : [
            [figure.xTitle, ...series.map((row) => row.name)],
            ...labels.map((value, i) => [
              String(value),
              ...series.map((row) => String(row.values[i] ?? '')),
            ]),
          ],
    )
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
    if (dual) {
      let group = 0
      series.forEach((row, j) =>
        row.values.forEach((n, i) => {
          if (n === null) return
          const distance = (pointX(j, i) - px) ** 2 + (y(n) - py) ** 2
          if (distance < best) {
            best = distance
            point = i
            group = j
          }
        }),
      )
      choose(group)
      select(point)
      return
    }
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
      {!printable && (
        <div className="lyp-result-heading">
          <strong title={title}>
            {
              {
                line: '折线图',
                scatter: '散点图',
                bar: '柱状图',
                histogram: '直方图',
                dots: '两组点图',
                paired: '配对变化',
              }[kind]
            }{' '}
            · {kind === 'dots' ? ys.length : labels.length} {kind === 'paired' ? '对' : '项'}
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
      )}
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
          {tick(title, 18)}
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
        {kind === 'paired' &&
          labels.map((_, i) => {
            const left = series[0]?.values[i],
              right = series[1]?.values[i]
            return left != null && right != null ? (
              <line
                key={i}
                x1={groupX(0)}
                x2={groupX(1)}
                y1={y(left)}
                y2={y(right)}
                stroke={left <= right ? '#0b9c88' : '#d66833'}
                strokeWidth={1.6}
                strokeOpacity={labels.length < 35 ? 0.5 : 0.2}
              />
            ) : null
          })}
        {reference.length === 2 && (
          <line
            data-fit=""
            x1={chart.left + ((reference[0].x - xmin) / (xmax - xmin)) * plotWidth}
            y1={y(reference[0].y)}
            x2={chart.left + ((reference[1].x - xmin) / (xmax - xmin)) * plotWidth}
            y2={y(reference[1].y)}
            stroke="#da763c"
            strokeWidth="2.5"
            strokeDasharray={figure.guide?.[1] === 0 ? '6 3' : undefined}
          />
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
              {(dual || bars || scatter || values.length <= 40) &&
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
                      cx={dual ? pointX(j, i) : x(i)}
                      cy={y(n)}
                      r={dual ? 4.4 : scatter ? 3.6 : 3.9}
                      opacity={scatter || dual ? 0.78 : 1}
                      stroke="white"
                      strokeWidth={scatter ? 0.3 : 1.2}
                    />
                  )
                })}
            </g>
          )
        })}
        {!dual &&
          (continuous ? [0, 1, 2, 3, 4] : every).map((i) => (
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
        {!dual && (
          <text x={chart.right} y={chart.bottom + 39} textAnchor="end" fill="#626a83">
            {tick(figure.xTitle, 14)}
          </text>
        )}
        {dual
          ? series.map((row, j) => (
              <g key={j}>
                <text
                  x={groupX(j)}
                  y={chart.bottom + 24}
                  fontWeight="600"
                  fontSize="14"
                  textAnchor="middle"
                  fill={palette[j]}
                >
                  {tick(row.name, 13)}
                </text>
                <text x={groupX(j)} y={chart.bottom + 44} textAnchor="middle" fill="#626a83">
                  显示 {row.values.filter((n) => n !== null).length} 个观测
                </text>
              </g>
            ))
          : series.map((item, j) => (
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
        {focus !== undefined && dual && (
          <g data-chart-guide="">
            {series.map((row, j) =>
              row.values[focus] != null && (kind === 'paired' || chosen === j) ? (
                <circle
                  key={j}
                  cx={pointX(j, focus)}
                  cy={y(row.values[focus]!)}
                  r={6}
                  stroke="white"
                  strokeWidth={2}
                  fill={palette[j]}
                />
              ) : null,
            )}
          </g>
        )}
        {focus !== undefined && !dual && (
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
      {!printable && (
        <div className="lyp-point">
          {focus === undefined
            ? '在图中轻触或移动指针查看数值'
            : kind === 'dots'
              ? series[chosen]?.name + ' · ' + series[chosen]?.values[focus]
              : [
                  labels[focus],
                  ...series.map((row) => row.name + ' ' + (row.values[focus] ?? '缺失')),
                ].join(' · ')}
        </div>
      )}
    </article>
  )
}
