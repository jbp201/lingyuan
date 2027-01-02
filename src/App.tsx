import { Component, Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Files,
  Grid2x2,
  HelpCircle,
  Menu as MenuIcon,
  MonitorSmartphone,
  PanelLeft,
  Pin,
  Search,
  ShieldCheck,
  SquarePen,
} from 'lucide-react'
import { platform, isAndroid, isDesktop, readPublic } from './platform'
import { call, saveNewDesktopFile } from './platform/desktop'
import {
  back,
  data,
  go,
  id,
  newChat,
  newest,
  openStudio,
  openThread,
  safeError,
  saveLocal,
  scope,
  show,
  toast,
  ui,
  update,
  useData,
  useStoreStatus,
  useUI,
  warn,
} from './core/app'
import { generate, init, useAccount, useBinding } from './core/models'
import { busy } from './core/runner'
import { unread } from './core/activity'
import { IncomingFiles, receiveShared, intake } from './ui/Intake'
import { getWorkspace, useCode } from './core/workspace'
import { usePrint } from './core/pdf'
import { useAnalysis, addAnalysis, closeAnalysis } from './core/pick-data'
import { defaultLayout, modes as deskModes, tabLabel } from './ui/layout'
import { askFromEditor, prepareProjectChat, showCodeThread, useProjectChat } from './core/project-chat'
import { flushStorage } from './core/storage'
import type { PageId, Theme } from './core/types'
import { initLocal, useLocal } from './sync/local'
import { SlidePhone } from './slide-remote/Phone'
import { initHub, useHub } from './sync/coordinator'
import { useTeamStatus } from './team/status'
import { restoreReceipts } from './core/receipts'
import { enableNotifications, followNotice } from './core/notifications'
import { usePlannerStatus } from './planner/status'
import { useTasks } from './ui/useTasks'
import { FolderDialog } from './folders'
import { RailGroups, RailJump, RailToggle } from './desktop-clarity/Navigation'
import { useRail, type Rail } from './desktop-clarity/rail'
import { usePhoto, photoShortcut } from './mobile/photo'
import { usePlanLinks } from './sync/plan-bridge'
import { PlanSharing } from './ui/PlanLinks'
import { startPlannerReminders } from './planner/reminders'
import { TrayActivity, NoticeBanner } from './ui/Presence'
import { useJobs } from './core/workflow'
import { beginSend, SendDialog } from './ui/Reach'
import { Home } from './ui/Home'
import Thread, { ThreadMenu } from './ui/Thread'
import BranchTitle from './conversation-branches/BranchTitle'
import { WritingToggle } from './writing/Frame'
import { ExchangeHost } from './exchange/host'
import { IdentityRow, AccountDialogs, Models } from './ui/Accounts'
import { McpDialog } from './mcp/Chip'
import { SettingsPage } from './ui/Personal'
import Tasks from './ui/TaskCenter'
import { SearchAll } from './ui/SearchAll'
import { pages } from './ui/navigation'
import { Empty, IconButton, Loading, Mark, Modal, Toast } from './ui/primitives'
const Studio = lazy(() => import('./studio'))
const Projects = lazy(() => import('./projects'))
const Knowledge = lazy(() => import('./knowledge'))
const Code = lazy(() => import('./code/CodeDesk'))
const ProjectAssistant = lazy(() =>
  import('./ui/ProjectAssistant').then((m) => ({ default: m.ProjectAssistant })),
)
const LinkPage = lazy(() => import('./ui/Link'))
const Skills = lazy(() => import('./ui/Skills'))
const Workflows = lazy(() => import('./ui/Workflows'))
const Tools = lazy(() => import('./ui/Tools'))
const Usage = lazy(() => import('./ui/Usage'))
const Creative = lazy(() => import('./creative'))
const PythonStudio = lazy(() => import('./python'))
const Board = lazy(() => import('./board'))
const ScanStudio = lazy(() => import('./scan'))
const ListeningRoom = lazy(() => import('./listen'))
const StudyRoom = lazy(() => import('./study'))
const Team = lazy(() => import('./team'))
const Planner = lazy(() => import('./planner'))
const Transfer = lazy(() => import('./transfer'))
const Vault = lazy(() => import('./vault'))
const ImportChats = lazy(() => import('./conversation-import'))
const Notes = lazy(() => import('./notes'))
const Samples = lazy(() => import('./ui/Samples'))
const PdfOutput = lazy(() => import('./ui/PdfOutput'))
const PdfPlansDialog = lazy(() => import('./pdf-plans').then((m) => ({ default: m.PdfPlansDialog })))
const AnalysisPicker = lazy(() => import('./python/agent').then((m) => ({ default: m.AnalysisPicker })))
const LayoutPanel = lazy(() => import('./ui/LayoutPanel'))
const AppearancePanel = lazy(() => import('./ui/Appearance'))
const Organize = lazy(() => import('./organize'))
const Assemble = lazy(() => import('./assemble'))
const Bilingual = lazy(() => import('./bilingual'))
const Manual = lazy(() => import('./manual'))
const Tour = lazy(() => import('./onboarding/Walkthrough'))
const OutputShelf = lazy(() => import('./outputshelf'))
const PhotoSheet = lazy(() => import('./mobile/PhotoSheet'))

class Boundary extends Component<{ children: ReactNode }, { problem: string }> {
  state = { problem: '' }
  static getDerivedStateFromError(e: unknown) {
    return { problem: safeError(e) }
  }
  render() {
    return this.state.problem ? (
      <Empty
        icon={HelpCircle}
        title="这个页面暂时无法显示"
        hint={this.state.problem}
        action={
          <button
            className="btn"
            onClick={() => {
              this.setState({ problem: '' })
              go('home')
            }}
          >
            返回工作台
          </button>
        }
      />
    ) : (
      this.props.children
    )
  }
}
function Nav({ rail }: { rail: Rail }) {
  const layout = useData((s) => s.layout) || defaultLayout
  const sidebarIds = Array.from(new Set<PageId>(['tasks', ...layout.side, 'tools']))
  const extraPages: PageId[] = ['team', 'knowledge', 'link', 'workflow']
  const extras = extraPages.filter((k) => !sidebarIds.includes(k))
  const page = useUI((s) => s.page)
  const { compact } = rail
  const sidebar = useUI((s) => s.sidebar)
  const thread = useUI((s) => s.thread)
  const threads = useTasks()
  const [menu, setMenu] = useState<string>()
  const [more, setMore] = useState(false)
  useEffect(() => {
    setMore(false)
    setMenu(undefined)
  }, [page, thread])
  const recent = newest(threads.filter((t) => !t.archived && (!t.workspace || t.pinned || t.origin))).sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned),
  )
  const history = recent.slice(0, 16)
  // A search can open an older chat. Keep its row reachable without evicting a pinned one.
  if (rail.desktop && thread && !history.some((item) => item.id === thread)) {
    const older = recent.find((item) => item.id === thread)
    if (older) history.push(older)
  }
  const count = threads.filter((t) => !t.archived && (busy(t) || unread(t))).length
  const teamCount = useTeamStatus((s) => s.running)
  const workflows = useJobs((s) => Object.keys(s.active).length)
  const due = usePlannerStatus((s) => s.today + s.overdue)
  const pending =
    useLocal((s) => s.host?.pending.length ?? 0) +
    useHub((s) => s.cloud?.invites.filter((i) => i.to === s.cloud?.selfId).length || 0) +
    useHub((s) => s.requests.length) +
    usePlanLinks((s) => s.links.filter((l) => l.phase === 'invite' || l.conflict).length)
  const showLink = (k: PageId) => {
    const [title, Icon] = pages[k]
    const n =
      k === 'tasks'
        ? count
        : k === 'link'
          ? pending
          : k === 'team'
            ? teamCount
            : k === 'planner'
              ? due
              : k === 'workflow'
                ? workflows
                : 0
    return (
      <button
        key={k}
        title={title}
        aria-label={title}
        aria-description={rail.desktop && n > 0 ? n + ' 项' : undefined}
        data-page={k}
        data-active={page === k}
        onClick={() => go(k)}
      >
        <Icon size={18} strokeWidth={1.75} />
        <span>{title}</span>
        {n > 0 && <span className="count">{n}</span>}
      </button>
    )
  }
  const t = threads.find((t) => t.id === menu)
  return (
    <>
      {sidebar && (
        <button className="drawer-dim" aria-label="关闭侧栏" onClick={() => show({ sidebar: false })} />
      )}
      <aside className={'side-rail' + (sidebar ? ' shown' : '')}>
        <div className="side-brand">
          <button
            type="button"
            className="ly-brand-home"
            title="工作台"
            aria-label="工作台"
            data-page="home"
            onClick={() => go('home')}
          >
            <Mark size={28} />
            <span className="wordmark">
              灵元<i>Lingyuan</i>
            </span>
          </button>
          <RailToggle rail={rail} />
        </div>
        <button className="start-task" title="新对话" onClick={() => newChat()}>
          <SquarePen size={17} />
          <span>新对话</span>
          <kbd>Ctrl N</kbd>
        </button>
        <button
          className="search-button"
          title="搜索"
          onClick={() => show({ search: true, sidebar: false, searchWithin: undefined })}
        >
          <Search size={17} />
          <span>搜索</span>
          <kbd>Ctrl K</kbd>
        </button>
        <RailJump rail={rail} />
        <div className="rail-main">
          <nav className="side-nav">
            {sidebarIds.map(showLink)}
            <button
              title="更多工具"
              aria-expanded={more}
              onClick={() => (compact && !sidebar ? go('tools') : setMore(!more))}
            >
              <Ellipsis size={18} />
              <span>更多</span>
              <span style={{ marginLeft: 'auto' }}>
                {more ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </span>
            </button>
            {more && (
              <>
                {extras.map(showLink)}
                <button
                  className="ly-side-edit"
                  onClick={() => {
                    setMore(false)
                    show({ sidebar: false, activeDialog: 'layout' })
                  }}
                >
                  <PanelLeft size={17} />
                  <span>自定义侧栏</span>
                </button>
              </>
            )}
          </nav>
          <RailGroups rail={rail} sidebar={sidebar}>
            {history.length > 0 && (
              <div className="history-list">
                {history.map((t) => (
                  <div
                    key={t.id}
                    className="history-item"
                    data-unread={unread(t)}
                    data-active={thread === t.id}
                  >
                    {t.pinned ? (
                      <Pin size={12} />
                    ) : (
                      <span
                        className="small-dot"
                        data-state={
                          t.sourceUnavailable ? 'unavailable' : busy(t)?.state || t.entries.at(-1)?.state
                        }
                      />
                    )}
                    <button
                      title={t.title}
                      aria-current={rail.desktop && thread === t.id ? 'page' : undefined}
                      onClick={() => {
                        rail.dismiss()
                        openThread(t.id)
                      }}
                    >
                      {t.title}
                    </button>
                    <IconButton size={14} icon={Ellipsis} label="对话操作" onClick={() => setMenu(t.id)} />
                  </div>
                ))}
              </div>
            )}
          </RailGroups>
        </div>
        <section className="user-area">
          <IdentityRow />
        </section>
        <nav className="side-nav">{showLink('settings')}</nav>
      </aside>
      {t && <ThreadMenu key={t.id} t={t} close={() => setMenu(undefined)} />}
    </>
  )
}
function Top({ settingUp, shortRail }: { settingUp: boolean; shortRail: boolean }) {
  const preset = useData((s) => s.layout?.preset) || 'daily'
  const page = useUI((s) => s.page)
  const active = useUI((s) => s.thread)
  const t = useData((s) => s.threads.find((i) => i.id === active))
  const [menu, setMenu] = useState(false)
  const [name, Icon] = pages[page]
  const profile = useAccount((s) => s.snapshot?.profile)
  const signingOut = useAccount((s) => s.signingOut)
  const pending =
    useLocal((s) => s.host?.pending.length ?? 0) +
    useHub((s) => s.cloud?.invites.filter((i) => i.to === s.cloud?.selfId).length || 0) +
    useHub((s) => s.requests.length) +
    usePlanLinks((s) => s.links.filter((l) => l.phase === 'invite' || l.conflict).length)
  return (
    <div className="topbar">
      <IconButton
        label={page === 'thread' ? '返回' : '打开侧栏'}
        icon={page === 'thread' ? ArrowLeft : MenuIcon}
        extra="top-rail-btn"
        onClick={() => (page === 'thread' ? back() : show({ sidebar: true }))}
      />
      {page === 'home' ? (
        <button
          className="title-label ly-choose-layout"
          title="工作台布局"
          aria-label="工作台布局"
          onClick={() => show({ activeDialog: 'layout' })}
        >
          <Icon size={16} />
          {isAndroid ? '灵元' : name}
          {preset !== 'daily' && <> · {deskModes[preset].name}</>}
          <ChevronDown size={14} />
        </button>
      ) : t && page === 'thread' ? (
        <BranchTitle thread={t} key={t.id}>
          <div className="title-label">
            <Icon size={16} />
            {t.title || name}
          </div>
        </BranchTitle>
      ) : (
        <div className="title-label">
          <Icon size={16} />
          {t?.title || name}
        </div>
      )}
      {settingUp && (
        <span
          className="ly-storage-setup"
          role="status"
          aria-label="正在首次配置本机加密存储，完成后会保存更改。"
          title="首次准备好本机加密存储后，会保存所做的更改。"
        >
          <ShieldCheck size={15} />
          <span>正在准备加密存储</span>
        </span>
      )}
      <div className="top-tools">
        {t ? (
          <>
            <WritingToggle thread={t} />
            {!t.origin && (
              <IconButton
                label="对话文件"
                icon={Files}
                extra="mobile-hide"
                onClick={() => show({ activeDialog: 'outputs' })}
              />
            )}
            <IconButton
              label="在对话中搜索"
              icon={Search}
              onClick={() => show({ search: true, searchWithin: t.id })}
            />
            <IconButton label="对话选项" icon={Ellipsis} onClick={() => setMenu(true)} />
            <IconButton label="新对话" icon={SquarePen} onClick={() => newChat()} />
          </>
        ) : (
          <>
            {shortRail && (
              <button className="text-btn mobile-hide" onClick={() => go('tools')}>
                <Grid2x2 size={16} />
                工具箱
              </button>
            )}
            <IconButton
              label="对话文件"
              icon={Files}
              extra="mobile-hide"
              onClick={() => show({ activeDialog: 'outputs' })}
            />
            <IconButton
              icon={HelpCircle}
              label="使用手册 F1"
              extra="mobile-hide"
              onClick={() => show({ activeDialog: 'manual' })}
            />
            <IconButton
              label="搜索"
              icon={Search}
              extra="phone-only"
              onClick={() => show({ search: true, searchWithin: undefined })}
            />
            <IconButton
              label="设备接力"
              icon={MonitorSmartphone}
              active={pending > 0 || page === 'link'}
              onClick={() => go('link')}
            />
            {!profile && (
              <button
                className="connect-chip"
                disabled={signingOut}
                onClick={() => show({ activeDialog: 'login' })}
              >
                {signingOut ? '退出中' : '登录'}
              </button>
            )}
          </>
        )}
      </div>
      {menu && t && <ThreadMenu t={t} close={() => setMenu(false)} />}
    </div>
  )
}
function MobileNav() {
  const page = useUI((s) => s.page)
  const unseen = useTasks().filter((t) => !t.archived && unread(t)).length
  const requests = useHub((s) => s.requests.length)
  const n = unseen + requests
  const tabs = useData((s) => s.layout?.tabs) ?? defaultLayout.tabs
  const mobileIds: PageId[] = ['home', 'tasks', ...tabs, 'settings']
  if (
    [
      'thread',
      'code',
      'creative',
      'python',
      'board',
      'scan',
      'assemble',
      'bilingual',
      'listen',
      'study',
    ].includes(page)
  )
    return null
  return (
    <nav className="bottom-nav">
      {mobileIds.map((item) => {
        const Icon = pages[item][1]
        return (
          <button
            key={item}
            aria-label={tabLabel(item)}
            data-active={page === item}
            onClick={() => go(item)}
          >
            <span>
              <Icon size={21} strokeWidth={page === item ? 2.15 : 1.75} />
              {item === 'tasks' && n > 0 && (
                <small className="ly-nav-unread" aria-label={n + ' 项新进度'}>
                  {n > 99 ? '99+' : n}
                </small>
              )}
            </span>
            {tabLabel(item)}
          </button>
        )
      })}
    </nav>
  )
}
function CodeView() {
  const workspace = useCode((s) => s.workspace)
  const trigger = useProjectChat((s) => s.focus)
  const renderAssistant = useCallback(
    (close: () => void, onManageContext?: () => void, contextCount?: number) =>
      workspace ? (
        <Suspense fallback={<Loading />}>
          <ProjectAssistant
            workspace={workspace}
            close={close}
            onManageContext={onManageContext}
            contextCount={contextCount}
          />
        </Suspense>
      ) : null,
    [workspace],
  )
  useEffect(() => {
    void getWorkspace().catch(warn)
  }, [])
  if (!workspace) return <Loading label="正在打开本机项目" />
  return (
    <Code
      workspace={workspace}
      renderAssistant={renderAssistant}
      assistantOpenKey={trigger}
      onAskContext={(prompt, mode, selection) => {
        if (workspace.project) return askFromEditor(workspace.project, prompt, mode, selection)
      }}
      openPython={(request) => go('python', { pythonRequest: request })}
      sendArchive={(file) => beginSend({ file })}
      ask={(prompt) => newChat(prompt, { skillId: 'full-stack', mode: 'execute' })}
      openTask={(run) => {
        const found = data().threads.find((t) => t.entries.some((e) => e.id === run))
        if (found?.workspace && found.workspace.id === workspace.project?.id)
          void prepareProjectChat(workspace.project)
            .then(() => showCodeThread(found.id))
            .catch(warn)
        else if (found) openThread(found.id)
        else go('tasks')
      }}
    />
  )
}
function EvidenceView() {
  const notes = useData((s) => s.notes),
    projects = useData((s) => s.projects),
    project = useUI((s) => s.project)
  return (
    <Knowledge
      scope={scope()}
      notes={notes}
      projects={projects}
      project={project}
      openStudio={openStudio}
      openNote={(noteId) => go('library', { noteId, project })}
      saveNote={(note) => {
        const item = { ...note, id: id(), created: Date.now(), updated: Date.now() }
        update((s) => ({ notes: [item, ...s.notes] }))
      }}
      askChat={(prompt, attachments) => {
        newChat(prompt, { project })
        show({ attachments })
      }}
      generate={generate}
      saveFile={platform.saveFile}
      recognizeText={platform.recognizeText}
      openUrl={(url) => void platform.openUrl(url).catch(warn)}
    />
  )
}
function BilingualView() {
  const request = useUI((s) => s.bilingualRequest)
  const binding = useBinding()
  return (
    <Bilingual
      key={scope()}
      scope={scope()}
      request={request}
      onConsumed={(requestId) => {
        if (ui().bilingualRequest?.id === requestId) show({ bilingualRequest: undefined })
      }}
      saveFile={isDesktop ? saveNewDesktopFile : platform.saveFile}
      openStudio={openStudio}
      generate={generate}
      model={
        binding
          ? {
              id: binding.id,
              name: binding.name.includes(binding.route.model)
                ? binding.name
                : binding.name + ' · ' + binding.route.model,
            }
          : undefined
      }
      chooseModel={() => go('models')}
    />
  )
}
function DeliveryView() {
  const archive = useUI((s) => s.archive)
  const delivery = useUI((s) => s.delivery)
  const notes = useData((s) => s.notes),
    projects = useData((s) => s.projects)
  return (
    <Transfer
      scope={scope()}
      notes={notes}
      projects={projects}
      saveFile={platform.saveFile}
      archive={archive}
      preset={delivery}
      onConsumed={() => show({ archive: undefined, delivery: undefined })}
      openStudio={openStudio}
      openReading={(readingId) => openStudio({ kind: 'research', readingId })}
      openBoard={(v) => go('board', { boardRequest: { id: id(), ...v } })}
      openNote={(noteId) => go('library', { noteId })}
      restoreNotes={async (items, owner) => {
        if (scope() !== owner) throw new Error('已切换账号，请在原账号重新导入。')
        update((state) => ({ notes: [...items, ...state.notes] }))
        await saveLocal()
      }}
    />
  )
}
function Content({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const page = useUI((s) => s.page),
    request = useUI((s) => s.studioRequest)
  const creative = useUI((s) => s.creativeRequest)
  const python = useUI((s) => s.pythonRequest)
  const board = useUI((s) => s.boardRequest)
  const scan = useUI((s) => s.scanRequest)
  const teamRequest = useUI((s) => s.teamRequest)
  const plannerRequest = useUI((s) => s.plannerRequest)
  const organizeRequest = useUI((s) => s.organizeRequest)
  const assembleRequest = useUI((s) => s.assembleRequest)
  switch (page) {
    case 'home':
      return <Home />
    case 'tasks':
      return <Tasks />
    case 'planner':
      return (
        <Planner
          scope={scope()}
          saveFile={platform.saveFile}
          shareFile={platform.shareFile}
          request={plannerRequest}
          enableNotifications={enableNotifications}
          renderSharing={(task) => <PlanSharing task={task} />}
          onConsumed={() => show({ plannerRequest: undefined })}
          openThread={openThread}
          openProject={(project) => go('spaces', { project })}
          openNote={(noteId) => go('library', { noteId })}
          ask={(prompt) => newChat(prompt, { skillId: 'planner', mode: 'execute' })}
        />
      )
    case 'team':
      return (
        <Team
          scope={scope()}
          request={teamRequest}
          saveFile={platform.saveFile}
          ask={(prompt) => newChat(prompt, { mode: 'chat' })}
          openOffice={openStudio}
          onConsumed={() => show({ teamRequest: undefined })}
        />
      )
    case 'transfer':
      return <DeliveryView />
    case 'vault':
      return <Vault key={scope()} />
    case 'chatImport':
      return <ImportChats key={scope()} />
    case 'samples':
      return <Samples />
    case 'bilingual':
      return <BilingualView />
    case 'assemble':
      return (
        <Assemble
          key={scope()}
          scope={scope()}
          saveFile={isDesktop ? saveNewDesktopFile : platform.saveFile}
          request={assembleRequest}
          onConsumed={(requestId) => {
            if (ui().assembleRequest?.id === requestId) show({ assembleRequest: undefined })
          }}
          openStudio={openStudio}
        />
      )
    case 'organize':
      return (
        <Organize
          scope={scope()}
          saveFile={isDesktop ? saveNewDesktopFile : platform.saveFile}
          shareFile={platform.shareFile}
          request={organizeRequest}
          onConsumed={() => show({ organizeRequest: undefined })}
          ask={(prompt) => newChat(prompt, { mode: 'chat' })}
        />
      )
    case 'thread':
      return <Thread />
    case 'spaces':
      return <Projects key={scope()} />
    case 'library':
      return <Notes key={scope()} />
    case 'knowledge':
      return <EvidenceView />
    case 'models':
      return <Models />
    case 'usage':
      return <Usage />
    case 'code':
      return <CodeView />
    case 'skills':
      return <Skills />
    case 'link':
      return <LinkPage />
    case 'workflow':
      return <Workflows />
    case 'tools':
      return <Tools key={scope()} />
    case 'python':
      return (
        <PythonStudio
          scope={scope()}
          request={python}
          saveFile={platform.saveFile}
          onConsumed={() => show({ pythonRequest: undefined })}
          ask={(prompt) => newChat(prompt, { skillId: 'statistics', mode: 'chat' })}
          openTable={(file) => openStudio({ kind: 'sheet', file })}
          openReport={(title, text) => openStudio({ kind: 'document', title, text })}
        />
      )
    case 'board':
      return (
        <Board
          scope={scope()}
          request={board}
          saveFile={platform.saveFile}
          generate={generate}
          openStudio={openStudio}
          onConsumed={(requestId) => {
            if (ui().boardRequest?.id === requestId) show({ boardRequest: undefined })
          }}
        />
      )
    case 'listen':
      return <ListeningRoom key={scope()} />
    case 'study':
      return <StudyRoom key={scope()} />
    case 'scan':
      return (
        <ScanStudio
          scope={scope()}
          request={scan}
          openStudio={openStudio}
          saveNote={(note) => {
            const item = { ...note, id: id(), created: Date.now(), updated: Date.now() }
            update((s) => ({ notes: [item, ...s.notes] }))
          }}
          askChat={(prompt, attachments) => {
            newChat(prompt)
            show({ attachments })
          }}
          onConsumed={(requestId) => {
            if (ui().scanRequest?.id === requestId) show({ scanRequest: undefined })
          }}
        />
      )
    case 'creative':
      return (
        <Creative
          scope={scope()}
          request={creative}
          saveFile={platform.saveFile}
          generate={(prompt) => newChat(prompt, { mode: 'execute', skillId: 'game-modeler' })}
          onConsumed={() => show({ creativeRequest: undefined })}
        />
      )
    case 'settings':
      return <SettingsPage theme={theme} setTheme={setTheme} />
    case 'studio':
      return (
        <Studio
          scope={scope()}
          request={request}
          generate={generate}
          saveFile={platform.saveFile}
          recognizeText={platform.recognizeText}
          sendToDevice={(item) => beginSend({ item })}
          onConsumed={(requestId) => {
            if (ui().studioRequest?.id === requestId) show({ studioRequest: undefined })
          }}
          readPublic={readPublic}
          openUrl={(url) => void platform.openUrl(url).catch(warn)}
          askChat={(prompt) => newChat(prompt)}
        />
      )
    default:
      return <Home />
  }
}
function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('ly.theme') as Theme) || 'system')
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => {
      const dark = theme === 'dark' || (theme === 'system' && query.matches)
      const v = dark ? 'dark' : 'light'
      document.documentElement.dataset.theme = v
      document
        .querySelector('meta[name=theme-color]')
        ?.setAttribute('content', dark ? '#17191f' : '#ffffff')
      if (isDesktop) void call('desktop.theme', v).catch(() => {})
    }
    sync()
    localStorage.setItem('ly.theme', theme)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [theme])
  return { theme, setTheme }
}
export function App() {
  const photo = usePhoto((s) => !!s.frame)
  const platformTheme = useTheme()
  const print = usePrint((s) => s.request)
  const analysis = useAnalysis((s) => s.request)
  const { ready, error, scope: owner } = useStoreStatus()
  const page = useUI((s) => s.page)
  const activeThread = useUI((s) => s.thread)
  const rail = useRail()
  const search = useUI((s) => s.search)
  const activeDialog = useUI((s) => s.activeDialog)
  const [bootError, setBootError] = useState('')
  const [settingUp, setup] = useState(false)
  useEffect(() => {
    void init().catch((e) => setBootError(safeError(e)))
    const handle = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'F1') {
        e.preventDefault()
        show({ activeDialog: 'manual' })
        return
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase()
        if (k === 'k') {
          e.preventDefault()
          show({ search: true, searchWithin: undefined })
        }
        if (k === 'f' && ui().page === 'thread' && ui().thread) {
          e.preventDefault()
          show({ search: true, searchWithin: ui().thread })
        }
        if (k === 'n') {
          e.preventDefault()
          newChat()
        }
        if (k === ',') {
          e.preventDefault()
          go('settings')
        }
      }
      if (e.key === 'Escape' && (ui().search || ui().sidebar || ui().activeDialog)) {
        e.preventDefault()
        back()
      }
    }
    document.addEventListener('keydown', handle)
    const detach = platform.onBack?.(back)
    const native = window.lingyuan?.listen('desktop.command', async (payload) => {
      const msg = payload as { op: string; token: string; page?: string; pending?: boolean }
      if (msg.op === 'storage') setup(!!msg.pending)
      if (msg.op === 'navigate' && useStoreStatus.getState().ready) {
        if (msg.page === 'home') newChat()
        else if (msg.page === 'tasks' || msg.page === 'link') go(msg.page)
      }
      if (msg.op !== 'closing') return
      const tasks: Promise<unknown>[] = []
      window.dispatchEvent(
        new CustomEvent('lingyuan:flush', {
          detail: { waitUntil: (job: Promise<unknown>) => tasks.push(job) },
        }),
      )
      tasks.push(saveLocal(), useCode.getState().workspace?.flushDrafts() ?? Promise.resolve())
      await Promise.allSettled(tasks)
      await flushStorage().catch(() => {})
      await call('desktop.closeReady', msg.token).catch(() => {})
    })
    return () => {
      document.removeEventListener('keydown', handle)
      detach?.()
      native?.()
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    void Promise.all([initLocal(), initHub(), restoreReceipts()]).catch(warn)
    const notice = platform.onNotice?.(followNotice)
    const reminders = startPlannerReminders(owner, async (n) => {
      if (scope() !== n.scope || !data().notify) throw new Error('当前日程提醒已暂停。')
      if (!document.hidden && document.hasFocus()) {
        toast(n.body)
        return
      }
      if (!platform.notify) throw new Error('当前设备无法显示通知。')
      await platform.notify(n.title, n.body, { scope: n.scope, page: 'planner', taskId: n.taskId })
    })
    const shortcuts = platform.onShortcut?.((target) => {
      if (target === 'photo') void photoShortcut().catch(warn)
      else if (target === 'compose') newChat()
      else if (target === 'note') go('library', { newNoteRequest: id(), project: undefined })
      else go(target)
    })
    const shared = platform.onShared?.(receiveShared)
    const drop = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      if (event.type === 'drop' && event.dataTransfer.files.length) intake([...event.dataTransfer.files])
    }
    window.addEventListener('dragover', drop)
    window.addEventListener('drop', drop)
    return () => {
      notice?.()
      reminders()
      shortcuts?.()
      shared?.()
      window.removeEventListener('dragover', drop)
      window.removeEventListener('drop', drop)
    }
  }, [ready, owner])
  if (bootError || error)
    return (
      <Empty
        icon={ShieldCheck}
        title="无法读取资料"
        hint={bootError || error}
        action={
          <button className="btn" onClick={() => location.reload()}>
            重试
          </button>
        }
      />
    )
  if (!ready)
    return (
      <div className="loading splash">
        <Mark size={52} />
        <span>灵元</span>
      </div>
    )
  return (
    <div className={'workspace ' + platform.kind + (rail.compact ? ' slim' : '')} data-active-page={page}>
      <Nav rail={rail} />
      {isDesktop && <TrayActivity />}
      <div className="workspace-body">
        <Top
          key={JSON.stringify([owner, page, activeThread])}
          settingUp={settingUp}
          shortRail={rail.compact}
        />
        <NoticeBanner />
        <main className="page-content">
          <Boundary key={page}>
            <Suspense fallback={<Loading />}>
              <Content {...platformTheme} />
            </Suspense>
          </Boundary>
        </main>
        <MobileNav />
      </div>
      {search && <SearchAll />}
      {activeDialog === 'appearance' && (
        <Suspense fallback={null}>
          <AppearancePanel />
        </Suspense>
      )}
      {activeDialog === 'layout' && (
        <Suspense fallback={null}>
          <LayoutPanel />
        </Suspense>
      )}
      <AccountDialogs />
      <McpDialog />
      {(activeDialog === 'pdfPlans' || activeDialog === 'pdfFromDraft') && (
        <Suspense fallback={null}>
          <PdfPlansDialog />
        </Suspense>
      )}
      {activeDialog === 'intro' && (
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      )}
      {activeDialog === 'outputs' && (
        <Suspense fallback={null}>
          <OutputShelf
            key={owner}
            close={() => show({ activeDialog: undefined })}
            threadId={page === 'thread' ? ui().thread : undefined}
          />
        </Suspense>
      )}
      <FolderDialog />
      {photo && (
        <Suspense fallback={<Loading />}>
          <PhotoSheet />
        </Suspense>
      )}
      <SendDialog />
      <IncomingFiles />
      <ExchangeHost />
      {analysis && analysis.owner === owner && (
        <Suspense fallback={null}>
          <AnalysisPicker
            key={analysis.id}
            scope={owner}
            file={analysis.file}
            workbookId={analysis.workbookId}
            close={closeAnalysis}
            choose={addAnalysis}
          />
        </Suspense>
      )}
      {print && (
        <Suspense fallback={null}>
          <PdfOutput key={print.id} source={print.source} />
        </Suspense>
      )}
      {activeDialog === 'manual' && (
        <Suspense fallback={<Loading />}>
          <Manual />
        </Suspense>
      )}
      {activeDialog === 'help' && (
        <Modal title="隐私与权限" close={() => show({ activeDialog: undefined })}>
          <div className="stack">
            <p>工作台在本机保存对话、项目和作品。账号令牌和 API 密钥由系统的安全存储保护。</p>
            <p>
              发送问题时，所选附件、项目背景、近期消息和任务所需的工具结果会发往所选的模型服务。模型生成和多个步骤可能分别计费。
            </p>
            <p>
              设备接力需要授权配对。局域网传输不经过云端。跨网消息会加密后暂存于灵元服务。不要在会话正文中粘贴密钥。
            </p>
            {isAndroid && (
              <p>
                图片识字使用随包的 ML Kit，图像与识别结果在本机处理。其 SDK
                可能发送运行和使用指标。语音输入使用设备提供的识别服务，部分设备需要联网。
              </p>
            )}
            <p>请在运行命令前检查内容，脚本有可能修改该项目以外的文件。导出的资料由你自行保管。</p>
          </div>
        </Modal>
      )}
      {isAndroid && <SlidePhone />}
      <Toast />
    </div>
  )
}
