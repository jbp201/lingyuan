import { useLayoutEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { actions, type Surface } from './contracts'

/** A local map of the accessibility tree, without pixels or input values.
 * Selecting a rectangle only locates its paired entry in the list. */
export default function ControlPreview({ view }: { view: Surface }) {
  const [key, pick] = useState('')
  const [term, search] = useState('')
  const [operable, restrict] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const map = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = map.current
    const area = node?.closest('.modal-scroll')
    if (node && area && node.getBoundingClientRect().bottom > area.getBoundingClientRect().bottom)
      node.scrollIntoView({ block: 'start' })
  }, [view])
  const word = term.toLocaleLowerCase().trim()
  const options = view.controls.map((item, index) => ({ item, n: index + 1 }))
  const matches = options.filter(
    ({ item: c }) =>
      (!operable || c.actions.length > 0) &&
      (!word ||
        [c.kind, c.name, c.state, ...c.actions.map((a) => actions[a])]
          .join(' ')
          .toLocaleLowerCase()
          .includes(word)),
  )
  const chosen =
    matches.find((c) => c.item.id === key) ?? matches.find((c) => c.item.actions.length) ?? matches[0]
  const selected = chosen?.item
  const panelScale = Math.min(352 / view.width, 212 / view.height)
  const units = 1 / Math.max(panelScale, 0.001)
  function locate(n: number, id: string) {
    pick(id)
    list.current
      ?.querySelector<HTMLElement>('[data-control-row="' + n + '"]')
      ?.scrollIntoView({ block: 'nearest' })
  }
  const value = selected ? selected.actions.map((a) => actions[a]).join('、') : ''
  return (
    <section className="ly-window-preview" ref={map}>
      <header>
        <b>控件快照 · {view.controls.length} 项</b>
        <small>
          {view.width} × {view.height} 像素
        </small>
      </header>
      {view.controls.length ? (
        <div className="ly-window-map">
          <div className="ly-window-geometry">
            <svg
              viewBox={'0 0 ' + view.width + ' ' + view.height}
              role="img"
              aria-label="窗口控件位置图，选择下方或右侧条目可定位"
            >
              <rect x="0" y="0" width={view.width} height={view.height} className="ly-window-canvas" />
              {matches.map(({ item: c, n }) => {
                const text = String(n),
                  wide = c.width >= units * (text.length * 8 + 8) && c.height >= units * 12
                return (
                  <g
                    key={c.id}
                    aria-hidden="true"
                    data-action={!!c.actions.length}
                    data-selected={selected === c}
                    onClick={() => locate(n, c.id)}
                  >
                    <title>
                      {n} · {c.name || c.kind}
                    </title>
                    <rect x={c.x} y={c.y} width={c.width} height={c.height} />
                    {wide && (
                      <text x={c.x + units * 4} y={c.y + c.height / 2} dy=".34em" fontSize={units * 10}>
                        {text}
                      </text>
                    )}
                  </g>
                )
              })}
              {selected && (
                <rect
                  className="ly-window-focus"
                  x={selected.x}
                  y={selected.y}
                  width={selected.width}
                  height={selected.height}
                />
              )}
            </svg>
            {selected && (
              <>
                <b>
                  {chosen.n}　{selected.name || selected.kind}
                </b>
                <small>
                  {selected.kind}
                  {selected.state ? ' · ' + selected.state : ''}　位置 ({selected.x}, {selected.y})
                </small>
                <small>{value ? '可申请' + value : '只读'}</small>
              </>
            )}
          </div>
          <div className="ly-window-browser">
            <div>
              <label className="search-box">
                <Search size={14} />
                <input
                  type="search"
                  value={term}
                  placeholder="查找控件或动作"
                  aria-label="查找控件或动作"
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn sm"
                aria-pressed={operable}
                onClick={() => restrict(!operable)}
              >
                可操作
              </button>
            </div>
            <div className="ly-window-controls" ref={list}>
              {matches.map(({ item: c, n }) => (
                <button
                  key={c.id}
                  type="button"
                  data-control-row={n}
                  aria-pressed={c === selected}
                  onClick={() => pick(c.id)}
                >
                  <b>{n}</b>
                  <span>
                    {c.name || c.kind}
                    <small>
                      {c.kind}
                      {c.state ? ' · ' + c.state : ''}
                      {!c.actions.length ? ' · 只读' : ''}
                    </small>
                  </span>
                </button>
              ))}
              {!matches.length && <p>没有匹配项，请更换关键词或取消筛选。</p>}
            </div>
          </div>
        </div>
      ) : (
        <p>未找到可读取的控件。应用可能只绘制画面，或没有提供辅助功能接口。</p>
      )}
      <p>
        {view.truncated ? '仅列出部分可见控件。' : ''}
        这是控件位置示意图，没有读取屏幕图像。点击只会定位，筛选仅影响本机预览。
      </p>
    </section>
  )
}
