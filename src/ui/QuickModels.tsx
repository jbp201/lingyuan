import { useEffect, useMemo, useRef, useState, useId, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, Check, ChevronDown, Gauge, Plus, RefreshCw, Search, Settings2, X } from 'lucide-react'
import { safeError, show, useData } from '../core/app'
import type { Thread } from '../core/types'
import { refreshAccount, useAccount } from '../core/models'
import { tokenIssue } from '../engine/catalog'
import { effortNames, effectiveThinking, supportedEffort } from '../engine/effort'
import type { Route, Thinking } from '../engine'
import { useConversationModel } from '../core/conversation-model'
import {
  fetchAllowed,
  type AllowedModels,
  groupOptions,
  modelTarget,
  pinModel,
  pinStation,
  savedOptions,
  type Option,
} from '../core/quick-binding'
import { IconButton, Modal, Spinner, errorCaption } from './primitives'
import './quick-models.css'

type Props = {
  thread?: Thread
  project?: string
  draft?: string
  code?: boolean
  route?: Route
  effort: Thinking
  think: (v: Thinking) => void
  sets: () => void
  anchor: RefObject<HTMLButtonElement | null>
  close: () => void
}

export default function QuickModels({
  thread,
  project,
  draft,
  code = false,
  route,
  effort,
  think,
  sets,
  anchor,
  close,
}: Props) {
  const [target] = useState(() => modelTarget(thread, code))
  const choice = useConversationModel(thread, project, draft)
  const saved = useData((s) => s.bindings)
  const s = useAccount((x) => x.snapshot)
  const busy = useAccount((x) => x.busy)
  const reauth = useAccount((x) => x.reauth)
  const ready = !!s?.profile && !!s.sessionId && !reauth
  const canShowGroups = ready && s.tokens.length > 0
  const current = choice.saved?.route
  const activeToken =
    current?.kind === 'station' && current.accountId === s?.profile?.id
      ? s?.tokens.find((t) => t.id === current.tokenId && t.group === current.group)
      : undefined
  const [group, pickGroup] = useState<string | undefined>(() =>
    canShowGroups ? activeToken?.group : undefined,
  )
  const [key, chooseKey] = useState<number | undefined>(activeToken?.id)
  const [query, changeQuery] = useState('')
  const [issue, problem] = useState('')
  const [catalog, setCatalog] = useState<AllowedModels>()
  const [loadError, setLoadError] = useState('')
  const [limit, more] = useState(40)
  const [marked, mark] = useState<number>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const identifier = useId()
  const groups = useMemo(() => (s ? [...new Set(s.tokens.map((t) => t.group))] : []), [s])
  const tokens = useMemo(() => s?.tokens.filter((t) => t.group === group) ?? [], [s, group])
  const token = tokens.find((t) => t.id === key)
  useEffect(() => {
    setLoadError('')
    setCatalog(undefined)
    if (!ready || !s || group === undefined) return
    const controller = new AbortController()
    fetchAllowed(s, group, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setCatalog(value)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoadError(safeError(e))
      })
    return () => controller.abort()
  }, [s, group, ready])
  const allowed = ready && catalog?.snapshot === s && catalog?.group === group ? catalog : undefined
  const loading = group !== undefined && ready && !allowed && !loadError
  const options = useMemo(
    () =>
      group === undefined
        ? savedOptions(saved, s)
        : allowed && token
          ? groupOptions(allowed.snapshot, token, saved, allowed.names, choice.saved)
          : [],
    [saved, choice.saved, s, token, group, allowed],
  )
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = words.length ? options.filter((o) => words.every((w) => o.words.includes(w))) : options
  const visible = matches.slice(0, limit)
  const active = marked !== undefined && marked < visible.length ? marked : undefined
  const effortValue = effectiveThinking(route, effort)
  const reset = () => {
    changeQuery('')
    more(40)
    mark(undefined)
    problem('')
    list.current?.scrollTo(0, 0)
  }
  const selectGroup = (value: string) => {
    reset()
    const groupName = value ? value.slice(2) : undefined
    pickGroup(groupName)
    const available = s?.tokens.filter((t) => t.group === groupName && !tokenIssue(t)) ?? []
    chooseKey(
      activeToken && groupName === activeToken.group
        ? activeToken.id
        : available.length === 1
          ? available[0].id
          : undefined,
    )
  }
  const manage = () => {
    close()
    show({ activeDialog: reauth || (!saved.length && !ready) ? 'login' : 'route' })
  }
  const choose = (value?: Option) => {
    if (value?.issue) return
    try {
      if (!value) pinModel(target, undefined)
      else if (value.stored) pinModel(target, value.stored.id)
      else if (allowed && value.model && token) pinStation(target, allowed, token, value.model)
      else throw Error('所选令牌已变化，请重新核对。')
      close()
    } catch (error) {
      problem(safeError(error))
    }
  }
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', close)
    return () => window.removeEventListener('lingyuan:scope-leave', close)
  }, [close])
  useEffect(() => {
    const dialog = list.current?.closest('dialog')
    const button = anchor.current
    if (!dialog || !button) return
    const position = () => {
      const rect = button.getBoundingClientRect()
      const above = rect.top - 20,
        below = window.innerHeight - rect.bottom - 20
      if (window.innerWidth <= 760 || Math.max(above, below) < 348) {
        delete dialog.dataset.position
        return
      }
      const top = above >= below
      dialog.dataset.position = top ? 'above' : 'below'
      dialog.style.setProperty('--qm-space', Math.floor(top ? above : below) + 'px')
      dialog.style.setProperty(
        '--qm-left',
        Math.max(12, Math.min(rect.right - 392, window.innerWidth - 404)) + 'px',
      )
      dialog.style.setProperty(
        '--qm-anchor',
        (top ? window.innerHeight - rect.top : rect.bottom) + 8 + 'px',
      )
    }
    position()
    if (window.innerWidth > 760) input.current?.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [anchor])
  const invalid = group !== undefined && (!token || !ready)
  const move = (direction: number) => {
    if (!visible.length) return
    let n = active ?? (direction === 1 ? -1 : 0)
    for (let i = 0; i < visible.length; i++) {
      n = (n + direction + visible.length) % visible.length
      if (!visible[n]?.issue) {
        mark(n)
        document.getElementById(identifier + '-' + n)?.scrollIntoView({ block: 'nearest' })
        return
      }
    }
  }
  const status =
    issue ||
    loadError ||
    (group === undefined
      ? ''
      : reauth
        ? '登录已过期，请重新登录。'
        : token
          ? tokenIssue(token) || ''
          : '请选择此分组的令牌。')
  return createPortal(
    <Modal
      small
      title="切换模型"
      headerControls={
        <button
          type="button"
          className="text-btn qm-add-api"
          onClick={() => {
            close()
            show({ activeDialog: 'api' })
          }}
        >
          <Plus size={15} />
          添加 API
        </button>
      }
      extra="ly-quick-model"
      close={close}
      foot={
        <>
          {route && (
            <label className="qm-effort" title="调整当前对话的思考强度">
              <Gauge size={15} />
              <select
                aria-label="此对话思考强度"
                value={effortValue}
                onChange={(e) => think(e.currentTarget.value as Thinking)}
              >
                {supportedEffort(route).map((v) => (
                  <option key={v} value={v}>
                    {effortNames[v]}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
          )}
          <button className="text-btn" type="button" onClick={sets}>
            <Bookmark size={15} />
            常用组合
          </button>
          <button className="text-btn" type="button" onClick={manage}>
            <Settings2 size={15} />
            {reauth ? '重新登录' : '管理模型'}
          </button>
        </>
      }
    >
      <div className="qm-controls">
        <div className="qm-search">
          <Search size={15} />
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            ref={input}
            role="combobox"
            aria-label="查找模型和方案"
            aria-controls={identifier}
            aria-expanded="true"
            aria-activedescendant={active === undefined ? undefined : identifier + '-' + active}
            value={query}
            placeholder={group === undefined ? '搜索已保存的模型' : '搜索当前分组'}
            onChange={(e) => {
              changeQuery(e.target.value)
              more(40)
              mark(undefined)
              list.current?.scrollTo(0, 0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                move(e.key === 'ArrowDown' ? 1 : -1)
              }
              if (e.key === 'Enter') {
                const row = active !== undefined ? visible[active] : visible.find((v) => !v.issue)
                if (row) {
                  e.preventDefault()
                  choose(row)
                }
              }
            }}
          />
          {query ? (
            <IconButton
              label="清空模型搜索"
              size={14}
              icon={X}
              onClick={() => {
                changeQuery('')
                mark(undefined)
                input.current?.focus()
              }}
            />
          ) : (
            ready && (
              <IconButton
                icon={RefreshCw}
                size={14}
                disabled={busy}
                label="刷新模型目录"
                onClick={() => {
                  reset()
                  void refreshAccount().catch((e) => problem(safeError(e)))
                }}
              />
            )
          )}
        </div>
        {(canShowGroups || group !== undefined) && (
          <div className="qm-selects">
            <label>
              <select
                aria-label="模型分组"
                value={group === undefined ? '' : 'g:' + group}
                onChange={(e) => selectGroup(e.target.value)}
              >
                <option value="">已保存的模型</option>
                {group !== undefined && !groups.includes(group) && (
                  <option value={'g:' + group} disabled>
                    {group} · 已变更
                  </option>
                )}
                {groups.map((g) => (
                  <option key={g} value={'g:' + g}>
                    {g || '默认分组'}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </label>
            {group !== undefined && (
              <label>
                <select
                  aria-label="调用令牌"
                  value={token?.id ?? ''}
                  onChange={(e) => {
                    reset()
                    chooseKey(Number(e.target.value))
                  }}
                >
                  <option value="" disabled>
                    选择令牌
                  </option>
                  {tokens.map((t) => (
                    <option key={t.id} value={t.id} disabled={!!tokenIssue(t)}>
                      {[
                        t.name || '令牌 ' + t.id,
                        t.suffix ? '…' + t.suffix.slice(-4) : '#' + t.id,
                        tokenIssue(t),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} />
              </label>
            )}
          </div>
        )}
      </div>
      {errorCaption(status)}
      <div className="qm-section">
        <small>仅当前对话</small>
        {choice.fixed && (
          <button type="button" className="text-btn" onClick={() => choose()}>
            {choice.project?.chatBinding ? '跟随项目默认' : '跟随全局默认'}
          </button>
        )}
      </div>
      <div
        ref={list}
        id={identifier}
        className="qm-list"
        role="listbox"
        aria-label="可用模型"
        aria-busy={loading}
      >
        {visible.map((row, i) => (
          <button
            role="option"
            type="button"
            key={row.id}
            id={identifier + '-' + i}
            aria-selected={choice.id === row.id}
            disabled={!!row.issue}
            data-station={!!row.model}
            data-point={active === i}
            onPointerMove={() => {
              if (marked !== i) mark(i)
            }}
            onClick={() => choose(row)}
            title={[row.name, row.detail, row.issue].filter(Boolean).join(' · ')}
          >
            <span>
              <bdi>{row.name}</bdi>
              {row.model ? (
                row.model.vendor && <small>{row.model.vendor}</small>
              ) : (
                <small>{row.issue || row.detail}</small>
              )}
            </span>
            {choice.id === row.id ? <Check size={16} /> : undefined}
          </button>
        ))}
        {loading && !invalid && (
          <div className="qm-loading" role="status">
            <Spinner /> 正在读取可用模型
          </div>
        )}
        {!invalid && !loading && !status && !matches.length && (
          <p className="footnote">
            {query
              ? '没有匹配的模型'
              : group === undefined
                ? '可添加 API，或选择灵元分组'
                : '这个分组没有可用模型'}
          </p>
        )}
        {matches.length > limit && (
          <button type="button" className="text-btn qm-more" onClick={() => more(limit + 40)}>
            显示更多 · 余 {matches.length - limit} 项
          </button>
        )}
      </div>
    </Modal>,
    document.body,
  )
}
