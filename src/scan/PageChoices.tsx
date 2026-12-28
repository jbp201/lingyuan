import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, FileWarning } from 'lucide-react'
import { IconButton, Spinner } from '../ui/primitives'
import { asRanges, parsePages } from './ranges'
import './choices.css'

export type TileRenderer = (page: number, signal: AbortSignal) => Promise<Blob>
type PageTilesProps = {
  visible: number[]
  selected: number[]
  render: TileRenderer
  toggle: (page: number) => void
  fixed?: number
}

function PageTiles({ visible, selected, render, toggle, fixed }: PageTilesProps) {
  const [urls, show] = useState<Record<number, string>>({})
  useEffect(() => {
    const controller = new AbortController()
    const created: string[] = []
    // One render at a time keeps memory bounded for long or image-heavy documents.
    void (async () => {
      for (const n of visible) {
        if (controller.signal.aborted) return
        try {
          const blob = await render(n, controller.signal)
          if (controller.signal.aborted) return
          const url = URL.createObjectURL(blob)
          created.push(url)
          show((old) => ({ ...old, [n]: url }))
        } catch {
          if (!controller.signal.aborted) show((old) => ({ ...old, [n]: '' }))
        }
      }
    })()
    return () => {
      controller.abort()
      created.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [render, visible[0]])
  return (
    <div className="lys-tiles">
      {visible.map((n) => {
        const index = selected.indexOf(n)
        const locked = fixed === n
        const checked = index >= 0 || locked
        return (
          <button
            type="button"
            key={n}
            data-scan-tile={n}
            aria-label={`第 ${n} 页${locked ? '，正在编辑' : checked && !fixed ? `，选取顺序 ${index + 1}` : ''}`}
            aria-pressed={checked}
            disabled={locked}
            onClick={() => toggle(n)}
          >
            <span className="lys-tile-image">
              {urls[n] ? (
                <img alt="" draggable={false} src={urls[n]} />
              ) : urls[n] === '' ? (
                <FileWarning size={20} aria-label="预览失败" />
              ) : (
                <Spinner />
              )}
            </span>
            <small>第 {n} 页</small>
            <i>{locked ? '本页' : checked ? (fixed ? '✓' : index + 1) : ''}</i>
          </button>
        )
      })}
    </div>
  )
}

const perView = 8
export function PageChoices({
  count,
  fixed,
  render,
  value,
  change,
}: {
  count: number
  fixed?: number
  render: TileRenderer
  value: string
  change: (v: string) => void
}) {
  const [start, turn] = useState(1)
  const end = Math.min(count, start + perView - 1)
  const visible = Array.from({ length: end - start + 1 }, (_, i) => start + i)
  const { pages, error } = parsePages(value, count)
  const toggle = (n: number) =>
    change(asRanges(pages.includes(n) ? pages.filter((p) => p !== n) : [...pages, n]))
  function jump() {
    const n = pages[0]
    if (n) turn(1 + Math.floor((n - 1) / perView) * perView)
  }

  return (
    <div className="lys-choices">
      <div className="lys-range-row">
        <input
          className="lys-range"
          aria-label={fixed ? '其他遮挡页码' : '选取页码'}
          data-scan-range=""
          placeholder="如 1, 3-5, 9"
          value={value}
          spellCheck={false}
          maxLength={2600}
          onChange={(e) => change(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') jump()
          }}
        />
        {count <= 200 && (
          <button className="text-btn" onClick={() => change(count === 1 ? '1' : `1-${count}`)}>
            全选
          </button>
        )}
        {count > perView && (
          <button
            className="text-btn"
            onClick={() => change(asRanges([...new Set([...pages, ...visible])]))}
          >
            选这组
          </button>
        )}
        <button className="text-btn" disabled={!value} onClick={() => change('')}>
          清空
        </button>
      </div>
      {error && (
        <p className="lys-warning" role="alert">
          {error}
        </p>
      )}
      <PageTiles
        key={start}
        render={render}
        fixed={fixed}
        selected={pages}
        visible={visible}
        toggle={toggle}
      />
      {count > perView && (
        <div className="lys-pages-nav">
          <IconButton
            icon={ChevronLeft}
            label="上一组"
            onClick={() => turn(start - perView)}
            disabled={start === 1}
          />
          <span>
            {start} – {end} / {count} 页
          </span>
          <IconButton
            icon={ChevronRight}
            label="下一组"
            onClick={() => turn(start + perView)}
            disabled={end === count}
          />
          {pages.length > 0 && (
            <button className="text-btn" onClick={jump}>
              定位首选页
            </button>
          )}
        </div>
      )}
    </div>
  )
}
