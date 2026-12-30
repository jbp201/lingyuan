import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Archive,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderOpen,
  GitFork,
  MessageSquare,
  Trophy,
  Ellipsis,
} from 'lucide-react'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import { openFolders } from '../folders/state'
import type { CodeState, CodeWorkspace } from './workspace'
import type { LocalCard } from './sandbox'
import { templates, type Template } from './templates'
import './repository/home.css'
const ManageLocal = lazy(() => import('./ManageLocal'))
const Clone = lazy(() => import('./repository/Clone'))

interface HomeProps {
  state: CodeState
  workspace: CodeWorkspace
  perform: (task: () => Promise<unknown>) => void
}

function Example({ id }: { id: Template['id'] }) {
  if (id === 'focus')
    return (
      <div className="lyc-sample lyc-clock" aria-hidden>
        <div>
          <span>25:00</span>
        </div>
        <i />
        <i />
      </div>
    )
  if (id === 'report')
    return (
      <div className="lyc-sample lyc-chart" aria-hidden>
        {[14.2, 13.9, 15, 14.3, 14.4, 14.1, 14.5].map((value) => (
          <i key={value} style={{ height: (value - 13.5) * 50 + '%' }} />
        ))}
      </div>
    )
  if (id === 'symbols')
    return (
      <div className="lyc-sample lyc-score" aria-hidden>
        <div>
          <Trophy size={27} strokeWidth={1.65} />
          <span>+7</span>
        </div>
      </div>
    )
  return (
    <div className="lyc-sample lyc-blank" aria-hidden>
      <FilePlus2 size={35} strokeWidth={1.4} />
    </div>
  )
}

function CreateProject({
  template,
  close,
  workspace,
}: {
  template: Template
  close: () => void
  workspace: CodeWorkspace
}) {
  const [name, setName] = useState(template.name)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  async function create() {
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      await workspace.fromFiles(name, template.files, template.main)
      close()
    } catch (error) {
      setIssue(error instanceof Error ? error.message : '无法创建项目。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      small
      title="新建沙盒项目"
      hint="项目保存在当前设备，可随时导出源码 ZIP。"
      close={close}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            form="lyc-create-project"
            type="submit"
            disabled={!name.trim() || busy}
          >
            创建并打开
          </button>
        </>
      }
    >
      <form
        id="lyc-create-project"
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <label className="field">
          <span>项目名称</span>
          <input
            autoFocus
            value={name}
            maxLength={100}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <p className="lyc-description">{Object.keys(template.files).join(' · ')}</p>
        {issue && (
          <p className="lyc-error" role="alert">
            {issue}
          </p>
        )}
      </form>
    </Modal>
  )
}

export function CodeHome({ workspace, state, perform }: HomeProps) {
  const zip = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Template>()
  const [cloning, clone] = useState(false)
  const [expanded, expand] = useState(false)
  const busy = state.opening || state.writing
  const [removing, remove] = useState<LocalCard>()
  const [settings, manage] = useState<LocalCard>()
  useEffect(() => {
    void workspace.refreshRecent().catch((error) => workspace.notice(error))
  }, [workspace])
  return (
    <div className="lyc-home">
      <div className="lyc-home-body">
        <div className="lyc-intro">
          <div>
            <h1>代码工作台</h1>
            <p>
              {workspace.desktop
                ? '打开本机文件夹，或在独立沙盒中新建项目。'
                : '在本机沙盒编辑、预览和运行代码。'}
            </p>
          </div>
          <div className="lyc-actions lyc-home-actions">
            <input
              ref={zip}
              type="file"
              accept=".zip,application/zip"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file)
                  perform(async () => {
                    const count = await workspace.importZip(file)
                    if (count) workspace.notice(`已跳过 ${count} 个二进制、私密或不支持的文件。`)
                  })
              }}
            />
            {workspace.desktop && (
              <button
                type="button"
                className="lyc-button lyc-primary"
                disabled={busy}
                onClick={() => perform(() => workspace.choose())}
              >
                <FolderOpen />
                打开文件夹
              </button>
            )}
            <button
              type="button"
              data-code-template="blank"
              className={'lyc-button' + (workspace.desktop ? '' : ' lyc-primary')}
              disabled={busy}
              onClick={() => setPending(templates.find((t) => t.id === 'blank'))}
            >
              <FilePlus2 />
              新建空白项目
            </button>
            <button
              type="button"
              className="lyc-button"
              disabled={busy}
              onClick={() => zip.current?.click()}
            >
              <Archive />
              导入 ZIP
            </button>
            {workspace.desktop && (
              <button type="button" className="lyc-button" disabled={busy} onClick={() => clone(true)}>
                <GitFork />
                克隆仓库
              </button>
            )}
          </div>
        </div>
        {state.recentIssue && (
          <div className="lyc-warning" role="alert">
            <span>{state.recentIssue}</span>
            <button className="text-btn" onClick={() => perform(() => workspace.refreshRecent())}>
              刷新
            </button>
          </div>
        )}
        {workspace.desktop && state.desktopFolders.length > 0 && (
          <section className="lyc-folder-recents">
            <div className="lyc-folder-heading">
              <h2>
                最近的文件夹 <span>{state.desktopFolders.length}</span>
              </h2>
              <button type="button" className="text-btn" onClick={() => openFolders({ intent: 'browse' })}>
                全部文件夹与对话
              </button>
            </div>
            {state.desktopFolders.slice(0, 5).map((item) => (
              <div key={item.id} className="lyc-local">
                <button
                  type="button"
                  disabled={state.opening}
                  title={item.location}
                  aria-label={'打开文件夹 ' + item.name}
                  onClick={() => perform(() => workspace.reopenFolder(item.id))}
                >
                  <FolderOpen size={18} />
                  <b>{item.name}</b>
                  <small>{item.location}</small>
                  <time>{new Date(item.updated).toLocaleDateString()}</time>
                </button>
                <IconButton
                  icon={MessageSquare}
                  label={'查看 ' + item.name + ' 的对话'}
                  disabled={state.opening}
                  onClick={() => openFolders({ intent: 'browse', folderId: item.id })}
                />
              </div>
            ))}
          </section>
        )}
        <section>
          <h2>
            本机沙盒 <span>{state.recent.length}</span>
          </h2>
          {state.recent.length ? (
            state.recent.map((card) => (
              <div key={card.id} className="lyc-local">
                <button
                  type="button"
                  aria-label={'打开项目 ' + card.name}
                  disabled={busy}
                  onClick={() => perform(() => workspace.openLocal(card.id))}
                >
                  <Folder size={19} />
                  <b>{card.name}</b>
                  <small>{card.count} 个文件</small>
                  <time>{new Date(card.updated).toLocaleDateString()}</time>
                  <ChevronRight size={15} />
                </button>
                <IconButton
                  icon={MessageSquare}
                  label={'查看 ' + card.name + ' 的对话'}
                  onClick={() => openFolders({ intent: 'browse', folderId: card.id })}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="项目选项"
                  aria-description={card.name}
                  title="重命名、复制、导出或删除"
                  aria-haspopup="dialog"
                  disabled={busy}
                  onClick={() => manage(card)}
                >
                  <Ellipsis size={17} />
                </button>
              </div>
            ))
          ) : (
            <div className="lyc-empty-local">
              <Folder size={18} />
              <span>
                新建和导入的项目保存在本机沙盒，可导出 ZIP。支持 UTF-8 源码，最多 600 个文件、16 MiB。
              </span>
            </div>
          )}
        </section>
        <details className="lyc-home-templates" onToggle={(event) => expand(event.currentTarget.open)}>
          <summary>
            <ChevronRight size={16} />
            模板<small>{templates.length - 1}</small>
          </summary>
          {expanded && (
            <div className="lyc-samples">
              {templates
                .filter((t) => t.id !== 'blank')
                .map((template) => (
                  <button
                    type="button"
                    key={template.id}
                    data-code-template={template.id}
                    className="lyc-template"
                    onClick={() => setPending(template)}
                  >
                    <Example id={template.id} />
                    <span className="lyc-template-title">
                      {template.name}
                      <ArrowUpRight size={15} />
                    </span>
                    <small>{template.description}</small>
                  </button>
                ))}
            </div>
          )}
        </details>
      </div>
      {cloning && (
        <Suspense fallback={null}>
          <Clone workspace={workspace} close={() => clone(false)} />
        </Suspense>
      )}
      {pending && (
        <CreateProject workspace={workspace} template={pending} close={() => setPending(undefined)} />
      )}
      {settings && (
        <Suspense fallback={null}>
          <ManageLocal
            card={settings}
            workspace={workspace}
            close={() => manage(undefined)}
            remove={() => {
              manage(undefined)
              remove(settings)
            }}
          />
        </Suspense>
      )}
      {removing && (
        <Confirm
          title="删除沙盒项目"
          danger
          action="删除项目"
          confirm={() => workspace.removeLocal(removing.id)}
          close={() => remove(undefined)}
        >
          删除「{removing.name}」及本机的草稿和撤销记录？此操作无法撤销。
        </Confirm>
      )}
    </div>
  )
}
