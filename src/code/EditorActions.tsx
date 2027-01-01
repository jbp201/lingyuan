import { useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Braces,
  Bug,
  ChevronRight,
  FileSearch,
  Files,
  LayoutTemplate,
  Paperclip,
  Search,
  WandSparkles,
} from 'lucide-react'
import { Modal } from '../ui/primitives'
import type { CodeWorkspace, CodeState } from './workspace'
import type { Target } from './context'
import { ReplyReturn } from './reply-links/Return'

type Props = {
  workspace: CodeWorkspace
  ask?: (target: Target) => void
  find: () => void
  requirements: () => void
  manageContext?: () => void
  symbols?: () => void
}
export function EditorActions({ workspace, ask, find, requirements, manageContext, symbols }: Props) {
  const range = workspace.codeSelection
  const selected = !!range?.text.trim()
  const tab = workspace.active
  const staged = workspace.getState().contextParts.length
  return (
    <div className="lyc-commands">
      <ReplyReturn workspace={workspace} />
      <button
        className="lyc-where"
        onClick={find}
        title="快速打开文件或定位行 · Ctrl+P"
        aria-label="快速定位"
      >
        <FileSearch size={14} />
        <span>{tab?.path ?? '查找文件'}</span>
        {range && (
          <small>
            {range.fromLine}:{range.fromColumn}
            {selected ? ' · ' + range.text.length + ' 字' : ''}
          </small>
        )}
      </button>
      {symbols && (
        <button
          className="lyc-symbol-entry"
          title="代码符号 · Ctrl+Shift+O　按住 Alt 悬停看类型，Ctrl+F12 查实现"
          aria-label="代码符号"
          onClick={symbols}
        >
          <Braces size={14} />
          符号
        </button>
      )}
      {manageContext && (
        <button
          className="lyc-ctx-trigger"
          aria-label="管理项目上下文"
          title="选择多个文件或代码片段 · Ctrl+Alt+J"
          onClick={manageContext}
        >
          <Files size={14} />
          上下文{staged > 0 && <b>{staged}</b>}
        </button>
      )}
      {ask && (
        <>
          <button
            title="附上代码和行号 · Ctrl+Alt+K"
            aria-label={selected ? '附上选区和行号' : '附上代码和行号'}
            onClick={() => ask({ intent: 'attach' })}
          >
            <Paperclip size={14} />
          </button>
          <button
            title={selected ? '解释当前选区' : '解释当前代码'}
            onClick={() => ask({ intent: 'explain' })}
          >
            <BookOpen size={14} />
            {selected ? '解释选区' : '解释'}
          </button>
          <button title="只读分析，定位问题" onClick={() => ask({ intent: 'diagnose' })}>
            <Bug size={14} />
            定位问题
          </button>
          <button title="描述要实现的界面或功能" onClick={requirements}>
            <LayoutTemplate size={14} />
            实现需求
          </button>
        </>
      )}
    </div>
  )
}

export function Requirements({
  workspace,
  send,
  close,
}: {
  workspace: CodeWorkspace
  send: (target: Target) => void
  close: () => void
}) {
  const [description, edit] = useState('')
  const selected = !!workspace.selection.trim()
  const [include, toggle] = useState(selected)
  return (
    <Modal
      title="实现界面或功能"
      hint="需求将加入项目助手草稿。发送后，文件修改和本机命令仍需确认。"
      close={close}
      extra="lyc-modal"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!description.trim()}
            onClick={() => {
              send({ intent: 'implement', description, includeCode: include })
              close()
            }}
          >
            <WandSparkles size={15} />
            带入助手
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>希望用户完成什么操作？</span>
          <textarea
            rows={6}
            maxLength={10000}
            autoFocus
            value={description}
            onChange={(e) => edit(e.target.value)}
            placeholder="例如，为当前页面添加按状态筛选，手机上用底部选择面板，结果为空时显示清除筛选按钮。"
          />
        </label>
        {workspace.active && (
          <label className="row">
            <input type="checkbox" checked={include} onChange={(event) => toggle(event.target.checked)} />
            附上{selected ? '已选代码' : '当前文件代码或光标附近片段'}
          </label>
        )}
      </div>
    </Modal>
  )
}

type OpenProps = {
  state: CodeState
  open: (path: string, line?: number, column?: number) => void
  close: () => void
  initial: string
  symbols?: (query: string) => void
}
export function QuickOpen({ state, open, close, initial, symbols }: OpenProps) {
  const [query, search] = useState(initial)
  const [cursor, move] = useState(0)
  const match = query.trim().match(/^(.*?)(?::(\d+)(?::(\d+))?|:)$/)
  const name = (match ? match[1] : query).trim().toLowerCase()
  const line = Number(match?.[2] || 0),
    column = Number(match?.[3] || 1)
  const files = useMemo(() => {
    const unique = [
      ...new Set([
        ...(state.active ? [state.active] : []),
        ...state.tabs.map((row) => row.path),
        ...state.files.map((row) => row.path),
      ]),
    ]
    if (!name) return unique.slice(0, 24)
    const keys = name.split(/\s+/)
    return unique
      .filter((path) => keys.every((key) => path.toLowerCase().includes(key)))
      .sort((a, b) => {
        const rank = (path: string) => {
          const base = path.split('/').at(-1)!.toLowerCase()
          return base === name ? 0 : base.startsWith(name) ? 1 : base.includes(name) ? 2 : 3
        }
        return rank(a) - rank(b) || a.length - b.length
      })
      .slice(0, 28)
  }, [name, state.active, state.tabs, state.files])
  const current = files[Math.min(files.length - 1, cursor)]
  function choose(path: string) {
    close()
    open(path, line, column)
  }
  useEffect(() => {
    document.querySelector('.lyc-jump [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current])
  return (
    <Modal
      title="快速打开"
      hint="输入名称、文件名:行:列，或输入 :行 跳到当前文件位置。"
      close={close}
      extra="lyc-modal"
    >
      <div className="search-box">
        <Search size={16} />
        <input
          autoFocus
          value={query}
          placeholder="查找文件或行号"
          aria-label="查找文件或行号"
          onChange={(e) => {
            search(e.target.value)
            move(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !current) return
            if (event.key === 'Enter') {
              event.preventDefault()
              choose(current)
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              move((cursor + (event.key === 'ArrowDown' ? 1 : files.length - 1)) % files.length)
            }
          }}
        />
      </div>
      {symbols && (
        <button className="text-btn lyc-project-symbols" onClick={() => symbols(match ? match[1] : query)}>
          <Braces size={14} />
          按项目符号查找
        </button>
      )}
      <div className="lyc-jump" role="listbox" aria-label="匹配文件">
        {files.map((path) => (
          <button key={path} role="option" aria-selected={path === current} onClick={() => choose(path)}>
            <Braces size={14} />
            <span>{path}</span>
            {line > 0 ? <small>第 {line} 行</small> : path === state.active && <small>当前</small>}
            <ChevronRight size={14} />
          </button>
        ))}
        {!current && <p className="footnote">没有匹配的文件。</p>}
      </div>
    </Modal>
  )
}
