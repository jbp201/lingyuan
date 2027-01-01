import { useDeferredValue, useId, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Circle,
  CircleCheck,
  Folder,
  Inbox,
  ListChecks,
  LockKeyhole,
  MonitorSmartphone,
  MoreHorizontal,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Laptop,
  WifiOff,
  X,
} from 'lucide-react'
import { create } from 'zustand'
import { go, newChat, newest, openPlan, openThread, short, toast, useData, warn, when } from '../core/app'
import { activityKey, markSeen, markTasks, unread } from '../core/activity'
import { busy } from '../core/runner'
import { latestDelivery } from '../outputshelf/search-name'
import { stateOf, taskDuration, taskPreview, taskStatus, urgentFirst } from './DeviceTasks'
import { useMedia } from './media'
import { NewPlan } from '../plans/PlanCard'
import { latestPlan } from '../plans/state'
import type { Thread } from '../core/types'
import { pollCloud, useHub } from '../sync/coordinator'
import { resumeLocal } from '../sync/local'
import { peerKey, spaceKey, threadSpace } from '../sync/wire'
import { Empty, IconButton, Page, Spinner } from './primitives'
import { DeviceActions } from './DeviceActions'
import { PlanLinks } from './PlanLinks'
import RecoveryShelf from '../recovery/Shelf'
import { DraftShelf } from './DraftShelf'
import { useTasks } from './useTasks'
import { ThreadMenu } from './Thread'
import { RequestInbox } from './Reach'
import { ShareHistory } from './ShareHistory'
import './tasks.css'

const tabs = [
  '全部',
  '未读',
  '待确认',
  '进行中',
  '任务计划',
  '其他设备',
  '未完成',
  '已完成',
  '已置顶',
  '归档',
] as const
type Tab = (typeof tabs)[number]
const primaryTabs: Tab[] = ['全部', '待确认', '进行中', '未读']
const deviceTabs: Tab[] = [...primaryTabs, '其他设备']
const initial = { tab: '全部' as Tab, project: '', device: '', query: '' }
const useTaskFilter = create(() => initial)
const set = useTaskFilter.setState
// Only the explicit "全部待处理" button should override a previous filter.
export function openPendingTasks(review: boolean) {
  set({ ...initial, tab: review ? '待确认' : '全部' }, true)
  go('tasks')
}
window.addEventListener('lingyuan:scope-leave', () => set(initial, true))
function deviceId(t: Thread, paired: ReadonlySet<string>) {
  if (!t.origin) return 'local'
  const key = peerKey(t.origin)
  // Old local copies stay searchable, separately from today's active pairing.
  if (t.sourceUnavailable || t.needsShare || t.private || !t.origin.linkId || !paired.has(key))
    return 'history/' + key
  return t.originNode ? 'device/' + t.originNode : key
}
function match(t: Thread, tab: Tab) {
  if (tab === '归档') return !!t.archived
  if (t.archived) return false
  const state = stateOf(t)
  switch (tab) {
    case '未读':
      return unread(t)
    case '待确认':
      return state === 'review'
    case '进行中':
      return state === 'running' || state === 'queued' || state === 'review'
    case '其他设备':
      return !!t.origin
    case '任务计划':
      return !!t.sharedPlan || t.entries.some((e) => !!e.plan)
    case '已置顶':
      return !!t.pinned
    case '未完成':
      return ['failed', 'stopped', 'unavailable', 'planned'].includes(state)
    case '已完成':
      return state === 'done'
    default:
      return true
  }
}
const matches = (t: Thread, q: string) =>
  !q ||
  [t.title, t.origin?.name, t.workspace?.name].some((n) => n?.toLocaleLowerCase().includes(q)) ||
  t.entries.some(
    (m) =>
      m.text.toLocaleLowerCase().includes(q) ||
      m.plan?.steps.some((step) =>
        [step.title, step.task, step.check].some((text) => text.toLocaleLowerCase().includes(q)),
      ) ||
      m.questions?.some(
        (x) => x.title.toLocaleLowerCase().includes(q) || x.answer?.toLocaleLowerCase().includes(q),
      ) ||
      m.attachments?.some((f) => f.name.toLocaleLowerCase().includes(q)) ||
      m.artifacts?.some((a) => a.title.toLocaleLowerCase().includes(q)),
  )
export default function TaskCenter() {
  const tasks = useTasks()
  const mobile = useMedia('(max-width: 760px)')
  const filtersId = useId()
  const [expanded, expand] = useState(false)
  const projects = useData((s) => s.projects)
  const rooms = useHub((s) => s.rooms).filter((r) => !r.closed)
  const remoteTitles = new Map(rooms.map((r) => [spaceKey(r.peer, r.id), r.title]))
  const sharing = useData((s) => s.syncConversations)
  const peers = useHub((s) => s.peers)
  const filter = useTaskFilter()
  const { tab, query } = filter
  const q = useDeferredValue(query.toLocaleLowerCase().trim())
  const [menu, details] = useState<string>()
  const [sharingIds, transfer] = useState<string[]>()
  const [loading, wait] = useState(false)
  const [limit, extend] = useState(60)
  const [picking, pick] = useState(false)
  const [picked, choose] = useState(new Set<string>())
  const paired = new Set(peers.filter((p) => sharing && p.permission.share).map(peerKey))
  const sources = new Map<string, string>()
  const names = new Map(projects.map((p) => [p.id, p.title]))
  for (const t of tasks) {
    const id = deviceId(t, paired)
    if (t.origin && !sources.has(id)) {
      sources.set(id, t.origin.name + (id.startsWith('history/') ? ' · 历史记录' : ''))
    }
  }
  const device = filter.device
  if (device && device !== 'local' && !sources.has(device)) sources.set(device, '原设备暂无可见记录')
  const project = names.has(filter.project) ? filter.project : ''
  const files = new Map<string, { entry: string; name: string }>()
  const byFile = (t: Thread) => {
    if (!q) return false
    const file = latestDelivery(t, [q])
    if (!file) return false
    files.set(t.id, file)
    return true
  }
  const scoped = tasks.filter(
    (t) =>
      (!device || deviceId(t, paired) === device) &&
      (!project || t.project === project) &&
      (byFile(t) ||
        matches(t, q) ||
        remoteTitles
          .get(threadSpace(t) || '')
          ?.toLocaleLowerCase()
          .includes(q)),
  )
  const totals = Object.fromEntries(
    tabs.map((label) => [label, scoped.filter((t) => match(t, label)).length]),
  )
  const visible = newest(scoped.filter((t) => match(t, tab))).sort(
    mobile && tab === '全部' ? urgentFirst : (a, b) => Number(!!b.pinned) - Number(!!a.pinned),
  )
  const selection = visible.filter((t) => picked.has(activityKey(t)))
  const selected = tasks.find((t) => t.id === menu)
  const removable = selection.length > 0 && !selection.some((t) => busy(t))
  const shareable = selection.filter((t) => !t.origin && !t.private && !t.archived && t.entries.length)
  const canShare = sharing && peers.some((p) => p.permission.share)
  const allPinned = selection.length > 0 && selection.every((t) => t.pinned)
  const allRead = selection.length > 0 && selection.every((t) => !unread(t))
  const clear = () => {
    choose(new Set())
    pick(false)
  }
  const change = (patch: Partial<typeof initial>) => {
    clear()
    set(patch)
    extend(60)
  }
  const toggle = (key: string) => {
    const next = new Set(picked)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    choose(next)
  }
  const modify = (patch: Parameters<typeof markTasks>[1], action: string) => {
    const ids = new Set(selection.map(activityKey))
    markTasks(ids, patch)
    clear()
    toast('已' + action + ' ' + ids.size + ' 条任务')
  }
  const refresh = async () => {
    wait(true)
    try {
      await Promise.all([resumeLocal(), pollCloud()])
      const sync = useHub.getState()
      if (sync.problem) toast(sync.problem, 'alert')
      else if (!sync.peers.some((p) => p.online)) toast('没有在线设备，已保留当前任务。')
      else toast('已检查配对设备的新消息。')
    } catch (e) {
      warn(e)
    } finally {
      wait(false)
    }
  }
  const restricted = !!(query || device || project)
  const reset = tab !== '全部' || restricted
  const quick = sources.size ? deviceTabs : primaryTabs
  const moreActive = !quick.includes(tab)
  const filtersVisible = !mobile || expanded || restricted || moreActive
  const nextTab: Tab = totals['待确认']
    ? '待确认'
    : totals['未读']
      ? '未读'
      : totals['进行中']
        ? '进行中'
        : '全部'
  const tabButton = (label: Tab) => (
    <button
      data-active={label === tab}
      key={label}
      aria-pressed={label === tab}
      aria-label={label}
      aria-description={totals[label] + ' 条任务'}
      onClick={() => change({ tab: label })}
    >
      {mobile && label === '其他设备' ? <span className="ly-task-device-label">其他设备</span> : label}
      {(totals[label] > 0 || (mobile && quick.includes(label))) && (
        <small>{mobile && totals[label] > 999 ? '999+' : totals[label]}</small>
      )}
    </button>
  )
  const categories = (
    <div className="ly-task-categories">
      <div
        className="categories ly-task-tabs"
        role="group"
        aria-label="任务状态"
        data-with-devices={quick === deviceTabs}
      >
        {(mobile ? quick : tabs).map(tabButton)}
      </div>
      {mobile && (
        <button
          className="ly-task-refine"
          type="button"
          aria-controls={filtersId}
          aria-expanded={filtersVisible}
          aria-label={
            restricted || moreActive ? '重置任务筛选' : filtersVisible ? '收起搜索和筛选' : '搜索和筛选任务'
          }
          onClick={() => {
            if (restricted || moreActive) change(initial)
            expand(!filtersVisible)
          }}
        >
          {filtersVisible ? <X size={16} /> : <Search size={16} />}
          {restricted || moreActive ? '重置' : filtersVisible ? '收起' : '筛选'}
        </button>
      )}
    </div>
  )
  return (
    <Page
      extra="ly-tasks"
      title="任务中心"
      caption="查看本机和已配对设备上的任务。"
      action={
        <div className="row wrap">
          <button
            hidden={!tasks.length}
            className="ly-task-meter"
            onClick={() => change({ tab: nextTab })}
            aria-label={'查看' + nextTab + '任务'}
            aria-description={totals[nextTab] + ' 条任务'}
          >
            <b>{totals[nextTab] > 999 ? '999+' : totals[nextTab]}</b>{' '}
            {nextTab === '全部' ? '项任务' : nextTab}
          </button>
          {peers.length > 0 && (
            <IconButton
              icon={RefreshCw}
              label="刷新设备消息"
              active={loading}
              disabled={loading}
              onClick={() => void refresh()}
            />
          )}
          <IconButton icon={CalendarDays} label="日程待办" onClick={() => openPlan()} />
          <NewPlan project={project || undefined} />
          <button className="btn primary" onClick={() => newChat()}>
            <Plus size={16} />
            新对话
          </button>
        </div>
      }
    >
      <RequestInbox />
      {!!rooms.length && (
        <button
          className="text-btn ly-task-rooms"
          onClick={() =>
            go('spaces', {
              project: undefined,
              remoteSpaceKey: rooms.length === 1 ? spaceKey(rooms[0].peer, rooms[0].id) : undefined,
            })
          }
        >
          <MonitorSmartphone size={16} />
          项目接力 · {rooms.length === 1 ? short(rooms[0].title, 26) : rooms.length + ' 个配对项目'}
        </button>
      )}
      <PlanLinks />
      <DeviceActions />
      {!q && !picking && (!device || device === 'local') && (
        <RecoveryShelf project={project || undefined} />
      )}
      <DraftShelf />
      {(!mobile || tasks.length > 0 || reset) && (
        <div className="ly-task-controls">
          {mobile && categories}
          <div id={filtersId} className="ly-task-filters" hidden={!filtersVisible}>
            <div className="search-box">
              <Search size={16} />
              <input
                aria-label="搜索任务标题和对话内容"
                placeholder="搜标题、对话和交付文件名"
                type="search"
                value={query}
                onChange={(e) => change({ query: e.currentTarget.value })}
              />
              {q !== query.toLocaleLowerCase().trim() && <Spinner />}
            </div>
            {(projects.length > 0 || sources.size > 0) && (
              <div className="ly-task-ranges">
                {sources.size > 0 && (
                  <label data-active={!!device}>
                    <MonitorSmartphone size={15} />
                    <span>{device === 'local' ? '本机' : sources.get(device) || '全部设备'}</span>
                    <ChevronDown size={14} />
                    <select
                      value={device}
                      onChange={(e) => change({ device: e.target.value })}
                      aria-label="按设备筛选任务"
                    >
                      <option value="">全部设备</option>
                      <option value="local">本机</option>
                      {Array.from(sources, ([key, name]) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {projects.length > 0 && (
                  <label data-active={!!project}>
                    <Folder size={15} />
                    <span>{names.get(project) || '全部项目'}</span>
                    <ChevronDown size={14} />
                    <select
                      value={project}
                      onChange={(e) => change({ project: e.target.value })}
                      aria-label="按项目筛选任务"
                    >
                      <option value="">全部项目</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            {mobile && (
              <div className="categories ly-task-extra-tabs" role="group" aria-label="更多任务状态">
                {tabs.filter((key) => !quick.includes(key)).map(tabButton)}
              </div>
            )}
          </div>
          {!mobile && categories}
        </div>
      )}
      {visible.length ? (
        <section>
          <div className="ly-task-title">
            {picking ? (
              <button
                className="text-btn"
                onClick={() =>
                  choose(
                    selection.length === visible.length ? new Set() : new Set(visible.map(activityKey)),
                  )
                }
              >
                {selection.length === visible.length ? '取消全选' : '全选匹配项'}
              </button>
            ) : (
              <span>共 {visible.length} 条</span>
            )}
            <span className="flex-1" />
            {picking ? (
              <span>已选 {selection.length} 条</span>
            ) : (
              !!totals['未读'] &&
              tab !== '归档' &&
              visible.some(unread) && (
                <button
                  className="text-btn"
                  onClick={() => {
                    markTasks(new Set(visible.map(activityKey)), { read: true })
                    toast('当前列表已标为已读。')
                  }}
                >
                  <CheckCheck size={15} />
                  标为已读
                </button>
              )
            )}
            <button
              className="text-btn"
              aria-pressed={picking}
              onClick={() => (picking ? clear() : pick(true))}
            >
              {picking ? <X size={15} /> : <ListChecks size={15} />}
              {picking ? '取消' : '批量整理'}
            </button>
          </div>
          {picking && (
            <section className="ly-task-batch">
              <div>
                <button
                  className="btn sm"
                  disabled={!selection.length}
                  onClick={() => modify({ read: !allRead }, allRead ? '标为未读' : '标为已读')}
                >
                  <Check size={14} />
                  {allRead ? '未读' : '已读'}
                </button>
                <button
                  className="btn sm"
                  disabled={!selection.length}
                  onClick={() => modify({ pinned: !allPinned }, allPinned ? '取消置顶' : '置顶')}
                >
                  <Pin size={14} />
                  {allPinned ? '取消置顶' : '置顶'}
                </button>
                <button
                  className="btn sm"
                  disabled={!removable}
                  onClick={() => modify({ archived: tab !== '归档' }, tab === '归档' ? '恢复' : '归档')}
                >
                  {tab === '归档' ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                  {tab === '归档' ? '恢复' : '归档'}
                </button>
                {canShare && tab !== '归档' && (
                  <button
                    className="btn primary sm"
                    disabled={!shareable.length || shareable.length > 40}
                    onClick={() => transfer(shareable.map((t) => t.id))}
                  >
                    <MonitorSmartphone size={14} />
                    同步{shareable.length ? ' ' + shareable.length : ''}
                  </button>
                )}
              </div>
              {!removable && selection.length > 0 && <small>正在处理的任务结束后才能批量归档。</small>}
              {canShare && tab !== '归档' && (
                <small>
                  {shareable.length > 40
                    ? '一次最多同步 40 条，请缩小选择范围。'
                    : '只同步已选的本机可共享对话，发送前可核对设备和范围。'}
                </small>
              )}
            </section>
          )}
          <section className="group-list ly-task-list">
            {visible.slice(0, limit).map((t) => {
              const key = activityKey(t)
              const state = stateOf(t)
              const src = t.origin
              const plan = latestPlan(t)
              const peer = src ? peers.find((p) => peerKey(p) === peerKey(src)) : undefined
              const queued = t.sourceUnavailable ? 0 : t.entries.filter((e) => e.state === 'queued').length
              const Icon = !src
                ? undefined
                : !peer?.online
                  ? WifiOff
                  : peer.platform === 'desktop'
                    ? Laptop
                    : Smartphone
              const file = files.get(t.id)
              const preview = file ? '交付文件 · ' + file.name : taskPreview(t)
              const elapsed = mobile && taskDuration(t)
              return (
                <div
                  className="binding-row ly-task-record"
                  key={key}
                  data-unread={unread(t)}
                  data-progress={state}
                  data-picked={picking && picked.has(key)}
                >
                  <button
                    className="choose-binding"
                    aria-pressed={picking ? picked.has(key) : undefined}
                    onClick={() => {
                      if (picking) toggle(key)
                      else {
                        markSeen(t.id)
                        openThread(t.id, file?.entry)
                      }
                    }}
                  >
                    {picking ? (
                      picked.has(key) ? (
                        <CircleCheck size={19} className="ly-task-tick" />
                      ) : (
                        <Circle size={19} />
                      )
                    ) : (
                      <span className="small-dot" data-state={state} />
                    )}
                    <span className="row-data">
                      <strong title={t.title}>
                        {t.pinned && <Pin size={13} aria-label="已置顶" />}
                        {t.private && !src && <LockKeyhole size={12} aria-label="仅本机" />}
                        <span>{t.title}</span>
                        {unread(t) && <i role="img" aria-label="未读" />}
                        {mobile && <time>{when(t.updated)}</time>}
                      </strong>
                      <small>{short(preview, 92)}</small>
                      <span className="ly-task-detail">
                        <span data-state={state}>{taskStatus(t)}</span>
                        {elapsed && <span>用时 {elapsed}</span>}
                        {src && Icon && (
                          <span title={src.name}>
                            <Icon size={13} />
                            <span className="ly-task-source">{short(src.name, 24)}</span>·{' '}
                            {src.channel === 'lan' ? '局域网' : '账号'}
                            {mobile &&
                              !t.sourceUnavailable &&
                              (!peer ? ' · 未连接' : !peer.online ? ' · 离线' : '')}
                          </span>
                        )}
                        {queued > 0 && <span>{queued} 条排队</span>}
                        {plan && (
                          <span>
                            <ListChecks size={13} />
                            {plan.summary.finished + plan.summary.skipped}/{plan.summary.total} 步
                          </span>
                        )}
                        {t.project && names.has(t.project) && (
                          <span>{short(names.get(t.project)!, 18)}</span>
                        )}
                        {t.origin && remoteTitles.has(threadSpace(t) || '') && (
                          <span>{short(remoteTitles.get(threadSpace(t)!)!, 18)}</span>
                        )}
                        {t.workspace && <span>{short(t.workspace.name, 18)}</span>}
                      </span>
                    </span>
                    {!mobile && <small className="muted">{when(t.updated)}</small>}
                  </button>
                  {!picking && (
                    <IconButton label="对话选项" icon={MoreHorizontal} onClick={() => details(t.id)} />
                  )}
                </div>
              )
            })}
          </section>
          {visible.length > limit && (
            <button className="btn ly-task-more" onClick={() => extend(limit + 60)}>
              显示更多 · 还有 {visible.length - limit} 条
            </button>
          )}
        </section>
      ) : (
        <Empty
          title={reset ? '没有匹配的任务' : '这里还没有任务'}
          hint={
            reset
              ? '尝试切换筛选条件，或换一个关键词。'
              : peers.length
                ? '新对话和已共享的任务会出现在这里。'
                : '发起对话，或配对设备接收任务。'
          }
          icon={Inbox}
          action={
            reset ? (
              <button className="btn" onClick={() => change(initial)}>
                重置筛选
              </button>
            ) : mobile && !peers.length ? (
              <button className="btn" onClick={() => go('link')}>
                <MonitorSmartphone size={16} />
                配对设备
              </button>
            ) : (
              <button className="btn" onClick={() => go('home')}>
                打开工作台
              </button>
            )
          }
        />
      )}
      {selected && <ThreadMenu key={selected.id} t={selected} close={() => details(undefined)} />}
      {sharingIds && <ShareHistory initial={sharingIds} close={() => transfer(undefined)} />}
    </Page>
  )
}
