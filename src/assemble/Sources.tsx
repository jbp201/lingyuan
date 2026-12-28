import { ArrowDown, ArrowUp, CircleHelp, Layers, Trash2, X } from 'lucide-react'
import { formatBytes } from '../shared/lan'
import { IconButton } from '../ui/primitives'
import { byFile, keys, remove, type Deck, type Source } from './pages'
import type { AssembleDesk } from './session'

export function badge(id: string) {
  return (
    <b className="lyasm-badge" data-ink={(id.charCodeAt(0) - 65) % 4}>
      {id}
    </b>
  )
}

export function Sources({
  deck,
  desk,
  select,
  clear,
  guide,
}: {
  deck: Deck
  desk: AssembleDesk
  select: (source: Source) => void
  clear: () => void
  guide: () => void
}) {
  const { pages, sources } = deck
  const grouped = byFile(deck, 0, 0)
  const mixed = grouped.pages.some((p, i) => p !== pages[i])
  return (
    <section className="lyasm-sources" aria-label="来源文件">
      <header>
        <strong>来源文件</strong>
        <span>{sources.length}</span>
      </header>
      {sources.length > 1 && <p className="lyasm-hint">上下移动文件会重新归组，保留各文件内的页序。</p>}
      {mixed && (
        <button className="text-btn" onClick={() => desk.edit(grouped)}>
          <Layers size={15} />
          按文件归组
        </button>
      )}
      <ol>
        {sources.map((source, i) => {
          const { id, file } = source
          const from = pages.filter((p) => p.source === id)
          const allPicked = from.every((p) => deck.picked.has(p.id))
          return (
            <li key={id} data-file={id} data-picked={allPicked}>
              <button
                className="lyasm-source"
                onClick={() => select(source)}
                title={file.name}
                aria-label={`选中文件 ${id} 的全部页面，${file.name}`}
              >
                {badge(id)}
                <span>
                  <strong>{file.name}</strong>
                  <small>
                    {from.length === source.count
                      ? `${from.length} 页`
                      : `保留 ${from.length} / ${source.count} 页`}{' '}
                    · {formatBytes(file.size)}
                  </small>
                  {(source.marked.length > 0 || source.layers) && (
                    <small className="lyasm-caution">
                      {source.marked.length ? '含批注' : ''}
                      {source.layers ? ' 含图层' : ''}
                    </small>
                  )}
                </span>
              </button>
              <div className="lyasm-file-ops">
                <IconButton
                  label={`上移文件 ${id}`}
                  icon={ArrowUp}
                  disabled={i === 0}
                  onClick={() => desk.edit(byFile(deck, i, -1))}
                />
                <IconButton
                  label={`下移文件 ${id}`}
                  icon={ArrowDown}
                  disabled={i === sources.length - 1}
                  onClick={() => desk.edit(byFile(deck, i, 1))}
                />
                <IconButton
                  label={`移除文件 ${id}`}
                  icon={X}
                  onClick={() => (sources.length > 1 ? desk.edit(remove(deck, keys(from))) : clear())}
                />
              </div>
            </li>
          )
        })}
      </ol>
      <footer>
        <p className="lyasm-hint">本次会话暂存。重载或切换账号后清空，请及时导出。</p>
        <div>
          <button className="text-btn subtle" onClick={guide}>
            <CircleHelp size={15} />
            组卷说明
          </button>
          <button className="text-btn subtle" onClick={clear}>
            <Trash2 size={15} />
            清空
          </button>
        </div>
      </footer>
    </section>
  )
}
