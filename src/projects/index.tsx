import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Ellipsis,
  FileChartColumn,
  FilePlus2,
  FileText,
  FolderOpen,
  Library,
  ListChecks,
  MessageCircle,
  PackageOpen,
  PenLine,
  Pin,
  Plus,
  ReceiptText,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react'
import { go, id, newChat, openPlan, scope, short, show, warn, useData, useUI, when } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { useReceipts } from '../core/receipts'
import { taskCharges, chargeSummary } from '../core/task-charges'
import type { Project } from '../core/types'
import { usePlanner } from '../planner/actions'
import { dateKey, overdue } from '../planner/dates'
import { milestones } from '../planner/bulk'
import type { PlannerStore, PlannerView } from '../planner/store'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import { changeProject, deliver, dissolve, openItem, openSpace } from './actions'
import {
  deadlineText,
  projectItems,
  projectSlice,
  projectTypes,
  presets,
  tabs,
  type Category,
  type Tab,
  type Space,
  type Shelf,
} from './model'
import Editor, { newProject } from './Editor'
import { ProjectArt, ProjectBadge, Progress } from './Visuals'
import Files, { Find, StartFromFiles } from './Files'
import { useInventory } from './shelf'
import Schedule, { TaskLine } from './Schedule'
import Conversations, { ThreadLine } from './Conversations'
import Report from './Report'
import { LinkSpace, RemoteProject, SharedDirectory } from './Relay'
import { useHub } from '../sync/coordinator'
import { spaceKey } from '../sync/wire'
import './projects.css'
import './views.css'

const TaskUsage = lazy(() => import('../ui/TaskUsage'))
const PlanEditor = lazy(() => import('../plans/Editor'))
const PracticePanel = lazy(() => import('../lessons/PracticePanel'))

type HeaderProps = { create: (preset?: Category) => void }
function StarButton({ item }: { item: Project }) {
  return (
    <button
      className="ly-project-star"
      aria-label={(item.starred ? '取消置顶' : '置顶') + '「' + item.title + '」'}
      aria-pressed={!!item.starred}
      onClick={() => changeProject(item.id, { starred: !item.starred })}
    >
      <Star size={17} fill={item.starred ? 'currentColor' : 'none'} />
    </button>
  )
}

function ProjectCard({ space, today }: { space: Space; today: string }) {
  const { project: p, finished, times, chats, pages, activity, pending } = space
  return (
    <article className="ly-project-tile ly-project-tone" data-color={p.color}>
      <button className="ly-project-tile-open" onClick={() => openSpace(p.id)}>
        <span className="ly-project-tile-header">
          <ProjectBadge item={p} />
          <span>
            <small>{p.preset ? projectTypes[p.preset].label : '通用项目'}</small>
            <strong>{p.title}</strong>
          </span>
        </span>
        <span className="ly-project-desc">{short(p.goal, 100) || '暂无说明'}</span>
        <span className="ly-project-tile-info">
          <span>{times.length ? finished + ' / ' + times.length + ' 项完成' : '还未排期'}</span>
          <b data-late={!!(!p.done && p.due && p.due < today)}>{deadlineText(p, today)}</b>
        </span>
        <Progress done={finished} total={times.length} />
        <span className="ly-project-tile-info last">
          <span>
            {chats.length} 对话 · {pages.length} 笔记
            {pending.length ? ' · ' + pending.length + ' 待办' : ''}
          </span>
          <time>{when(activity)}</time>
        </span>
      </button>
      <StarButton item={p} />
    </article>
  )
}

function Starters({ create }: { create: HeaderProps['create'] }) {
  return (
    <section className="ly-project-starters">
      <h2>从模板开始</h2>
      <div>
        {presets.map((k) => (
          <button key={k} onClick={() => create(k)}>
            <ProjectBadge item={{ preset: k, color: projectTypes[k].color }} />
            <span>
              <b>{projectTypes[k].title}</b>
              <small>{projectTypes[k].starter}</small>
              <em>{milestones[k].items.length} 个里程碑</em>
            </span>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </section>
  )
}

function Directory({ create, spaces, today }: { spaces: Space[]; today: string } & HeaderProps) {
  const [tab, pick] = useState<'全部' | '进行中' | '已结项'>('全部')
  const [q, write] = useState('')
  const visible = spaces
    .filter(
      (s) =>
        (tab === '全部' || !!s.project.done === (tab === '已结项')) &&
        [s.project.title, s.project.goal].some((v) =>
          v.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
        ),
    )
    .sort(
      (a, b) =>
        Number(!!b.project.starred) - Number(!!a.project.starred) ||
        Number(!!a.project.done) - Number(!!b.project.done) ||
        b.activity - a.activity,
    )
  const pending = spaces.filter((s) => !s.project.done)
  const count = pending.reduce((n, s) => n + s.pending.length, 0)
  return (
    <>
      <header className="ly-project-head">
        <div>
          <h1>项目空间</h1>
          <p>
            {spaces.length
              ? pending.length + ' 个进行中 · ' + count + ' 项未完成日程'
              : '在同一个地方推进课题、会议和研发。'}
          </p>
        </div>
        <button className="btn primary" onClick={() => create()}>
          <Plus size={16} />
          新建项目
        </button>
      </header>
      <SharedDirectory />
      {!spaces.length ? (
        <div className="ly-project-welcome">
          <div>
            <span className="ly-project-eyebrow">
              <FolderOpen size={16} />
              灵元项目
            </span>
            <h2>让每次工作都接得上</h2>
            <p>放入资料，安排里程碑。下次回来，直接打开上次的任务和成果。</p>
            <button className="btn primary" onClick={() => create()}>
              创建第一个项目
              <ArrowRight size={16} />
            </button>
          </div>
          <ProjectArt />
        </div>
      ) : (
        <>
          <div className="ly-project-bar">
            <div className="ly-project-filter" role="group" aria-label="项目筛选">
              {(['全部', '进行中', '已结项'] as const).map((t) => (
                <button key={t} aria-pressed={tab === t} onClick={() => pick(t)}>
                  {t}
                </button>
              ))}
            </div>
            <Find value={q} change={write} placeholder="搜索项目或目标" />
          </div>
          <div className="ly-project-grid">
            {visible.map((s) => (
              <ProjectCard key={s.project.id} space={s} today={today} />
            ))}
          </div>
          {!visible.length && (
            <div className="ly-project-blank">
              <FolderOpen size={27} />
              <b>没有匹配的项目</b>
              <button
                className="text-btn"
                onClick={() => {
                  pick('全部')
                  write('')
                }}
              >
                重置筛选
              </button>
            </div>
          )}
        </>
      )}
      <Starters create={create} />
    </>
  )
}

type DetailProps = {
  space: Space
  view: PlannerView
  store: PlannerStore
  today: string
  edit: (p: Project) => void
}
type Dialog = 'more' | 'usage' | 'delete' | 'report' | 'plan' | 'sources' | 'complete'
function Overview({
  space,
  view,
  store,
  shelf,
  open,
  choose,
}: Pick<DetailProps, 'space' | 'view' | 'store'> & {
  shelf: Shelf
  open: (v: Dialog) => void
  choose: (tab: Tab) => void
}) {
  const { project, plans, times, finished, pending, chats, alerts } = space
  const records = useReceipts((s) => s.items)
  const stats = useMemo(
    () => chargeSummary(taskCharges(records, chats, { project: project.id }), new Map()),
    [records, chats, project.id],
  )
  const { binding, problem } = useConversationModel(undefined, project.id)
  const urgent = pending.filter((t) => overdue(t, view.now))
  const work = [
    ...new Set([...alerts, ...space.next.map((p) => p.thread), ...chats.filter((t) => !t.archived)]),
  ].slice(0, 4)
  const recent = [...new Set([...shelf.fixed, ...shelf.list])].slice(0, 4)
  const activePlans = plans.filter((r) => r.status.next && !r.thread.archived)
  return (
    <>
      {project.exercise && (
        <Suspense fallback={null}>
          <PracticePanel project={project} key={project.id} />
        </Suspense>
      )}
      <section className="ly-project-summary">
        <div className="ly-project-summary-title">
          <span>项目目标</span>
          <button className="text-btn" onClick={() => open('report')}>
            <FileChartColumn size={15} />
            生成进度简报
          </button>
        </div>
        <p className="ly-project-goal">
          {project.goal || '在编辑项目中补充目标和要求，项目内的对话将自动带上这段说明。'}
        </p>
        <div className="ly-project-totals">
          <button onClick={() => choose('schedule')}>
            <span>日程完成</span>
            <b>
              {finished} <small>/ {times.length}</small>
            </b>
            <Progress done={finished} total={times.length} />
          </button>
          <button onClick={() => choose('tasks')}>
            <span>任务计划</span>
            <b>{plans.length}</b>
            <small>
              {alerts.length
                ? alerts.length + ' 条待回应'
                : activePlans.length
                  ? activePlans.length + ' 个待继续'
                  : '暂无待继续'}
            </small>
          </button>
          <button onClick={() => choose('files')}>
            <span>资料与成果</span>
            <b>{shelf.list.length}</b>
            <small>{shelf.outputs.length} 项由任务生成</small>
          </button>
          <button onClick={() => open('usage')} title="项目对话用量">
            <span>已记录 tokens</span>
            <b>{stats.known ? stats.usage.toLocaleString() : '—'}</b>
            <small>
              项目对话用量 <ArrowUpRight size={12} />
            </small>
          </button>
        </div>
        <div className="ly-project-default">
          <ReceiptText size={14} />
          <span>项目对话方案 · {binding?.name || problem || '尚未选择'}</span>
          {project.due && (
            <span>
              <CalendarDays size={14} /> {project.due}
            </span>
          )}
        </div>
      </section>
      <div className="ly-project-columns">
        <div>
          <section>
            <div className="ly-project-heading">
              <h2>继续工作</h2>
              <button className="text-btn" onClick={() => choose('tasks')}>
                全部对话
                <ChevronRight size={14} />
              </button>
            </div>
            {work.length ? (
              <div className="ly-project-list">
                {work.map((t) => (
                  <ThreadLine key={t.id} thread={t} />
                ))}
              </div>
            ) : (
              <div className="ly-project-suggestion">
                <div>
                  <MessageCircle size={18} />
                  <b>还没有关联的对话</b>
                </div>
                <p>可以加入以前的对话，也可以从第一份任务计划开始。</p>
                <div className="row wrap">
                  <button className="btn sm" onClick={() => choose('tasks')}>
                    管理对话
                  </button>
                  <button className="text-btn" onClick={() => open('plan')}>
                    <ListChecks size={15} />
                    创建计划
                  </button>
                </div>
              </div>
            )}
          </section>
          <section>
            <div className="ly-project-heading">
              <h2>常用与最近资料</h2>
              <button className="text-btn" onClick={() => choose('files')}>
                全部资料
                <ChevronRight size={14} />
              </button>
            </div>
            {!recent.length ? (
              <div className="ly-project-suggestion">
                <div>
                  <Library size={18} />
                  <b>为项目添加第一份资料</b>
                </div>
                <p>关联已有文稿、表格、白板，或从本机文件提取文字。</p>
                <button className="btn sm" onClick={() => choose('files')}>
                  <Plus size={14} />
                  添加资料
                </button>
              </div>
            ) : (
              <div className="ly-project-list ly-project-texts">
                {recent.map((item) => (
                  <button key={item.key} onClick={() => openItem(item)}>
                    {shelf.pinned.has(item.key) ? <Pin size={15} /> : <FileText size={15} />}
                    <span>{item.title}</span>
                    <time>{when(item.updated)}</time>
                  </button>
                ))}
              </div>
            )}
            <div className="row wrap ly-project-actions">
              {!!shelf.fixed.length && (
                <button className="text-btn" onClick={() => open('sources')}>
                  用 {shelf.fixed.length} 份常用资料提问
                  <ArrowRight size={14} />
                </button>
              )}
              {!!shelf.outputs.length && (
                <button
                  className="text-btn"
                  onClick={() =>
                    deliver(
                      project.id,
                      shelf.outputs.map((i) => i.key),
                    )
                  }
                >
                  <PackageOpen size={15} />
                  打包任务成果
                </button>
              )}
            </div>
          </section>
        </div>
        <section>
          <div className="ly-project-heading">
            <h2>下一步 {!!urgent.length && <small data-late="true">{urgent.length} 项逾期</small>}</h2>
            <button className="text-btn" onClick={() => choose('schedule')}>
              日程看板
              <ChevronRight size={14} />
            </button>
          </div>
          <div className="ly-project-list">
            {pending.slice(0, 6).map((t) => (
              <TaskLine key={t.id} task={t} now={view.now} store={store} />
            ))}
            {!pending.length && (
              <div className="ly-project-no-tasks">
                <CalendarDays size={20} />
                <b>{times.length ? '日程已全部完成' : '暂无项目日程'}</b>
                {!times.length && (
                  <button
                    className="text-btn"
                    onClick={() => openPlan({ project: project.id, preset: project.preset || 'delivery' })}
                  >
                    按模板安排里程碑
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )}
            <button className="ly-project-add" onClick={() => openPlan({ project: project.id, title: '' })}>
              <Plus size={16} />
              安排日程
            </button>
          </div>
          <button
            className="ly-project-add"
            onClick={() => go('library', { project: project.id, newNoteRequest: id() })}
          >
            <FilePlus2 size={16} />
            新建项目笔记
          </button>
        </section>
      </div>
    </>
  )
}

function Detail({ space, view, store, today, edit }: DetailProps) {
  const [dialog, open] = useState<Dialog>()
  const tab = useUI((s) => s.projectTab) || 'overview'
  const choose = (projectTab: Tab) => show({ projectTab })
  const inventory = useInventory()
  const shelf = useMemo(() => projectItems(space, inventory.all), [space, inventory.all])
  const p = space.project
  const close = () => open(undefined)
  const overdue = !!(!p.done && p.due && p.due < today)
  return (
    <div data-color={p.color} className="ly-project-tone">
      <div className="ly-project-top">
        <button className="text-btn" onClick={() => openSpace()}>
          <ArrowLeft size={15} />
          全部项目
        </button>
        <div className="row">
          <StarButton item={p} />
          <LinkSpace space={space} />
          <IconButton label="编辑" icon={PenLine} size={16} onClick={() => edit(p)} />
          <IconButton label="项目选项" icon={Ellipsis} onClick={() => open('more')} />
        </div>
      </div>
      <header className="ly-project-head">
        <div className="ly-project-title">
          <ProjectBadge item={p} />
          <div>
            <h1>{p.title}</h1>
            <p data-late={overdue}>
              {p.preset ? projectTypes[p.preset].label + ' · ' : ''}
              {deadlineText(p, today)}
            </p>
          </div>
        </div>
        <div className="row wrap">
          <button className="btn" onClick={() => open('plan')}>
            <ListChecks size={16} />
            新建计划
          </button>
          <button className="btn primary" onClick={() => newChat('', { project: p.id })}>
            <Plus size={15} />
            新建项目对话
          </button>
        </div>
      </header>
      <div className="ly-project-tabs" role="group" aria-label="项目视图">
        {(Object.keys(tabs) as Tab[]).map((k) => (
          <button key={k} aria-pressed={k === tab} onClick={() => choose(k)}>
            {tabs[k]}
          </button>
        ))}
      </div>
      {view.error && (
        <p className="alert-panel">
          {view.error}{' '}
          <button className="text-btn" onClick={() => void store.reload().catch(warn)}>
            重试
          </button>
        </p>
      )}
      {inventory.error && tab !== 'files' && (
        <p className="alert-panel">
          读取关联资料时遇到问题。
          <button className="text-btn" onClick={inventory.refresh}>
            重试
          </button>
        </p>
      )}
      {tab === 'overview' && (
        <Overview space={space} view={view} store={store} open={open} shelf={shelf} choose={choose} />
      )}
      {tab === 'tasks' && <Conversations space={space} />}
      {tab === 'files' && <Files space={space} shelf={shelf} {...inventory} />}
      {tab === 'schedule' && <Schedule space={space} view={view} store={store} />}
      {dialog === 'more' && (
        <Modal title="项目选项" hint={p.title} close={close} small>
          <div className="ly-project-menu">
            <button onClick={() => open('report')}>
              <FileChartColumn size={17} />
              生成进度简报
            </button>
            <button onClick={() => open('usage')}>
              <ReceiptText size={17} />
              项目对话用量
            </button>
            <button onClick={() => open('complete')}>
              {p.done ? <RotateCcw size={17} /> : <CheckCircle2 size={17} />}
              {p.done ? '重新打开项目' : '标记结项'}
            </button>
            <button className="danger" onClick={() => open('delete')}>
              <Trash2 size={17} />
              解散项目
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'usage' && (
        <Suspense fallback={<Spinner />}>
          <TaskUsage target={{ project: p.id }} title={p.title} close={close} />
        </Suspense>
      )}
      {dialog === 'report' && (
        <Report space={space} shelf={shelf} today={today} now={view.now} close={close} />
      )}
      {dialog === 'delete' && (
        <Confirm title="解散这个项目？" danger action="解散" confirm={() => dissolve(p.id)} close={close}>
          项目内的对话、日程、笔记和办公原件都会保留，项目目标与关联关系将移除。
        </Confirm>
      )}
      {dialog === 'complete' && (
        <Confirm
          title={p.done ? '重新打开这个项目？' : '将项目标记为已结项？'}
          action={p.done ? '重新打开' : '标记结项'}
          confirm={() => changeProject(p.id, { done: !p.done })}
          close={close}
        >
          {space.pending.length ? '当前还有 ' + space.pending.length + ' 项未完成日程。' : ''}
          只改变项目状态，保留日程、提醒和任务记录。
        </Confirm>
      )}
      {dialog === 'sources' && (
        <StartFromFiles key={p.id} project={p.id} items={shelf.fixed} mode="chat" close={close} />
      )}
      {dialog === 'plan' && (
        <Suspense fallback={<Spinner />}>
          <PlanEditor project={p.id} close={close} />
        </Suspense>
      )}
    </div>
  )
}

export default function Projects() {
  const key = useUI((s) => s.project)
  const remoteKey = useUI((s) => s.remoteSpaceKey)
  const remote = useHub((s) =>
    remoteKey
      ? s.rooms.find((room) => !room.closed && spaceKey(room.peer, room.id) === remoteKey)
      : undefined,
  )
  const tab = useUI((s) => s.projectTab)
  const threads = useData((s) => s.threads)
  const notes = useData((s) => s.notes)
  const { view, store, projects, today } = usePlanner(scope())
  const [draft, edit] = useState<Project>()
  const selected = projects.find((p) => p.id === key)
  const spaces = useMemo(
    () => (selected ? [selected] : projects).map((p) => projectSlice(p, threads, notes, view.items)),
    [selected, projects, threads, notes, view.items],
  )
  useEffect(() => {
    if (!selected && !remote) return
    const back = (e: Event) => {
      const { sidebar, search, activeDialog } = useUI.getState()
      if (e.defaultPrevented || sidebar || search || activeDialog || document.querySelector('dialog[open]'))
        return
      e.preventDefault()
      openSpace(tab && tab !== 'overview' ? selected?.id : undefined)
    }
    window.addEventListener('lingyuan:back', back)
    return () => window.removeEventListener('lingyuan:back', back)
  }, [selected, remote, tab])
  return (
    <div className="page-scroll ly-projects" key={remote?.id || selected?.id || 'list'}>
      <div className="page-wrap">
        {remote ? (
          <RemoteProject room={remote} />
        ) : selected ? (
          <Detail space={spaces[0]} view={view} store={store} today={today} edit={edit} />
        ) : (
          <Directory
            create={(preset) => edit(newProject(preset))}
            spaces={spaces}
            today={today || dateKey()}
          />
        )}
        {draft && (
          <Editor
            initial={draft}
            editing={projects.some((p) => p.id === draft.id)}
            close={() => edit(undefined)}
          />
        )}
      </div>
    </div>
  )
}
