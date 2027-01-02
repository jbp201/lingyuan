import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { Mark, Modal, Spinner } from '../ui/primitives'
import type { ManagerAPI, Service, Catalog, Setup } from './view-model'
import { officialTools as lingyuan } from './names'
import './manager.css'

type Task = 'load' | 'read' | 'save' | 'remove'
const limit = 6
const taskNames = { load: '正在加载', read: '正在读取工具', save: '正在保存', remove: '正在移除' }
function setup(service?: Service): Setup {
  const version = service?.version
  return {
    ...(service ? { id: service.id, rev: service.rev } : {}),
    label: service?.label ?? '',
    url: service?.url ?? '',
    token: '',
    protocol: version === '2025-11-25' || version === '2026-07-28' ? version : 'auto',
  }
}
function displayError(reason: unknown, token = '') {
  let message = reason instanceof Error ? reason.message : ''
  if (token) message = message.replaceAll(token, '•••').replaceAll(encodeURIComponent(token), '•••')
  return message.replace(/Bearer\s+\S+/gi, 'Bearer •••').slice(0, 220) || '操作未完成，请重试。'
}

function Secret({
  text,
  saved,
  disabled,
  change,
}: {
  text: string
  saved: boolean
  disabled: boolean
  change: (value: string) => void
}) {
  const [visible, reveal] = useState(false)
  useEffect(() => {
    if (!visible) return
    const mask = () => reveal(false)
    const timeout = window.setTimeout(mask, 4000)
    window.addEventListener('blur', mask)
    document.addEventListener('visibilitychange', mask)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('blur', mask)
      document.removeEventListener('visibilitychange', mask)
    }
  }, [visible])
  useLayoutEffect(() => {
    if (disabled) reveal(false)
  }, [disabled])
  const label = visible ? '隐藏令牌' : '暂时显示令牌'
  return (
    <div
      className="secret"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) reveal(false)
      }}
    >
      <input
        type={visible && !disabled ? 'text' : 'password'}
        className="input"
        value={text}
        autoComplete="new-password"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-label="专用访问令牌"
        disabled={disabled}
        placeholder={saved ? '留空沿用已保存的令牌' : '仅用于此服务'}
        onChange={(e) => {
          reveal(false)
          change(e.target.value)
        }}
      />
      {!!text && (
        <button
          className="icon-btn"
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={visible}
          disabled={disabled}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => reveal(!visible)}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
    </div>
  )
}

function Settings({
  value,
  stored,
  desktop,
  disabled,
  update,
}: {
  value: Setup
  stored?: Service
  desktop: boolean
  disabled: boolean
  update: (next: Setup) => void
}) {
  const same = !!stored && value.url === stored.url
  const changedKey = !!stored?.hasToken && !same
  const [revision, renew] = useState(0)
  const blank =
    !stored &&
    !value.id &&
    !value.rev &&
    !value.url &&
    !value.label &&
    !value.token &&
    !value.forget &&
    value.protocol === 'auto'
  return (
    <fieldset className="lymcp-fields" disabled={disabled}>
      <label>
        服务地址
        <input
          type="url"
          className="input"
          placeholder="输入 MCP 服务地址"
          aria-label="服务地址"
          required
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          value={value.url}
          onChange={(e) => {
            // A new destination must not inherit the old field, even via native Undo.
            renew((n) => n + 1)
            update({ ...value, url: e.target.value, token: '', forget: false })
          }}
        />
        <small aria-live="polite">
          {!value.id && value.url === lingyuan.url && !value.token
            ? '无需令牌，点「读取工具」后才连接。'
            : desktop
              ? '使用不带参数的 HTTPS 地址。本机 HTTP 需指定端口。'
              : '使用不带参数的 HTTPS 地址。'}
        </small>
      </label>
      <label>
        服务名称 <small>可选</small>
        <input
          className="input"
          aria-label="服务名称"
          autoComplete="off"
          maxLength={50}
          placeholder="留空使用域名"
          value={value.label}
          onChange={(e) => update({ ...value, label: e.target.value })}
        />
      </label>
      {(value.url.trim() !== lingyuan.url || changedKey) && (
        <div>
          <div className="lymcp-token-title">专用访问令牌 {!changedKey && <small>可选</small>}</div>
          <Secret
            key={revision}
            text={value.token}
            saved={!!stored?.hasToken && same && !value.forget}
            disabled={disabled || !!value.forget}
            change={(token) => update({ ...value, token })}
          />
          {changedKey && <p className="lymcp-note">地址已更改。请重新输入令牌，或选择不使用令牌。</p>}
          {stored?.hasToken && (
            <label className="lymcp-forget">
              <input
                type="checkbox"
                checked={!!value.forget}
                onChange={(e) => {
                  renew((n) => n + 1)
                  update({ ...value, token: '', forget: e.target.checked })
                }}
              />
              {same ? '清除已保存的令牌' : '不使用令牌'}
            </label>
          )}
        </div>
      )}
      {blank && (
        <button
          type="button"
          className="lymcp-preset"
          aria-label="填入灵元工具服务"
          aria-description="查使用手册和技能。填入后，点「读取工具」才连接。"
          onClick={() => {
            renew((n) => n + 1)
            update({ ...setup(), ...lingyuan })
          }}
        >
          <Mark size={34} />
          <span>
            <strong>{lingyuan.label}</strong>
            <small>查使用手册和技能</small>
          </span>
          <span>
            填入 <ArrowUp size={14} aria-hidden />
          </span>
        </button>
      )}
      <details className="lymcp-advanced">
        <summary>
          高级选项 <small>{value.protocol === 'auto' ? '自动选择协议' : value.protocol}</small>
        </summary>
        <label>
          协议版本
          <select
            className="input"
            aria-label="协议版本"
            value={value.protocol}
            onChange={(e) => update({ ...value, protocol: e.target.value as Setup['protocol'] })}
          >
            <option value="auto">自动</option>
            <option value="2026-07-28">2026-07-28</option>
            <option value="2025-11-25">2025-11-25</option>
          </select>
        </label>
      </details>
    </fieldset>
  )
}

type Tool = Catalog['tools'][number]
function ToolRow({
  tool,
  selected,
  toggle,
  disabled,
}: {
  tool: Tool
  selected: boolean
  toggle?: (name: string) => void
  disabled: boolean
}) {
  const [expanded, expand] = useState(false)
  const description = tool.description?.trim() || ''
  const long = description.length > 130
  const title = tool.title?.trim()
  const Tag = toggle ? 'label' : 'div'
  return (
    <li data-selected={selected} data-problem={!!tool.problem}>
      <Tag className="lymcp-row">
        {toggle && (
          <input
            type="checkbox"
            checked={selected}
            aria-label={title && title !== tool.name ? title + ' · ' + tool.name : tool.name}
            aria-description={tool.problem}
            disabled={disabled || !!tool.problem}
            onChange={() => toggle(tool.name)}
          />
        )}
        <span>
          <bdi>{title || tool.name}</bdi>
          {title && title !== tool.name && <code dir="ltr">{tool.name}</code>}
          {description && (
            <span className="lymcp-description" dir="auto">
              {long && !expanded
                ? description.slice(0, 130).replace(/[\uD800-\uDBFF]$/u, '') + '…'
                : description}
            </span>
          )}
          {tool.problem && <span className="lymcp-problem">{tool.problem}</span>}
        </span>
      </Tag>
      {long && (
        <button
          className="text-btn lymcp-more"
          type="button"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? '收起说明' : '展开说明'}
        </button>
      )}
    </li>
  )
}

function Tools({
  catalog,
  selected = [],
  toggle,
  busy,
}: {
  catalog: Pick<Catalog, 'tools' | 'ignored'>
  selected?: string[]
  toggle?: (name: string) => void
  busy: boolean
}) {
  const [query, search] = useState('')
  const [only, filter] = useState(false)
  const chosen = !!toggle && only && selected.length > 0
  const term = query.trim().normalize('NFKC').toLowerCase()
  const rows = catalog.tools.filter(
    (tool) =>
      (!chosen || selected.includes(tool.name)) &&
      (!term ||
        [tool.name, tool.title, tool.description].some((s) =>
          s?.normalize('NFKC').toLowerCase().includes(term),
        )),
  )
  const full = selected.length >= limit
  return (
    <section aria-label="工具目录" className="lymcp-tools">
      <div className="lymcp-search">
        <label className="search-box">
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索工具"
            placeholder="搜索工具"
            value={query}
            onChange={(e) => search(e.currentTarget.value)}
          />
        </label>
        {toggle && (
          <button
            className="btn sm"
            type="button"
            aria-pressed={chosen}
            disabled={busy || (!chosen && !selected.length)}
            onClick={() => {
              filter(!chosen)
              search('')
            }}
          >
            {chosen ? '查看全部' : '已选'} {selected.length}/{limit}
          </button>
        )}
      </div>
      <div className="lymcp-count" role="status">
        {term || chosen ? rows.length + ' 项匹配' : catalog.tools.length + ' 个工具'}
        {!!catalog.ignored && <span> · 已略过 {catalog.ignored} 个不兼容项</span>}
        {full && <span> · 已选满，请先取消一项再更换</span>}
      </div>
      {rows.length ? (
        <ul>
          {rows.map((tool) => (
            <ToolRow
              key={tool.name}
              tool={tool}
              selected={selected.includes(tool.name)}
              toggle={
                toggle &&
                ((name) => {
                  if (chosen && selected.length === 1) filter(false)
                  toggle(name)
                })
              }
              disabled={busy || (full && !selected.includes(tool.name))}
            />
          ))}
        </ul>
      ) : (
        <p className="lymcp-empty">{term ? '没有匹配的工具' : '此服务未提供可用工具'}</p>
      )}
    </section>
  )
}

export default function Manager({ close, api }: { close: () => void; api: ManagerAPI }) {
  const [services, list] = useState<Service[]>()
  const [pendingId, pending] = useState(api.use ? api.active?.id : undefined)
  const [id, pick] = useState('')
  const [names, choose] = useState<string[]>([])
  const [input, edit] = useState<Setup>()
  const [catalog, review] = useState<Catalog>()
  const [removing, remove] = useState<Service>()
  const [task, progress] = useState<Task>()
  const [error, issue] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  const content = useRef<HTMLDivElement>(null)
  const current = services?.find((service) => service.id === id)
  const stored = current && input?.id === current.id ? current : undefined
  const busy = !!task
  const saving = task === 'save' || task === 'remove'
  const entered = input && !catalog
  const canRead =
    input &&
    input.url.trim() &&
    (!stored?.hasToken || stored.url === input.url || input.forget || input.token)

  function abort() {
    active.current?.abort()
    active.current = undefined
    progress(undefined)
  }
  function dismiss() {
    if (saving) return
    abort()
    close()
  }
  async function run<T>(
    type: Task,
    action: (signal: AbortSignal) => Promise<T>,
    success: (value: T) => void,
    token = '',
  ) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    progress(type)
    issue('')
    try {
      const value = await action(controller.signal)
      if (!controller.signal.aborted) success(value)
    } catch (error) {
      if (!controller.signal.aborted) issue(displayError(error, token))
    } finally {
      if (active.current === controller) {
        active.current = undefined
        progress(undefined)
      }
    }
  }
  function select(item?: Service) {
    pick(item?.id || '')
    edit(item ? undefined : setup())
    review(undefined)
    remove(undefined)
    issue('')
    choose([])
  }
  function load() {
    void run(
      'load',
      () => api.list(),
      (items) => {
        list(items)
        const previous = api.use ? api.active : undefined
        const current = items.find((s) => s.id === previous?.id)
        select(current ?? items[0])
        // Consume the opening snapshot only once. A refreshed service can
        // expose different tools with the same names, even at the same URL.
        if (current && previous)
          choose(
            current.tools
              .filter((t) => !t.problem && previous.names.includes(t.name))
              .slice(0, limit)
              .map((t) => t.name),
          )
      },
    )
  }
  useEffect(() => {
    load()
    const leave = () => {
      active.current?.abort()
      close()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
      active.current?.abort()
      active.current = undefined
    }
  }, [])
  useLayoutEffect(() => {
    const box = content.current?.parentElement
    if (box) box.scrollTop = 0
  }, [id, entered, catalog, removing])
  useLayoutEffect(() => {
    if (error)
      content.current?.querySelector<HTMLElement>('[role=alert]')?.scrollIntoView({ block: 'nearest' })
  }, [error])
  function read(value: Setup) {
    const next = { ...value, url: value.url.trim(), label: value.label.trim() }
    if (stored?.hasToken && value.url !== stored.url && !value.token && !value.forget) return
    if (/[?#\\\s]/u.test(next.url) || /^[^:]+:\/\/[^/]*@/i.test(next.url))
      return issue('地址不能带账号、密码、空格或查询参数。')
    try {
      const url = new URL(next.url)
      const local =
        api.desktop && /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}(?:\/|$)/i.test(next.url)
      if ((!local && url.protocol !== 'https:') || url.port === '0' || url.username || url.password)
        throw Error()
    } catch {
      return issue(
        api.desktop ? '请填写 HTTPS 地址，或为本机 HTTP 地址指定端口。' : '请填写完整的 HTTPS 地址。',
      )
    }
    if (next.token && /[^\x21-\x7e]/.test(next.token)) return issue('请检查令牌中的空格、换行或全角字符。')
    if (next.token.length > 8192) return issue('访问令牌过长。')
    void run(
      'read',
      (signal) => api.discover(next, signal),
      (data) => {
        edit(next)
        review(data)
      },
      next.token,
    )
  }
  function save() {
    if (!input || !catalog) return
    void run(
      'save',
      () => api.save(input, catalog.ticket),
      (item) => {
        if (pendingId === input.id || pendingId === item.id) pending(undefined)
        list([item, ...(services ?? []).filter((s) => s.id !== item.id && s.id !== input.id)])
        select(item)
      },
      input.token,
    )
  }
  function drop(item: Service) {
    void run(
      'remove',
      () => api.remove(item),
      () => {
        if (pendingId === item.id) pending(undefined)
        const rest = (services ?? []).filter((s) => s.id !== item.id)
        list(rest)
        select(rest[0])
      },
    )
  }
  function finish(action: () => void) {
    if (active.current) return
    issue('')
    try {
      action()
    } catch (error) {
      issue(displayError(error))
    }
  }
  const picking = !!api.use && !!current && !input && !removing
  const footer = removing ? (
    <>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => {
          remove(undefined)
          issue('')
        }}
      >
        取消
      </button>
      <button type="button" className="btn negative" disabled={busy} onClick={() => drop(removing)}>
        {busy && <Spinner />}移除服务
      </button>
    </>
  ) : input ? (
    <>
      {task === 'read' ? (
        <button type="button" className="btn" onClick={abort}>
          取消读取
        </button>
      ) : (
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => {
            issue('')
            if (catalog) review(undefined)
            else if (current) edit(undefined)
            else dismiss()
          }}
        >
          {catalog ? '返回编辑' : current ? '返回' : '取消'}
        </button>
      )}
      <button
        key={catalog ? 'save' : 'read'}
        type="button"
        className="btn primary"
        disabled={busy || (!catalog && !canRead)}
        onClick={(e) => {
          if (e.detail < 2) catalog ? save() : read(input)
        }}
      >
        {busy && <Spinner />}
        {task ? taskNames[task] : catalog ? (input.id ? '保存更新' : '保存服务') : '读取工具'}
      </button>
    </>
  ) : (
    <>
      {picking && api.clear && pendingId === current?.id && (
        <button
          className="text-btn lymcp-clear"
          type="button"
          disabled={busy}
          onClick={() => finish(() => api.clear?.())}
        >
          取消选用
        </button>
      )}
      {task === 'read' ? (
        <button type="button" className="btn" onClick={abort}>
          取消读取
        </button>
      ) : picking && current ? (
        <button
          key="apply-tools"
          className="btn primary"
          type="button"
          disabled={busy || !names.length}
          onClick={() => finish(() => api.use?.(current, [...names]))}
        >
          用于下一条
        </button>
      ) : (
        <button className="btn" type="button" onClick={dismiss}>
          关闭
        </button>
      )}
    </>
  )
  return (
    <Modal
      title="工具服务 (MCP)"
      close={dismiss}
      extra="lymcp"
      foot={
        <>
          {picking && (
            <p className="lymcp-usage">仅下一条「智能」或「执行」消息会附上工具说明。调用前需确认参数。</p>
          )}
          {footer}
        </>
      }
    >
      <div className="lymcp-body" ref={content} aria-busy={busy}>
        {error && (
          <div className="lymcp-error" role="alert">
            {error}
          </div>
        )}
        {!services ? (
          busy || !error ? (
            <div className="lymcp-empty" role="status">
              <Spinner />
              正在加载
            </div>
          ) : (
            <button type="button" className="btn" onClick={load}>
              重新加载
            </button>
          )
        ) : removing ? (
          <section className="lymcp-confirm">
            <h3>移除「{removing.label}」？</h3>
            <p dir="ltr">{removing.url}</p>
            <p>将从本机移除服务、工具目录和专用令牌。</p>
          </section>
        ) : input ? (
          catalog ? (
            <>
              <div className="lymcp-info">
                <strong>{input.label || '核对工具目录'}</strong>
                <span dir="ltr">{catalog.url}</span>
                <small>
                  协议 {catalog.version}
                  {api.use ? ' · 保存后可选择工具' : ''}
                </small>
              </div>
              <Tools catalog={catalog} busy={busy} />
            </>
          ) : (
            <Settings
              value={input}
              stored={stored}
              desktop={api.desktop}
              disabled={busy}
              update={(next) => {
                issue('')
                edit(next)
              }}
            />
          )
        ) : current ? (
          <>
            <div className="lymcp-service">
              <label>
                <select
                  className="input"
                  aria-label="选择工具服务"
                  disabled={busy}
                  value={id}
                  onChange={(e) => {
                    const next = services.find((s) => s.id === e.target.value)
                    if (next) select(next)
                  }}
                >
                  {services.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.label || s.url}
                      {services.some((other) => other.id !== s.id && other.label === s.label)
                        ? ' · ' + s.url
                        : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </label>
              <button
                type="button"
                className="btn sm"
                disabled={busy}
                onClick={() => {
                  issue('')
                  edit(setup())
                }}
              >
                <Plus size={15} />
                添加服务
              </button>
            </div>
            <div className="lymcp-info">
              <span dir="ltr">{current.url}</span>
              <div className="lymcp-actions">
                <small>
                  {current.version}
                  {current.hasToken ? ' · 已设令牌' : ''}
                </small>
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() => read(setup(current))}
                >
                  {busy ? <Spinner /> : <RefreshCw size={14} />}更新目录
                </button>
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() => {
                    issue('')
                    edit(setup(current))
                  }}
                >
                  <Pencil size={14} />
                  编辑
                </button>
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={() => {
                    issue('')
                    remove(current)
                  }}
                >
                  <Trash2 size={14} />
                  移除
                </button>
              </div>
            </div>
            <Tools
              key={current.id + ':' + current.rev}
              catalog={current}
              busy={busy}
              selected={names}
              toggle={
                api.use
                  ? (name) => {
                      issue('')
                      choose((before) =>
                        before.includes(name)
                          ? before.filter((n) => n !== name)
                          : before.length < limit
                            ? [...before, name]
                            : before,
                      )
                    }
                  : undefined
              }
            />
          </>
        ) : null}
      </div>
    </Modal>
  )
}
