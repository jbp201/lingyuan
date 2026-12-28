import { useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  Bookmark,
  Check,
  FolderOpen,
  LibraryBig,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { emptySearch, type SearchState } from './use-results'

export type View = 'search' | 'saved'
interface Props {
  view: View
  tab: (value: View) => void
  request: SearchState
  search: (query: SearchState) => void
  savedFilter: string
  filter: (value: string) => void
  matchCount: number
  savedCount: number
  topic?: string
  panel: () => void
  count: number
  sourceCount: number
  diverse: boolean
  diversify: (value: boolean) => void
}
export function SearchBar({
  view,
  tab,
  request,
  search,
  savedFilter,
  filter,
  matchCount,
  savedCount,
  topic,
  panel,
  count,
  sourceCount,
  diverse,
  diversify,
}: Props) {
  const savedView = view === 'saved'
  const [input, type] = useState(request.similar ? '' : request.query)
  const form = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  useEffect(() => type(request.similar ? '' : request.query), [request])
  useEffect(() => {
    const shortcuts = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        form.current?.select()
      }
    }
    document.addEventListener('keydown', shortcuts)
    return () => document.removeEventListener('keydown', shortcuts)
  }, [])
  const clear = () => {
    if (savedView) filter('')
    else {
      type('')
      search(emptySearch)
    }
    form.current?.focus()
  }
  return (
    <div className="lyk-controls">
      <div className="row spread">
        <nav className="lyk-tabs">
          <button aria-pressed={!savedView} onClick={() => tab('search')}>
            <Search size={16} />
            检索
          </button>
          <button aria-pressed={savedView} onClick={() => tab('saved')}>
            <Bookmark size={16} />
            证据夹
            {!!savedCount && <span>{savedCount}</span>}
          </button>
        </nav>
        <button className="btn sm lyk-filter" onClick={panel}>
          <SlidersHorizontal size={15} />
          范围 {sourceCount}
        </button>
        <span className="lyk-count">
          {sourceCount} 份来源 · {count.toLocaleString()} 段
        </span>
      </div>
      {topic && (
        <div className="lyk-narrow-topic">
          <FolderOpen size={14} />
          <strong>{topic}</strong>
        </div>
      )}
      <form
        className="lyk-search"
        onSubmit={(e) => {
          e.preventDefault()
          if (composing.current) return
          if (!savedView) search({ query: input.trim() })
          if (matchMedia('(pointer: coarse)').matches) form.current?.blur()
        }}
      >
        <Search size={18} className="muted" />
        <input
          ref={form}
          aria-label={savedView ? '搜索证据夹' : '检索来源'}
          enterKeyHint="search"
          maxLength={300}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
          placeholder={savedView ? '搜索收藏、来源或个人批注' : '关键词、短语或问题'}
          value={savedView ? savedFilter : input}
          onChange={(e) => {
            if (savedView) filter(e.target.value)
            else {
              type(e.target.value)
              if (!e.target.value) search(emptySearch)
            }
          }}
        />
        {!!(savedView ? savedFilter : input || request.similar) && (
          <button className="icon-btn" aria-label="清空检索" type="button" onClick={clear}>
            <X size={17} />
          </button>
        )}
        {!savedView && (
          <button className="btn primary" disabled={!input.trim() || !sourceCount}>
            检索 <ArrowRight size={15} />
          </button>
        )}
      </form>
      <div className="lyk-subhead">
        {savedView ? (
          <span>本机收藏 · {matchCount} 条</span>
        ) : request.similar ? (
          <button className="text-btn" onClick={clear}>
            <span>与「{request.similar.title}」相似的段落</span>
            <X size={14} />
          </button>
        ) : request.query ? (
          <span>与「{request.query}」相关</span>
        ) : (
          <span>“精确短语”　-排除词</span>
        )}
        {!savedView && sourceCount > 1 && (
          <button
            aria-pressed={diverse}
            onClick={() => diversify(!diverse)}
            title="优先展示不同来源的匹配段落"
          >
            {diverse ? <Check size={14} /> : <LibraryBig size={14} />}多来源优先
          </button>
        )}
      </div>
    </div>
  )
}
