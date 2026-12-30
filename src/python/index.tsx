import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  Download,
  FileCode2,
  FlaskConical,
  FolderOpen,
  HelpCircle,
  Play,
  Save,
  Sparkles,
  Square,
  TerminalSquare,
  X,
} from 'lucide-react'
import { Confirm, IconButton, Spinner } from '../ui/primitives'
import type { PythonStudioProps, RunInput } from './contracts'
import {
  ScriptLibrary,
  blank,
  example,
  inputFor,
  projectAccept,
  type Project,
  type SaveState,
} from './projects'
import { accept, combine, errorText, exampleData, filesFrom, readTables, type Dataset } from './data'
import { demoScript, script as recipeSource, type Recipe } from './recipes'
import { runPython } from './runner'
import { CodePanel, type CodeActions } from './CodePanel'
import { Output, type Running } from './Output'
import { Sidebar } from './Sidebar'
import type { Launch } from './research/Builder'
import { AnalysisDialog } from './AnalysisDialog'
import { reportFor } from './research/analysis'
import { ReportDialog } from './research/ReportDialog'
import './research/research.css'
import {
  AskDialog,
  ExportDialog,
  HelpDialog,
  Parameters,
  PreviewDialog,
  RecipeDialog,
  Scripts,
} from './Dialogs'
import './python.css'

export type { PythonStudioProps, PythonRequest, PythonFile } from './contracts'
type Tab = 'data' | 'code' | 'result'
type Dialog =
  | 'scripts'
  | 'preview'
  | 'remove'
  | 'recipe'
  | 'settings'
  | 'ask'
  | 'help'
  | 'export'
  | 'analysis'
  | 'survey'
  | 'report'
type WorkProps = Pick<PythonStudioProps, 'ask' | 'saveFile' | 'openTable' | 'openReport'> & {
  createAnalysis: Launch
  requested?: Project
  consumed: () => void
  library: ScriptLibrary
  project: Project
  status: SaveState
  busy: boolean
}
const panels = [
  ['data', '数据', Database],
  ['code', '代码', Code2],
  ['result', '结果', TerminalSquare],
] as const
const saved = { new: '未保存', saved: '已存本机', dirty: '有修改', saving: '保存中…', error: '未能保存' }
type Closing = CustomEvent<{ waitUntil: (work: Promise<unknown>) => void }>

function Workbench({
  library,
  project,
  status,
  busy,
  openTable,
  saveFile,
  ask,
  openReport,
  createAnalysis,
  requested,
  consumed,
}: WorkProps) {
  const [tab, panel] = useState<Tab>('code')
  const [dialog, show] = useState<Dialog>()
  const [selected, choose] = useState<Dataset>()
  const [kind, recipe] = useState<Recipe>('summary')
  const [state, display] = useState<Running>()
  const [reading, loading] = useState(false)
  const chosen = project.tables.find((row) => row.name === project.primary) ?? project.tables[0]
  const script = useRef<HTMLInputElement>(null)
  const table = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const code = useRef<CodeActions>(null)
  const operation = useRef<AbortController | null>(null)
  const last = useRef<Project | undefined>(undefined)
  const importing = useRef<Promise<void> | undefined>(undefined)
  const running = state?.status === 'working'
  const stale = last.current !== project
  const close = () => show(undefined)
  const shared = { library, project, close }
  const exports = { saveFile, openTable, warn: library.warn }
  const save = () => void library.save().catch(library.warn)
  const view = (data: Dataset) => {
    choose(data)
    show('preview')
  }
  const launch: Launch = (next, run) => {
    close()
    createAnalysis(next, run)
  }
  const choosePrimary = (name: string) => library.patch({ primary: name })
  const openRecipe = (target: Recipe) => {
    recipe(target)
    show('recipe')
  }
  const remove = (table: Dataset) => {
    const tables = project.tables.filter((row) => row !== table)
    library.patch({ tables, primary: table.name === project.primary ? tables[0]?.name : project.primary })
  }
  const disabled = busy || reading
  async function ingest(picked: File[], script: boolean) {
    if (!picked.length || disabled) return
    loading(true)
    try {
      const files = await filesFrom(picked)
      if (library.get().project?.id !== project.id) return
      if (script) await library.start({ id: crypto.randomUUID(), files })
      else {
        const incoming = await readTables(files)
        if (library.get().project?.id !== project.id) return
        const isFirstTable = status === 'new' && !project.code && !project.tables.length
        const isObservationExample =
          project.code === demoScript &&
          project.tables.length === 1 &&
          project.tables[0].name === '示例 · 观测记录.csv' &&
          project.tables[0].csv === exampleData().csv
        if (library.get().project === project && (isFirstTable || isObservationExample)) {
          const fresh = blank(incoming[0].name.slice(0, -4), recipeSource('summary', '', '', ''), incoming)
          await library.create(fresh)
          return
        }
        const tables = combine(project.tables, incoming)
        const primary = tables[project.tables.length]?.name
        library.patch({ tables, primary, standardOnly: false })
        await library.save()
        if (primary) view(tables[project.tables.length])
      }
    } catch (error) {
      library.warn(error)
    } finally {
      loading(false)
    }
  }
  function load(field: HTMLInputElement, isScript: boolean) {
    const files = Array.from(field.files ?? [])
    field.value = ''
    importing.current = ingest(files, isScript)
  }
  function jump(line: number) {
    panel('code')
    requestAnimationFrame(() => code.current?.jump(line))
  }
  async function run(selection?: { text: string; fromLine: number }) {
    if (disabled || operation.current || dialog) return
    let input: RunInput
    try {
      input = inputFor(project, selection)
    } catch (error) {
      library.warn(error)
      return
    }
    const active = new AbortController()
    operation.current = active
    library.warn(undefined)
    last.current = project
    const next: Running = {
      status: 'working',
      stage: '准备本机环境',
      out: '',
      err: '',
      selected: !!selection,
    }
    display({ ...next })
    panel('result')
    try {
      next.result = await runPython(
        input,
        active.signal,
        (progress) => {
          if (progress.stage) next.stage = progress.stage
          if (progress.stdout) next.out += progress.stdout
          if (progress.stderr) next.err += progress.stderr
          display({ ...next })
        },
        project.timeout,
      )
      next.status = next.result.error ? 'failed' : 'complete'
      if (!selection) {
        const report = reportFor(input, next.result)
        if (report) next.research = { report, project, input, at: Date.now() }
      }
    } catch (error) {
      next.status = active.signal.aborted ? 'cancelled' : 'failed'
      next.err += (active.signal.aborted ? '已停止执行。' : errorText(error)) + '\n'
    } finally {
      if (operation.current === active) {
        operation.current = null
        display({ ...next })
      }
    }
  }
  useEffect(() => {
    // Only a click on the analysis dialog's explicit Run button creates this in-memory ticket.
    // Imported projects and reopened scripts never get one, even if they share a title.
    if (!requested || requested !== project || disabled) return
    let live = true
    queueMicrotask(() => {
      if (!live) return
      consumed()
      void run()
    })
    return () => {
      live = false
    }
  }, [requested, project, disabled])
  useEffect(() => {
    const close = (event: Event) => {
      const job = importing.current
      if (job) (event as Closing).detail.waitUntil(job.then(() => library.flush()))
    }
    window.addEventListener('lingyuan:flush', close)
    return () => {
      operation.current?.abort()
      operation.current = null
      window.removeEventListener('lingyuan:flush', close)
    }
  }, [library])
  useEffect(() => {
    const back = (event: Event) => {
      if (
        dialog ||
        event.defaultPrevented ||
        tab === 'code' ||
        !root.current?.getClientRects().length ||
        root.current.clientWidth > 810
      )
        return
      event.preventDefault()
      event.stopImmediatePropagation()
      panel('code')
    }
    window.addEventListener('lingyuan:back', back, true)
    return () => window.removeEventListener('lingyuan:back', back, true)
  }, [tab, dialog])
  return (
    <div className="lyp-workbench" data-tab={tab} ref={root}>
      <input
        type="file"
        hidden
        ref={script}
        accept={projectAccept}
        data-python-import="script"
        onChange={(e) => load(e.currentTarget, true)}
      />
      <input
        type="file"
        hidden
        multiple
        ref={table}
        accept={accept}
        data-python-import="data"
        onChange={(e) => load(e.currentTarget, false)}
      />
      <header className="lyp-head">
        <button
          className="lyp-projects"
          title="本机脚本与项目"
          aria-label="本机脚本与项目"
          onClick={() => show('scripts')}
        >
          <FolderOpen size={17} />
          <span>脚本</span>
          <ChevronDown size={13} />
        </button>
        <input
          type="text"
          className="lyp-title"
          aria-label="脚本名称"
          value={project.title}
          maxLength={80}
          onChange={(event) => library.patch({ title: event.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(event) => {
            const title = event.currentTarget.value.trim() || '未命名脚本'
            if (title !== project.title) library.patch({ title })
          }}
        />
        <small>{saved[status]}</small>
        <div className="lyp-commands">
          <IconButton
            icon={HelpCircle}
            label="使用帮助"
            onClick={() => show('help')}
            extra="lyp-hide-phone"
          />
          <IconButton
            icon={Save}
            label="保存到本机"
            onClick={save}
            disabled={disabled || status === 'saving'}
          />
          <IconButton icon={Download} label="导出脚本" onClick={() => show('export')} disabled={disabled} />
          <button
            className="btn sm lyp-analysis-launch"
            onClick={() => show('analysis')}
            disabled={disabled || running}
            data-open-research=""
            title="科研分析"
            aria-label="科研分析"
          >
            <FlaskConical size={16} />
            <span>科研分析</span>
          </button>
          <i />
          <button
            className="btn sm lyp-ask"
            aria-label="让灵元写 Python"
            title="让灵元写 Python"
            onClick={() => show('ask')}
          >
            <Sparkles size={15} />
            <span>灵元编程</span>
          </button>
          <button
            className={'btn sm ' + (running ? 'lyp-stop' : 'primary')}
            data-python-run=""
            onClick={() => {
              if (running) operation.current?.abort()
              else void run()
            }}
            disabled={!running && (disabled || !project.code.trim())}
          >
            {running ? (
              <>
                <Square size={13} fill="currentColor" />
                停止
              </>
            ) : (
              <>
                <Play size={14} fill="currentColor" />
                运行
              </>
            )}
          </button>
        </div>
      </header>
      <div className="lyp-layout">
        <Sidebar
          tables={project.tables}
          selected={chosen?.name}
          disabled={disabled}
          choose={choosePrimary}
          view={view}
          remove={(data) => {
            choose(data)
            show('remove')
          }}
          guide={() => show('help')}
          attach={() => table.current?.click()}
          recipe={openRecipe}
          analyze={running ? undefined : () => show('analysis')}
          survey={running ? undefined : () => show('survey')}
          newScript={() => void library.create(blank())}
          library={() => show('scripts')}
        />
        <CodePanel
          name={project.title}
          ref={code}
          code={project.code}
          patch={(code) => library.patch({ code })}
          run={run}
          save={save}
          settings={() => show('settings')}
          error={stale ? undefined : state?.result?.error?.line}
          importScript={status === 'new' && !disabled ? () => script.current?.click() : undefined}
          importTable={() => table.current?.click()}
        />
        <Output
          {...exports}
          state={state}
          stale={stale}
          active={chosen}
          preview={() => chosen && view(chosen)}
          help={() => show('help')}
          jump={jump}
          report={() => show('report')}
        />
      </div>
      <footer className="lyp-foot">
        <FileCode2 size={13} />
        <strong>Python 3.14.2</strong>
        {project.standardOnly && !project.tables.length ? (
          <span>轻量运行</span>
        ) : (
          <>
            <span>NumPy 2.4.6</span>
            <span>pandas 3.0.2</span>
          </>
        )}
        <button onClick={() => show('help')}>
          <i />
          本机隔离运行
          <ChevronRight size={12} />
        </button>
      </footer>
      <nav className="lyp-bottom">
        {panels.map(([value, label, Icon]) => (
          <button key={value} aria-pressed={tab === value} onClick={() => panel(value)}>
            {value === 'result' && running ? <Spinner /> : <Icon size={18} />}
            {label}
          </button>
        ))}
      </nav>
      {dialog === 'scripts' && <Scripts {...shared} choose={() => script.current?.click()} />}
      {(dialog === 'analysis' || dialog === 'survey') && (
        <AnalysisDialog mode={dialog} project={project} close={close} start={launch} />
      )}
      {dialog === 'report' && state?.research && state.result && (
        <ReportDialog
          snapshot={state.research}
          result={state.result}
          stale={stale}
          close={close}
          openReport={openReport}
          saveFile={saveFile}
        />
      )}
      {dialog === 'preview' && selected && <PreviewDialog {...exports} data={selected} close={close} />}
      {dialog === 'settings' && <Parameters {...shared} />}
      {dialog === 'export' && <ExportDialog project={project} close={close} saveFile={saveFile} />}
      {dialog === 'recipe' && chosen && <RecipeDialog {...shared} data={chosen} kind={kind} />}
      {dialog === 'ask' && <AskDialog project={project} data={chosen} close={close} ask={ask} />}
      {dialog === 'help' && (
        <HelpDialog
          close={close}
          practice={
            disabled || running
              ? undefined
              : () => {
                  close()
                  void library.create(example())
                }
          }
        />
      )}
      {dialog === 'remove' && selected && (
        <Confirm title="移除数据表" danger action="移除" close={close} confirm={() => remove(selected)}>
          只移除当前脚本里的《{selected.name}》副本。脚本中引用该表的代码需要同步调整。
        </Confirm>
      )}
      {reading && (
        <div className="lyp-loading">
          <Spinner />
          正在读取文件…
        </div>
      )}
    </div>
  )
}

function Studio({ scope, request, onConsumed, ...props }: PythonStudioProps) {
  const [library] = useState(() => new ScriptLibrary(scope))
  const [requested, order] = useState<Project>()
  const createAnalysis: Launch = (next, run) => {
    void library.create(next).then(() => {
      if (run && library.get().project === next && library.get().status === 'saved') order(next)
    })
  }
  const state = useSyncExternalStore(library.subscribe, library.get)
  useEffect(() => {
    if (!request && library.get().project) return
    let mounted = true
    void library.start(request).then(() => {
      if (mounted && request) onConsumed?.()
    })
    return () => {
      mounted = false
    }
  }, [library, request?.id])
  useEffect(() => {
    const close = (event: Event) => {
      ;(event as Closing).detail.waitUntil(library.flush())
    }
    const hide = () => {
      if (document.hidden) void library.flush().catch(library.warn)
    }
    window.addEventListener('lingyuan:flush', close)
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      library.dispose()
      window.removeEventListener('lingyuan:flush', close)
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [library])
  return (
    <div className="lyp-root" data-python-studio="">
      {state.warning && (
        <div className="lyp-warning" role="alert">
          <span>{state.warning}</span>
          <IconButton icon={X} label="关闭提示" onClick={() => library.warn(undefined)} />
        </div>
      )}
      {state.project && (
        <Workbench
          key={state.project.id}
          {...props}
          project={state.project}
          status={state.status}
          library={library}
          busy={state.busy}
          createAnalysis={createAnalysis}
          requested={requested}
          consumed={() => order(undefined)}
        />
      )}
      {state.busy && (
        <div className="lyp-loading" role="status">
          <Spinner />
          正在读取本机脚本…
        </div>
      )}
    </div>
  )
}

export default function PythonStudio(props: PythonStudioProps) {
  return <Studio key={props.scope} {...props} />
}
