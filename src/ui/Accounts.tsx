import { lazy, Suspense, useEffect, useMemo, useState, useRef } from 'react'
import {
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Eye,
  EyeOff,
  Fingerprint,
  ChartNoAxesCombined,
  KeyRound,
  Layers3,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Server,
  Trash2,
  UserRound,
  WalletCards,
} from 'lucide-react'
import {
  availableModels,
  formatQuota,
  rateFor,
  tokenIssue,
  type Model,
  type Protocol,
  type StationSnapshot,
  type Token,
} from '../engine'
import { go, safeError, show, toast, update, useData, useUI, warn, scope } from '../core/app'
import ApiSetup from './ApiSetup'
import ModelSettings from './ModelSettings'
import { selectedLimits } from '../core/model-limits'
import {
  account,
  bindingProblem,
  activate,
  engine,
  login,
  logout,
  providerName,
  refreshAccount,
  removeBinding,
  stationBinding,
  useAccount,
  useBinding,
} from '../core/models'
import type { Binding } from '../core/types'
import { editCodeDraft, useProjectChat } from '../core/project-chat'
import { applyLabels, useConversationModel, type ApplyTo } from '../core/conversation-model'
import './model-scope.css'
import type { Quote } from '../engine/quotes'
import { reviewLink, useReviewLink } from '../usage/review-link'
import {
  Confirm,
  Empty,
  Field,
  IconButton,
  Mark,
  Modal,
  Page,
  Row,
  Spinner,
  Toggle,
  errorCaption,
} from './primitives'
import { preferredProtocol } from '../core/task-mode'
export const closeDialog = () => show({ activeDialog: undefined })
const CompareRates = lazy(() => import('./CompareRates'))
const protocols: Record<Protocol, string> = {
  chat: 'Chat Completions',
  responses: 'Responses',
  anthropic: 'Anthropic Messages',
}

function Secret({
  value,
  change,
  placeholder,
}: {
  value: string
  change: (v: string) => void
  placeholder: string
}) {
  const [reveal, setReveal] = useState(false)
  return (
    <div className="secret">
      <input
        type={reveal ? 'text' : 'password'}
        value={value}
        onChange={(e) => change(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <IconButton
        icon={reveal ? EyeOff : Eye}
        label={reveal ? '隐藏' : '显示'}
        onClick={() => setReveal(!reveal)}
      />
    </div>
  )
}
function Login() {
  const { authBusy: busy, error } = useAccount()
  const [view, setView] = useState<'web' | 'pat' | 'deepseek' | 'custom'>('web')
  const [pat, setPat] = useState('')
  const operation = useRef<AbortController | undefined>(undefined)
  const cancel = () => {
    operation.current?.abort()
    operation.current = undefined
  }
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', cancel)
    return () => {
      window.removeEventListener('lingyuan:scope-leave', cancel)
      cancel()
    }
  }, [])
  const change = (mode: typeof view) => {
    cancel()
    setPat('')
    setView(mode)
  }
  const close = () => {
    cancel()
    closeDialog()
  }
  if (view === 'deepseek' || view === 'custom')
    return <ApiSetup initial={view} close={close} back={() => change('web')} />
  function connect() {
    cancel()
    const controller = (operation.current = new AbortController())
    void login(view === 'pat' ? { kind: 'pat', pat: pat.trim() } : 'web', controller.signal)
  }
  return (
    <Modal title={view === 'pat' ? '使用个人访问令牌' : '登录灵元'} close={close} small>
      {view === 'web' ? (
        <>
          <div className="sign-in">
            <Mark size={52} />
            <p>使用灵元的分组、模型和余额，或连接你的电脑和手机。</p>
          </div>
          <button className="btn primary fill big" disabled={busy} onClick={connect}>
            {busy ? <Spinner /> : <Fingerprint size={19} />} 使用灵元账号登录
            <ArrowRight size={16} />
          </button>
          <button className="btn fill big" disabled={busy} onClick={() => change('pat')}>
            <KeyRound size={17} />
            个人访问令牌登录
          </button>
          {errorCaption(error)}
          <div className="divider-caption">使用自己的 API</div>
          <div className="inline-options">
            <button className="btn" disabled={busy} onClick={() => change('deepseek')}>
              <KeyRound size={16} />
              DeepSeek API
            </button>
            <button className="btn" disabled={busy} onClick={() => change('custom')}>
              <Server size={16} />
              自定义 API
            </button>
          </div>
        </>
      ) : (
        <div className="form-stack">
          <Field label="灵元个人访问令牌" hint="在灵元网站的个人设置中获取。">
            <Secret
              value={pat}
              change={(v) => {
                cancel()
                setPat(v)
              }}
              placeholder="nap_…"
            />
          </Field>
          {errorCaption(error)}
          <button className="btn primary big fill" disabled={busy || !pat.trim()} onClick={connect}>
            {busy && <Spinner />}验证并登录
          </button>
          <button className="text-btn" onClick={() => change('web')}>
            返回
          </button>
        </div>
      )}
    </Modal>
  )
}
function BindingRows({
  close,
  selected,
  choose,
}: {
  close?: () => void
  selected?: string
  choose?: (id?: string) => void
}) {
  const snapshot = useAccount((s) => s.snapshot)
  const bindings = useData((s) => s.bindings)
  const global = useData((s) => s.activeBinding)
  const active = choose ? selected : global
  const [remove, setRemove] = useState<Binding>()
  const [tune, editModel] = useState<Binding>()
  const removed = remove?.route
  const shared =
    removed &&
    removed.kind !== 'station' &&
    bindings.some(
      (item) =>
        item !== remove &&
        (removed.kind === 'deepseek'
          ? item.route.kind === 'deepseek'
          : item.route.kind === 'custom' && item.route.secretId === removed.secretId),
    )
  return (
    <>
      {bindings.map((b) => {
        const r = b.route
        const limits = selectedLimits(b.limits, b.route)
        const source = r.kind === 'station' ? snapshot?.tokens.find((t) => t.id === r.tokenId) : undefined
        const reason = bindingProblem(b, snapshot)
        return (
          <div className="binding-row" key={b.id}>
            <button
              className="choose-binding"
              data-active={active === b.id}
              disabled={!!reason}
              onClick={() => {
                const problem = bindingProblem(b)
                if (problem) return toast(problem, 'alert')
                if (choose) {
                  choose(b.id)
                  return
                }
                update({ activeBinding: b.id })
                close?.()
                toast('已启用 ' + b.route.model)
              }}
            >
              <span className="model-symbol">
                {b.route.kind === 'station' ? <Mark size={28} /> : <Server size={21} />}
              </span>
              <span className="row-data">
                <strong>{b.name}</strong>
                <small title={reason || source?.name}>
                  {reason && <b className="danger">{reason} · </b>}
                  {[providerName(r), r.model, source?.suffix, r.protocol].filter(Boolean).join(' · ')}
                </small>
                {limits && (
                  <span className="ly-bind-tuned">
                    {[
                      limits.contextChars &&
                        '上下文 ' + limits.contextChars.toLocaleString('zh-CN') + ' 字符',
                      limits.maxOutputTokens &&
                        '输出 ' + limits.maxOutputTokens.toLocaleString('zh-CN') + ' Token',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </span>
              {active === b.id && <Check size={18} className="accent" />}
            </button>
            <IconButton
              label={'模型设置 · ' + b.name}
              extra="ly-tune-trigger"
              icon={SlidersHorizontal}
              size={16}
              onClick={() => editModel(b)}
            />
            <IconButton
              label={'移除模型 · ' + b.name}
              icon={Trash2}
              size={15}
              onClick={() => setRemove(b)}
            />
          </div>
        )
      })}
      {tune && <ModelSettings model={tune} close={() => editModel(undefined)} />}
      {remove && (
        <Confirm
          title="移除这个模型？"
          danger
          action="删除"
          close={() => setRemove(undefined)}
          confirm={() => removeBinding(remove)}
        >
          「{remove.name}
          」将从本机移除。使用它的对话和项目需要重新选择模型。
          {remove.route.kind === 'station'
            ? '站点令牌会保留。'
            : shared
              ? '其他模型仍在用这份密钥，密钥会保留。'
              : '这份本机密钥也会移除。'}
        </Confirm>
      )}
    </>
  )
}
function RoutePicker() {
  const bindings = useData((s) => s.bindings)
  const profile = useAccount((s) => s.snapshot?.profile)
  const { page, thread: current, project: space, nextBinding } = useUI()
  const codeSession = useProjectChat((s) => s.session)
  const code = codeSession?.active
  const codeDraft = page === 'code' && code === ''
  const tid = page === 'thread' ? current : page === 'code' ? code : undefined
  const t = useData((s) => (tid ? s.threads.find((item) => item.id === tid) : undefined))
  const global = useData((s) => s.activeBinding)
  const canPin = page === 'home' || codeDraft || (!!t && !t.origin)
  const plan = useConversationModel(
    t,
    page === 'home' ? space : undefined,
    page === 'home' ? nextBinding : codeDraft ? codeSession?.drafts['']?.nextBinding : undefined,
  )
  const project = canPin ? plan.project : undefined
  const [target, setTarget] = useState<ApplyTo>(() =>
    canPin ? (plan.fixed || t || codeDraft ? 'thread' : project ? 'project' : 'default') : 'default',
  )
  const modes: ApplyTo[] = ['thread', ...(project ? ['project' as const] : []), 'default']
  const selected = target === 'thread' ? plan.fixed : target === 'project' ? project?.chatBinding : global
  const choose = (id?: string) => {
    if (target === 'thread') {
      if (t && !t.origin)
        update((s) => ({
          threads: s.threads.map((item) => (item.id === t.id ? { ...item, chatBinding: id } : item)),
        }))
      else if (page === 'home') show({ nextBinding: id })
      else if (codeDraft && codeSession === useProjectChat.getState().session)
        editCodeDraft({ nextBinding: id })
      else return
    } else if (target === 'project' && project) {
      update((s) => ({
        projects: s.projects.map((item) =>
          item.id === project.id ? { ...item, chatBinding: id, updated: Date.now() } : item,
        ),
      }))
    } else if (id) update({ activeBinding: id })
    else return
    closeDialog()
    const name = bindings.find((item) => item.id === id)?.name
    toast(applyLabels[target] + ' · ' + (name || '已恢复默认模型'))
  }
  return (
    <Modal title="切换模型" small close={closeDialog}>
      {canPin && (
        <section className="ly-route-scope">
          <div role="group" aria-label="模型适用范围">
            {modes.map((key) => (
              <button key={key} aria-pressed={key === target} onClick={() => setTarget(key)}>
                {applyLabels[key]}
              </button>
            ))}
          </div>
          <small>
            {target === 'thread'
              ? '只更改这条对话。配对设备回复时也使用这个模型。'
              : target === 'project'
                ? '用于「' + project?.title + '」。已固定模型的对话不变。'
                : '新对话和工具默认使用这个模型。'}
          </small>
          {plan.saved && (
            <p>
              本次使用 · {plan.saved.name} · {applyLabels[plan.source]}
            </p>
          )}
          {plan.problem && errorCaption(plan.problem + '，请重新选择。')}
        </section>
      )}
      {canPin && target !== 'default' && (
        <div className="group-list">
          <Row
            icon={Layers3}
            title={target === 'thread' && project?.chatBinding ? '跟随项目默认' : '跟随全局默认'}
            note="使用上一级设置"
            onClick={() => choose(undefined)}
          >
            {!selected && <Check size={16} className="accent" />}
          </Row>
        </div>
      )}
      {bindings.length > 0 && (
        <section className="group-list">
          <BindingRows selected={selected} choose={choose} close={closeDialog} />
        </section>
      )}
      <div className="group-list">
        <Row
          icon={Layers3}
          title="模型与分组"
          note={profile ? '选择灵元分组、令牌和模型' : '查看灵元模型和价格'}
          onClick={() => go('models')}
        />
        <Row
          icon={Plus}
          title="添加 API"
          note="DeepSeek API 或自定义接口"
          onClick={() => show({ activeDialog: 'api' })}
        />
        {!profile && (
          <Row icon={UserRound} title="登录灵元" onClick={() => show({ activeDialog: 'login' })} />
        )}
      </div>
    </Modal>
  )
}
export function AccountDialogs() {
  const d = useUI((s) => s.activeDialog)
  if (d === 'login') return <Login />
  if (d === 'api') return <ApiSetup close={closeDialog} />
  if (d === 'route') return <RoutePicker />
  return null
}
export function IdentityRow() {
  const { snapshot, busy, online, reauth, signingOut, balancePending } = useAccount()
  const profile = snapshot?.profile
  return (
    <button
      className="user-pill"
      disabled={signingOut}
      title={signingOut ? '正在退出账号' : reauth ? '重新登录灵元' : profile ? '账号与设置' : '登录灵元'}
      onClick={() =>
        profile && !reauth ? go('settings') : show({ activeDialog: 'login', sidebar: false })
      }
    >
      <span className="user-head">
        {profile ? (profile.displayName || profile.username).slice(0, 1) : <UserRound size={18} />}
      </span>
      <span className="row-data">
        <strong>
          {signingOut ? '正在退出账号' : profile ? profile.displayName || profile.username : '登录灵元'}
        </strong>
        <small>
          {signingOut
            ? '等待站点确认'
            : reauth
              ? '重新登录'
              : profile
                ? online
                  ? (balancePending ? '上次余额 ' : '余额 ') + formatQuota(snapshot, profile.quota)
                  : '离线资料'
                : '连接模型和设备'}
        </small>
      </span>
      {busy ? <Spinner /> : <ChevronDown size={15} className="muted" />}
    </button>
  )
}
export function LogoutRow() {
  const [confirm, set] = useState(false)
  return (
    <>
      <Row icon={LogOut} title="退出当前账号" onClick={() => set(true)} />
      {confirm && (
        <Confirm title="退出灵元？" action="退出" close={() => set(false)} confirm={logout}>
          退出会停止当前任务。对话和作品保留在本机，用原账号登录可继续查看。
        </Confirm>
      )}
    </>
  )
}

type NewTokenPreset = { group: string; model?: string; protocol?: Protocol }
function NewTokenDialog({
  s,
  preset,
  complete,
  close,
}: {
  s: StationSnapshot
  preset: NewTokenPreset
  complete: (group: string, created?: Token, choice?: string) => void
  close: () => void
}) {
  const [name, setName] = useState('灵元工作台')
  const [group, setGroup] = useState(
    s.groups.some((g) => g.name === preset.group) ? preset.group : (s.groups[0]?.name ?? ''),
  )
  const [value, setValue] = useState('')
  const [days, setDays] = useState('30')
  const [limit, setLimit] = useState(preset.model || '')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const create = async () => {
    setPending(true)
    setError('')
    try {
      const quota = value.trim()
        ? s.currency === 'TOKENS'
          ? Math.round(Number(value))
          : Math.round((Number(value) * s.quotaPerUnit) / s.exchangeRate)
        : null
      if (quota !== null && (!Number.isSafeInteger(quota) || quota <= 0))
        throw new Error('额度需为正数，留空表示不限。')
      if (!group || !name.trim()) throw new Error('请填写名称并选择分组')
      await engine.station.createToken({
        name: name.trim(),
        group,
        quota,
        models: limit.trim() ? limit.trim().split(/[\s,，]+/g) : undefined,
        expires: Number(days) > 0 ? Math.floor(Date.now() / 1000) + Number(days) * 86400 : -1,
      })
      const fresh = await refreshAccount()
      if (fresh?.profile?.id === s.profile?.id) {
        const token = fresh?.tokens.find(
          (t) => t.name === name.trim() && t.group === group && !s.tokens.some((old) => old.id === t.id),
        )
        complete(group, token, group === preset.group ? preset.model : undefined)
        toast(token ? '令牌已选中。选择模型后生效。' : '令牌已创建。')
      } else {
        close()
        toast('令牌已创建，稍后请刷新查看。')
      }
    } catch (e) {
      setError(safeError(e))
    } finally {
      setPending(false)
    }
  }
  return (
    <Modal
      title="新建模型令牌"
      hint="将在当前灵元账号中创建，可随时停用。"
      small
      close={close}
      foot={
        <button disabled={pending} className="btn primary" onClick={() => void create()}>
          {pending && <Spinner />}确认创建
        </button>
      }
    >
      <div className="form-stack">
        <Field label="名称">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={48} />
        </Field>
        <Field label="分组">
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value)
              if (limit === preset.model) setLimit('')
            }}
          >
            {s.groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name} {g.description}
              </option>
            ))}
          </select>
        </Field>
        <Field label={'额度上限（' + s.currency + '）'}>
          <input
            type="number"
            placeholder="留空表示不限"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <Field label="有效期">
          <select value={days} onChange={(e) => setDays(e.target.value)}>
            {[1, 7, 30, 90, 365, 0].map((n) => (
              <option value={n} key={n}>
                {n ? n + ' 天' : '长期'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="仅允许指定模型" hint="可选，多个名称用逗号分隔">
          <input value={limit} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        {errorCaption(error)}
      </div>
    </Modal>
  )
}
function ModelGrid({ s }: { s: StationSnapshot }) {
  const binding = useBinding()
  const bound = binding?.route.kind === 'station' ? binding.route : undefined
  const arrival = useReviewLink('models')
  const [group, setGroup] = useState(
    (arrival &&
    (s.groups.some((g) => g.name === arrival.group) || s.tokens.some((t) => t.group === arrival.group))
      ? arrival.group
      : '') ||
      bound?.group ||
      s.tokens.find((t) => !tokenIssue(t))?.group ||
      s.profile?.group ||
      s.groups[0]?.name ||
      '',
  )
  const [tokenId, setToken] = useState<number | undefined>(bound?.tokenId)
  const [filter, setFilter] = useState(arrival?.model ?? '')
  const [selected, setSelected] = useState<Model>()
  const [serverNames, setServerNames] = useState<string[]>()
  const [create, setCreate] = useState<NewTokenPreset>()
  const [compare, setCompare] = useState<string>()
  const [validating, checking] = useState(false)
  const [protocol, setProtocol] = useState<Protocol>('chat')
  const [name, setName] = useState('')
  const pricing = s.groups.find((g) => g.name === group)
  const tokens = s.tokens.filter((t) => t.group === group)
  const token = tokens.find((t) => t.id === tokenId) ?? tokens.find((t) => !tokenIssue(t))
  const [toggle, setToggle] = useState<Token>()
  useEffect(() => {
    const ctrl = new AbortController()
    setServerNames(undefined)
    if (s.profile && group)
      engine.station
        .models(group, ctrl.signal)
        .then((names) => {
          if (!ctrl.signal.aborted) setServerNames(names)
        })
        .catch(() => {})
    return () => ctrl.abort()
  }, [group, s])
  const models = useMemo(() => {
    const all = token
      ? availableModels(s, token)
      : s.models.filter(
          (m) => !group || m.groups.includes(group) || group === 'auto' || m.groups.includes('all'),
        )
    return all.filter(
      (m) =>
        (!serverNames || serverNames.includes(m.name)) &&
        (m.name + ' ' + m.vendor).toLowerCase().includes(filter.toLowerCase()),
    )
  }, [group, serverNames, filter, s, token])
  const select = (m: Model) => {
    if (!s.profile) {
      show({ activeDialog: 'login' })
      return
    }
    if (!token || tokenIssue(token)) {
      setCreate({ group, model: m.name })
      return
    }
    if (!m.protocols.length) return toast('此模型没有可用的对话协议。', 'alert')
    setProtocol(preferredProtocol(m))
    setName('')
    setSelected(m)
  }
  const cost = (v: number | null) => (v === null ? '按站点' : '$' + Number(v.toFixed(6)))
  const chooseOffer = (q: Quote, chosen: Token | undefined, preferred: Protocol | '') => {
    const { model: m } = q
    const next = q.group.name
    setGroup(next)
    setToken(chosen?.id)
    setFilter(m.name)
    setCompare(undefined)
    if (!s.profile) return
    if (!chosen) {
      setCreate({ group: next, model: m.name, protocol: preferred || undefined })
      return
    }
    setProtocol(preferred || preferredProtocol(m))
    setName('')
    setSelected(m)
  }
  const enable = async (m: Model, t: Token) => {
    if (validating) return
    checking(true)
    try {
      const list = await engine.station.models(group)
      const next = account().snapshot
      if (!next || !s.profile || next.profile?.id !== s.profile.id || next.sessionId !== s.sessionId)
        throw new Error('账号已变化，请重新选择。')
      const target = next.tokens.find((v) => v.id === t.id && v.group === group)
      if (!target || !list.includes(m.name)) throw new Error('当前分组或令牌已发生变化，请刷新后重新选择。')
      activate(name, stationBinding(next, target, m.name, protocol))
      setSelected(undefined)
      go('home')
    } catch (e) {
      warn(e)
    } finally {
      checking(false)
    }
  }
  return (
    <>
      <div className="group-filter">
        <Field label="分组">
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value)
              setToken(undefined)
            }}
          >
            {Array.from(new Set([...s.groups.map((g) => g.name), ...s.tokens.map((t) => t.group), group]))
              .filter(Boolean)
              .map((v) => (
                <option value={v} key={v}>
                  {v}
                  {s.groups.find((g) => g.name === v)?.description
                    ? ' · ' + s.groups.find((g) => g.name === v)?.description
                    : ''}
                </option>
              ))}
          </select>
        </Field>
        {s.profile && (
          <Field label="当前令牌">
            <select value={token?.id ?? ''} onChange={(e) => setToken(Number(e.target.value))}>
              {!token && <option value="">暂无可用令牌</option>}
              {tokens.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name} · {t.suffix} {tokenIssue(t) || ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <label className="search-box">
          <Search size={16} />
          <input
            type="search"
            placeholder="查找模型"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>
      <div className="section-line ly-model-line">
        <span>
          {models.length} 个模型 {pricing?.ratio != null ? ' · 分组倍率 ' + pricing.ratio + '×' : ''}
        </span>
        <div className="row wrap">
          <button className="text-btn" onClick={() => setCompare(filter)}>
            <Calculator size={15} />
            分组比价
          </button>
          {s.profile && (
            <button
              className="text-btn"
              onClick={() => {
                const exact =
                  models.find((m) => m.name === filter.trim()) ??
                  (models.length === 1 ? models[0] : undefined)
                reviewLink('usage', {
                  model: exact?.name ?? (!filter && bound?.group === group ? bound.model : ''),
                  group,
                })
              }}
            >
              <ChartNoAxesCombined size={15} />
              方案复盘
            </button>
          )}
          {s.profile && (
            <button className="text-btn" onClick={() => setCreate({ group })}>
              <Plus size={15} />
              新建令牌
            </button>
          )}
        </div>
      </div>
      {s.profile && !token && <div className="soft-box">当前分组没有可用令牌。可切换分组或新建令牌。</div>}
      <div className="model-grid">
        {models.map((m) => {
          const rate = pricing ? rateFor(m, pricing) : m
          return (
            <button className="model-card" key={m.name} onClick={() => select(m)}>
              <div className="row">
                <span className="provider-sign">{(m.vendor || m.name).slice(0, 1).toUpperCase()}</span>
                <span className="row-data">
                  <strong title={m.name}>{m.name}</strong>
                  <small>
                    {m.vendor || '灵元'} · {m.protocols.join(' / ')}
                  </small>
                </span>
                {bound?.model === m.name && token?.id === bound?.tokenId && (
                  <CheckCircle2 size={17} className="accent" />
                )}
              </div>
              <div className="rate-row">
                {rate.perRequest != null ? (
                  <span>{cost(rate.perRequest)} / 次</span>
                ) : (
                  <>
                    <span>输入 {cost(rate.input)}</span>
                    <span>输出 {cost(rate.output)}</span>
                  </>
                )}
                {m.tiers.length > 0 && <span>阶梯</span>}
              </div>
            </button>
          )
        })}
      </div>
      {!models.length && (
        <Empty icon={Search} title="没有匹配的模型" hint="可调整搜索词、分组或令牌限制。" />
      )}
      <p className="footnote">
        按量价格以每百万 tokens 的美元金额展示，阶梯模型显示起始价。实际扣费以使用记录为准。
      </p>
      {s.profile && (
        <>
          <h2 className="section-title">令牌管理</h2>
          <div className="group-list">
            {s.tokens.map((t) => (
              <Row
                key={t.id}
                icon={KeyRound}
                title={t.name + ' · ' + t.suffix}
                note={[
                  t.group,
                  tokenIssue(t) || (t.remaining === null ? '不限额' : formatQuota(s, t.remaining)),
                  t.expires > 0 ? new Date(t.expires * 1000).toLocaleDateString() + ' 到期' : '长期',
                ].join(' · ')}
              >
                <Toggle
                  value={t.status === 1}
                  label={t.status === 1 ? '停用令牌' : '启用令牌'}
                  onChange={() => setToggle(t)}
                />
              </Row>
            ))}
            {!s.tokens.length && (
              <Row icon={Plus} title="创建第一个令牌" onClick={() => setCreate({ group })} />
            )}
          </div>
        </>
      )}
      {toggle && (
        <Confirm
          title={toggle.status === 1 ? '停用此令牌？' : '启用此令牌？'}
          action="确认"
          close={() => setToggle(undefined)}
          confirm={async () => {
            await engine.station.setTokenEnabled(toggle.id, toggle.status !== 1)
            await refreshAccount()
          }}
        >
          此操作也会影响在其他应用中使用「{toggle.name}」的请求。
        </Confirm>
      )}
      {compare !== undefined && (
        <Suspense fallback={<Spinner />}>
          <CompareRates
            snapshot={s}
            initialModel={compare}
            close={() => setCompare(undefined)}
            choose={chooseOffer}
          />
        </Suspense>
      )}
      {create && (
        <NewTokenDialog
          s={s}
          preset={create}
          close={() => setCreate(undefined)}
          complete={(next, created, chosen) => {
            setGroup(next)
            setToken(created?.id)
            const model = s.models.find((m) => m.name === chosen)
            if (
              chosen &&
              model &&
              created &&
              !tokenIssue(created) &&
              (!created.models || created.models.includes(chosen))
            ) {
              setProtocol(create.protocol || preferredProtocol(model))
              setName('')
              setSelected(model)
              setFilter(chosen)
            } else setFilter('')
            setCreate(undefined)
          }}
        />
      )}
      {selected && token && (
        <Modal
          title="启用模型"
          close={() => setSelected(undefined)}
          small
          foot={
            <button
              className="btn primary"
              disabled={validating}
              onClick={() => void enable(selected, token)}
            >
              {validating && <Spinner />}
              启用此组合
              <ArrowRight size={16} />
            </button>
          }
        >
          <div className="form-stack">
            <div className="soft-box">
              <strong>{selected.name}</strong>
              <p>
                {group} · {token.name} · {token.suffix}
              </p>
            </div>
            <Field label="请求协议">
              <select value={protocol} onChange={(e) => setProtocol(e.target.value as Protocol)}>
                {selected.protocols.map((p) => (
                  <option key={p} value={p}>
                    {protocols[p]}
                    {p === 'responses' && preferredProtocol(selected) === p ? ' · 推荐用于工具任务' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="方案名称">
              <input
                value={name}
                maxLength={80}
                placeholder={group + ' · ' + selected.name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {pricing && selected.tiers.length > 0 && (
              <div className="stack">
                {selected.tiers.map((t) => {
                  const r = rateFor(selected, pricing, t.above + 1)
                  return (
                    <small key={t.above}>
                      超过 {t.above.toLocaleString()} tokens　输入 {cost(r.input)}　输出 {cost(r.output)}
                    </small>
                  )
                })}
              </div>
            )}
            <p className="footnote">按实际调用计费，一项任务可能请求多次。</p>
            <button
              className="text-btn"
              disabled={validating}
              onClick={() => {
                setCompare(selected.name)
                setSelected(undefined)
              }}
            >
              <Calculator size={15} />
              比较该模型的其他分组
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
export function Models() {
  const { snapshot, busy, error } = useAccount()
  const bindings = useData((s) => s.bindings)
  useEffect(() => {
    if (!account().busy && !account().snapshot) void refreshAccount()
  }, [])
  return (
    <Page
      title="模型与分组"
      action={
        <>
          <IconButton
            label="刷新目录"
            icon={RefreshCw}
            extra={busy ? 'waiting' : ''}
            disabled={busy}
            onClick={() => void refreshAccount()}
          />
          <button className="btn primary" onClick={() => show({ activeDialog: 'api' })}>
            <Plus size={16} />
            添加 API
          </button>
        </>
      }
    >
      {!snapshot?.profile && (
        <div className="group-list">
          <Row
            icon={UserRound}
            title="登录灵元"
            note="使用账号中的分组和令牌"
            onClick={() => show({ activeDialog: 'login' })}
          />
        </div>
      )}
      {errorCaption(error)}
      {snapshot?.profile && (
        <div className="group-list">
          <Row
            icon={WalletCards}
            title={snapshot.profile.displayName || snapshot.profile.username}
            note={
              '当前余额 ' +
              formatQuota(snapshot, snapshot.profile.quota) +
              ' · 累计请求 ' +
              snapshot.profile.requests.toLocaleString()
            }
            onClick={() => go('usage')}
          >
            使用记录
          </Row>
        </div>
      )}
      {bindings.length > 0 && (
        <>
          <h2 className="section-title">已保存的模型</h2>
          <section className="group-list">
            <BindingRows />
          </section>
        </>
      )}
      <h2 className="section-title">灵元模型目录 {busy && <Spinner />}</h2>
      {snapshot ? (
        <ModelGrid key={snapshot.profile?.id ?? 'public'} s={snapshot} />
      ) : (
        !busy && (
          <Empty
            icon={Cloud}
            title="暂时没有载入模型"
            action={
              <button className="btn" onClick={() => void refreshAccount()}>
                重新连接
              </button>
            }
          />
        )
      )}
    </Page>
  )
}
