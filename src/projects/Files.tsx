import { lazy, Suspense, useState } from 'react'
import {
  ArrowUpRight,
  BookMarked,
  Check,
  ChevronRight,
  CirclePlus,
  EyeOff,
  FilePlus2,
  FileText,
  FolderPlus,
  LibraryBig,
  ListChecks,
  MessageSquarePlus,
  PackageOpen,
  Paperclip,
  Pin,
  PinOff,
  Search,
  Trash2,
} from 'lucide-react'
import { go, id, openThread, safeError, scope, toast, ui, when } from '../core/app'
import { selectionLimit, type LocalText } from '../materials/text'
import LocalPicker, { TextList } from '../materials/LocalPicker'
import { labels } from '../transfer/shared'
import type { LocalItem } from '../transfer/contracts'
import { IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import {
  addNotes,
  askWith,
  clearLinks,
  deliver,
  linkItems,
  openItem,
  readItems,
  readable,
  togglePin,
  unlink,
} from './actions'
import type { Shelf, Space } from './model'

const PlanEditor = lazy(() => import('../plans/Editor'))

export function Find({
  value,
  change,
  placeholder,
}: {
  value: string
  change: (t: string) => void
  placeholder: string
}) {
  return (
    <label className="ly-project-find">
      <Search size={16} />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}
type ListProps = { items: LocalItem[]; project: string; close: () => void }
function Choose({ items, project, close }: ListProps) {
  const [query, search] = useState('')
  const [selected, pick] = useState<string[]>([])
  const [count, limit] = useState(60)
  const list = items.filter((i) =>
    [i.title, labels[i.kind]].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const marked = selected.filter((key) => items.some((i) => i.key === key))
  return (
    <Modal
      title="关联已有作品"
      hint="仅建立本机链接。编辑作品会更新原件，关联不会改变原件位置。"
      close={close}
      extra="ly-project-modal"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!marked.length}
            onClick={() => {
              linkItems(project, marked)
              close()
            }}
          >
            <Check size={15} />
            关联 {marked.length} 项
          </button>
        </>
      }
    >
      <Find value={query} change={search} placeholder="搜索作品、白板或笔记" />
      <div className="ly-project-choose">
        {!list.length && (
          <p className="footnote">
            {query ? '没有匹配的作品。' : '暂无其他可关联的作品。先在科研办公、资料笔记或白板里创建作品。'}
          </p>
        )}
        {list.slice(0, count).map((item) => (
          <label key={item.key}>
            <input
              type="checkbox"
              checked={marked.includes(item.key)}
              onChange={(e) =>
                pick(e.target.checked ? [...selected, item.key] : selected.filter((k) => k !== item.key))
              }
            />
            <span>
              <b>{item.title}</b>
              <small>
                {labels[item.kind]} · {when(item.updated)}
              </small>
            </span>
          </label>
        ))}
        {list.length > count && (
          <button className="text-btn" onClick={() => limit(count + 60)}>
            显示更多
          </button>
        )}
      </div>
    </Modal>
  )
}

export function StartFromFiles({
  project,
  items,
  mode,
  close,
}: {
  project: string
  items: LocalItem[]
  mode: 'plan' | 'chat'
  close: () => void
}) {
  const [selected, set] = useState<LocalText[]>([])
  const [issue, fail] = useState('')
  const [busy, wait] = useState(false)
  const [next, review] = useState(false)
  const [plan, edit] = useState(false)
  const [owner] = useState(scope)
  const [initial] = useState(() => items.map((item) => ({ ...item })))
  const read = async () => {
    wait(true)
    fail('')
    try {
      const files = await readItems(project, initial)
      if (owner !== scope() || ui().project !== project) return
      set(files)
      review(true)
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  if (plan)
    return (
      <Suspense fallback={<Spinner />}>
        <PlanEditor project={project} materials={selected} close={close} />
      </Suspense>
    )
  return (
    <Modal
      title={mode === 'chat' ? '带资料提问' : '带资料建计划'}
      hint="先核对本机副本，再决定要发给哪个模型。"
      close={close}
      extra="ly-project-modal"
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          {next ? (
            <button
              className="btn primary"
              disabled={!selected.length}
              onClick={() => {
                if (owner !== scope()) return
                if (mode === 'plan') {
                  edit(true)
                  return
                }
                askWith(project, selected)
                close()
              }}
            >
              {mode === 'chat' ? '放入输入框' : '编辑计划'}
              <ChevronRight size={15} />
            </button>
          ) : (
            <button className="btn primary" disabled={busy || !initial.length} onClick={() => void read()}>
              {busy ? <Spinner /> : <FileText size={15} />}提取文字
            </button>
          )}
        </>
      }
    >
      {next ? (
        <>
          <TextList items={selected} change={set} />
          <p className="footnote">
            点击资料名可编辑、截取或遮去常见标识。只修改本次副本。模型实际读取范围取决于上下文长度。
          </p>
        </>
      ) : (
        <>
          <div className="ly-project-choose">
            {initial.map((item) => (
              <div key={item.key}>
                <FileText size={17} />
                <span>
                  <b>{item.title}</b>
                  <small>
                    {labels[item.kind]} · 更新于 {when(item.updated)}
                  </small>
                </span>
              </div>
            ))}
          </div>
          <p className="footnote">
            从当前原件提取文字，不发送整份文件，不带编辑原件的权限。扫描版 PDF 请先识字或选择提取后的笔记。
          </p>
        </>
      )}
      {errorCaption(issue)}
    </Modal>
  )
}

const views = ['全部', '常用', '任务生成', '笔记', '作品'] as const
type View = (typeof views)[number]
type Props = {
  space: Space
  shelf: Shelf
  all: LocalItem[]
  ready: boolean
  error: string
  refresh: () => void
}
export default function Files({ space, shelf, all, ready, error, refresh }: Props) {
  const [query, search] = useState('')
  const [tab, choose] = useState<View>('全部')
  const [mode, open] = useState<'link' | 'import' | 'chat' | 'plan'>()
  const [remove, ask] = useState<string>()
  const [checked, tick] = useState<Set<string>>(new Set())
  const [limit, more] = useState(60)
  const { list, outputs, pinned, fixed, produced } = shelf
  const filtered = list.filter(
    (i) =>
      (tab === '全部' ||
        (tab === '常用'
          ? pinned.has(i.key)
          : tab === '笔记'
            ? i.kind === 'note'
            : tab === '任务生成'
              ? produced.has(i.key)
              : i.kind !== 'note')) &&
      (i.title + ' ' + labels[i.kind]).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  )
  const selected = list.filter((i) => checked.has(i.key))
  const allSelected = !!filtered.length && filtered.every((item) => checked.has(item.key))
  const toggle = (keys: string[], v: boolean) => {
    const next = new Set(checked)
    keys.forEach((k) => (v ? next.add(k) : next.delete(k)))
    tick(next)
  }
  const target = selected.length ? selected : fixed
  const project = space.project.id
  const close = () => open(undefined)
  const use = (action: 'plan' | 'chat') => {
    if (!target.length) return toast('请勾选要使用的材料或固定为常用。', 'alert')
    if (target.length > selectionLimit)
      return toast('一次最多使用 ' + selectionLimit + ' 份文字资料。', 'alert')
    if (target.some((item) => !readable(item)))
      return toast('请先把白板或研读工作集生成文稿，再选择该文稿。', 'alert')
    open(action)
  }
  const available = new Set(list.map((item) => item.key))
  return (
    <section aria-label="资料与成果">
      <div className="ly-project-heading">
        <h2>
          资料与成果 <small>{ready ? list.length : '…'}</small>
        </h2>
        <div className="row wrap">
          <button className="btn sm" onClick={() => go('library', { project, newNoteRequest: id() })}>
            <FilePlus2 size={15} />
            写笔记
          </button>
          <button className="btn sm" onClick={() => open('link')} disabled={!ready}>
            <LibraryBig size={15} />
            关联作品
          </button>
          <button className="btn sm primary" onClick={() => open('import')}>
            <CirclePlus size={15} />
            添加资料
          </button>
        </div>
      </div>
      <p className="footnote">
        添加的文字保存在项目笔记中。关联已有作品时，打开的是当前原件。固定常用只影响选择，无需重复上传。
      </p>
      <div className="ly-project-bar">
        <div className="ly-project-filter" role="group" aria-label="资料分类">
          {views.map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                choose(name)
                more(60)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <Find value={query} change={search} placeholder="搜索项目资料" />
      </div>
      {!!error && (
        <div className="alert-panel">
          {error}{' '}
          <button className="text-btn" onClick={refresh}>
            重试
          </button>
        </div>
      )}
      {!ready && <Spinner />}
      {ready && !!list.length && (
        <div className="ly-project-selection">
          <label>
            <input
              type="checkbox"
              checked={allSelected}
              aria-label="全选当前筛选结果"
              disabled={!filtered.length}
              onChange={(e) =>
                toggle(
                  filtered.map((i) => i.key),
                  e.target.checked,
                )
              }
            />
            {selected.length
              ? '已选 ' + selected.length + ' 项'
              : fixed.length
                ? '常用 ' + fixed.length + ' 项'
                : '全选'}
          </label>
          {!!selected.length && (
            <button className="text-btn" onClick={() => tick(new Set())}>
              清空
            </button>
          )}
          <span className="flex-1" />
          <button className="text-btn" onClick={() => use('chat')} disabled={!target.length}>
            <MessageSquarePlus size={15} />
            带资料提问
          </button>
          <button className="text-btn" onClick={() => use('plan')} disabled={!target.length}>
            <ListChecks size={15} />
            带资料建计划
          </button>
          <button
            className="btn sm"
            disabled={!selected.length && !outputs.length}
            onClick={() =>
              deliver(
                project,
                (selected.length ? selected : outputs).map((i) => i.key),
              )
            }
          >
            <PackageOpen size={15} />
            {selected.length ? '打包所选' : '打包任务成果'}
          </button>
        </div>
      )}
      <div className="ly-project-library">
        {filtered.slice(0, limit).map((item) => {
          const src = produced.get(item.key)
          const pin = pinned.has(item.key)
          return (
            <article key={item.key}>
              <div className="ly-project-file">
                <input
                  type="checkbox"
                  checked={checked.has(item.key)}
                  aria-label={'选择 ' + item.title}
                  onChange={(e) => toggle([item.key], e.target.checked)}
                />
                <button className="ly-project-file-open" onClick={() => openItem(item)}>
                  <span className="ly-project-file-icon" data-kind={item.kind}>
                    {item.kind === 'note' ? <BookMarked size={18} /> : <FileText size={18} />}
                  </span>
                  <span>
                    <b>{item.title}</b>
                    <small>
                      {labels[item.kind]} · {when(item.updated)}
                      {src ? ' · 任务生成' : item.project === project ? ' · 项目笔记' : ' · 关联原件'}
                    </small>
                  </span>
                </button>
                {src && (
                  <IconButton
                    icon={ArrowUpRight}
                    label={'查看来源任务「' + src.title + '」'}
                    size={16}
                    onClick={() => openThread(src.thread, src.entry)}
                  />
                )}
                {readable(item) && (
                  <IconButton
                    icon={pin ? PinOff : Pin}
                    active={pin}
                    label={(pin ? '取消固定' : '固定常用') + '「' + item.title + '」'}
                    size={16}
                    onClick={() => togglePin(project, item)}
                  />
                )}
                <IconButton
                  icon={EyeOff}
                  size={16}
                  label={'从本页移除「' + item.title + '」'}
                  onClick={() => ask(remove === item.key ? undefined : item.key)}
                />
              </div>
              {remove === item.key && (
                <div className="ly-project-removal">
                  只从当前资料页移除。原件和历史对话不变，随时可重新关联。
                  <div className="row">
                    <button className="text-btn" onClick={() => ask(undefined)}>
                      取消
                    </button>
                    <button
                      className="text-btn"
                      onClick={() => {
                        unlink(project, item)
                        toggle([item.key], false)
                        ask(undefined)
                      }}
                    >
                      确认移除
                    </button>
                  </div>
                </div>
              )}
            </article>
          )
        })}
      </div>
      {filtered.length > limit && (
        <button className="text-btn" onClick={() => more(limit + 60)}>
          显示更多
        </button>
      )}
      {ready && !error && !filtered.length && (
        <div className="ly-project-blank">
          <FolderPlus size={28} />
          <b>{list.length ? '没有匹配的资料' : '把散落的资料放在这里'}</b>
          <p>
            {list.length
              ? '换个关键词或分类试试。'
              : '可以添加文件里的文字、粘贴记录，或直接关联现有作品。'}
          </p>
          {list.length ? (
            <button
              className="btn sm"
              onClick={() => {
                choose('全部')
                search('')
              }}
            >
              重置筛选
            </button>
          ) : (
            <button className="btn sm" onClick={() => open('import')}>
              <Paperclip size={15} />
              添加第一份资料
            </button>
          )}
        </div>
      )}
      {ready && !error && !!shelf.unavailable.length && (
        <div className="ly-project-removal">
          {shelf.unavailable.length} 个关联原件当前不可用，可能已移除。
          <button className="text-btn" onClick={() => clearLinks(project, shelf.unavailable)}>
            <Trash2 size={14} />
            清除失效链接
          </button>
        </div>
      )}
      {mode === 'link' && (
        <Choose items={all.filter((i) => !available.has(i.key))} project={project} close={close} />
      )}
      {mode === 'import' && (
        <LocalPicker
          items={[]}
          close={close}
          add={(files) => {
            addNotes(project, files)
            search('')
            choose('全部')
          }}
        />
      )}
      {(mode === 'chat' || mode === 'plan') && (
        <StartFromFiles items={target} project={project} mode={mode} close={close} />
      )}
    </section>
  )
}
