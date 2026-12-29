import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  Check,
  ChevronRight,
  CodeXml,
  FileArchive,
  FilePenLine,
  Folder,
  FolderOpen,
  Link2,
  Link2Off,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react'
import { safeError, scope, short, toast, useData, useUI, when } from '../core/app'
import { retainedCodeDrafts, type RetainedDraft } from '../core/project-chat'
import { useCode } from '../core/workspace'
import { isDesktop } from '../platform'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import {
  bindingProblem,
  createLocal,
  forgetDesktop,
  importArchive,
  openFolder,
  perform,
  pickDesktop,
  unbindFolder,
  visitThread,
} from './actions'
import {
  dismissFolders,
  refreshFolders,
  setDefaultFolder,
  useFolderLibrary,
  useLibrary,
  type FolderRequest,
  type FolderRow,
} from './state'

type Work = () => Promise<unknown> | void
const match = (name: string, query: string) => name.normalize('NFKC').toLowerCase().includes(query)
const source = (row: FolderRow) =>
  !row.available
    ? row.kind === 'desktop'
      ? '需重新授权'
      : '原项目未在本机'
    : row.kind === 'desktop'
      ? '本机文件夹'
      : '内置项目'

function Retained({ row, recover }: { row: FolderRow; recover: (key: string) => void }) {
  const [list, setList] = useState<RetainedDraft[]>([])
  const [issue, fail] = useState(false)
  useEffect(() => {
    let live = true
    void retainedCodeDrafts(row.id)
      .then((drafts) => {
        if (live) setList(drafts)
      })
      .catch(() => {
        if (live) fail(true)
      })
    return () => {
      live = false
    }
  }, [row.id])
  if (issue) return <p className="footnote">暂时无法读取此文件夹的编辑器草稿。</p>
  if (!list.length) return null
  return (
    <details className="lyf-retained">
      <summary>编辑器里保留的草稿 · {list.length}</summary>
      <p>解除或更换关联前的文字保留在原文件夹。选中后会在编辑器新对话中恢复，其他草稿仍保留。</p>
      {list.map(({ key, draft }) => (
        <button type="button" key={key} onClick={() => recover(key)} disabled={!row.available}>
          <FilePenLine size={15} />
          <span>{short(draft.text, 90)}</span>
          <ChevronRight size={15} />
        </button>
      ))}
    </details>
  )
}

export function FolderPicker({ request }: { request: FolderRequest }) {
  const { owner, original, intent } = request
  const projects = useData((s) => s.projects)
  const thread = useData((s) => s.threads.find((t) => t.id === request.threadId))
  const currentThread = useUI((s) => s.thread)
  const analysis = useUI((s) => s.attachments.some((file) => file.analysis))
  const [space, chooseSpace] = useState(request.projectId ?? '')
  const project = projects.find((p) => p.id === space)
  const defaults = useLibrary((s) => s.defaults)
  const pinned = defaults.find((p) => p.project === space)?.folder
  const { rows, active, ready, issue } = useFolderLibrary()
  const pending = useLibrary((s) => s.pending)
  const workspace = useCode((s) => s.workspace)
  const [chosen, select] = useState(request.folderId)
  const [showDetails, details] = useState(!!request.folderId)
  const [problem, fail] = useState('')
  const [query, search] = useState('')
  const [creating, create] = useState(false)
  const [title, setTitle] = useState('')
  const [archived, archive] = useState(false)
  const [limit, more] = useState(12)
  const [forgetting, forget] = useState<FolderRow>()
  const picker = useRef<HTMLInputElement>(null)
  const finder = useRef<HTMLInputElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  const running = useRef(false)
  const q = query.normalize('NFKC').trim().toLowerCase()
  const filtered = q
    ? rows.filter((v) => match(v.name, q) || v.threads.some((t) => match(t.title, q)))
    : rows
  const row = filtered.find((v) => v.id === (chosen || pinned?.id || active?.id)) ?? filtered[0]
  const viewed = row ? row.threads.filter((t) => !q || match(row.name, q) || match(t.title, q)) : []
  const live = viewed.filter((t) => !t.archived)
  const history = viewed.filter((t) => t.archived)
  const showArchive = history.length > 0 && (archived || !live.length)
  const list = showArchive ? history : live
  const inEditor = !!row && row.id === active?.id
  const isPinned = !!row && pinned?.id === row.id
  const same = !!row && original === row.id
  const canLink = intent === 'bind'
  const warning = canLink ? bindingProblem(request) : ''
  const clearing = canLink ? bindingProblem(request, true) : ''
  const target = thread?.title || '当前草稿'
  const newOptions = { ...request, projectId: space || undefined }
  const focusList = () => {
    details(false)
    requestAnimationFrame(() => finder.current?.focus({ preventScroll: true }))
  }
  const choose = (id: string) => {
    select(id)
    fail('')
    archive(false)
    more(12)
    details(true)
    requestAnimationFrame(() => {
      if (detail.current) detail.current.scrollTop = 0
      detail.current?.focus({ preventScroll: true })
    })
  }
  const run = async (job: Work) => {
    if (running.current || pending) return
    running.current = true
    fail('')
    try {
      await job()
    } catch (e) {
      if (alive.current && scope() === owner) fail(safeError(e))
    } finally {
      running.current = false
    }
  }
  const pick = (expectedId?: string) =>
    run(async () => {
      const result = await pickDesktop(request, expectedId)
      if (result) {
        search('')
        choose(result.id)
      }
    })
  const newChat = () => row && run(() => openFolder(newOptions, row, 'new'))
  const openEditor = (draft?: string) => row && run(() => openFolder(request, row, 'editor', draft))
  const pin = () =>
    row &&
    project &&
    run(() =>
      perform(request, async (valid) => {
        await setDefaultFolder(owner, project.id, isPinned ? undefined : row)
        valid()
        toast(isPinned ? '已取消项目空间的默认文件夹。' : '已记住文件夹，现有对话不会改变。')
      }),
    )
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(() => {
    if (ready && issue) void refreshFolders().catch((e) => fail(safeError(e)))
  }, [])
  const toggle = () => {
    if (!row) return
    if (canLink && same && inEditor) dismissFolders()
    else if (canLink) void run(() => openFolder(request, row, 'bind'))
    else newChat()
  }
  return (
    <Modal
      title="项目文件夹"
      close={dismissFolders}
      extra="lyf-dialog"
      wide
      foot={
        !!row && (
          <div className="lyf-footer" data-detail={showDetails}>
            {original && canLink && (
              <button
                className="btn"
                type="button"
                disabled={pending || !!clearing}
                onClick={() => void run(() => unbindFolder(request))}
              >
                <Link2Off size={15} />
                解除关联
              </button>
            )}
            {row && (
              <>
                {canLink && (
                  <button
                    className="btn"
                    type="button"
                    disabled={pending || !row.available || !!project?.done}
                    onClick={newChat}
                  >
                    <Plus size={15} />
                    新对话
                  </button>
                )}
                {!row.available && row.kind === 'desktop' && isDesktop ? (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => void pick(row.id)}
                    disabled={pending}
                  >
                    <FolderOpen size={15} />
                    重新授权
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={
                      pending ||
                      !row.available ||
                      (canLink ? !!warning && !(same && inEditor) : !!project?.done)
                    }
                    onClick={toggle}
                  >
                    {pending ? <Spinner /> : canLink ? <Link2 size={15} /> : <Plus size={15} />}
                    {!canLink
                      ? '新建对话'
                      : same
                        ? inEditor
                          ? '完成'
                          : '重新打开'
                        : original
                          ? '更换关联'
                          : '关联到对话'}
                  </button>
                )}
              </>
            )}
          </div>
        )
      }
    >
      <div className="lyf-tools">
        {isDesktop && (
          <button type="button" className="btn sm" disabled={pending} onClick={() => void pick()}>
            <FolderOpen size={16} />
            打开文件夹
          </button>
        )}
        <button type="button" className="btn sm" disabled={pending} onClick={() => picker.current?.click()}>
          <FileArchive size={16} />
          导入 ZIP
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          accept=".zip,application/zip"
          aria-label="选择项目 ZIP"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file)
              void run(async () => {
                const { project: opened, skipped } = await importArchive(request, file)
                create(false)
                search('')
                choose(opened.id)
                if (skipped) fail('已导入可用文件，跳过 ' + skipped + ' 个二进制、私密或不支持的文件。')
              })
          }}
        />
        <button
          type="button"
          className="btn sm"
          disabled={pending}
          onClick={() => create(!creating)}
          aria-expanded={creating}
        >
          <Plus size={16} />
          新建内置项目
        </button>
        <IconButton
          icon={RefreshCw}
          label="刷新文件夹"
          disabled={pending}
          onClick={() => void run(refreshFolders)}
        />
      </div>
      {creating && (
        <form
          className="lyf-create"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const result = await createLocal(request, title)
              setTitle('')
              search('')
              create(false)
              choose(result.id)
            })
          }}
        >
          <input
            className="input"
            autoFocus
            value={title}
            maxLength={100}
            placeholder="项目名称"
            aria-label="内置项目名称"
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="submit" className="btn primary sm" disabled={pending || !title.trim()}>
            创建
          </button>
          <IconButton icon={X} label="取消新建" onClick={() => create(false)} />
        </form>
      )}
      {(problem || issue) && (
        <div role="alert" className="lyf-warning">
          <span>{problem || issue}</span>
          {problem && <IconButton icon={X} label="关闭文件夹提示" onClick={() => fail('')} />}
        </div>
      )}
      <div
        className="lyf-body"
        data-detail={showDetails && !!row}
        data-empty={!rows.length}
        aria-busy={pending}
      >
        <div className="lyf-places">
          {!!rows.length && (
            <label className="lyf-find">
              <Search size={15} />
              <input
                ref={finder}
                value={query}
                type="search"
                aria-label="查找文件夹或对话"
                placeholder="查找文件夹或对话"
                onChange={(e) => {
                  search(e.target.value)
                  more(12)
                }}
              />
            </label>
          )}
          {!ready && !issue && (
            <div role="status" className="lyf-empty">
              <Spinner /> 读取最近项目
            </div>
          )}
          {ready && !filtered.length && (
            <p className="lyf-empty">
              {q
                ? '没有匹配的文件夹或对话。'
                : isDesktop
                  ? '打开本机文件夹，或导入项目 ZIP。'
                  : '新建内置项目，或导入 ZIP 文件副本。'}
            </p>
          )}
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className="lyf-place"
              aria-pressed={row?.id === item.id}
              disabled={pending}
              title={item.location || item.name}
              onClick={() => choose(item.id)}
            >
              {item.id === active?.id ? <FolderOpen size={17} /> : <Folder size={17} />}
              <span>
                <strong>{item.name}</strong>
                <small>
                  {source(item)} · {item.threads.length} 条对话
                </small>
                {item.location && (
                  <small className="lyf-path">
                    <bdi>{item.location}</bdi>
                  </small>
                )}
              </span>
              {item.id === pinned?.id ? (
                <Star size={14} aria-label="默认文件夹" />
              ) : (
                <ChevronRight size={14} />
              )}
            </button>
          ))}
        </div>
        {row && (
          <div className="lyf-directory" ref={detail} tabIndex={-1} aria-label="文件夹详情">
            <button type="button" className="lyf-back" onClick={focusList}>
              <ArrowLeft size={14} />
              全部文件夹
            </button>
            <div className="lyf-directory-head">
              <div>
                <strong>{row.name}</strong>
                <small>
                  {inEditor ? '当前已打开' : source(row)}
                  {row.count !== undefined && ' · ' + row.count + ' 个文件'}
                  {same && ' · 已关联'}
                </small>
              </div>
              <button
                type="button"
                className="btn sm"
                onClick={() => void openEditor()}
                disabled={pending || !row.available}
              >
                <CodeXml size={15} />
                编辑器
              </button>
            </div>
            {row.location && <bdi className="lyf-location">{row.location}</bdi>}
            {row.kind === 'desktop' && isDesktop && (
              <div className="lyf-minor">
                <button type="button" disabled={pending} onClick={() => void pick(row.id)}>
                  重新选择原目录
                </button>
                {row.available && !(inEditor && active?.sessionOnly) && (
                  <button type="button" disabled={pending} onClick={() => forget(row)}>
                    从最近移除
                  </button>
                )}
              </div>
            )}
            {!row.available && (
              <p className="lyf-hint">
                {row.kind === 'desktop' && isDesktop
                  ? '历史对话仍可阅读。请选择原来的文件夹重新授权，或在上方打开新位置再更换关联。'
                  : '原项目不在本机。可导入项目 ZIP 副本，再为对话选择新项目。'}
              </p>
            )}
            {inEditor && active?.sessionOnly && (
              <p className="lyf-hint">当前目录仅本次可用，下次需要重新选择。</p>
            )}
            {canLink && (
              <div className="lyf-scope">
                <ShieldCheck size={16} />
                <p>
                  <b>{short(target, 36)}</b>
                  {warning || (same ? '仅此对话已关联。' : '关联后采用智能模式。')}
                  {!warning && '可按任务需要将文件片段交给所选模型，写入和运行命令仍需确认。'}
                </p>
              </div>
            )}
            {projects.length > 0 && (
              <div className="lyf-space">
                <label>
                  <span>新对话的项目空间</span>
                  <select
                    aria-label="新对话的项目空间"
                    value={space}
                    disabled={pending}
                    onChange={(e) => chooseSpace(e.target.value)}
                  >
                    <option value="">不归入项目空间</option>
                    {projects
                      .filter((p) => !p.done || p.id === space)
                      .map((p) => (
                        <option key={p.id} value={p.id} disabled={p.done}>
                          {p.title}
                          {p.done && ' · 已结项'}
                        </option>
                      ))}
                  </select>
                </label>
                {project && !project.done && (
                  <button
                    type="button"
                    aria-pressed={isPinned}
                    disabled={pending || (!row.available && !isPinned)}
                    onClick={pin}
                  >
                    {isPinned ? <Check size={14} /> : <Star size={14} />}
                    {isPinned ? '取消默认' : '设为默认'}
                  </button>
                )}
                {project && <small>默认只影响本机文件夹推荐，已有对话和文件权限不变。</small>}
              </div>
            )}
            <Retained key={row.id} row={row} recover={(id) => void openEditor(id)} />
            <div className="lyf-heading">
              <strong>
                {showArchive ? '已归档' : '文件夹对话'} · {list.length}
              </strong>
              {!!live.length && !!history.length && (
                <button
                  type="button"
                  onClick={() => {
                    archive(!archived)
                    more(12)
                  }}
                >
                  <Archive size={14} /> {showArchive ? '返回对话' : '归档 ' + history.length}
                </button>
              )}
            </div>
            {!list.length && (
              <p className="lyf-empty">
                {q ? '此目录没有匹配的对话。' : '新对话发送第一条消息后会在这里显示。'}
              </p>
            )}
            {list.slice(0, limit).map((t) => (
              <button
                key={t.id}
                type="button"
                className="lyf-talk"
                aria-current={currentThread === t.id ? 'page' : undefined}
                disabled={pending}
                onClick={() => void run(() => visitThread(row, t.id, request))}
              >
                <MessageSquare size={15} />
                <span className="lyf-ellipsis">{t.title || '未命名对话'}</span>
                <time>{when(t.updated)}</time>
              </button>
            ))}
            {list.length > limit && (
              <button type="button" className="lyf-more" onClick={() => more(limit + 24)}>
                查看更多对话
              </button>
            )}
          </div>
        )}
      </div>
      <p className="lyf-bottom">
        {analysis ? '本机分析表不会读取目录。' : '目录位置与权限只留在本机。'}
        {!canLink && ' 智能模式按需读取文件，写入或执行命令需确认。'}
        {!isDesktop && ' 内置项目可导出 ZIP。'}
        {workspace?.getContext().dirty && ' 切换前会把未保存的编辑暂存为本机草稿。'}
      </p>
      {forgetting && (
        <Confirm
          title="从最近文件夹移除？"
          action="移除记录"
          close={() => forget(undefined)}
          confirm={async () => {
            await forgetDesktop(request, forgetting.id)
            toast('已移除最近记录。可重新选择目录恢复关联。')
            select(undefined)
            details(false)
          }}
        >
          「{forgetting.name}」将不再自动重开。原文件、对话和编辑草稿会保留。
        </Confirm>
      )}
    </Modal>
  )
}
