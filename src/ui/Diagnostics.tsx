import { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleAlert,
  Clipboard,
  Globe2,
  RefreshCw,
  Square,
} from 'lucide-react'
import { go, scope, show, useData } from '../core/app'
import { copyText } from '../core/clipboard'
import { bindingProblem, useAccount, useBinding } from '../core/models'
import { platform, readPublic, isAndroid, isDesktop } from '../platform'
import { clientVersion, latestRelease, site, compareRelease, installedBuild } from '../catalog/release'
import { useHub } from '../sync/coordinator'
import { useLocal } from '../sync/local'
import { useStandby } from '../sync/standby'
import { Modal, Spinner } from './primitives'
import './diagnostics.css'

type State = 'pass' | 'tip' | 'issue' | 'unknown'
type Result = { key: string; title: string; state: State; detail: string; act?: () => void }
type Probe = { key: string; title: string; read: (signal: AbortSignal) => Promise<string> }
const printable: Record<State, string> = { pass: '正常', tip: '提示', issue: '待处理', unknown: '未检查' }
const probes: Probe[] = [
  {
    key: 'site',
    title: '灵元站点',
    read: async (signal) => {
      const info = JSON.parse(await readPublic(new URL('/api/status', site).href, signal))
      if (!info?.success || !info.data) throw Error()
      const version = String(info.data.version || '')
      return /^v?\d+\.\d+\.\d+[-A-Za-z0-9.]*$/.test(version) ? '可访问 · New API ' + version : '可访问'
    },
  },
  {
    key: 'relay',
    title: '跨网接力服务',
    read: async (signal) => {
      const info = JSON.parse(await readPublic(site + 'api/v1/health', signal))
      if (!info?.success || info.data?.service !== 'lingyuan-link') throw Error()
      return info.data.features?.includes('message-cursor') ? '可访问，支持限时消息提醒' : '可访问'
    },
  },
  {
    key: 'release',
    title: '签名更新清单',
    read: async (signal) => {
      const [latest, local] = await Promise.all([latestRelease(signal), installedBuild()])
      return (
        '已验证 ' +
        latest.version +
        (compareRelease(latest, local) === 'update' ? '，可在「版本与更新」下载' : '')
      )
    },
  },
]
const client = (isAndroid ? 'Android' : isDesktop ? 'Windows' : '浏览器') + ' · ' + clientVersion
export default function Diagnostics({ close }: { close: () => void }) {
  const { snapshot, online } = useAccount()
  const binding = useBinding()
  const { loaded, peers, outgoing, problem, online: cloud, lastSync } = useHub()
  const { sync, notify, syncConversations } = useData()
  const { host, pc, connected, problem: lanIssue } = useLocal()
  const until = useStandby((s) => s.until)
  const [permission, access] = useState('unknown')
  const [remote, records] = useState<Result[]>([])
  const [running, start] = useState(false)
  const [last, stamp] = useState('')
  const [copied, copy] = useState('')
  const check = useRef<AbortController | null>(null)
  const valid = binding ? bindingProblem(binding, snapshot) : ''
  const known = peers.filter((p) => p.online).length
  const signed = !!snapshot?.profile
  const recent = lastSync ? new Date(lastSync).toLocaleTimeString('zh-CN', { hour12: false }) : ''
  const queryPermission = async () => {
    if (platform.notificationPermission)
      access(await platform.notificationPermission().catch(() => 'unknown'))
  }
  useEffect(() => {
    void queryPermission()
    const off = platform.onResume?.(() => void queryPermission())
    return () => {
      check.current?.abort()
      off?.()
    }
  }, [])
  const rows: Result[] = [
    {
      key: 'account',
      title: '账号与目录',
      state: signed ? (online ? 'pass' : 'issue') : 'tip',
      detail: signed
        ? online
          ? '已登录，站点目录已读取'
          : '正在使用缓存目录。检查网络后刷新账号。'
        : '未登录，仍可使用离线工具和局域网。',
      act: () => (signed ? go('models') : show({ activeDialog: 'login' })),
    },
    {
      key: 'default',
      title: '全局模型方案',
      state: !binding ? 'tip' : valid ? 'issue' : 'pass',
      detail: !binding
        ? '尚未启用。可从「模型与分组」选择。'
        : valid
          ? '原方案不可用，请检查账号、分组和令牌。'
          : '本机配置可用。此检查不调用模型，也不核实上游余额。',
      act: () => go('models'),
    },
    {
      key: 'lan',
      title: '局域网',
      state: lanIssue ? 'issue' : connected ? 'pass' : 'tip',
      detail: lanIssue
        ? '请检查同一网络、系统权限和电脑配对状态。'
        : isDesktop
          ? host?.active
            ? '本机服务已开启'
            : '电脑未开启局域网连接。'
          : connected
            ? '已连接配对电脑'
            : pc
              ? '已有配对，暂未连接电脑。'
              : '可扫码或手动配对电脑。',
      act: () => go('link'),
    },
    {
      key: 'devices',
      title: '账号连接',
      state: !sync ? 'tip' : problem ? 'issue' : cloud ? 'pass' : 'unknown',
      detail: !sync
        ? '尚未开启账号连接。'
        : problem
          ? '需要检查登录状态或联网后刷新。'
          : cloud
            ? '已连接账号服务' + (recent ? '，最近同步 ' + recent : '')
            : '正在等待账号服务。',
      act: () => go('link'),
    },
    {
      key: 'jobs',
      title: '任务与收件',
      state: !loaded
        ? 'unknown'
        : !syncConversations
          ? 'tip'
          : outgoing.length
            ? 'issue'
            : known
              ? 'pass'
              : 'tip',
      detail: !loaded
        ? '正在读取配对记录。'
        : !syncConversations
          ? '本机任务接力已关闭。'
          : outgoing.length
            ? outgoing.length + ' 条待发送，查看接力队列中的状态。'
            : known
              ? '当前有 ' + known + ' 条在线连接，待发送队列为空。'
              : '暂无在线连接。请确认另一端已打开灵元。',
      act: () => go('link'),
    },
    {
      key: 'alerts',
      title: '任务通知',
      state: !notify
        ? 'tip'
        : permission === 'denied'
          ? 'issue'
          : isAndroid && permission !== 'granted'
            ? 'tip'
            : 'pass',
      detail: !notify
        ? '灵元的通知开关已关闭。'
        : permission === 'denied'
          ? '通知权限被关闭，请在系统中允许。'
          : isAndroid && permission !== 'granted'
            ? '需要在首次开启提醒时授予权限。'
            : isAndroid
              ? until > Date.now()
                ? '限时后台接力已开启。'
                : '已允许通知。长时间锁屏时可开启限时接力。'
              : '应用内已启用。还需系统允许通知。',
      act: () => {
        if (permission === 'denied' && platform.openNotificationSettings)
          void platform.openNotificationSettings()
        else go(notify && isAndroid ? 'link' : 'settings')
      },
    },
  ]
  const inspect = async () => {
    if (running) return
    const owner = scope()
    const ctl = (check.current = new AbortController())
    start(true)
    copy('')
    records([])
    stamp('')
    const timer = setTimeout(() => ctl.abort('timeout'), 12500)
    try {
      await Promise.all(
        probes.map(async ({ key, title, read }) => {
          const begin = performance.now()
          let result: Result
          try {
            const detail = await read(ctl.signal)
            result = {
              key,
              title,
              state: 'pass',
              detail: detail + ' · ' + Math.round(performance.now() - begin) + ' ms',
            }
          } catch {
            result = {
              key,
              title,
              state: 'issue',
              detail:
                ctl.signal.reason === 'timeout'
                  ? '检查超时，请稍后再试。'
                  : key === 'release'
                    ? '本次未能取得或验证签名，请检查连接后重试。'
                    : '暂时无法访问，请核对网络后重试。',
            }
          }
          if (
            check.current === ctl &&
            owner === scope() &&
            (!ctl.signal.aborted || ctl.signal.reason === 'timeout')
          )
            records((items) => [...items, result])
        }),
      )
      if (check.current === ctl && scope() === owner)
        stamp(
          ctl.signal.aborted ? '检查未全部完成' : new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        )
    } finally {
      clearTimeout(timer)
      if (check.current === ctl) {
        start(false)
        check.current = null
      }
    }
  }
  const contacts = probes.map(
    ({ key, title }) =>
      remote.find((r) => r.key === key) || {
        key,
        title,
        detail: running ? '检查中…' : '点击下方按钮检查',
        state: 'unknown' as const,
      },
  )
  const report = [
    '灵元 · ' + client,
    '公开服务检查 · ' + (last || '未执行'),
    ...[...rows, ...contacts].map((v) => v.title + '　' + printable[v.state] + '　' + v.detail),
  ].join('\n')
  const card = (info: Result) => {
    const Icon = info.state === 'pass' ? CircleCheck : info.state === 'issue' ? CircleAlert : CircleHelp
    const body = (
      <>
        <Icon size={17} />
        <span>
          <strong>{info.title}</strong>
          <small>{info.detail}</small>
        </span>
        {info.act && <ChevronRight size={15} />}
      </>
    )
    return info.act ? (
      <button
        key={info.key}
        className="ly-diagnostic-row"
        data-kind={info.state}
        onClick={() => {
          close()
          info.act?.()
        }}
      >
        {body}
      </button>
    ) : (
      <div key={info.key} className="ly-diagnostic-row" data-kind={info.state}>
        {body}
      </div>
    )
  }
  return (
    <Modal title="连接检查" hint={client} close={close} extra="ly-diagnostics">
      <section>{rows.map(card)}</section>
      <div className="row spread wrap">
        <h3>
          <Globe2 size={16} />
          公开服务
        </h3>
        {last && <small>{last}</small>}
      </div>
      <section>{contacts.map(card)}</section>
      <p>只访问灵元的站点状态、接力状态和发布清单。不会提交账号凭据、对话内容或文件，不消耗模型额度。</p>
      <div className="row wrap">
        <button className="btn primary" onClick={() => (running ? check.current?.abort() : void inspect())}>
          {running ? <Square size={14} /> : <RefreshCw size={15} />}
          {running ? '停止检查' : '检查公开服务'}
        </button>
        {running && <Spinner />}
        <button
          className="btn"
          disabled={running}
          onClick={() =>
            void copyText(report)
              .then(() => copy('已复制检查结果'))
              .catch(() => copy('请展开并手动复制。'))
          }
        >
          {copied.startsWith('已') ? <Check size={15} /> : <Clipboard size={15} />}复制结果
        </button>
      </div>
      {copied && <p role="status">{copied}</p>}
      <details>
        <summary>查看可复制的内容</summary>
        <pre>{report}</pre>
      </details>
    </Modal>
  )
}
