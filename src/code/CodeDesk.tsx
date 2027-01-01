import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import type { EditorSnapshot, SelectionReader } from './Editor'
import {
  ArrowLeft,
  ArrowUpRight,
  Braces,
  CheckCheck,
  ChevronDown,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  GitBranch,
  History,
  ListChecks,
  LoaderCircle,
  PanelLeft,
  PackageOpen,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  SquareTerminal,
  X,
} from 'lucide-react'
import { Confirm, IconButton, Modal, Row } from '../ui/primitives'
import { openFolders } from '../folders/state'
import { MonitorSmartphone } from 'lucide-react'
import type { CodeWorkspace, CodeState, LocalCommand } from './workspace'
import { dirty } from './workspace'
import { CodeHome } from './CodeHome'
import { useLocalTerminal } from './terminal/Dock'
import { FileMark, FileRail, type Section } from './FileRail'
import { NewFile, ReviewChanges, type Review } from './Review'
import type { Preview } from './ProjectPreview'
import { CommandApproval, RunOutput, type SyntaxResult } from './RunOutput'
import { languageName, syntaxIssues } from './syntax'
import type { PythonRequest } from '../python/contracts'
import { forPython, pythonDraft, scriptKind, scriptNames } from './isolated'
import { CompilerSession } from './compiler/client'
import { supported, type Scope } from './compiler/protocol'
import { AssistantDock, useAssistantDock, type RenderAssistant } from './AssistantDock'
import { useLookupReveal } from './lookup/reveal'
import { EditorActions, QuickOpen, Requirements } from './EditorActions'
import { contextFor, type AskContext, type Target } from './context'
import { ContextPicker } from './ContextPicker'
import { SymbolBar, useSymbolNavigation } from './SymbolNavigation'
import { DraftBanner, useBatchReview } from './DraftBanner'
import { FileTimeline, type TimelineRequest } from './FileTimeline'
import { SymbolDialog } from './SymbolDialog'
import type { ChangePart, IssuePart } from './context-parts'
import './code.css'
import './module-cases/entry.css'
import './repository/entry.css'

const Editor = lazy(() => import('./Editor').then((module) => ({ default: module.Editor })))
const AltType = lazy(() => import('./compiler/AltType').then((m) => ({ default: m.AltType })))
const loadPreview = () => import('./ProjectPreview')
const RepositoryDesk = lazy(() => import('./repository/RepositoryDesk'))
const TaskPicker = lazy(() => import('./project-tasks/Picker'))
const PythonProject = lazy(() => import('./python-project/ProjectDialog'))
const ProjectPreview = lazy(() => loadPreview().then((module) => ({ default: module.ProjectPreview })))

export interface CodeDeskProps {
  workspace: CodeWorkspace
  ask?: (prompt: string) => void
  openTask?: (runId: string) => void
  openPython?: (request: PythonRequest) => void
  sendArchive?: (file: File) => void
  renderAssistant?: RenderAssistant
  onAskContext?: AskContext
  assistantOpenKey?: string
}
type Perform = (work: () => unknown | Promise<unknown>) => void
type PanelProps = CodeDeskProps & { state: CodeState; perform: Perform }

function ProjectView({
  workspace,
  state,
  ask,
  openTask,
  openPython,
  sendArchive,
  perform,
  renderAssistant,
  onAskContext,
  assistantOpenKey,
}: PanelProps) {
  const project = state.project!
  const [rail, toggle] = useState(true)
  const [mobile, drawer] = useState(false)
  const [section, switchTo] = useState<Section>('files')
  const [searchFocus, requestSearch] = useState<{ lease: string; replace: boolean; query: string }>()
  const [preview, showPage] = useState<Preview & { request: number }>()
  const [lastPage, rememberPage] = useState<string>()
  const [loadingPage, preparingPage] = useState(false)
  const previewRequest = useRef(0)
  const [showing, viewPage] = useState(false)
  const [fullPreview, expandPreview] = useState(false)
  const hidePreview = useCallback(() => {
    previewRequest.current++
    preparingPage(false)
    viewPage(false)
    expandPreview(false)
  }, [])
  const [quick, jump] = useState<string>()
  const [needs, describe] = useState(false)
  const selectionReader = useRef<SelectionReader | null>(null)
  const [context, showContext] = useState<{ picked: boolean; selection?: ReturnType<SelectionReader> }>()
  const manageContext = useCallback(
    () => showContext({ picked: false, selection: selectionReader.current?.() }),
    [],
  )
  const [terminal, display] = useState(false)
  const [analysis, inspect] = useState<SyntaxResult>()
  const [checking, progress] = useState<Scope>()
  const checker = useRef<CompilerSession | null>(null)
  const pending = useRef<AbortController | null>(null)
  const [review, examine] = useState<Review>()
  const [timeline, showTimeline] = useState<TimelineRequest>()
  const { busy: reviewingBatch, reviewFiles } = useBatchReview(workspace, examine)
  const saveCurrent = useCallback(() => {
    const { draftBatch, active } = workspace.getState()
    if (draftBatch?.entries.some((entry) => entry.next.path === active)) void reviewFiles()
    else perform(() => workspace.save())
  }, [workspace, perform, reviewFiles])
  const [creating, create] = useState(false)
  const [packing, pack] = useState(false)
  const [closing, discard] = useState('')
  const [loading, reload] = useState('')
  const [command, approve] = useState<LocalCommand>()
  const [tasks, chooseTask] = useState<{ previous?: CodeState['runs'][number] }>()
  const [pythonEntry, preparePython] = useState<{ lease: string; tab: import('./workspace').BufferTab }>()
  const [preparing, setPreparing] = useState(false)
  const bundling = useRef<AbortController | null>(null)
  const cache = useRef(new Map<string, EditorSnapshot>())
  const main = useRef<HTMLDivElement>(null)
  const center = useRef<HTMLDivElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const dock = useAssistantDock(main, !!renderAssistant, assistantOpenKey)
  useLookupReveal(workspace, () => {
    if ((main.current?.clientWidth ?? 0) < 860) dock.close()
    drawer(false)
    if ((center.current?.clientWidth ?? 0) < 680) hidePreview()
    else expandPreview(false)
  })
  const localShell = useLocalTerminal(
    workspace,
    main,
    mobile || fullPreview || (dock.visible && dock.narrow),
  )
  const activeTab = useRef<HTMLDivElement>(null)
  const active = workspace.active
  const html =
    active && /\.html?$/i.test(active.path)
      ? active.path
      : (preview?.path ??
        lastPage ??
        state.files.find((file) => /(^|\/)index\.html?$/i.test(file.path))?.path)
  const runnable = active && scriptKind(active.path)
  const linkedScript =
    active &&
    (runnable === 'javascript' || runnable === 'typescript') &&
    /\b(?:import\b|export\b|exports\s*(?:\.|\[)|module\s*\.\s*exports\b|require\s*\()/.test(active.text)
  const busy = state.opening || state.writing || state.running || reviewingBatch
  const savingBatch = state.draftBatch?.entries.some((entry) => entry.next.path === state.active)
  const saveLabel = savingBatch
    ? state.draftBatch?.kind === 'restore'
      ? '审阅并保存恢复内容'
      : state.draftBatch?.kind === 'replace'
        ? '审阅并保存替换内容'
        : '审阅并保存重命名'
    : '保存当前文件'
  const dirtyCount = state.tabs.filter(dirty).length
  const lastRun = state.runs[0]?.id
  const taskPicker =
    project.kind === 'desktop' &&
    (state.truncated ||
      state.files.some((file) => file.path.toLowerCase() === 'package.json') ||
      state.runs.some((item) => item.task))
  const canAsk = !!onAskContext || !!ask
  function toggleAssistant(next: boolean) {
    if (next) drawer(false)
    dock.toggle(next)
  }

  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [state.active, state.tabs.length, preview, rail])

  function stopInspection() {
    pending.current?.abort()
    pending.current = null
    progress(undefined)
  }
  useEffect(
    () => () => {
      bundling.current?.abort()
    },
    [active?.path],
  )
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
      checker.current?.dispose()
      checker.current = null
    },
    [],
  )

  useEffect(() => {
    if (lastRun) {
      stopInspection()
      inspect(undefined)
      display(true)
    }
  }, [lastRun])
  useEffect(() => {
    function back(event: Event) {
      if (
        event.defaultPrevented ||
        creating ||
        review ||
        closing ||
        command ||
        loading ||
        document.querySelector('dialog[open]')
      )
        return
      if (dock.visible && dock.narrow) dock.close()
      else if (mobile) drawer(false)
      else if (showing) hidePreview()
      else if (localShell.visible) localShell.hide()
      else if (terminal) {
        stopInspection()
        display(false)
      } else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => window.removeEventListener('lingyuan:back', back, true)
  }, [
    mobile,
    showing,
    hidePreview,
    localShell.visible,
    localShell.hide,
    terminal,
    creating,
    review,
    closing,
    command,
    loading,
    dock.visible,
    dock.narrow,
    dock.close,
  ])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('dialog[open]') ||
        !main.current?.getClientRects().length
      )
        return
      if (event.key === 'Escape' && dock.visible && dock.narrow) {
        event.preventDefault()
        dock.close()
        return
      }
      if (symbols.handle(event)) {
        event.preventDefault()
        return
      }
      if (!event.ctrlKey && !event.metaKey) return
      const key = event.key.toLowerCase()
      if (key === 'j' && event.altKey && canAsk) {
        event.preventDefault()
        manageContext()
        return
      }
      if (event.target instanceof Element && event.target.closest('.lyc-assistant')) return
      if (key === 'k' && event.altKey && canAsk && active) send({ intent: 'attach' })
      else if (key === 'h' && event.altKey && active && !busy) openTimeline({ path: active.path })
      else if (event.altKey) return
      else if (key === 'p' && !event.shiftKey) jump('')
      else if (key === 'g' && !event.shiftKey) jump(':')
      else if (key === 'g' && event.shiftKey && workspace.project?.kind === 'desktop')
        workspace.showRepository()
      else if ((key === 'f' || key === 'h') && event.shiftKey) {
        side('search')
        const text =
          event.target instanceof Element && event.target.closest('.cm-editor')
            ? workspace.getContext().selection
            : ''
        requestSearch({
          lease: workspace.project?.lease ?? '',
          replace: key === 'h',
          query: text.length <= 512 && !/[\r\n]/.test(text) ? text : '',
        })
      } else if (key === 'i' && renderAssistant) toggleAssistant(!dock.visible)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keyboard, true)
    return () => window.removeEventListener('keydown', keyboard, true)
  })

  const narrow = () => (layout.current?.clientWidth ?? window.innerWidth) < 760
  function openTimeline(request: TimelineRequest) {
    if (busy) return
    if (checking) {
      stopInspection()
      inspect(undefined)
    }
    if (dock.visible && dock.narrow) dock.close()
    drawer(false)
    showTimeline(request)
  }
  function side(next: Section) {
    if (dock.visible && dock.narrow) dock.close()
    switchTo(next)
    toggle(true)
    if (narrow()) drawer(true)
    if (next === 'search')
      requestAnimationFrame(() =>
        main.current?.querySelector<HTMLInputElement>('.lyc-search-form input')?.focus(),
      )
  }
  const open = useCallback(
    (path: string, line?: number, column?: number, length?: number, expected?: string) => {
      drawer(false)
      if ((center.current?.clientWidth ?? 0) < 680) hidePreview()
      else expandPreview(false)
      perform(() => workspace.openFile(path, line, column, false, length, expected))
    },
    [workspace, perform, hidePreview],
  )
  const symbols = useSymbolNavigation(workspace, state, open, () => {
    if (checking) {
      stopInspection()
      inspect(undefined)
    }
    drawer(false)

    return (checker.current ??= new CompilerSession())
  })
  function closeFile(path: string, force = false) {
    if (workspace.closeFile(path, force)) cache.current.delete(path)
    else discard(path)
  }
  function previewFile(path: string) {
    const request = ++previewRequest.current
    const current = () => request === previewRequest.current && workspace.project?.lease === project.lease
    preparingPage(true)
    perform(async () => {
      try {
        const { pagePreview } = await loadPreview()
        if (!current()) return
        const page = await pagePreview(workspace, path)
        if (!current()) return
        // Replace the iframe for each snapshot. A reused frame can race its
        // old about:blank load against the fresh bootstrap's one-shot port.
        showPage({ ...page, request })
        rememberPage(page.path)
        viewPage(true)
        if ((center.current?.clientWidth ?? 0) < 680) display(false)
        if (narrow()) drawer(false)
      } catch (reason) {
        if (current()) throw reason
      } finally {
        if (current()) preparingPage(false)
      }
    })
  }
  function stageContext(part: ChangePart | IssuePart) {
    workspace.setContextParts(project.lease, [...workspace.getState().contextParts, part])
    drawer(false)
    showContext({ picked: true, selection: selectionReader.current?.() })
  }
  async function deliver(message: ReturnType<typeof contextFor>) {
    workspace.assertCurrent(project.lease)
    const opened = !!renderAssistant && !dock.visible
    if (opened) flushSync(() => toggleAssistant(true))
    try {
      if (onAskContext) await onAskContext(message.prompt, message.mode, message.selection)
      else ask?.(message.prompt)
    } catch (reason) {
      // On narrow displays the assistant makes the entire editor inert.
      // Restore the review dialog so the user can edit or retry the draft.
      if (opened) toggleAssistant(false)
      throw reason
    }
  }
  function send(target: Target) {
    perform(async () => {
      const path = target.issue?.path
      if (path && workspace.active?.path !== path)
        await workspace.openFile(path, target.issue?.line, target.issue?.column)
      workspace.assertCurrent(project.lease)
      await deliver(contextFor(workspace, target))
    })
  }
  function check(scope: Scope = 'file') {
    if (!active) return
    localShell.hide()
    stopInspection()
    const controller = new AbortController()
    pending.current = controller
    progress(scope)
    inspect({ path: active.path, scope, issues: [] })
    display(true)
    perform(async () => {
      try {
        const typed = scope === 'project' || supported(active.path)
        let result: SyntaxResult
        if (typed) {
          const snapshot = await workspace.inspectionSources(active, controller.signal, scope)
          const worker = (checker.current ??= new CompilerSession())
          const reply = await worker.check(snapshot, active.path, scope, controller.signal)
          if (workspace.getState().tabs !== snapshot.tabs)
            throw new Error('检查时编辑器已更新，请重新检查。')
          result = { ...reply, scope, path: active.path }
        } else {
          const issues = await syntaxIssues(active)
          if (workspace.active !== active) throw new Error('检查时当前文件已更新，请重试。')
          result = { path: active.path, issues }
        }
        if (!controller.signal.aborted) inspect(result)
      } catch (reason) {
        if (!controller.signal.aborted) {
          inspect(undefined)
          throw reason
        }
      } finally {
        if (pending.current === controller) {
          pending.current = null
          progress(undefined)
        }
      }
    })
  }
  function reviewModules(previous?: import('./module-cases/cases').CaseReport) {
    if (bundling.current) {
      bundling.current.abort()
      return
    }
    if (!active && !previous) return
    stopInspection()
    const controller = (bundling.current = new AbortController())
    setPreparing(true)
    perform(async () => {
      try {
        const ready = previous
          ? await (
              await import('./module-cases/repeat')
            ).prepareAgain(workspace, previous, controller.signal)
          : await workspace.prepareModules(active!, controller.signal)
        if (controller.signal.aborted) return
        if (
          !previous &&
          (workspace.active?.path !== active?.path || workspace.active?.text !== active?.text)
        )
          throw Error('入口内容已更改，请重新准备。')
        approve(ready)
      } catch (e) {
        if (!controller.signal.aborted) throw e
      } finally {
        if (bundling.current === controller) {
          bundling.current = null
          setPreparing(false)
        }
      }
    })
  }
  function run(action: LocalCommand) {
    localShell.hide()
    stopInspection()
    checker.current?.dispose()
    approve(undefined)
    inspect(undefined)
    display(true)
    perform(() => workspace.run(action))
  }
  function cancelCommand() {
    if (command?.type === 'native') void workspace.discard(command.plan).catch(() => undefined)
    approve(undefined)
  }
  return (
    <div
      ref={main}
      className="lyc-project"
      data-project-kind={project.kind}
      data-mobile-files={mobile}
      data-preview={!!preview && showing}
    >
      <header className="lyc-top">
        <IconButton
          label="切换项目"
          icon={ArrowLeft}
          onClick={() => perform(() => workspace.close())}
          disabled={busy}
        />
        <IconButton
          label="项目文件"
          icon={PanelLeft}
          active={mobile}
          onClick={() => {
            if (dock.visible && dock.narrow) dock.close()
            narrow() ? drawer(!mobile) : toggle(!rail)
          }}
        />
        <strong>
          <button
            type="button"
            className="lyc-folder-title"
            title={project.location || project.name}
            aria-label={'查看 ' + project.name + ' 的文件夹与对话'}
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => openFolders({ intent: 'browse', folderId: project.id })}
          >
            <span>{project.name}</span>
            <ChevronDown size={14} />
          </button>
        </strong>
        {project.kind === 'desktop' && (
          <button
            type="button"
            className="lyc-button lyc-repository-link"
            aria-label="打开 Git 仓库"
            aria-haspopup="dialog"
            title={
              (state.repositoryBranch ? state.repositoryBranch + ' · ' : '') + 'Git 仓库 · Ctrl+Shift+G'
            }
            disabled={busy}
            onClick={() => workspace.showRepository()}
          >
            <GitBranch />
            <span>{state.repositoryBranch || '仓库'}</span>
          </button>
        )}
        <div className="lyc-actions">
          <IconButton icon={FilePlus2} label="新建文件" onClick={() => create(true)} disabled={busy} />
          <button
            className="lyc-button"
            aria-label={saveLabel}
            title={saveLabel}
            disabled={!active || !dirty(active) || busy}
            onClick={saveCurrent}
          >
            <Save />
            <span>保存</span>
          </button>
          <button
            className="lyc-button"
            aria-label="审阅未保存的文件"
            title="审阅未保存的文件"
            disabled={!dirtyCount || busy}
            onClick={() =>
              perform(async () =>
                examine({
                  plan: await workspace.prepareOpen(true),
                  editor: true,
                  batch: state.draftBatch?.kind,
                }),
              )
            }
          >
            <CheckCheck />
            <span>审阅</span>
            {dirtyCount > 0 && <b>{dirtyCount}</b>}
          </button>
          <IconButton icon={History} label="变更记录" onClick={() => side('history')} />
          {project.kind === 'sandbox' && (
            <IconButton
              icon={Download}
              label="导出 ZIP"
              onClick={() => (sendArchive ? pack(true) : perform(() => workspace.exportZip()))}
              disabled={busy}
            />
          )}
          {renderAssistant ? (
            <button
              className="lyc-button lyc-primary"
              aria-pressed={dock.visible}
              title="项目助手 · Ctrl+I"
              aria-label="灵元项目助手"
              onClick={() => toggleAssistant(!dock.visible)}
            >
              <Sparkles />
              灵元助手
            </button>
          ) : (
            canAsk && (
              <button
                className="lyc-button lyc-primary"
                onClick={() => send({ intent: 'attach' })}
                disabled={!active}
                title={workspace.selection ? '发送选区给灵元' : '发送当前文件给灵元'}
              >
                <Sparkles />
                {workspace.selection ? '发送选区' : '问灵元'}
              </button>
            )
          )}
        </div>
      </header>
      <DraftBanner workspace={workspace} state={state} busy={reviewingBatch} reviewFiles={reviewFiles} />
      <div className="lyc-body">
        <div ref={layout} className="lyc-main-area" data-rail={rail} inert={dock.visible && dock.narrow}>
          {mobile && (
            <button className="lyc-scrim" aria-label="收起项目文件" onClick={() => drawer(false)} />
          )}
          <FileRail
            workspace={workspace}
            searchFocus={searchFocus}
            state={state}
            section={section}
            switchTo={switchTo}
            create={() => {
              drawer(false)
              create(true)
            }}
            close={() => {
              if (narrow()) drawer(false)
              else toggle(false)
            }}
            timeline={openTimeline}
            openTask={openTask}
            open={open}
            quick={() => jump('')}
            stageChange={canAsk ? stageContext : undefined}
          />
          <div className="lyc-work" ref={center}>
            <div className="lyc-panels" data-full-preview={!!preview && showing && fullPreview}>
              <section className="lyc-edit">
                <div className="lyc-tabs" role="tablist" aria-label="打开的文件">
                  {state.tabs.map((tab) => (
                    <div
                      key={tab.path}
                      ref={state.active === tab.path ? activeTab : undefined}
                      className="lyc-tab"
                      data-active={state.active === tab.path}
                    >
                      <button
                        role="tab"
                        aria-selected={state.active === tab.path}
                        title={tab.path}
                        onClick={() => open(tab.path)}
                      >
                        <FileMark path={tab.path} />
                        <span>{tab.path.split('/').at(-1)}</span>
                        {dirty(tab) && <i className="lyc-dot" />}
                      </button>
                      <IconButton
                        icon={X}
                        label={'关闭 ' + tab.path}
                        onClick={() => closeFile(tab.path)}
                        size={13}
                      />
                    </div>
                  ))}
                </div>
                <SymbolBar nav={symbols} />
                {active && supported(active.path) && !busy && !checking && !symbols.dialog && (
                  <Suspense fallback={null}>
                    <AltType
                      workspace={workspace}
                      source={active}
                      lease={project.lease}
                      idle={() =>
                        checker.current?.busy ? undefined : (checker.current ??= new CompilerSession())
                      }
                      open={(point) => symbols.launch('hover', undefined, point)}
                    />
                  </Suspense>
                )}
                {active && (
                  <EditorActions
                    workspace={workspace}
                    ask={canAsk ? send : undefined}
                    manageContext={canAsk ? manageContext : undefined}
                    find={() => jump('')}
                    requirements={() => describe(true)}
                    symbols={symbols.enabled ? () => symbols.launch() : undefined}
                  />
                )}
                {active ? (
                  <Suspense
                    fallback={
                      <div className="lyc-rest">
                        <LoaderCircle className="spin" />
                        正在加载编辑器…
                      </div>
                    }
                  >
                    <Editor
                      workspace={workspace}
                      save={saveCurrent}
                      tab={active}
                      target={state.target}
                      cache={cache.current}
                      selectionReader={selectionReader}
                      draftBatch={state.draftBatch}
                    />
                  </Suspense>
                ) : (
                  <div className="lyc-rest">
                    <FolderOpen size={30} />
                    <b>打开文件开始编辑</b>
                    {symbols.enabled && (
                      <button className="lyc-button" onClick={() => symbols.launch('project')}>
                        <Braces />
                        项目符号
                      </button>
                    )}
                    <div className="lyc-actions">
                      <button className="lyc-button" onClick={() => side('files')}>
                        浏览文件
                      </button>
                      {canAsk && (
                        <button className="lyc-button" aria-label="管理项目上下文" onClick={manageContext}>
                          上下文{state.contextParts.length > 0 && <b>{state.contextParts.length}</b>}
                        </button>
                      )}
                      <button className="lyc-button lyc-primary" onClick={() => create(true)}>
                        新建文件
                      </button>
                    </div>
                  </div>
                )}
              </section>
              {preview && (
                <Suspense fallback={null}>
                  <ProjectPreview
                    key={preview.request}
                    preview={preview}
                    workspace={workspace}
                    visible={showing}
                    expanded={fullPreview}
                    expand={expandPreview}
                    navigate={open}
                    deliver={onAskContext ? deliver : undefined}
                    reload={() => previewFile(preview.path)}
                    close={() => {
                      hidePreview()
                      showPage(undefined)
                    }}
                  />
                </Suspense>
              )}
            </div>
            {localShell.view}
            {terminal && (
              <RunOutput
                key={lastRun}
                tasks={taskPicker ? (previous) => chooseTask({ previous }) : undefined}
                state={state}
                workspace={workspace}
                analysis={analysis}
                checking={checking}
                recheck={check}
                stopInspection={() => {
                  stopInspection()
                  inspect(undefined)
                }}
                close={() => {
                  stopInspection()
                  display(false)
                }}
                openTask={openTask}
                approve={approve}
                repeat={preparing ? undefined : reviewModules}
                locate={open}
                stageIssue={canAsk ? (part) => perform(() => stageContext(part)) : undefined}
                fix={canAsk ? (issue) => send({ intent: 'fix', issue }) : undefined}
              />
            )}
            <div className="lyc-foot">
              {localShell.button}
              <button
                className="lyc-button"
                onClick={() => {
                  if (localShell.visible) {
                    localShell.hide()
                    if (!analysis) {
                      display(true)
                      return
                    }
                  }
                  if (analysis) {
                    stopInspection()
                    inspect(undefined)
                    display(true)
                  } else display(!terminal)
                }}
                aria-pressed={terminal && !analysis && !localShell.visible}
              >
                <SquareTerminal />
                输出{state.running && <i className="lyc-dot" />}
              </button>
              {!terminal && taskPicker && (
                <button
                  className="lyc-button"
                  type="button"
                  disabled={busy}
                  title="查看 package.json 中的单次检查任务"
                  onClick={() => chooseTask({})}
                >
                  <ListChecks />
                  项目任务
                </button>
              )}
              <span className="lyc-language">
                {active ? languageName(active.path) : project.kind === 'desktop' ? '本机目录' : '本机沙盒'}
              </span>
              {active?.base && (
                <IconButton
                  size={15}
                  label="从项目重新读取"
                  icon={RotateCcw}
                  onClick={() =>
                    dirty(active)
                      ? reload(active.path)
                      : perform(() => workspace.openFile(active.path, 0, 1, true))
                  }
                />
              )}
              {active && languageName(active.path) !== '纯文本' && (
                <button className="lyc-button" onClick={() => check()} disabled={busy || !!checking}>
                  <Braces />
                  检查
                </button>
              )}
              {html && (
                <button
                  className="lyc-button"
                  onClick={() =>
                    preview && showing
                      ? hidePreview()
                      : preview?.path === html
                        ? viewPage(true)
                        : previewFile(html)
                  }
                  aria-pressed={!!preview && showing}
                  aria-busy={loadingPage}
                  disabled={loadingPage && !showing}
                  title={
                    showing
                      ? '返回编辑器'
                      : preview?.path === html
                        ? '恢复上次预览，使用刷新按钮载入新内容'
                        : '预览网页 · ' + html
                  }
                >
                  {loadingPage ? <LoaderCircle className="spin" /> : <Eye />}
                  {showing ? '编辑' : '预览'}
                </button>
              )}
              {active && runnable === 'python' && (
                <button
                  className="lyc-button"
                  title="核对本地 Python 模块和本次数据，再在隔离环境运行"
                  onClick={() => {
                    stopInspection()
                    preparePython({ lease: project.lease, tab: active })
                  }}
                  disabled={busy || preparing}
                >
                  <PackageOpen />
                  运行项目
                </button>
              )}
              {active && openPython && forPython(active.path) && (
                <button
                  className="lyc-button"
                  title="将当前缓冲区副本交给 Python 工作室，不自动执行"
                  onClick={() => openPython(pythonDraft(active))}
                  disabled={busy}
                >
                  <ArrowUpRight />
                  {/\.(?:csv|tsv)$/i.test(active.path) ? '数据分析' : '工作室'}
                </button>
              )}
              {(preparing || (active && linkedScript)) && (
                <button
                  className="lyc-button"
                  title="运行模块或核对命名导出的本机用例，先审阅代码快照"
                  onClick={() => reviewModules()}
                  disabled={busy}
                >
                  {preparing ? <LoaderCircle className="spin" /> : <Play />}
                  {preparing ? (
                    '停止准备'
                  ) : (
                    <span>
                      <span className="lyc-case-lead">运行</span>模块 · 用例
                    </span>
                  )}
                </button>
              )}
              {active && runnable && (
                <button
                  className="lyc-button lyc-primary"
                  title="在隔离环境中仅运行当前脚本，无项目文件或网络权限"
                  onClick={() => run(workspace.prepareScript(active))}
                  disabled={busy || preparing}
                >
                  <Play />
                  运行 {scriptNames[runnable]}
                </button>
              )}
            </div>
          </div>
        </div>
        {renderAssistant && (
          <AssistantDock
            render={renderAssistant}
            onManageContext={canAsk ? manageContext : undefined}
            contextCount={state.contextParts.length}
            {...dock}
          />
        )}
      </div>
      {context && (
        <ContextPicker
          workspace={workspace}
          state={state}
          showPicked={context.picked}
          selection={context.selection}
          close={() => showContext(undefined)}
          resume={() => {
            showContext(undefined)
            if (dock.visible && dock.narrow) dock.close()
            drawer(false)
            if ((center.current?.clientWidth ?? 0) < 680) hidePreview()
          }}
          locate={(path, line, column) => {
            showContext(undefined)
            if (dock.visible && dock.narrow) dock.close()
            open(path, line, column)
          }}
          deliver={deliver}
        />
      )}
      {quick !== undefined && (
        <QuickOpen
          initial={quick}
          state={state}
          open={open}
          close={() => jump(undefined)}
          symbols={
            symbols.enabled
              ? (query) => {
                  jump(undefined)
                  symbols.launch('project', query)
                }
              : undefined
          }
        />
      )}
      {symbols.dialog && (
        <SymbolDialog
          workspace={workspace}
          request={symbols.dialog}
          go={symbols.go}
          close={symbols.close}
          staged={() => {
            symbols.clear()
            symbols.close()
            inspect(undefined)
          }}
        />
      )}
      {needs && <Requirements workspace={workspace} send={send} close={() => describe(false)} />}
      {timeline && (
        <FileTimeline
          workspace={workspace}
          state={state}
          request={timeline}
          close={() => showTimeline(undefined)}
          staged={() => {
            symbols.clear()
            inspect(undefined)
            showTimeline(undefined)
            if ((center.current?.clientWidth ?? 0) < 680) hidePreview()
          }}
        />
      )}
      {review && (
        <ReviewChanges
          review={review}
          workspace={workspace}
          dismiss={() => examine(undefined)}
          locate={open}
        />
      )}
      {packing && sendArchive && (
        <Modal
          title="导出沙盒项目"
          close={() => pack(false)}
          hint={project.name + ' · ' + state.files.length + ' 个源码文件'}
        >
          <div className="group-list">
            <Row
              icon={Download}
              title="保存 ZIP 到本机"
              note="从其他设备的编程工作台导入"
              onClick={() => {
                pack(false)
                perform(() => workspace.exportZip())
              }}
            />
            <Row
              icon={MonitorSmartphone}
              title="发送给配对设备"
              note="先打包为独立副本，再选择设备和确认"
              onClick={() => {
                pack(false)
                perform(async () => {
                  const { name, contents } = await workspace.projectZip()
                  sendArchive(new File([Uint8Array.from(contents)], name, { type: 'application/zip' }))
                })
              }}
            />
          </div>
          <p className="footnote">
            打包前请保存修改，并检查源码是否包含个人信息或密钥。设备接力单个文件上限 16 MB。
          </p>
          <details className="fold">
            <summary>核对打包范围</summary>
            <pre>{state.files.map((f) => f.path).join('\n')}</pre>
          </details>
        </Modal>
      )}
      {creating && (
        <NewFile
          workspace={workspace}
          close={() => {
            create(false)
            if (narrow()) hidePreview()
          }}
        />
      )}
      {state.repositoryView && project.kind === 'desktop' && (
        <Suspense fallback={null}>
          <RepositoryDesk
            key={state.repositoryView.key}
            initial={state.repositoryView.tab}
            workspace={workspace}
            state={state}
            open={open}
            timeline={openTimeline}
            stage={canAsk ? stageContext : undefined}
          />
        </Suspense>
      )}
      {pythonEntry?.lease === project.lease && (
        <Suspense fallback={null}>
          <PythonProject
            workspace={workspace}
            entry={pythonEntry.tab}
            close={() => preparePython(undefined)}
            run={(snapshot) => {
              preparePython(undefined)
              localShell.hide()
              stopInspection()
              checker.current?.dispose()
              inspect(undefined)
              display(true)
              perform(() => workspace.runPythonProject(snapshot))
            }}
          />
        </Suspense>
      )}
      {command && <CommandApproval action={command} run={run} close={cancelCommand} />}
      {tasks && (
        <Suspense fallback={null}>
          <TaskPicker
            state={state}
            workspace={workspace}
            previous={tasks.previous}
            open={open}
            run={run}
            close={() => chooseTask(undefined)}
          />
        </Suspense>
      )}
      {closing && (
        <Confirm
          title="放弃未保存的修改？"
          danger
          action="放弃修改"
          close={() => discard('')}
          confirm={() => closeFile(closing, true)}
        >
          {closing} 的当前修改与未保存草稿都将被丢弃。
        </Confirm>
      )}
      {loading && (
        <Confirm
          title="重新读取文件？"
          danger
          action="重新读取"
          close={() => reload('')}
          confirm={() => workspace.openFile(loading, 0, 1, true)}
        >
          项目里的最新内容将覆盖 {loading} 尚未保存的草稿。
        </Confirm>
      )}
    </div>
  )
}

export default function CodeDesk(props: CodeDeskProps) {
  const { workspace } = props
  const state = useSyncExternalStore(workspace.subscribe, workspace.getState)
  const perform: Perform = useCallback(
    (work) => {
      workspace.notice('')
      void Promise.resolve()
        .then(work)
        .catch((reason) => workspace.notice(reason))
    },
    [workspace],
  )
  return (
    <div data-code-desk="" className="lyc-root" inert={state.opening} aria-busy={state.opening}>
      {state.error && (
        <div role="alert" className="lyc-warning">
          <span>{state.error}</span>
          <IconButton icon={X} label="关闭提示" size={15} onClick={() => workspace.notice('')} />
        </div>
      )}
      {state.project ? (
        <ProjectView key={state.project.lease} {...props} state={state} perform={perform} />
      ) : (
        <CodeHome workspace={workspace} state={state} perform={perform} />
      )}
    </div>
  )
}
