import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  FileText,
  NotebookPen,
  Search,
  Trash2,
} from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { ProjectFile } from '../code/contracts'
import { DiffView } from '../code/DiffView'
import { fileDiff } from '../code/patch'
import { descriptions, type IssueMap } from './files'
import {
  BYTE_LIMIT,
  IMPORT_LIMIT,
  TEXT_LIMIT,
  bytes,
  showDirectory,
  label,
  ordered,
  matching,
  moveEntry,
  setEntry,
  pathKey,
  inScope,
  isGuidePath,
  textProblem,
  renderGuide,
  type Guide,
  type Book,
  type Document,
  type Note,
  type Target,
} from './model'
import '../code/code.css'

const fmt = (n: number) => n.toLocaleString('zh-CN')
export const sizeText = (n: number) => (n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KiB')
export function DirectorySelect({
  names,
  current,
  pick,
  title,
  root = true,
}: {
  names: string[]
  current: string
  pick: (value: string) => void
  title: string
  root?: boolean
}) {
  const [term, find] = useState('')
  const query = term.trim().toLowerCase()
  const options = names.filter((name) => (!!name || root) && name.toLowerCase().includes(query))
  const shown = options.slice(0, 120)
  if (!shown.includes(current)) shown.unshift(current)
  return (
    <div className="lyfg-directories">
      {names.length > 120 && (
        <input
          type="search"
          value={term}
          aria-label="筛选目录"
          placeholder="输入目录名筛选"
          onChange={(e) => find(e.currentTarget.value)}
        />
      )}
      <select aria-label={title} value={current} onChange={(e) => pick(e.currentTarget.value)}>
        {shown.map((name) => (
          <option key={name} value={name}>
            {showDirectory(name)}
            {!names.includes(name) ? ' · 需重新核对' : ''}
          </option>
        ))}
      </select>
      {options.length > 120 && <small>已显示前 120 项，可继续筛选。</small>}
    </div>
  )
}
export function TargetChoice({
  book,
  names,
  directory,
  change,
}: {
  book: Book
  names: string[]
  directory: string
  change: (target: Target) => void
}) {
  const target = book.target
  return (
    <section className="lyfg-target">
      <div className="lyfg-target-fields">
        <label>
          使用目录
          <select
            aria-label="使用目录"
            value={target.kind}
            onChange={(e) => {
              const value = e.target.value
              if (value === 'fixed')
                change({ kind: value, directory: directory || names.find(Boolean) || '' })
              if (value === 'root' || value === 'follow') change({ kind: value })
            }}
          >
            <option value="root">仅根目录</option>
            <option value="follow">跟随编辑器</option>
            <option value="fixed" disabled={!names.some(Boolean)}>
              固定子目录
            </option>
          </select>
        </label>
        {target.kind === 'fixed' ? (
          <DirectorySelect
            names={names}
            title="固定子目录"
            root={false}
            current={target.directory}
            pick={(name) => change({ kind: 'fixed', directory: name })}
          />
        ) : target.kind === 'follow' ? (
          <bdi>{showDirectory(directory)}</bdi>
        ) : null}
      </div>
      <p>
        {target.kind === 'root'
          ? '按列表顺序使用根目录的已启用约定。子目录中的条目会保留。'
          : target.kind === 'follow'
            ? '所有关联此文件夹的本机请求都跟随当前编辑文件。切换文件时，适用的子目录约定也会改变。'
            : '所有关联此文件夹的本机请求都按该目录使用约定，切换编辑文件时保持不变。'}
        {target.kind !== 'root' && ' 从根目录到所选目录依次使用，同级可调整顺序。'}
      </p>
    </section>
  )
}
export function Entries({
  book,
  directory,
  issues,
  update,
  open,
  remove,
}: {
  book: Book
  directory: string
  issues: IssueMap
  update: (book: Book) => void
  open: (item: Guide) => void
  remove: (item: Guide) => void
}) {
  const sorted = ordered(book.rows, book.projectKind)
  if (!sorted.length)
    return (
      <section className="lyfg-empty">
        <NotebookPen size={25} strokeWidth={1.6} />
        <strong>还没有文件夹约定</strong>
        <p>可将协作习惯保存在本机，也可以选取项目中的 AGENTS.md。添加后先核对内容，再决定是否启用。</p>
      </section>
    )
  const same = (index: number, item: Guide) =>
    !!sorted[index] &&
    pathKey(book.projectKind, sorted[index].directory) === pathKey(book.projectKind, item.directory)
  return (
    <div className="lyfg-entries">
      {sorted.map((item, index) => {
        const issue = issues[item.id]
        const applicable = inScope(item.directory, directory, book.projectKind)
        const title = label(item)
        const Icon = item.kind === 'file' ? FileText : NotebookPen
        return (
          <div key={item.id}>
            {!same(index - 1, item) && (
              <h3>
                目录 · <bdi>{showDirectory(item.directory)}</bdi>
              </h3>
            )}
            <article data-issue={!!issue} data-on={item.enabled}>
              <div className="lyfg-row">
                <label className="lyfg-mark">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    aria-label={'选用 ' + title}
                    onChange={(e) => update(setEntry(book, { ...item, enabled: e.target.checked }))}
                  />
                  <Icon size={15} />
                  <bdi>{title}</bdi>
                </label>
                <small>
                  {!item.enabled
                    ? '未选用'
                    : issue
                      ? '需复核'
                      : book.paused
                        ? '暂停'
                        : applicable
                          ? '当前适用'
                          : '其他目录'}
                </small>
              </div>
              <div className="lyfg-summary" dir="auto">
                {item.text.slice(0, 150)}
              </div>
              {issue && <p className="lyfg-warning">{descriptions[issue]}</p>}
              <div className="lyfg-row">
                <button type="button" className="text-btn" onClick={() => open(item)}>
                  {item.kind === 'file' ? (issue ? '复核来源' : '核对文件') : '编辑约定'}
                  <ChevronRight size={14} />
                </button>
                <small>
                  {item.kind === 'file' ? '项目文件' : '仅本机'} · {fmt(item.text.length)} 字符
                </small>
                <div className="lyfg-spacer" />
                {(same(index - 1, item) || same(index + 1, item)) && (
                  <>
                    <IconButton
                      icon={ArrowUp}
                      size={15}
                      label={'上移 ' + title}
                      disabled={!same(index - 1, item)}
                      onClick={() => update(moveEntry(book, item.id, -1))}
                    />
                    <IconButton
                      icon={ArrowDown}
                      size={15}
                      label={'下移 ' + title}
                      disabled={!same(index + 1, item)}
                      onClick={() => update(moveEntry(book, item.id, 1))}
                    />
                  </>
                )}
                <IconButton icon={Trash2} size={15} label={'移除 ' + title} onClick={() => remove(item)} />
              </div>
            </article>
          </div>
        )
      })}
    </div>
  )
}

export function Sources({
  book,
  files,
  truncated,
  load,
}: {
  book: Book
  files: ProjectFile[]
  truncated: boolean
  load: (path: string, old?: Document) => void
}) {
  const [term, find] = useState('')
  const [limit, more] = useState(40)
  const [path, enter] = useState('')
  const all = useMemo(
    () =>
      files
        .filter((item) => isGuidePath(item.path))
        .sort(
          (a, b) =>
            a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path, 'zh-CN'),
        ),
    [files],
  )
  const listed = all.filter((row) => row.path.toLowerCase().includes(term.trim().toLowerCase()))
  function existing(name: string) {
    return book.rows.find(
      (row): row is Document =>
        row.kind === 'file' && pathKey(book.projectKind, row.path) === pathKey(book.projectKind, name),
    )
  }
  return (
    <section className="lyfg-sources">
      <p>
        只列当前文件夹内的 AGENTS.md 和
        AGENTS.override.md。点选后才会读取已保存的版本。两种文件都由你决定是否选用。
      </p>
      {all.length > 8 && (
        <div className="search-box">
          <Search size={15} />
          <input
            type="search"
            value={term}
            aria-label="筛选指引文件"
            placeholder="输入目录或文件名"
            onChange={(e) => {
              find(e.target.value)
              more(40)
            }}
          />
        </div>
      )}
      {listed.slice(0, limit).map((file) => (
        <button
          key={file.path}
          type="button"
          className="lyfg-source"
          aria-label={'读取 ' + file.path}
          disabled={file.size > IMPORT_LIMIT}
          onClick={() => load(file.path, existing(file.path))}
        >
          <FileText size={17} />
          <bdi>{file.path}</bdi>
          <small>
            {file.size > IMPORT_LIMIT
              ? '超过 64 KiB'
              : existing(file.path)
                ? '已添加'
                : sizeText(file.size)}
          </small>
          <ChevronRight size={15} />
        </button>
      ))}
      {listed.length > limit && (
        <button className="text-btn" type="button" onClick={() => more(limit + 40)}>
          显示更多
        </button>
      )}
      {!listed.length && (
        <p className="lyfg-empty">
          {all.length ? '没有匹配的文件。' : '未发现可导入的文件。可刷新项目文件树，或返回新建本机约定。'}
        </p>
      )}
      {truncated && (
        <div className="lyfg-manual">
          <p>项目文件较多，部分路径未列出。可填入已知的项目内相对路径。</p>
          <input
            value={path}
            maxLength={600}
            aria-label="项目内约定文件路径"
            onChange={(e) => enter(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            disabled={!isGuidePath(path.trim())}
            onClick={() => load(path.trim(), existing(path.trim()))}
          >
            按路径读取
          </button>
        </div>
      )}
      {all.some((row) => row.size > IMPORT_LIMIT) && (
        <p>大于 64 KiB 的文件请自行选取需要的段落，再新建本机约定。</p>
      )}
    </section>
  )
}

export function NoteFields({
  entry,
  names,
  update,
}: {
  entry: Note
  names: string[]
  update: (item: Note) => void
}) {
  const issue = entry.text && textProblem(entry.text)
  return (
    <section className="lyfg-note">
      <p>只保存在当前设备和资料空间，不写入项目目录，不改动原文件。</p>
      <div className="lyfg-columns">
        <label>
          约定名称
          <input
            aria-label="约定名称"
            maxLength={72}
            autoComplete="off"
            value={entry.title}
            onChange={(e) => update({ ...entry, title: e.target.value })}
          />
        </label>
        <div>
          <span>适用目录及其下级</span>
          <DirectorySelect
            title="适用目录"
            names={names}
            current={entry.directory}
            pick={(directory) => update({ ...entry, directory })}
          />
        </div>
      </div>
      <label>
        约定内容
        <textarea
          aria-label="约定内容"
          spellCheck={false}
          rows={10}
          autoComplete="off"
          value={entry.text}
          onChange={(e) => update({ ...entry, text: e.target.value })}
        />
      </label>
      <small>
        {fmt(entry.text.length)} / {fmt(TEXT_LIMIT)} 字符 · {sizeText(bytes(entry.text))} /{' '}
        {sizeText(BYTE_LIMIT)}
      </small>
      {issue && (
        <p role="alert" className="lyfg-warning">
          {issue}
        </p>
      )}
    </section>
  )
}

export function SourceView({ entry, old }: { entry: Document; old?: Document }) {
  const [tab, select] = useState<'now' | 'old' | 'comparison'>('now')
  const changed = !!old && (old.text !== entry.text || old.version !== entry.version)
  const patch = useMemo(() => {
    if (tab !== 'comparison' || !old || old.text === entry.text) return ''
    return fileDiff({ path: entry.path, before: old.text, text: entry.text, previous: null })
  }, [tab, old, entry])
  const problem = textProblem(entry.text)
  return (
    <section className="lyfg-source-view">
      <div>
        <strong>
          <bdi>{entry.path}</bdi>
        </strong>
        <p>
          适用范围为{entry.directory ? '「' + entry.directory + '」及下级目录' : '根目录及所有下级目录'}
          。仅保存复核过的版本，发送前会再次比对。
        </p>
      </div>
      {changed && (
        <>
          <p className="lyfg-warning">
            {old?.text === entry.text
              ? '文本一致，但文件版本或行尾格式已变更。'
              : '文件与本机保存的版本不同。发送时会跳过不匹配的版本，采用新版前需重新复核。'}
          </p>
          <div className="switch-tabs" role="group" aria-label="文件版本">
            <button type="button" onClick={() => select('now')} aria-pressed={tab === 'now'}>
              当前全文
            </button>
            <button type="button" onClick={() => select('comparison')} aria-pressed={tab === 'comparison'}>
              对照差异
            </button>
            <button type="button" onClick={() => select('old')} aria-pressed={tab === 'old'}>
              上次保存
            </button>
          </div>
        </>
      )}
      {tab === 'comparison' ? (
        patch ? (
          <div className="lyfg-diff">
            <DiffView patch={patch} />
          </div>
        ) : (
          <p>两个版本的正文相同。</p>
        )
      ) : (
        <pre tabIndex={0} aria-label={tab === 'old' ? '原约定全文' : '当前文件全文'}>
          {tab === 'old' ? old?.text : entry.text}
        </pre>
      )}
      {problem && (
        <p className="lyfg-warning" role="alert">
          {problem} 可另存本机副本并手动删减。
        </p>
      )}
    </section>
  )
}

export function Review({
  book,
  directory,
  seen,
  ack,
  peek,
}: {
  book: Book
  directory: string
  seen: ReadonlySet<string>
  ack: (id: string) => void
  peek: boolean
}) {
  const active = matching(book, directory)
  const enabled = peek
    ? active
    : ordered(
        book.rows.filter((row) => row.enabled),
        book.projectKind,
      )
  const text = renderGuide(active)
  return (
    <section className="lyfg-review">
      <div className="lyfg-log">
        <strong>
          当前目录 · <bdi>{showDirectory(directory)}</bdi>
        </strong>
        <p>
          本目录适用 {active.length} 条，约 {sizeText(bytes(text))}。
          {book.target.kind === 'follow'
            ? '目录随编辑器切换，关联此项目的本机对话和助手共用。'
            : book.target.kind === 'fixed'
              ? '关联此项目的本机对话和助手固定使用这一目录。'
              : '仅使用根目录约定。'}
        </p>
      </div>
      <p>
        {peek && book.paused ? '当前全部暂停，以下仅供核对。' : ''}
        启用后，内容会随本机项目的智能、规划和执行请求发给所选模型，可能增加用量。仅对话、独立联网、仅附件、远端或窗口任务会跳过。请检查敏感信息。
      </p>
      {!peek && (
        <p>只作为参考资料，不会自动执行、增加权限或替代系统约束。其他目录的条目仅在选中相应目录时使用。</p>
      )}
      {enabled.map((row, index) => (
        <article key={row.id} data-ready={seen.has(row.id)}>
          <div className="lyfg-row">
            <strong>
              {index + 1}. <bdi>{label(row)}</bdi>
            </strong>
            <small>{inScope(row.directory, directory, book.projectKind) ? '当前适用' : '其他目录'}</small>
          </div>
          <small>
            目录 · <bdi>{showDirectory(row.directory)}</bdi> ·{' '}
            {row.kind === 'file' ? '已保存文件' : '本机约定'} · {fmt(row.text.length)} 字符
          </small>
          <pre tabIndex={0} aria-label={'复核全文 ' + label(row)}>
            {row.text}
          </pre>
          {!peek && (
            <label className="lyfg-check">
              <input
                type="checkbox"
                aria-label={'核对并允许 ' + label(row)}
                checked={seen.has(row.id)}
                onChange={() => ack(row.id)}
              />
              <span>
                {seen.has(row.id) ? <Check size={15} /> : null}已核对此条，允许按上述范围随请求发送
              </span>
            </label>
          )}
        </article>
      ))}
      {!enabled.length && <p>当前目录没有适用的条目。</p>}
      {text && (
        <details>
          <summary>查看实际附加的约定资料</summary>
          <pre tabIndex={0}>{text}</pre>
        </details>
      )}
    </section>
  )
}
