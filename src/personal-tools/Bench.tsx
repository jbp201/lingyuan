import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  CodeXml,
  Maximize2,
  Minimize2,
  Edit3,
  Ellipsis,
  History,
  Play,
  Plus,
  Star,
  Timer,
  Trash2,
  UsersRound,
  Upload,
} from 'lucide-react'
import { id, newChat, openThread, replaceThread, show, safeError, scope, toast } from '../core/app'
import { platform } from '../platform'
import { checkedFiles, type FileSet, type Source } from '../delivery/files'
import { bundle } from '../delivery/FileSetCard'
import { IsolatedPage } from '../delivery/OutputPreview'
import { Confirm, Field, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { formatBytes } from '../shared/lan'
import { changeLibrary, loadVersion, liveVersion, webFiles, type SavedTool, type Version } from './storage'
import Install from './Install'
import { examples } from './examples'
import './store.css'

export type Shelf = { rows: SavedTool[]; owner: string; loading: boolean; error?: string }
type View = {
  id: string
  mode: 'play' | 'source' | 'versions'
  number?: number
  scale?: number
  expanded?: boolean
}
type FileView = { files: Source[]; version: string }
type Action = Parameters<typeof changeLibrary>[1]
const showDate = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

function SourcePanel({ files, entry }: { files: Source[]; entry: string }) {
  const [path, choose] = useState(entry)
  const source = files.find((f) => f.path === path) ?? files[0]
  return (
    <div className="ly-pocket-source">
      <div className="ly-pocket-line">
        <select value={source.path} aria-label="查看源文件" onChange={(e) => choose(e.target.value)}>
          {files.map((f) => (
            <option key={f.path}>{f.path}</option>
          ))}
        </select>
        <span>{source.text.length.toLocaleString()} 字符</span>
      </div>
      <pre tabIndex={0}>{source.text}</pre>
    </div>
  )
}

function VersionEntry({
  item,
  current,
  busy,
  see,
  use,
  remove,
}: {
  item: Version
  current: boolean
  busy: boolean
  see: () => void
  use: () => void
  remove: () => void
}) {
  return (
    <article className="ly-pocket-history">
      <div className="ly-pocket-version">
        <b>版本 {item.number}</b>
        {current && (
          <span>
            <Check size={14} /> 使用中
          </span>
        )}
      </div>
      <small>
        {showDate(item.at)}　{item.paths.length} 个文件 · {formatBytes(item.bytes)}
      </small>
      <p>{item.paths.join('　')}</p>
      <div className="ly-pocket-version-tools">
        <button className="text-btn" onClick={see} disabled={busy}>
          <CodeXml size={15} /> 查看文件
        </button>
        {!current && (
          <>
            <button className="text-btn" onClick={use} disabled={busy}>
              设为当前版本
            </button>
            <IconButton
              label={'移除版本 ' + item.number}
              icon={Trash2}
              size={15}
              onClick={remove}
              disabled={busy}
            />
          </>
        )}
      </div>
    </article>
  )
}

export default function Bench({
  shelf,
  initial,
  close,
}: {
  shelf: Shelf
  initial?: string
  close: () => void
}) {
  const { owner, rows, loading } = shelf
  const [view, set] = useState<View | undefined>(() =>
    initial ? { id: initial, mode: 'play' } : undefined,
  )
  const [install, add] = useState<FileSet>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [menu, manage] = useState<SavedTool>()
  const [title, rename] = useState('')
  const [handoff, confirmCopy] = useState<SavedTool>()
  const [discard, remove] =
    useState<Extract<Action, { action: 'star' | 'remove' } | { action: 'activate' | 'forget' }>>()
  const [data, load] = useState<FileView>()
  const input = useRef<HTMLInputElement>(null)
  const chosen = rows.find((t) => t.id === view?.id)
  const version =
    chosen && (view?.number ? chosen.versions.find((v) => v.number === view.number) : liveVersion(chosen))
  const files = version && data?.version === version.id ? data.files : undefined
  const source = files?.find((f) => f.path === version?.entry)
  const panel = !!view && !!chosen
  const history = view?.mode === 'versions'
  const pending = loading || !!(panel && version && !history && !files && !error)
  const active = isCurrent()
  function isCurrent() {
    return scope() === owner
  }
  const back = () => {
    if (busy) return
    if (view) {
      if (view.mode === 'source' && view.number) set({ id: view.id, mode: 'versions' })
      else set(undefined)
      fail('')
    } else close()
  }
  useEffect(() => {
    let live = true
    if (!version || history) {
      load(undefined)
      return
    }
    fail('')
    void loadVersion(owner, version)
      .then((files) => {
        if (live && isCurrent()) load({ files, version: version.id })
      })
      .catch((error) => {
        if (live && isCurrent()) fail(safeError(error))
      })
    return () => {
      live = false
    }
  }, [owner, version?.id, history])
  async function save(action: Action) {
    if (busy || !isCurrent()) return
    wait(true)
    fail('')
    try {
      const next = await changeLibrary(owner, action)
      if (!isCurrent()) return
      manage(undefined)
      remove(undefined)
      if (!next) {
        set(undefined)
        toast('已移除这份工具，原对话仍保留。')
      } else if (action.action === 'activate') toast('已切换到版本 ' + liveVersion(next).number)
      else if (action.action === 'rename') toast('已更改工具名称')
    } catch (e) {
      if (isCurrent()) {
        fail(safeError(e))
        manage(undefined)
        remove(undefined)
      }
    } finally {
      wait(false)
    }
  }
  async function openFile(file?: File) {
    if (!file || busy) return
    wait(true)
    fail('')
    try {
      let files: Source[]
      if (/\.zip$/iu.test(file.name)) {
        const { readZip } = await import('../code/archive')
        const pack = await readZip(file)
        if (pack.skipped)
          throw Error('压缩包里有无法导入的文件。请仅保留 HTML、样式、脚本和必要的文本资源。')
        files = checkedFiles(pack.files)
      } else {
        if (!/\.html?$/iu.test(file.name) || file.size > 500000)
          throw Error('请选择 500 KB 内的 HTML 或由文本文件组成的 ZIP。')
        files = checkedFiles([{ path: file.name, text: await file.text() }])
      }
      if (!webFiles(files).length) throw Error('请提供包含 HTML 页面的工具。')
      if (isCurrent()) add({ id: 'import', title: file.name, files })
    } catch (e) {
      if (isCurrent()) fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  async function startEdit(tool: SavedTool) {
    const version = liveVersion(tool)
    try {
      const inputs = await loadVersion(owner, version)
      if (!isCurrent()) return
      const thread = id(),
        now = Date.now()
      replaceThread({
        id: thread,
        title: '改进「' + tool.title + '」',
        created: now,
        updated: now,
        mode: 'execute',
        composerMode: 'auto',
        private: true,
        usePriorMaterials: false,
        entries: [
          {
            id: id(),
            at: now,
            role: 'assistant',
            state: 'done',
            model: '本机导入',
            text:
              '已复制「' +
              tool.title +
              '」的版本 ' +
              version.number +
              '。点「修订副本」核对需要交给模型的源码。工具箱里的原版保持不变。',
            outputs: [{ id: id(), title: tool.title, files: inputs }],
          },
        ],
      })
      close()
      openThread(thread)
      show({ draft: '请修改这个小工具，保留离线使用和手机布局。具体要求是', web: 'off', mode: 'auto' })
    } catch (e) {
      if (isCurrent()) {
        fail(safeError(e))
        confirmCopy(undefined)
      }
    }
  }
  async function download() {
    if (!chosen || !files || busy || !version) return
    wait(true)
    fail('')
    try {
      const out = await bundle({ id: version.id, title: chosen.title + '-v' + version.number, files })
      if (isCurrent()) await platform.saveFile(out.name, out.mime, out.bytes)
    } catch (err) {
      if (isCurrent() && (err as { code?: string }).code !== 'CANCELLED') fail(safeError(err))
    } finally {
      wait(false)
    }
  }
  if (!active) return null
  const titleText = panel ? chosen.title : '我的小工具'
  const issue = error || shelf.error || (!loading && view && !chosen ? '该工具已移除。' : '')
  return (
    <Modal
      wide={panel && !history}
      extra={
        'ly-pocket' +
        (panel && !history ? ' ly-pocket-view' : '') +
        (panel && view.mode === 'play'
          ? ' ly-pocket-live' + (view.expanded ? ' ly-tool-expanded' : '')
          : '')
      }
      title={titleText}
      headerControls={
        panel &&
        view.mode === 'play' &&
        files && (
          <div className="ly-tool-viewport">
            <select
              aria-label="小工具显示比例"
              title="小工具显示比例"
              value={view.scale ?? 100}
              onChange={(e) => set({ ...view, scale: Number(e.currentTarget.value) })}
            >
              {[60, 70, 80, 90, 100, 110, 125, 150].map((s) => (
                <option key={s} value={s}>
                  {s}%
                </option>
              ))}
            </select>
            <IconButton
              icon={view.expanded ? Minimize2 : Maximize2}
              label={view.expanded ? '退出展开' : '展开使用'}
              onClick={() => set({ ...view, expanded: !view.expanded })}
            />
          </div>
        )
      }
      close={back}
      hint={
        !panel
          ? '把对话里的网页留在工具箱，随时离线打开。'
          : history
            ? '安装新版本后，可在这里查看源码、切回旧版或删除。'
            : (version ? '版本 ' + version.number + ' · ' : '') +
              (view.mode === 'play' ? '本机运行 · 关页即清空，请勿填写密码' : '只读源码 · 不会运行。')
      }
      foot={
        !panel ? (
          <>
            <button className="btn" disabled={busy} onClick={() => input.current?.click()}>
              <Upload size={16} />
              导入文件
            </button>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => {
                close()
                newChat(
                  '帮我做一个离线小工具，交付完整的 index.html。样式和脚本内嵌，不需要登录、后端或外部资源，适配手机和电脑。工具的用途是：',
                  { mode: 'auto' },
                )
              }}
            >
              <Plus size={16} />
              让灵元制作
            </button>
          </>
        ) : (
          <>
            <button className="text-btn" onClick={back} disabled={busy}>
              <ArrowLeft size={16} />
              {view.mode === 'source' && view.number ? '版本记录' : '工具列表'}
            </button>
            {!history && files && (
              <button className="text-btn" onClick={() => void download()} disabled={busy}>
                <ArrowDownToLine size={16} />
                另存{files.length > 1 ? ' ZIP' : ' HTML'}
              </button>
            )}
            {view.mode === 'play' && files && (
              <button className="text-btn" onClick={() => set({ ...view, mode: 'source' })} disabled={busy}>
                <CodeXml size={16} />
                源码
              </button>
            )}
            {!history && chosen && (
              <button
                className="btn"
                onClick={() => set({ id: chosen.id, mode: 'versions' })}
                disabled={busy}
              >
                <History size={16} />
                版本
              </button>
            )}
            {view.mode === 'source' && files && (
              <button className="btn primary" onClick={() => set({ ...view, mode: 'play' })}>
                <Play size={16} />
                运行
              </button>
            )}
          </>
        )
      }
    >
      <input
        aria-label="导入网页小工具"
        type="file"
        hidden
        ref={input}
        accept=".html,.htm,.zip"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          void openFile(f)
        }}
      />
      {errorCaption(issue)}
      {pending && <Spinner />}
      {!view && !loading && (
        <>
          {rows.length > 0 && (
            <div className="ly-pocket-list">
              {rows.map((tool) => (
                <div key={tool.id} className="ly-pocket-row">
                  <button
                    className="ly-pocket-launch"
                    onClick={() => set({ id: tool.id, mode: 'play' })}
                    aria-label={'运行 ' + tool.title}
                  >
                    <span className="ly-pocket-symbol">
                      <Box size={20} />
                    </span>
                    <span>
                      <b>{tool.title}</b>
                      <small>
                        版本 {liveVersion(tool).number}　{showDate(tool.updated)}
                      </small>
                    </span>
                  </button>
                  <IconButton
                    icon={Star}
                    size={16}
                    label={(tool.starred ? '取消置顶 ' : '置顶 ') + tool.title}
                    active={tool.starred}
                    onClick={() => void save({ action: 'star', tool })}
                    disabled={busy}
                  />
                  <IconButton
                    icon={Ellipsis}
                    size={18}
                    label={'管理 ' + tool.title}
                    onClick={() => {
                      manage(tool)
                      rename(tool.title)
                    }}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="ly-pocket-intro">
            <b>{rows.length ? '也可以从示例开始' : '先试一份现成工具'}</b>
            <small>
              选择后可先核对文件，加入时不会运行。支持包含 HTML、CSS、JS 的离线小工具，最多 30
              个文本文件，总量不超过 500 KB。
            </small>
          </div>
          <div className="ly-pocket-samples">
            {examples.map((ex) => (
              <button key={ex.id} onClick={() => add(ex)}>
                {ex.id === 'split' ? <UsersRound size={20} /> : <Timer size={20} />}
                <span>
                  <b>{ex.title}</b>
                  <small>{ex.id === 'split' ? '算清每人金额和尾差' : '掌握节奏和超时'}</small>
                </span>
                <ArrowRight size={16} />
              </button>
            ))}
          </div>
          <p className="footnote">
            在聊天生成的网页旁点「加入工具箱」，也可导入本机 HTML 或
            ZIP。工具和版本只存在这台设备的当前资料空间。换机前请另存文件。
          </p>
        </>
      )}
      {panel &&
        history &&
        chosen.versions.map((v) => (
          <VersionEntry
            key={v.id}
            item={v}
            current={v.id === chosen.current}
            busy={busy}
            see={() => set({ id: chosen.id, number: v.number, mode: 'source' })}
            use={() => void save({ action: 'activate', tool: chosen, version: v.id })}
            remove={() => remove({ action: 'forget', tool: chosen, version: v.id })}
          />
        ))}
      {panel && files && source && view.mode === 'source' && (
        <SourcePanel files={files} entry={source.path} />
      )}
      {panel && files && source && view.mode === 'play' && (
        <section
          className="ly-pocket-run"
          style={{ '--tool-scale': (view.scale ?? 100) / 100 } as CSSProperties}
        >
          <IsolatedPage key={version!.id} file={source} all={files} />
        </section>
      )}
      {install && <Install set={install} close={() => add(undefined)} stored={() => fail('')} />}
      {menu && (
        <Modal
          small
          title="管理小工具"
          close={() => {
            if (!busy) manage(undefined)
          }}
          foot={
            <>
              <button
                className="text-btn ly-pocket-delete"
                disabled={busy}
                onClick={() => {
                  remove({ action: 'remove', tool: menu })
                  manage(undefined)
                }}
              >
                移除工具
              </button>
              <button
                className="btn primary"
                disabled={busy || !title.trim() || title === menu.title}
                onClick={() => void save({ action: 'rename', tool: menu, title })}
              >
                保存名称
              </button>
            </>
          }
        >
          <Field label="工具名称">
            <input value={title} maxLength={58} onChange={(e) => rename(e.target.value)} />
          </Field>
          <div className="ly-pocket-menu">
            <button
              className="text-btn"
              onClick={() => {
                set({ id: menu.id, mode: 'source' })
                manage(undefined)
              }}
            >
              <CodeXml size={16} />
              查看源码
            </button>
            <button
              className="text-btn"
              onClick={() => {
                set({ id: menu.id, mode: 'versions' })
                manage(undefined)
              }}
            >
              <History size={16} />
              版本记录
            </button>
            <button
              className="text-btn"
              onClick={() => {
                confirmCopy(menu)
                manage(undefined)
              }}
            >
              <Edit3 size={16} />
              新建修订对话
            </button>
          </div>
        </Modal>
      )}
      {handoff && (
        <Confirm
          title="新建修订对话？"
          action="创建本机副本"
          confirm={() => startEdit(handoff)}
          close={() => confirmCopy(undefined)}
        >
          把「{handoff.title}」当前版本的 {liveVersion(handoff).paths.length}{' '}
          个文件复制到仅本机对话。不会自动向模型发送。修改完成后，在新文件卡上点「加入工具箱」并选择更新原工具。
        </Confirm>
      )}
      {discard && (
        <Confirm
          title={discard.action === 'remove' ? '移除「' + discard.tool.title + '」？' : '移除这一版文件？'}
          danger
          action="确认移除"
          close={() => remove(undefined)}
          confirm={() => save(discard)}
        >
          {discard.action === 'remove'
            ? '这份工具的全部本机版本都会移除。对话中的原文件不受影响。'
            : '只移除选定的旧版本，当前使用的版本不变。移除后无法撤销。'}
        </Confirm>
      )}
    </Modal>
  )
}
