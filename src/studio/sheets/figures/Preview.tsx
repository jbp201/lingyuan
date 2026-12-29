import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowRight, Maximize2, ZoomIn } from 'lucide-react'
import { Button } from '../../shared'
import { dimensions, imageUrl, type Resolution } from './files'
import { exact } from './data'
import { nearest } from './draw'
import { perMM, type Figure, type Hit } from './svg'
import type { Data, DataSource } from './model'
import type { Position } from './Audit'

export function Preview({
  figure,
  data,
  source,
  dpi,
  inspect,
}: {
  figure: Figure
  data: Data
  source: DataSource
  dpi: Resolution
  inspect: (pos: Position) => void
}) {
  const [zoom, resize] = useState(false)
  const [active, select] = useState<{ figure: Figure; hit: Hit }>()
  const [preview, setPreview] = useState<{ figure: Figure; url: string }>()
  const [invalid, fail] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) =>
      setBox({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const fitted =
    box.w > 480
      ? Math.floor(
          Math.min(box.w, Math.max(box.h < 270 ? 206 : box.w * 0.5, ((box.h - 2) * figure.w) / figure.h)),
        )
      : 0
  const expanded =
    box.w < 480 ? Math.min(figure.w, Math.max(640, box.w * 2.1)) : Math.max(figure.w, box.w * 1.35)
  const size = dimensions(figure, dpi)
  const focus = active?.figure === figure ? active.hit : undefined
  const row = focus && data.rows[focus.row]
  const series = focus && data.series[focus.series]
  const entry =
    row && series ? source.records.find((r) => r.row === row.row)?.cells[focus!.series] : undefined
  const interval = focus && row?.spread[focus.series]
  useEffect(() => {
    const url = imageUrl(figure.xml)
    setPreview({ figure, url })
    fail(false)
    return () => URL.revokeObjectURL(url)
  }, [figure])
  function clicked(e: MouseEvent<HTMLButtonElement>) {
    if (!e.detail) {
      const first = figure.hits[0]
      if (first) inspect({ row: data.rows[first.row].row, col: data.series[first.series].col })
      return
    }
    const bounds = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - bounds.left) * figure.w) / bounds.width,
      y = ((e.clientY - bounds.top) * figure.h) / bounds.height
    const hit = nearest(figure.hits, x, y, Math.max(12, (13 * figure.w) / bounds.width))
    select(hit ? { figure, hit } : undefined)
  }
  return (
    <>
      <div className="lyfig-stage-head" data-zoom={zoom}>
        <span>
          {figure.w / perMM} × {Number((figure.h / perMM).toFixed(1))} mm
        </span>
        <small>
          {size.w} × {size.h} px · {dpi} dpi
        </small>
        <Button
          icon={zoom ? Maximize2 : ZoomIn}
          onClick={() => {
            resize(!zoom)
            requestAnimationFrame(() => {
              const viewportNow = viewport.current
              if (!viewportNow) return
              const paper = viewportNow.querySelector<HTMLButtonElement>('.lyfig-paper')
              const x =
                !zoom && focus && paper
                  ? (paper.clientWidth * focus.x) / figure.w - viewportNow.clientWidth / 2
                  : 0
              const y =
                !zoom && focus && paper
                  ? (paper.clientHeight * focus.y) / figure.h - viewportNow.clientHeight / 2
                  : 0
              viewportNow.scrollTo({ left: x, top: y })
            })
          }}
        >
          {zoom ? '适配' : '放大'}
        </Button>
      </div>
      <div className="lyfig-scroll" ref={viewport}>
        {invalid ? (
          <p role="alert">当前设备未能显示图片，请检查系统图形支持。</p>
        ) : (
          preview?.figure === figure && (
            <button
              type="button"
              className="lyfig-paper"
              aria-label="点击点位或柱体检查来源"
              style={{ width: zoom ? expanded + 'px' : fitted ? fitted + 'px' : '100%' }}
              onClick={clicked}
            >
              <img
                src={preview.url}
                alt={figure.description}
                draggable={false}
                onError={() => fail(true)}
              />
            </button>
          )
        )}
      </div>
      <div className="lyfig-explain">
        {focus && row && entry && series ? (
          <div className="lyfig-point" role="status">
            <div>
              <b>
                {entry.address} · {series.name}
              </b>
              <p>
                {data.kind === 'scatter' ? exact(row.x, data.x.percent) : row.label} →{' '}
                {exact(row.values[focus.series]!, data.y.percent)}
                {data.y.unit ? ' ' + data.y.unit : ''}
              </p>
              {interval && (
                <p>
                  下端 {exact(Number(interval.low.toPrecision(15)), data.y.percent)} · 上端{' '}
                  {exact(Number(interval.high.toPrecision(15)), data.y.percent)} {data.y.unit}
                </p>
              )}
            </div>
            <Button
              tone="soft"
              icon={ArrowRight}
              onClick={() => inspect({ row: entry.row, col: entry.col })}
            >
              核对原值
            </Button>
          </div>
        ) : (
          <p>点选图形查原格，重合点可在「核对」中逐行查看。</p>
        )}
      </div>
    </>
  )
}
