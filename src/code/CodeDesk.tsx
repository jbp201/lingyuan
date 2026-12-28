import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { EditorState } from '@codemirror/state'
import {
  ArrowLeft,
  Braces,
  CheckCheck,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  History,
  LoaderCircle,
  PanelLeft,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  SquareTerminal,
  X,
} from 'lucide-react'
import { Confirm, IconButton } from '../ui/primitives'
import type { CodeWorkspace, CodeState, LocalCommand } from './workspace'
import { dirty } from './workspace'
import { CodeHome } from './CodeHome'
import { FileMark, FileRail, type Section } from './FileRail'
import { NewFile, ReviewChanges, type Review } from './Review'
import { pagePreview, ProjectPreview, type Preview } from './ProjectPreview'
import { CommandApproval, RunOutput, type SyntaxResult } from './RunOutput'
import { languageName, syntaxIssues } from './syntax'
import './code.css'

const Editor = lazy(() => import('./Editor').then((module) => ({ default: module.Editor })))

export interface CodeDeskProps {
  workspace: CodeWorkspace
  ask?: (prompt: string) => void
  openTask?: (runId: string) => void
}
type Perform = (work: () => unknown | Promise<unknown>) => void
type PanelProps = CodeDeskProps & { state: CodeState; perform: Perform }

function ProjectView({ workspace, state, ask, openTask, perform }: PanelProps) {
  const project = state.project!
  const [rail, toggle] = useState(true)
  const [mobile, drawer] = useState(false)
  const [section, switchTo] = useState<Section>('files')
  const [preview, showPage] = useState<Preview>()
  const [terminal, display] = useState(false)
  const [analysis, inspect] = useState<SyntaxResult>()
  const [review, examine] = useState<Review>()
  const [creating, create] = useState(false)
  const [closing, discard] = useState('')
  const [loading, reload] = useState('')
  const [command, approve] = useState<LocalCommand>()
  const cache = useRef(new Map<string, EditorState>())
  const main = useRef<HTMLDivElement>(null)
  const active = workspace.active
  const html =
    active && /\.html?$/i.test(active.path)
      ? active.path
      : state.files.find((file) => /(^|\/)index\.html?$/i.test(file.path))?.path
  const js = active && /\.[mc]?js$/i.test(active.path)
  const busy = state.writing || state.running
  const dirtyCount = state.tabs.filter(dirty).length
  const lastRun = state.runs[0]?.id

  useEffect(() => {
    if (lastRun) {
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
      if (mobile) drawer(false)
      else if (preview) showPage(undefined)
      else if (terminal) display(false)
      else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => window.removeEventListener('lingyuan:back', back, true)
  }, [mobile, preview, terminal, creating, review, closing, command, loading])

  const narrow = () => (main.current?.clientWidth ?? window.innerWidth) < 760
  function side(next: Section) {
    switchTo(next)
    toggle(true)
    if (narrow()) drawer(true)
  }
  function open(path: string, line?: number, column?: number) {
    drawer(false)
    if ((main.current?.clientWidth ?? 0) < 900) showPage(undefined)
    perform(() => workspace.openFile(path, line, column))
  }
  function closeFile(path: string, force = false) {
    if (workspace.closeFile(path, force)) cache.current.delete(path)
    else discard(path)
  }
  function previewFile(path: string) {
    perform(async () => {
      const page = await pagePreview(workspace, path)
      showPage(page)
      if (narrow()) drawer(false)
    })
  }
  function send() {
    if (!active || !ask) return
    const selected = workspace.selection.trim()
    const source = selected || active.text
    if (source.length > 24_000) {
      workspace.notice('文件较长，请先选中需要讨论的代码。')
      return
    }
    const block = '~'.repeat(
      Math.max(3, ...Array.from(source.matchAll(/~+/g), (match) => match[0].length + 1)),
    )
    ask(
      [
        '请查看项目「' + project.name + '」中的 ' + active.path + (selected ? ' 选区' : '') + '。',
        block + languageName(active.path),
        source,
        block,
      ].join('\n'),
    )
  }
  function check() {
    if (!active) return
    perform(async () => {
      const issues = await syntaxIssues(active)
      if (workspace.active === active) {
        inspect({ path: active.path, issues })
        display(true)
      }
    })
  }
  function run(action: LocalCommand) {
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
      data-preview={!!preview}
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
          onClick={() => (narrow() ? drawer(!mobile) : toggle(!rail))}
        />
        <strong title={project.location || project.name}>{project.name}</strong>
        <div className="lyc-actions">
          <IconButton icon={FilePlus2} label="新建文件" onClick={() => create(true)} disabled={busy} />
          <button
            className="lyc-button"
            aria-label="保存当前文件"
            title="保存当前文件"
            disabled={!active || !dirty(active) || busy}
            onClick={() => perform(() => workspace.save())}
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
              perform(async () => examine({ plan: await workspace.prepareOpen(true), editor: true }))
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
              onClick={() => perform(() => workspace.exportZip())}
              disabled={busy}
            />
          )}
          {ask && (
            <button
              className="lyc-button lyc-primary"
              onClick={send}
              disabled={!active}
              title={workspace.selection ? '发送选区给灵元' : '发送当前文件给灵元'}
            >
              <Sparkles />
              {workspace.selection ? '发送选区' : '问灵元'}
            </button>
          )}
        </div>
      </header>
      <div className="lyc-body">
        {mobile && <button className="lyc-scrim" aria-label="收起项目文件" onClick={() => drawer(false)} />}
        {(rail || mobile) && (
          <FileRail
            workspace={workspace}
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
            review={examine}
            openTask={openTask}
            open={open}
          />
        )}
        <div className="lyc-work">
          <div className="lyc-panels">
            <section className="lyc-edit">
              <div className="lyc-tabs" role="tablist" aria-label="打开的文件">
                {state.tabs.map((tab) => (
                  <div key={tab.path} className="lyc-tab" data-active={state.active === tab.path}>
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
              {active ? (
                <Suspense
                  fallback={
                    <div className="lyc-rest">
                      <LoaderCircle className="spin" />
                      正在加载编辑器…
                    </div>
                  }
                >
                  <Editor workspace={workspace} tab={active} target={state.target} cache={cache.current} />
                </Suspense>
              ) : (
                <div className="lyc-rest">
                  <FolderOpen size={30} />
                  <b>打开文件开始编辑</b>
                  <div className="lyc-actions">
                    <button className="lyc-button" onClick={() => side('files')}>
                      浏览文件
                    </button>
                    <button className="lyc-button lyc-primary" onClick={() => create(true)}>
                      新建文件
                    </button>
                  </div>
                </div>
              )}
            </section>
            {preview && (
              <ProjectPreview
                preview={preview}
                reload={() => previewFile(preview.path)}
                close={() => showPage(undefined)}
              />
            )}
          </div>
          {terminal && (
            <RunOutput
              key={lastRun}
              state={state}
              workspace={workspace}
              analysis={analysis}
              close={() => display(false)}
              openTask={openTask}
              approve={approve}
              locate={open}
            />
          )}
          <div className="lyc-foot">
            <button
              className="lyc-button"
              onClick={() => {
                if (analysis) {
                  inspect(undefined)
                  display(true)
                } else display(!terminal)
              }}
              aria-pressed={terminal && !analysis}
            >
              <SquareTerminal />
              输出{state.running && <i className="lyc-dot" />}
            </button>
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
              <button className="lyc-button" onClick={check} disabled={busy}>
                <Braces />
                检查
              </button>
            )}
            {html && (
              <button
                className="lyc-button"
                onClick={() => (preview ? showPage(undefined) : previewFile(html))}
                aria-pressed={!!preview}
              >
                <Eye />
                {preview ? '编辑' : '预览'}
              </button>
            )}
            {active && js && (
              <button
                className="lyc-button lyc-primary"
                onClick={() => run(workspace.prepareScript(active))}
                disabled={busy}
              >
                <Play />
                运行 JS
              </button>
            )}
          </div>
        </div>
      </div>
      {review && <ReviewChanges review={review} workspace={workspace} dismiss={() => examine(undefined)} />}
      {creating && (
        <NewFile
          workspace={workspace}
          close={() => {
            create(false)
            if (narrow()) showPage(undefined)
          }}
        />
      )}
      {command && <CommandApproval action={command} run={() => run(command)} close={cancelCommand} />}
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
  const perform: Perform = (work) => {
    workspace.notice('')
    void Promise.resolve()
      .then(work)
      .catch((reason) => workspace.notice(reason))
  }
  return (
    <div data-code-desk="" className="lyc-root">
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
