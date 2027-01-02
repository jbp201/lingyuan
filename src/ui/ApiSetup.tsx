import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react'
import { id, safeError, scope, show, threadById, ui, useData } from '../core/app'
import { saveProviderModels, directFlash, engine, inspectModels, useAccount } from '../core/models'
import { savedServices } from '../core/provider-models'
import { modelTarget, isModelTarget, pinModel } from '../core/quick-binding'
import { useProjectChat } from '../core/project-chat'
import type { DirectRoute, Protocol } from '../engine'
import { Modal, IconButton, Spinner, errorCaption } from './primitives'
import './api-setup.css'
import MoreModels from './MoreModels'
import './more-models.css'

type Source = 'deepseek' | 'custom'
type Draft = {
  base: string
  protocol: Protocol
  model: string
  title: string
  key: string
  available: string[]
  extra: string[]
  advanced: boolean
}
const protocols: Record<Protocol, string> = {
  chat: 'OpenAI · Chat Completions',
  responses: 'OpenAI · Responses',
  anthropic: 'Anthropic · Messages',
}

function currentDestination() {
  const screen = ui()
  const code = screen.page === 'code'
  if (!code && screen.page !== 'home' && screen.page !== 'thread') return
  const tid = code ? useProjectChat.getState().session?.active : screen.thread
  const target = modelTarget(tid ? threadById(tid) : undefined, code)
  return isModelTarget(target) ? target : undefined
}

export default function ApiSetup({
  initial = 'deepseek',
  close,
  back,
}: {
  initial?: Source
  close: () => void
  back?: () => void
}) {
  const [type, pick] = useState<Source>(initial)
  const [target] = useState(currentDestination)
  const [owner] = useState(scope)
  const station = useAccount((s) => s.snapshot?.profile)
  const active = useData((s) => s.activeBinding)
  const saved = useData((s) => s.bindings)
  const services = useMemo(() => savedServices(saved), [saved])
  const custom = services.map((s) => s.entry)
  const [previous, select] = useState('')
  const old = custom.find((b) => b.id === previous)
  const [slot, renewSlot] = useState(id)
  const [base, address] = useState('')
  const [protocol, changeProtocol] = useState<Protocol>('chat')
  const [model, choose] = useState<string>(initial === 'deepseek' ? directFlash.model : '')
  const [title, rename] = useState('')
  const [key, enter] = useState('')
  const [reveal, showKey] = useState(false)
  const [available, list] = useState<string[]>([])
  const [extra, setExtra] = useState<string[]>([])
  const drafts = useRef(new Map<string, Draft>())
  const lastService = useRef('')
  const [savedKey, foundKey] = useState(false)
  const [checking, work] = useState<'list' | 'save'>()
  const [message, fail] = useState('')
  const [makeDefault, also] = useState(false)
  const [advanced, expand] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const official = type === 'deepseek'
  const unchanged = old?.route.kind === 'custom' && old.route.baseUrl === base.trim()
  const route: DirectRoute = official
    ? { ...directFlash, model: model.trim() }
    : {
        kind: 'custom',
        baseUrl: base.trim(),
        model: model.trim(),
        protocol,
        secretId: unchanged && !key.trim() && old?.route.kind === 'custom' ? old.route.secretId : slot,
      }
  const hasKey = savedKey && (official || unchanged)
  const global = !active || !target || makeDefault
  const label = target ? (target.tid ? '当前对话' : '新对话') : '默认模型'
  const busy = !!checking
  const mounted = useRef(true)
  const stop = () => {
    controller.current?.abort()
    controller.current = undefined
  }
  useEffect(() => {
    mounted.current = true
    const mask = () => showKey(false)
    const dispose = () => {
      mounted.current = false
      drafts.current.clear()
      stop()
    }
    window.addEventListener('lingyuan:scope-leave', dispose)
    window.addEventListener('blur', mask)
    return () => {
      dispose()
      window.removeEventListener('lingyuan:scope-leave', dispose)
      window.removeEventListener('blur', mask)
    }
  }, [mounted])
  useEffect(() => {
    let alive = true
    foundKey(false)
    if (official || unchanged) {
      const savedRoute = official ? directFlash : old?.route
      if (savedRoute)
        void engine
          .hasApiKey(savedRoute)
          .then((ok) => {
            if (alive) foundKey(ok)
          })
          .catch(() => {})
    }
    return () => {
      alive = false
    }
  }, [official, previous, unchanged])
  const clearList = () => {
    list([])
    setExtra([])
    expand(false)
    fail('')
  }
  const selectModel = (name: string) => {
    choose(name)
    expand(false)
    setExtra((items) => items.filter((x) => x !== name))
    fail('')
  }
  function change(next: Source, bind = next === 'custom' ? lastService.current : '') {
    if (checking === 'save') return
    // Form-local only. Switching tabs cannot send an unfinished key to another service.
    drafts.current.set(type + ':' + previous, {
      base,
      protocol,
      model,
      title,
      key,
      available,
      extra,
      advanced,
    })
    if (next === 'custom') lastService.current = bind
    stop()
    work(undefined)
    clearList()
    showKey(false)
    foundKey(false)
    renewSlot(id())
    select(bind)
    pick(next)
    const previousForm = drafts.current.get(next + ':' + bind)
    const b = next === 'custom' ? custom.find((s) => s.id === bind) : undefined
    address(previousForm?.base ?? b?.route.baseUrl ?? '')
    changeProtocol(previousForm?.protocol ?? b?.route.protocol ?? 'chat')
    choose(previousForm?.model ?? b?.route.model ?? (next === 'deepseek' ? directFlash.model : ''))
    rename(previousForm?.title ?? '')
    enter(previousForm?.key ?? '')
    if (previousForm) {
      list(previousForm.available)
      setExtra(previousForm.extra)
      expand(previousForm.advanced)
    }
  }
  async function run(op: 'list' | 'save') {
    if (controller.current || !mounted.current || owner !== scope()) return
    const ctrl = (controller.current = new AbortController())
    const current = () =>
      mounted.current && owner === scope() && !ctrl.signal.aborted && controller.current === ctrl
    const value = key.trim()
    fail('')
    work(op)
    showKey(false)
    try {
      if (!official && !base.trim()) throw Error('填写 API 地址。')
      if (!value && !hasKey) throw Error('填写 API 密钥。')
      if (op === 'save' && !route.model) throw Error('填写模型 ID，或从列表中选择。')
      if (op === 'list' || (official && !available.length)) {
        const models = value
          ? await inspectModels(route, value, ctrl.signal)
          : await engine.listModels(route, ctrl.signal)
        if (!current()) return
        const result = [...new Set(models.map((n) => n.trim()).filter(Boolean))]
        if (!result.length)
          throw Error(official ? '没有可用模型。' : '没有返回模型列表，请手动填写模型 ID。')
        list(result)
        const currentModel = route.model
        setExtra((items) => items.filter((n) => result.includes(n) && n !== currentModel))
        expand(!official && !!currentModel && !result.includes(currentModel))
        if (op === 'list') {
          if (!currentModel || (official && !result.includes(currentModel))) selectModel(result[0])
          return
        }
        if (!result.includes(route.model))
          throw Error('此密钥不能使用 ' + route.model + '，请选择其他模型。')
      }
      if (official && available.length && !available.includes(route.model))
        throw Error('请选择列表中的模型。')
      if (target && !isModelTarget(target)) throw Error('对话已切换，请重新选择模型。')
      if (value) await engine.setApiKey(route, value)
      if (!current()) return
      if (target && !isModelTarget(target)) throw Error('对话已切换，请重新选择模型。')
      const others = extra.filter((n) => available.includes(n) && n !== route.model)
      const b = saveProviderModels(route, title, others, global)
      if (target) pinModel(target, b.id)
    } catch (e) {
      if (current()) {
        if (op === 'list') clearList()
        fail(safeError(e))
      }
    } finally {
      if (current()) {
        controller.current = undefined
        work(undefined)
      }
    }
  }
  const exit = () => {
    stop()
    close()
  }
  return (
    <Modal
      title="添加 API"
      close={exit}
      small
      extra="ly-api-setup"
      foot={
        <>
          {back ? (
            <button
              type="button"
              onClick={() => {
                stop()
                back()
              }}
              className="text-btn"
            >
              返回
            </button>
          ) : !station ? (
            <button
              type="button"
              onClick={() => {
                stop()
                show({ activeDialog: 'login' })
              }}
              className="text-btn"
            >
              登录灵元
            </button>
          ) : (
            <span />
          )}
          <button
            type="submit"
            form="ly-api-connect"
            disabled={busy || (!hasKey && !key.trim()) || (!official && (!base.trim() || !model.trim()))}
            className="btn primary"
          >
            {checking === 'save' && <Spinner />}
            {target ? '保存并使用' : '设为默认模型'}
          </button>
        </>
      }
    >
      <form
        id="ly-api-connect"
        className="ly-api-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run('save')
        }}
        autoComplete="off"
      >
        <div className="ly-api-source" role="group" aria-label="API 提供商">
          <button
            type="button"
            aria-pressed={official}
            disabled={checking === 'save'}
            onClick={() => {
              if (!official) change('deepseek')
            }}
          >
            DeepSeek API
          </button>
          <button
            type="button"
            aria-pressed={!official}
            disabled={checking === 'save'}
            onClick={() => {
              if (official) change('custom')
            }}
          >
            自定义 API
          </button>
        </div>
        {official ? (
          <p className="ly-api-note">
            <b>api.deepseek.com</b> · 由 DeepSeek 计费
          </p>
        ) : (
          <>
            {services.length > 0 && (
              <label>
                服务
                <select
                  className="input"
                  value={previous}
                  disabled={checking === 'save'}
                  onChange={(e) => change('custom', e.target.value)}
                >
                  <option value="">添加新服务</option>
                  {services.map(({ entry: item, count }) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                      {count > 1 ? ' · ' + count + ' 个模型' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              API 地址
              <input
                className="input"
                type="url"
                placeholder="https://example.com/v1"
                value={base}
                disabled={busy}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  const raw = e.target.value
                  const endpoint = raw
                    .trim()
                    .match(/^(https?:\/\/[^?#\s]+?)\/(chat\/completions|responses|messages|models)\/?$/iu)
                  address(endpoint ? endpoint[1] : raw)
                  const suffix = endpoint?.[2].toLowerCase()
                  if (suffix && suffix !== 'models')
                    changeProtocol(
                      suffix === 'messages' ? 'anthropic' : suffix === 'responses' ? 'responses' : 'chat',
                    )
                  if (base.trim() && key && (endpoint?.[1] ?? raw).trim() !== base.trim()) enter('')
                  clearList()
                  showKey(false)
                }}
              />
            </label>
            <label>
              API 协议
              <select
                className="input"
                value={protocol}
                disabled={busy}
                onChange={(e) => {
                  changeProtocol(e.target.value as Protocol)
                  clearList()
                }}
              >
                {Object.entries(protocols).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <div>
          <label htmlFor="ly-api-secret">API 密钥</label>
          <div
            className="secret"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) showKey(false)
            }}
          >
            <input
              id="ly-api-secret"
              className="input"
              type={reveal ? 'text' : 'password'}
              value={key}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={hasKey ? '已保存，可留空' : '粘贴 API 密钥'}
              disabled={busy}
              onChange={(e) => {
                enter(e.target.value)
                showKey(false)
                clearList()
              }}
            />
            {key && (
              <IconButton
                icon={reveal ? EyeOff : Eye}
                label={reveal ? '隐藏密钥' : '显示密钥'}
                onClick={() => showKey(!reveal)}
              />
            )}
          </div>
          {official && hasKey && !!key.trim() && (
            <p className="ly-api-note">保存后，所有 DeepSeek 官方模型将改用新密钥。</p>
          )}
        </div>
        <div>
          <div className="ly-api-line">
            <label htmlFor="ly-api-model">模型 ID</label>
            <button
              type="button"
              className="text-btn"
              onClick={() => void run('list')}
              disabled={busy || (!hasKey && !key.trim()) || (!official && !base.trim())}
            >
              {checking === 'list' ? <Spinner /> : <RefreshCw size={14} />}{' '}
              {available.length ? '刷新列表' : '读取模型'}
            </button>
          </div>
          {available.length > 0 && !advanced ? (
            <select
              aria-label="模型 ID"
              id="ly-api-model"
              className="input"
              value={model}
              disabled={busy}
              onChange={(e) => {
                if (e.target.value === '') {
                  expand(true)
                  choose('')
                } else selectModel(e.target.value)
                fail('')
              }}
            >
              {!available.includes(model) && (
                <option value={model} disabled>
                  {model || '选择模型'}
                </option>
              )}
              {available.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
              {!official && <option value="">手动输入…</option>}
            </select>
          ) : (
            <input
              id="ly-api-model"
              className="input"
              value={model}
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
              onChange={(e) => {
                choose(e.target.value)
                fail('')
              }}
              placeholder="填写模型 ID"
            />
          )}
          {available.length > 0 && (
            <p className="ly-api-ready" role="status">
              <Check size={15} />
              已读取 {available.length} 个模型
            </p>
          )}
          <MoreModels
            key={slot}
            items={available}
            active={route.model}
            selected={extra}
            busy={busy}
            choose={selectModel}
            change={setExtra}
          />
        </div>
        {!official && (
          <details className="ly-api-naming">
            <summary>显示名称{title ? ' · ' + title : '（可选）'}</summary>
            <input
              aria-label="显示名称"
              className="input"
              value={title}
              onChange={(e) => rename(e.target.value)}
              disabled={busy}
              maxLength={64}
              placeholder={
                old?.route.model === route.model && unchanged && !key.trim()
                  ? old.name
                  : '默认使用域名和模型 ID'
              }
            />
          </details>
        )}
        {errorCaption(message)}
        {target && active ? (
          <label className="ly-api-default">
            <input
              type="checkbox"
              checked={makeDefault}
              disabled={busy}
              onChange={(e) => also(e.target.checked)}
            />
            同时设为默认模型
          </label>
        ) : null}
        <div className="ly-api-save-note">
          <KeyRound size={14} />
          <span>
            密钥保存在本机 ·{' '}
            {target && active && !makeDefault
              ? '仅用于' + label
              : target
                ? '默认用于新对话'
                : '不更改已固定的模型'}
          </span>
        </div>
      </form>
    </Modal>
  )
}
