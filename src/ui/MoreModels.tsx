import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'

type Props = {
  items: string[]
  selected: string[]
  active: string
  choose: (key: string) => void
  change: (keys: string[]) => void
  busy: boolean
}

/** The primary remains the model used for this conversation. Extra models
 * only appear in the switcher after the user commits the form. */
export default function MoreModels({ items, selected, active, choose, change, busy }: Props) {
  const [open, expand] = useState(false)
  const [query, search] = useState('')
  const [limit, show] = useState(40)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open) box.current?.scrollIntoView({ block: 'nearest' })
  }, [open])
  const checked = useMemo(() => new Set(selected), [selected])
  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim().split(/\s+/u).filter(Boolean)
    if (!q.length) return items
    return items.filter((name) => q.every((term) => name.toLowerCase().includes(term)))
  }, [items, query])
  if (!items.length || (items.length === 1 && items[0] === active)) return null
  const toggle = (item: string) => {
    if (item === active) return
    if (checked.has(item)) change(selected.filter((n) => n !== item))
    else change([...selected, item])
  }
  const alternate =
    items.length === 2 && items.includes(active) ? items.find((n) => n !== active) : undefined
  if (alternate)
    return (
      <label className="ly-api-default ly-api-also">
        <input
          type="checkbox"
          checked={checked.has(alternate)}
          disabled={busy}
          onChange={() => toggle(alternate)}
        />
        <span>同时添加 {alternate}</span>
      </label>
    )
  return (
    <div className="ly-api-multiple" ref={box}>
      <button type="button" className="ly-api-more" onClick={() => expand(!open)} aria-expanded={open}>
        <span>{items.length > 8 ? '搜索或多选模型' : '选择更多模型'}</span>
        {selected.length > 0 && <small>另选 {selected.length} 个</small>}
        <ChevronDown size={15} />
      </button>
      {open && (
        <>
          {items.length > 8 && (
            <div className="search-box">
              <Search size={15} />
              <input
                type="search"
                placeholder="搜索模型"
                aria-label="搜索接口模型"
                value={query}
                spellCheck={false}
                autoCapitalize="none"
                onChange={(e) => {
                  search(e.target.value)
                  show(40)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (!e.nativeEvent.isComposing && filtered[0] && e.nativeEvent.keyCode !== 229)
                      choose(filtered[0])
                  }
                }}
              />
            </div>
          )}
          <div className="ly-api-catalogue" role="group" aria-label="同时保存的模型">
            {filtered.slice(0, limit).map((name) => {
              const main = active === name
              return (
                <div key={name}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy || main}
                      checked={main || checked.has(name)}
                      onChange={() => toggle(name)}
                    />
                    <span>{name}</span>
                  </label>
                  <button
                    type="button"
                    disabled={busy || main}
                    className="text-btn"
                    aria-label={main ? '已选用 ' + name : '选用 ' + name}
                    onClick={() => choose(name)}
                  >
                    {main ? (
                      <>
                        <Check size={14} />
                        已选用
                      </>
                    ) : (
                      '选用'
                    )}
                  </button>
                </div>
              )
            })}
            {!filtered.length && <p className="footnote">没有匹配的模型</p>}
            {filtered.length > limit && (
              <button type="button" className="text-btn" onClick={() => show(limit + 40)}>
                显示更多
              </button>
            )}
          </div>
          {selected.length > 0 && (
            <button className="text-btn" type="button" disabled={busy} onClick={() => change([])}>
              清除多选
            </button>
          )}
        </>
      )}
    </div>
  )
}
