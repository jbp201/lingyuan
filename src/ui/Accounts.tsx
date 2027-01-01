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
  Server,
  ShieldCheck,
  Sparkles,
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
import { go, id, safeError, show, toast, update, useData, useUI, warn, scope } from '../core/app'
import {
  account,
  bindingProblem,
  activate,
  directFlash,
  inspectModels,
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
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [base, setBase] = useState('')
  const [model, setModel] = useState('')
  const [names, setNames] = useState<string[]>([])
  const [protocol, setProtocol] = useState<Protocol>('chat')
  const [secretId] = useState(id)
  const [title, setTitle] = useState('')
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
  const connect = async (query = false) => {
    cancel()
    const ctrl = (operation.current = new AbortController())
    const owner = scope()
    const current = () => !ctrl.signal.aborted && operation.current === ctrl && owner === scope()
    if (view === 'web') {
      await login('web', ctrl.signal)
      return
    }
    if (view === 'pat') {
      await login({ kind: 'pat', pat }, ctrl.signal)
      return
    }
    const route =
      view === 'deepseek'
        ? directFlash
        : { kind: 'custom' as const, baseUrl: base.trim(), model: model.trim(), protocol, secretId }
    setWorking(true)
    setMessage('')
    try {
      if (!pat.trim()) throw new Error('输入个人 API 密钥。')
      if (!query && !route.model) throw new Error('输入或选择模型名称。')
      if (query) {
        const list = await inspectModels(route, pat.trim(), ctrl.signal)
        if (!current()) return
        if (!list.length) throw new Error('服务未返回模型列表，可手动输入。')
        setNames(list)
        setModel((v) => v || list[0])
        toast('读取到 ' + list.length + ' 个模型')
      } else {
        if (
          view === 'deepseek' &&
          !(await inspectModels(route, pat.trim(), ctrl.signal)).includes(route.model)
        )
          throw new Error('密钥未开通该模型。')
        if (!current()) return
        await engine.setApiKey(route, pat.trim())
        if (!current()) return
        activate(title, route)
      }
    } catch (e) {
      if (current()) setMessage(safeError(e))
    } finally {
      if (current()) setWorking(false)
    }
  }
  const change = (mode: typeof view) => {
    cancel()
    setWorking(false)
    setPat('')
    setMessage('')
    setView(mode)
  }
  return (
    <Modal
      title={
        view === 'custom'
          ? '自定义模型服务'
          : view === 'deepseek'
            ? '连接 DeepSeek'
            : view === 'pat'
              ? '使用个人访问令牌'
              : '登录灵元'
      }
      close={() => {
        cancel()
        closeDialog()
      }}
      small
    >
      {view === 'web' ? (
        <>
          <div className="sign-in">
            <Mark size={58} />
            <h2>在各台设备上继续工作</h2>
            <p>登录后可使用账号下的模型、令牌与额度，配对自己的手机和电脑。</p>
          </div>
          <button className="btn primary fill big" disabled={busy} onClick={() => void connect()}>
            {busy ? <Spinner /> : <Fingerprint size={19} />}使用灵元账号登录
            <ArrowRight size={16} />
          </button>
          <button className="btn fill big" onClick={() => change('pat')}>
            <KeyRound size={17} />
            个人访问令牌登录
          </button>
          {errorCaption(error)}
          <div className="divider-caption">也可以使用自己的模型</div>
          <div className="inline-options">
            <button className="btn" onClick={() => change('deepseek')}>
              <Sparkles size={17} />
              DeepSeek
            </button>
            <button className="btn" onClick={() => change('custom')}>
              <Server size={17} />
              自定义接口
            </button>
          </div>
          <p className="footnote center">办公、资料整理和本机文件工具无需登录</p>
        </>
      ) : (
        <div className="form-stack">
          {view === 'custom' && (
            <>
              <Field label="服务地址" hint="可填写完整的 API 前缀，裸域名会使用 /v1。">
                <input
                  placeholder="https://example.com/v1"
                  type="url"
                  value={base}
                  onChange={(e) => {
                    setBase(e.target.value)
                    setNames([])
                  }}
                />
              </Field>
              <Field label="协议">
                <select value={protocol} onChange={(e) => setProtocol(e.target.value as Protocol)}>
                  {Object.entries(protocols).map(([k, t]) => (
                    <option key={k} value={k}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {view === 'deepseek' && (
            <div className="soft-box">
              <strong>DeepSeek Flash</strong>
              <p>直连 api.deepseek.com，使用 deepseek-flash。用量计入你自己的 DeepSeek 账号。</p>
            </div>
          )}
          <Field
            label={view === 'pat' ? '灵元个人访问令牌' : 'API 密钥'}
            hint={view === 'pat' ? '在灵元网站的个人设置中获取。模型令牌不能用于账号登录。' : undefined}
          >
            <Secret
              value={pat}
              change={(v) => {
                cancel()
                setWorking(false)
                setPat(v)
              }}
              placeholder={view === 'pat' ? 'nap_…' : '输入自己的密钥'}
            />
          </Field>
          {view === 'custom' && (
            <>
              <Field label="模型">
                <div className="inline-options">
                  <input
                    list="api-models"
                    placeholder="模型 ID"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  />
                  <button className="btn" disabled={working} onClick={() => void connect(true)}>
                    读取列表
                  </button>
                </div>
                <datalist id="api-models">
                  {names.map((n) => (
                    <option value={n} key={n} />
                  ))}
                </datalist>
              </Field>
              <Field label="方案名称">
                <input
                  placeholder="例如，工作项目"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={64}
                />
              </Field>
            </>
          )}
          {errorCaption(message || (view === 'pat' ? error : ''))}
          <div className="muted row">
            <ShieldCheck size={15} />
            仅保存在本机的安全存储中
          </div>
          <button
            className="btn primary big fill"
            disabled={working || busy || !pat.trim()}
            onClick={() => void connect()}
          >
            {(working || busy) && <Spinner />}
            {view === 'pat' ? '验证并登录' : '连接并启用'}
          </button>
          <button className="text-btn" onClick={() => change('web')}>
            返回登录方式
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
  return (
    <>
      {bindings.map((b) => {
        const r = b.route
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
              </span>
              {active === b.id && <Check size={18} className="accent" />}
            </button>
            <IconButton label="删除方案" icon={Trash2} size={15} onClick={() => setRemove(b)} />
          </div>
        )
      })}
      {remove && (
        <Confirm
          title="删除模型方案？"
          danger
          action="删除"
          close={() => setRemove(undefined)}
          confirm={() => removeBinding(remove)}
        >
          「{remove.name}
          」将从本机移除。使用该方案的固定对话和项目将暂停调用，重新选择后可继续。站点上的令牌将保留。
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
    toast(applyLabels[target] + ' · ' + (name || '已恢复跟随上级方案'))
  }
  return (
    <Modal title="切换模型" small close={closeDialog}>
      {canPin && (
        <section className="ly-route-scope">
          <div role="group" aria-label="方案生效范围">
            {modes.map((key) => (
              <button key={key} aria-pressed={key === target} onClick={() => setTarget(key)}>
                {applyLabels[key]}
              </button>
            ))}
          </div>
          <small>
            {target === 'thread'
              ? '固定此对话的模型、分组和令牌。来自配对设备的回复也按本机选择处理。'
              : target === 'project'
                ? '项目「' + project?.title + '」的对话共用此方案，单独固定过的对话保持原选择。'
                : '用于未单独指定方案的对话与工具。'}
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
          note={profile ? '选择分组、令牌和模型' : '查看模型目录和分组价格'}
          onClick={() => go('models')}
        />
        <Row
          icon={Plus}
          title={profile ? '添加其他模型' : '登录或连接自己的模型'}
          onClick={() => show({ activeDialog: 'login' })}
        />
      </div>
    </Modal>
  )
}
export function AccountDialogs() {
  const d = useUI((s) => s.activeDialog)
  if (d === 'login') return <Login />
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
          当前任务会停止，账号的对话和作品仍留在本机。下次登录同一账号后可继续查看。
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
        toast(token ? '已创建并选中令牌，启用方案后生效。' : '令牌已创建。可在令牌列表中选择。')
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
            <p className="footnote">发送请求后按所选方案计费。执行任务可能需要多轮调用。</p>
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
      caption="选择常用组合，随时切换。"
      action={
        <>
          <IconButton
            label="刷新目录"
            icon={RefreshCw}
            extra={busy ? 'waiting' : ''}
            disabled={busy}
            onClick={() => void refreshAccount()}
          />
          <button className="btn primary" onClick={() => show({ activeDialog: 'login' })}>
            {snapshot?.profile ? '添加模型' : '登录灵元'}
          </button>
        </>
      }
    >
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
          <h2 className="section-title">我的方案</h2>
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
