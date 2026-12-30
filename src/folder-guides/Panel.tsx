import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, FileDown, FolderCheck, NotebookPen, Pause, RefreshCw } from 'lucide-react'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import { scope, useStoreStatus } from '../core/app'
import { useCode } from '../core/workspace'
import type { CodeWorkspace } from '../code/workspace'
import {
  ancestors,
  bookProblem,
  emptyBook,
  inScope,
  label,
  matching,
  MAX_ROWS,
  ordered,
  setEntry,
  targetDirectory,
  textProblem,
  type Book,
  type Document,
  type Folder,
  type Guide,
  type Note,
} from './model'
import { readBook, saveBook, recordIssues, knownIssues, needsReview } from './store'
import {
  availableDirectory,
  checkFiles,
  descriptions,
  fileDraft,
  readGuideFile,
  type IssueMap,
} from './files'
import { Entries, NoteFields, Review, Sources, SourceView, TargetChoice } from './Views'
import './panel.css'

type Page =
  | { kind: 'list' | 'sources' }
  | { kind: 'note'; entry: Note; initial: Note }
  | { kind: 'file'; entry: Document; old?: Document; unavailable?: string }
  | { kind: 'review' | 'preview'; book: Book; directory: string }

const headings = {
  list: '文件夹约定',
  sources: '导入项目约定',
  note: '编辑本机约定',
  file: '核对项目文件',
  review: '复核并启用',
  preview: '当前范围预览',
}
interface Props {
  workspace: CodeWorkspace
  lease: string
  owner: string
  folder: Folder
  paused?: boolean | string
  close: () => void
}
type Decision = { title: string; detail: string; action: string; complete: () => void }
const reason = (e: unknown) => (e instanceof Error ? e.message : '请重新核对本机工作约定。')

export default function Panel({ workspace, lease, owner, folder, paused, close }: Props) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.getState)
  const [saved, base] = useState<Book>()
  const [draft, edit] = useState<Book>()
  const [page, show] = useState<Page>({ kind: 'list' })
  const [busy, work] = useState(false)
  const [issue, warn] = useState('')
  const [notice, note] = useState('')
  const [reviewed, ack] = useState<Set<string>>(() => new Set())
  const [decision, ask] = useState<Decision>()
  const [refresh, report] = useState<IssueMap>({})
  const running = useRef(false)
  const live = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const names = useMemo(() => ancestors(state.files), [state.files])
  const active = () => workspace.getState().active
  function valid() {
    const code = useCode.getState()
    if (
      !live.current ||
      scope() !== owner ||
      !useStoreStatus.getState().ready ||
      code.owner !== owner ||
      code.workspace !== workspace ||
      workspace.project?.lease !== lease ||
      workspace.project.id !== folder.id
    )
      throw Error('资料空间或项目已变化，请重新打开约定。')
  }
  useEffect(() => {
    let valid = true
    live.current = true
    const kind = workspace.project?.kind
    if (kind)
      void readBook(owner, folder.id)
        .then((value) => {
          if (!valid) return
          if (value && value.projectKind !== kind) throw Error('项目类型已变化，无法使用其他文件夹的约定。')
          const initial = value ?? emptyBook(owner, folder.id, kind)
          base(initial)
          edit(initial)
        })
        .catch((e) => {
          if (valid) warn(reason(e))
        })
    return () => {
      valid = false
      live.current = false
    }
  }, [workspace, owner, folder.id, lease])
  useEffect(() => {
    const box = body.current?.closest('.modal-scroll')
    if (box) box.scrollTop = 0
  }, [page.kind])
  function navigate(next: Page = { kind: 'list' }) {
    warn('')
    note('')
    show(next)
    ack(new Set())
  }
  async function perform(task: () => Promise<void>) {
    if (running.current) return
    running.current = true
    warn('')
    note('')
    work(true)
    try {
      valid()
      await task()
    } catch (e) {
      if (live.current) warn(reason(e))
    } finally {
      running.current = false
      if (live.current) work(false)
    }
  }
  if (!draft || !saved)
    return (
      <Modal title="文件夹约定" hint={folder.name} close={close}>
        {issue ? (
          <p className="lyfg-warning" role="alert">
            {issue}
          </p>
        ) : (
          <Spinner />
        )}
      </Modal>
    )
  const book = draft,
    old = saved
  const modified = JSON.stringify(book) !== JSON.stringify(old)
  const directory = targetDirectory(book.target, state.active)
  const enabled = book.rows.filter((row) => row.enabled)
  const need = needsReview(old, book)
  const savedIssues = knownIssues(old)
  const issues: IssueMap = { ...refresh }
  for (const row of book.rows) {
    if (row.kind !== 'file') continue
    if (
      old.rows.some((item) => item.id === row.id && item.kind === 'file' && item.version === row.version) &&
      savedIssues[row.id]
    )
      issues[row.id] = savedIssues[row.id]
    if (fileDraft(workspace, row.path)) issues[row.id] = 'draft'
  }
  const applicable = matching(book, directory)
  const count = applicable.filter((row) => !issues[row.id]).length
  const missing = !!directory && !availableDirectory(workspace, directory)
  const editing = page.kind === 'note' || page.kind === 'file'
  const review = page.kind === 'review' ? page : undefined
  const checks = review?.book.rows.filter((item) => item.enabled) ?? []
  const scopeChanged = !!review && targetDirectory(review.book.target, state.active) !== review.directory
  function update(next: Book) {
    edit(next)
    warn('')
    note('')
  }
  function back() {
    if (running.current) return
    if (page.kind === 'note' && JSON.stringify(page.initial) !== JSON.stringify(page.entry)) {
      ask({
        title: '放弃这次编辑？',
        detail: '尚未加入列表的文字会丢失。原有约定保持不变。',
        action: '放弃编辑',
        complete: () => navigate(),
      })
    } else if (page.kind !== 'list') navigate()
    else if (modified)
      ask({
        title: '放弃未保存的调整？',
        detail: '本次列表、顺序和启用范围的调整尚未保存。',
        action: '放弃调整',
        complete: close,
      })
    else close()
  }
  function newNote(original?: Guide) {
    const entry: Note =
      original?.kind === 'note'
        ? { ...original }
        : {
            kind: 'note',
            id: crypto.randomUUID(),
            title: original ? '本机副本 · ' + original.path.split('/').at(-1) : '',
            directory: original?.directory ?? (names.includes(directory) ? directory : ''),
            text: original?.text ?? '',
            enabled: false,
          }
    navigate({ kind: 'note', entry, initial: entry })
  }
  function load(path: string, prior?: Document) {
    void perform(async () => {
      const result = await readGuideFile(workspace, lease, path, valid)
      valid()
      const updated = { ...refresh }
      if (prior) {
        const state =
          result.issue ??
          (result.candidate?.version !== prior.version || result.candidate.text !== prior.text
            ? 'changed'
            : undefined)
        if (state) updated[prior.id] = state
        else delete updated[prior.id]
        report(updated)
        if (
          old.rows.some(
            (row) => row.id === prior.id && row.kind === 'file' && row.version === prior.version,
          )
        )
          recordIssues(old, [prior.id], state ? { [prior.id]: state } : {})
      }
      if (result.issue) {
        if (prior) {
          navigate({ kind: 'file', entry: prior, unavailable: descriptions[result.issue] })
          return
        }
        throw Error(descriptions[result.issue])
      }
      const entry = prior ? { ...result.candidate, id: prior.id } : result.candidate
      navigate({ kind: 'file', entry, old: prior })
    })
  }
  // A single root entry can be approved directly in its full-text editor.
  // Scope changes and revised project files keep the combined review.
  const direct =
    !modified &&
    !book.paused &&
    book.target.kind === 'root' &&
    (page.kind === 'note' || (page.kind === 'file' && !page.old)) &&
    !page.entry.directory
  function add(entry: Guide, enable: boolean) {
    const next = setEntry(
      book,
      entry.kind === 'note'
        ? { ...entry, title: entry.title.trim(), enabled: enable }
        : { ...entry, enabled: enable },
    )
    const error = bookProblem(next)
    if (error) {
      warn(error)
      return
    }
    if (direct) {
      void perform(async () => {
        if (enable) await check(next, [entry])
        await saveBook(old, next, enable, valid)
        valid()
        close()
      })
      return
    }
    const clean = { ...refresh }
    delete clean[entry.id]
    report(clean)
    update(next)
    navigate()
    note(
      !enable
        ? '已放入停用列表，请保存本机约定。'
        : !inScope(entry.directory, directory, book.projectKind)
          ? '该条目不适用于当前目录。可切换为固定子目录或跟随编辑器，再复核使用范围。'
          : book.paused
            ? '已加入列表。当前全部暂停，可选择「复核后恢复」。'
            : '已加入待启用列表。请在下方复核并保存。',
    )
  }
  function remove(row: Guide) {
    ask({
      title: '移除这条约定？',
      detail: '将从本机列表移除「' + label(row) + '」。保存后生效，项目文件保持不变。',
      action: '移出列表',
      complete: () => update({ ...book, rows: book.rows.filter((item) => item.id !== row.id) }),
    })
  }
  async function check(next: Book, rows: Guide[]) {
    valid()
    await workspace.checkFolder()
    valid()
    const problems = await checkFiles(workspace, lease, rows, valid)
    const updated = { ...refresh }
    for (const row of rows) delete updated[row.id]
    report({ ...updated, ...problems })
    const unchanged = rows.filter(
      (row) =>
        row.kind === 'file' &&
        old.rows.some((item) => item.kind === 'file' && item.id === row.id && item.version === row.version),
    )
    recordIssues(
      old,
      unchanged.map((row) => row.id),
      Object.fromEntries(
        unchanged.filter((row) => problems[row.id]).map((row) => [row.id, problems[row.id]]),
      ),
    )
    if (Object.keys(problems).length) {
      navigate()
      throw Error('有项目文件需要重新核对。请查看来源并采用当前版本，或先停用相关条目。')
    }
    if (next.target.kind === 'fixed' && !availableDirectory(workspace, next.target.directory)) {
      navigate()
      throw Error('所选子目录已不在当前文件树中，请重新选择。')
    }
  }
  function inspect(next: Book, peek = false) {
    void perform(async () => {
      const error = bookProblem(next)
      if (error) throw Error(error)
      const target = targetDirectory(next.target, active())
      const rows = peek
        ? matching(next, target)
        : ordered(
            next.rows.filter((row) => row.enabled),
            next.projectKind,
          )
      await check(next, rows)
      if (target !== targetDirectory(next.target, active()))
        throw Error('当前文件已切换，请重新核对使用目录。')
      navigate({ kind: peek ? 'preview' : 'review', book: next, directory: target })
    })
  }
  function pause() {
    void perform(async () => {
      const value = await saveBook(old, { ...old, paused: true }, false, valid)
      if (!value) return
      valid()
      base(value)
      update({ ...book, paused: true, revision: value.revision, updated: value.updated })
      note('已暂停。新任务将不再附上约定，已发出的内容无法撤回。')
    })
  }
  function save(next: Book, approved = false) {
    void perform(async () => {
      if (approved) {
        if (!review || reviewed.size !== checks.length || !checks.every((row) => reviewed.has(row.id)))
          throw Error('请逐条核对需要启用的内容。')
        await check(next, checks)
        if (targetDirectory(next.target, active()) !== review.directory) {
          navigate()
          throw Error('当前文件已切换，请重新复核。')
        }
      }
      await saveBook(old, next, approved, valid)
      valid()
      close()
    })
  }
  const activeFile = page.kind === 'note' || page.kind === 'file' ? page.entry : null
  const rowDisabled =
    busy ||
    !activeFile ||
    !!textProblem(activeFile.text) ||
    (activeFile.kind === 'note' && !activeFile.title.trim())
  const unavailable = page.kind === 'file' && !!page.unavailable
  return (
    <Modal
      wide
      title={headings[page.kind]}
      hint={folder.name + ' · 此文件夹的本机对话和编程助手共用'}
      extra="lyfg-panel"
      close={back}
      foot={
        <>
          {!!issue && (
            <p className="lyfg-warning" role="alert">
              {issue}
            </p>
          )}
          {scopeChanged && <p className="lyfg-warning">编辑文件已切换，请返回后重新复核。</p>}
          {busy && <Spinner />}
          {review && (
            <small>
              已核对 {reviewed.size} / {checks.length}
            </small>
          )}
          <button type="button" className="btn" disabled={busy} onClick={back}>
            {page.kind === 'list' ? '关闭' : '返回'}
          </button>
          {page.kind === 'list' && (
            <>
              {enabled.length > 0 && (
                <button type="button" className="btn" disabled={busy} onClick={() => inspect(book, true)}>
                  预览范围
                </button>
              )}
              <button
                type="button"
                className="btn primary"
                disabled={busy || !modified}
                onClick={() => (need ? inspect(book) : save(book))}
              >
                {need ? '复核并启用' : book.paused && enabled.length ? '保存并暂停' : '保存到本机'}
              </button>
            </>
          )}
          {editing && activeFile && (
            <>
              <button
                type="button"
                className="btn"
                disabled={rowDisabled}
                onClick={() => add(activeFile, false)}
              >
                {direct ? '只保存' : '保留停用'}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={rowDisabled || unavailable}
                onClick={() => add(activeFile, true)}
              >
                {direct ? '保存并启用' : '加入待启用'}
              </button>
            </>
          )}
          {review && (
            <button
              type="button"
              className="btn primary"
              disabled={busy || scopeChanged || !checks.length || reviewed.size !== checks.length}
              onClick={() => save(review.book, true)}
            >
              <Check size={15} />
              确认启用
            </button>
          )}
        </>
      }
    >
      <fieldset className="lyfg-content" disabled={busy}>
        <div ref={body} />
        {page.kind === 'list' && (
          <>
            <div className="lyfg-intro">
              <div className="lyfg-row">
                <strong>
                  {book.paused
                    ? '全部已暂停'
                    : paused
                      ? '本次暂停'
                      : missing
                        ? '目录待复核'
                        : modified
                          ? '待保存 · 适用 ' + count + ' 条'
                          : '当前适用 ' + count + ' 条'}
                </strong>
                {old.rows.some((row) => row.enabled) && !old.paused && (
                  <button type="button" className="text-btn" onClick={pause}>
                    <Pause size={14} />
                    立即暂停
                  </button>
                )}
                {book.paused && enabled.length > 0 && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => inspect({ ...book, paused: false })}
                  >
                    复核后恢复
                  </button>
                )}
              </div>
              <p>
                {paused
                  ? typeof paused === 'string'
                    ? paused
                    : '当前请求不附上工作约定，可继续管理本机设置。'
                  : '约定会发给所选模型，只用于本机项目的智能、规划和执行请求。文件权限不变。'}
              </p>
              {modified && <p>调整尚未生效。关闭前请保存。</p>}
            </div>
            <TargetChoice
              book={book}
              names={names}
              directory={directory}
              change={(target) => update({ ...book, target })}
            />
            {missing && <p className="lyfg-warning">当前目录不在文件树中，请先刷新项目或调整使用目录。</p>}
            <div className="lyfg-actions">
              <button
                type="button"
                className="btn"
                disabled={book.rows.length >= MAX_ROWS}
                onClick={() => newNote()}
              >
                <NotebookPen size={15} />
                新建本机约定
              </button>
              <button type="button" className="btn" onClick={() => navigate({ kind: 'sources' })}>
                <FileDown size={15} />
                导入 AGENTS.md
              </button>
              {book.rows.some((row) => row.kind === 'file') && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() =>
                    void perform(async () => {
                      await check(
                        book,
                        book.rows.filter((row) => row.kind === 'file'),
                      )
                      note('已核对项目文件版本。')
                    })
                  }
                >
                  <RefreshCw size={14} />
                  检查来源
                </button>
              )}
            </div>
            {!!notice && (
              <p role="status" className="lyfg-status">
                <FolderCheck size={15} />
                {notice}
              </p>
            )}
            <Entries
              book={book}
              directory={directory}
              issues={issues}
              update={update}
              open={(item) => (item.kind === 'file' ? load(item.path, item) : newNote(item))}
              remove={remove}
            />
            <p className="lyfg-small">
              已保存 {old.rows.length} / {MAX_ROWS} 条。发送前会重新核对文件版本。暂停只影响后续请求。
            </p>
          </>
        )}
        {page.kind === 'sources' && (
          <Sources book={book} files={state.files} truncated={state.truncated} load={load} />
        )}
        {direct && (
          <p className="lyfg-small">
            启用后，灵元会在本机项目的智能、规划和执行请求中附上这条约定。选择「只保存」会保留文字并停用。
          </p>
        )}
        {page.kind === 'note' && (
          <NoteFields
            entry={page.entry}
            names={names}
            update={(entry) => {
              warn('')
              show({ ...page, entry })
            }}
          />
        )}
        {page.kind === 'file' && (
          <>
            {page.unavailable ? (
              <section className="lyfg-source-view">
                <strong>
                  <bdi>{page.entry.path}</bdi> · 本机保存版
                </strong>
                <p className="lyfg-warning">
                  {page.unavailable} 此处展示之前保存在本机的文字，当前不能重新启用该来源。
                </p>
                <pre tabIndex={0}>{page.entry.text}</pre>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => load(page.entry.path, page.entry)}
                >
                  <RefreshCw size={14} />
                  重新读取原文件
                </button>
              </section>
            ) : (
              <SourceView entry={page.entry} old={page.old} />
            )}
            <button
              type="button"
              className="text-btn"
              onClick={() => newNote(page.entry)}
              disabled={book.rows.length >= MAX_ROWS}
            >
              <NotebookPen size={15} />
              另存为独立本机约定
            </button>
          </>
        )}
        {(page.kind === 'review' || page.kind === 'preview') && (
          <Review
            book={page.book}
            directory={page.directory}
            seen={reviewed}
            peek={page.kind === 'preview'}
            ack={(id) => {
              const next = new Set(reviewed)
              if (next.has(id)) next.delete(id)
              else next.add(id)
              ack(next)
            }}
          />
        )}
      </fieldset>
      {decision && (
        <Confirm
          title={decision.title}
          action={decision.action}
          danger
          close={() => ask(undefined)}
          confirm={decision.complete}
        >
          {decision.detail}
        </Confirm>
      )}
    </Modal>
  )
}
