import { useEffect, useState, type DragEvent } from 'react'
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  MousePointer2,
  RotateCcw,
  RotateCw,
  Trash2,
  ZoomIn,
} from 'lucide-react'
import { IconButton, type Glyph } from '../ui/primitives'
import { keys, move, remove, reverse, rotate, shift, type Deck, type Sheet } from './pages'
import { Preview, Previewer } from './preview'
import { badge } from './Sources'
import type { AssembleDesk } from './session'

export const groupSize = 24

export function Grid({
  deck,
  desk,
  start,
  locate,
  range,
  toggle,
  zoom,
}: {
  deck: Deck
  desk: AssembleDesk
  start: number
  locate: (n: number) => void
  range: () => void
  toggle: (page: Sheet, extend: boolean) => void
  zoom: (index: number) => void
}) {
  const [renderer] = useState(() => new Previewer())
  const [drag, setDrag] = useState<Sheet>()
  const [target, setTarget] = useState('')
  const [mouse] = useState(() => matchMedia('(any-pointer: fine)').matches)
  useEffect(
    () => () => {
      void renderer.clear()
    },
    [renderer],
  )
  const { pages, sources, picked } = deck
  const visible = pages.slice(start, start + groupSize)
  const stop = () => {
    setDrag(undefined)
    setTarget('')
  }
  const dragging = drag && (picked.has(drag.id) ? picked : keys([drag]))
  function drop(e: DragEvent<HTMLElement>, page: Sheet) {
    if (!dragging || e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const after = e.clientX > rect.left + rect.width / 2
    if (e.type === 'dragover') {
      setTarget(dragging.has(page.id) ? '' : page.id + (after ? 'R' : 'L'))
      return
    }
    if (!dragging.has(page.id)) {
      const block = pages.filter((p) => dragging.has(p.id))
      const index = pages.filter((p) => !dragging.has(p.id)).indexOf(page) + Number(after)
      desk.edit(move(deck, block, index))
    }
    stop()
  }
  return (
    <>
      <div className="lyasm-grid">
        {visible.map((page, i) => {
          const source = sources.find((s) => s.id === page.source)!
          const index = start + i
          const selected = picked.has(page.id)
          const label = `卷内第 ${index + 1} 页，${page.source} 原第 ${page.n} 页`
          return (
            <article
              key={page.id}
              className="lyasm-tile"
              data-page-index={index}
              data-selected={selected}
              data-moving={dragging?.has(page.id)}
              data-drop={target === page.id + 'L' ? 'left' : target === page.id + 'R' ? 'right' : ''}
              onDrop={(e) => drop(e, page)}
              onDragOver={(e) => drop(e, page)}
            >
              <button
                className="lyasm-thumb"
                draggable={mouse}
                aria-pressed={selected}
                aria-label={label}
                title={`${label} · ${source.file.name}`}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('application/x-ly-assemble-page', page.id)
                  setDrag(page)
                }}
                onDragEnd={stop}
                onClick={(e) => toggle(page, e.shiftKey)}
              >
                <Preview renderer={renderer} page={page} source={source} />
                <span className="lyasm-tick">{selected && <Check size={15} strokeWidth={3} />}</span>
                {!!page.turn && <span className="lyasm-direction">{page.turn}°</span>}
                <span className="lyasm-folio">
                  <strong>{index + 1}</strong>
                  <span>
                    {badge(page.source)}
                    {page.n}
                  </span>
                </span>
              </button>
              <IconButton
                label={`放大第 ${index + 1} 页`}
                icon={ZoomIn}
                size={17}
                onClick={() => zoom(index)}
              />
            </article>
          )
        })}
      </div>
      {pages.length > groupSize && (
        <nav className="lyasm-pager" aria-label="缩略图分页">
          <IconButton
            icon={ChevronLeft}
            label="上一组"
            disabled={start === 0}
            onClick={() => locate(start - groupSize)}
          />
          <button className="text-btn subtle" onClick={range} title="按页码定位或选择">
            {start + 1} – {start + visible.length} / {pages.length} 页
          </button>
          <IconButton
            icon={ChevronRight}
            label="下一组"
            disabled={start + visible.length >= pages.length}
            onClick={() => locate(start + groupSize)}
          />
        </nav>
      )}
    </>
  )
}

function Tool({
  label,
  icon: Icon,
  act,
  disabled = false,
}: {
  label: string
  icon: Glyph
  act: () => void
  disabled?: boolean
}) {
  return (
    <button disabled={disabled} onClick={act}>
      <Icon size={17} />
      {label}
    </button>
  )
}

export function Actions({
  deck,
  desk,
  locate,
  openMove,
  guide,
}: {
  deck: Deck
  desk: AssembleDesk
  locate: (n: number) => void
  openMove: () => void
  guide: () => void
}) {
  const { pages, picked } = deck
  const all = picked.size === pages.length
  const selected = (p: Sheet) => picked.has(p.id)
  function step(delta: 1 | -1) {
    const next = shift(deck, delta)
    desk.edit(next)
    locate(next.pages.findIndex(selected))
  }
  return picked.size ? (
    <footer className="lyasm-tools" aria-label="所选页面操作">
      <Tool
        label="前移"
        icon={ArrowLeft}
        act={() => step(-1)}
        disabled={pages.slice(0, picked.size).every(selected)}
      />
      <Tool
        label="后移"
        icon={ArrowRight}
        act={() => step(1)}
        disabled={pages.slice(-picked.size).every(selected)}
      />
      <Tool label="移至" icon={ArrowRightLeft} act={openMove} disabled={all} />
      <Tool label="左转" icon={RotateCcw} act={() => desk.edit(rotate(deck, -90))} />
      <Tool label="右转" icon={RotateCw} act={() => desk.edit(rotate(deck, 90))} />
      <Tool
        label="倒序"
        icon={ArrowDownUp}
        act={() => desk.edit(reverse(deck))}
        disabled={picked.size < 2}
      />
      <Tool label="移除" icon={Trash2} act={() => desk.edit(remove(deck, picked))} disabled={all} />
    </footer>
  ) : (
    <footer className="lyasm-idle">
      <MousePointer2 size={15} />
      <span>点选页面，可移动、旋转或提取</span>
      <IconButton label="组卷操作说明" icon={CircleHelp} onClick={guide} />
    </footer>
  )
}
