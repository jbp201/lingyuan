import { useMemo, useState } from 'react'
import { create } from 'zustand'
import {
  BookOpen,
  AudioLines,
  GraduationCap,
  Braces,
  CalendarDays,
  Check,
  Columns2,
  ChartScatter,
  FileBox,
  FileStack,
  FileText,
  FolderTree,
  Languages,
  LockKeyhole,
  MessageCircle,
  Network,
  PackageOpen,
  Pencil,
  Plus,
  ScanLine,
  UsersRound,
  X,
} from 'lucide-react'
import {
  go,
  id,
  newChat,
  openPlan,
  openStudio,
  safeError,
  scope,
  show,
  short,
  toast,
  ui,
  update,
  useUI,
} from '../core/app'
import { asMaterial } from '../core/material'
import { getWorkspace } from '../core/workspace'
import { selectAnalysis } from '../core/pick-data'
import type { SharePayload } from '../platform/contracts'
import type { Note } from '../core/types'
import { formatBytes } from '../shared/lan'
import { IconButton, Modal, Row, Spinner, errorCaption, type Glyph } from './primitives'
import { QuickEntry, QuickSend, useQuickRecipient } from './QuickSend'
import { reviewFile } from '../exchange/host'
import { isAndroid } from '../platform'
import ShareDraft from '../mobile/share-draft'
import PocketFile from '../mobile/pocket-file'
import { formatOf } from '../mobile/pocket-file/format'

type Payload = {
  key: string
  files: File[]
  text: string
  shared?: boolean
  issue?: string
  selection?: boolean
  target?: string
}
const useInbox = create<{ current?: Payload; queue: Payload[] }>(() => ({ queue: [] }))
const dismiss = (key: string) =>
  useInbox.setState((s) => (s.current?.key === key ? { current: s.queue[0], queue: s.queue.slice(1) } : s))
window.addEventListener('lingyuan:scope-leave', () => useInbox.setState({ current: undefined, queue: [] }))
export function intake(
  files: File[],
  text = '',
  shared = false,
  issue?: string,
  selection = false,
  target?: string,
) {
  if (!files.length && !text.trim() && !issue) return
  const batch = { key: id(), files, text, shared, issue, selection, target }
  useInbox.setState((s) => (s.current ? { queue: [...s.queue, batch] } : { current: batch }))
}
export async function openDelivered(
  owner: string,
  name: string,
  mime: string | undefined,
  bytes: Uint8Array,
) {
  if (scope() !== owner) throw new Error('资料空间已变化，请重新选择文件。')
  if (/\.ly(?:task|proof)\.json$/i.test(name)) {
    reviewFile(new File([Uint8Array.from(bytes)], name, { type: mime || 'application/json' }))
  } else if (/\.lywork$/i.test(name)) {
    const { restoreStudioItem } = await import('../studio/transfer')
    if (scope() !== owner) return
    const item = await restoreStudioItem(bytes, owner)
    if (scope() === owner) openStudio({ kind: item.kind, itemId: item.id })
  } else {
    intake(
      [new File([Uint8Array.from(bytes)], name, { type: mime || 'application/octet-stream' })],
      '',
      true,
    )
  }
}
export function receiveShared(payload: SharePayload) {
  const items = payload.files?.length ? payload.files : payload.file ? [payload.file] : []
  const files = items.map(
    (f) =>
      new File([Uint8Array.from(f.bytes)], f.name, {
        type: f.mime || '',
        lastModified: f.modified ?? Date.now(),
      }),
  )
  intake(
    files,
    payload.text,
    items.some((f) => f.modified == null),
    payload.issue,
    payload.selection,
    payload.target,
  )
}
async function source(files: File[]) {
  return Promise.all(
    files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
  )
}
export function IncomingFiles() {
  const { current, queue } = useInbox()
  useQuickRecipient()
  if (!current) return null
  const { key, ...payload } = current
  const props = { ...payload, after: queue.length, close: () => dismiss(key) }
  if (!payload.files.length && !payload.text.trim() && payload.issue)
    return (
      <Modal
        key={key}
        title={payload.selection ? '没有收到选中的文字' : '无法打开分享内容'}
        small
        close={props.close}
        hint={
          (payload.selection
            ? '请回到来源应用重新选中文字，再选择「交给灵元」。'
            : '请回到来源应用重新选择文件。') + queueHint(queue.length)
        }
        foot={
          <button className="btn primary" onClick={props.close}>
            {queue.length ? '查看下一批' : '知道了'}
          </button>
        }
      >
        {errorCaption(payload.issue)}
      </Modal>
    )
  return current.files.length ? <Intake key={key} {...props} /> : <SharedText key={key} {...props} />
}
type IntakeProps = Omit<Payload, 'key'> & { after: number; close: () => void }
const queueHint = (n: number) => (n ? ' · 还有 ' + n + ' 批待处理' : '')
function SharedText({ text: initial, issue, selection, target, after, close }: IntakeProps) {
  const [text, edit] = useState(initial)
  const [route, send] = useState(target)
  const existing = useUI(
    (s) => s.page === 'thread' || (s.page === 'home' && !!(s.draft.trim() || s.attachments.length)),
  )
  const act = (fn: () => void) => {
    fn()
    close()
  }
  if (route !== undefined)
    return (
      <QuickSend
        target={route}
        text={text}
        files={[]}
        issue={issue}
        after={after}
        back={(_, remaining, queued) => {
          if (queued) close()
          else {
            edit(remaining)
            send(undefined)
          }
        }}
      />
    )
  return (
    <Modal
      title={selection ? '接收选中的文字' : '接收分享的文字'}
      hint={
        (selection
          ? '原文保持不变。先核对文字，再选择去处，不会自动发送。'
          : '先检查内容，再选择去处。不会自动发送') + queueHint(after)
      }
      close={close}
    >
      {issue && errorCaption(issue)}
      <textarea
        className="input ly-intake-text"
        aria-label={selection ? '选中的文字' : '分享的文字'}
        rows={6}
        value={text}
        onChange={(e) => edit(e.currentTarget.value)}
      />
      {!!text.trim() && (
        <div className="ly-selected-prompts" role="group" aria-label="准备一份提问草稿">
          {[
            ['解释', '用通俗的中文解释这段文字，列出关键概念及理解时要注意的前提。'],
            ['校对', '校对下文，保留事实、数字和含义。给出修改后的版本，并单列需要我核实的地方。'],
            ['整理待办', '从原文中提取待办，逐条列出负责人、截止时间和依据。原文没有说明的请标为待确认。'],
          ].map(([name, prompt]) => (
            <button key={name} onClick={() => act(() => newChat(prompt + '\n\n' + text))}>
              {name}
            </button>
          ))}
          <small>点选后先生成草稿</small>
        </div>
      )}
      {isAndroid && !!text.trim() && <ShareDraft text={text} close={close} />}
      {!!text.trim() && (
        <div className="group-list">
          <QuickEntry open={() => send('')} />
          {!isAndroid && existing && (
            <Row
              icon={Plus}
              title="追加到当前输入框"
              note="保留正在编辑的草稿与附件"
              onClick={() => act(() => show({ draft: [ui().draft, text].filter(Boolean).join('\n\n') }))}
            />
          )}
          {!isAndroid && (
            <Row
              icon={MessageCircle}
              title="另起对话"
              note="先存成草稿，确认后再发送"
              onClick={() => act(() => newChat(text))}
            />
          )}
          <Row
            icon={FileText}
            title="保存为笔记"
            note="在资料笔记中整理或摘录"
            onClick={() =>
              act(() => {
                const note: Note = {
                  id: id(),
                  title: short(text.split('\n').find((l) => l.trim()) || '分享的文字', 48),
                  content: text,
                  created: Date.now(),
                  updated: Date.now(),
                  tags: ['分享'],
                }
                update((s) => ({ notes: [note, ...s.notes] }))
                go('library', { noteId: note.id })
              })
            }
          />
          <Row
            icon={Languages}
            title="双语精读"
            note="逐段对照与校改，确认后才会调用模型"
            onClick={() =>
              act(() => go('bilingual', { bilingualRequest: { id: id(), text, title: short(text, 32) } }))
            }
          />
          <Row
            icon={CalendarDays}
            title="记录为待办"
            note="在日程里核对标题、说明与截止日期"
            onClick={() => act(() => openPlan({ title: short(text.split('\n')[0] || text, 60), text }))}
          />
          <Row
            icon={BookOpen}
            title="打开为文稿"
            note="编辑或导出为 Word、PDF"
            onClick={() => act(() => openStudio({ kind: 'document', text, title: short(text, 32) }))}
          />
        </div>
      )}
    </Modal>
  )
}
function Intake({ files: sources, text: initial, shared, issue, target, after, close }: IntakeProps) {
  const [files, setFiles] = useState(sources)
  const [route, send] = useState(target)
  const [text, edit] = useState(initial)
  const [renaming, rename] = useState<number>()
  const [name, setName] = useState('')
  const [indices, toggle] = useState(() => new Set(files.map((_, i) => i)))
  const [problem, error] = useState('')
  const [opening, wait] = useState(false)
  const [draftBusy, lockDraft] = useState(false)
  const busy = opening || draftBusy
  const owner = scope()
  const saveName = () => {
    const proposed = name.trim()
    if (renaming === undefined) return
    if (
      !proposed ||
      proposed.length > 230 ||
      /[\\/<>:"|?*\u0000-\u001f]/.test(proposed) ||
      /[. ]$/.test(proposed)
    ) {
      error('请填写有效的文件名，并保留正确的扩展名。')
      return
    }
    setFiles(
      files.map((f, i) =>
        i === renaming ? new File([f], proposed, { type: f.type, lastModified: f.lastModified }) : f,
      ),
    )
    rename(undefined)
    error('')
  }
  const active = useMemo(() => files.filter((_, i) => indices.has(i)), [files, indices])
  if (route !== undefined)
    return (
      <QuickSend
        target={route}
        text={text}
        files={active}
        issue={issue}
        after={after}
        back={(sent, remaining) => {
          const keep = files.filter((file) => !sent.has(file))
          if (!keep.length && !remaining.trim()) {
            close()
            return
          }
          setFiles(keep)
          toggle(new Set(keep.flatMap((file, index) => (active.includes(file) ? [index] : []))))
          edit(remaining)
          send(undefined)
        }}
      />
    )
  if (!files.length) return <SharedText files={[]} text={text} issue={issue} after={after} close={close} />
  const first = active[0],
    single = active.length === 1
  const preview = isAndroid && single ? formatOf(first) : undefined
  const match = (ext: RegExp) => active.length > 0 && active.every((f) => ext.test(f.name))
  const zip = single && match(/\.zip$/i)
  const compare =
    active.length === 2 &&
    match(/\.(txt|md|markdown|tex|pdf|docx|xlsx|pptx|csv|tsv|yaml|xml|css|html|ts|js|py|log)$/i)
  const formFile = single && match(/\.lytask\.json$/i)
  const cards = single && match(/\.(lycards\.json|tsv|csv|xlsx)$/i)
  const proofFile = single && match(/\.lyproof\.json$/i)
  const forListening =
    single && match(/\.(wav|m4a|aac|mp3|opus|weba|webm|mp4|mov|flac|ogg|srt|vtt|lytranscript\.json)$/i)
  const media =
    active.length > 0 &&
    active.every(
      (f) =>
        !(isAndroid && (formatOf(f) === 'svg' || /^image\/svg\+xml\b/i.test(f.type))) &&
        (f.type === 'application/pdf' ||
          f.type.startsWith('image/') ||
          /\.(jpe?g|png|webp|avif|heic|bmp|pdf)$/i.test(f.name)),
    )
  const office =
    match(/\.(lywork|docx|xlsx|pptx|pdf|md|markdown|txt|csv|tsv|ris|bib|bibtex|json)$/i) &&
    !active.some((f) => /\.ly(3d|py|task|proof|cards|transcript)\.json$/i.test(f.name))
  const code = match(
    /\.(c|h|cpp|cs|java|py|js|mjs|cjs|jsx|ts|tsx|rs|html?|svg|css|json|yaml|yml|xml|kt|swift|md|go|rb|php|vue|sql|toml)$/i,
  )
  const chat =
    active.length > 0 &&
    active.length <= 10 &&
    !zip &&
    !match(/\.(wav|m4a|aac|mp3|opus|weba|webm|mp4|mov|flac|ogg)$/i) &&
    !active.some((f) => /\.(lywork|ly3d(?:\.json)?|lypy(?:\.json)?|obj|glb|lyboard|lyvault)$/i.test(f.name))
  const execute = async (fn: () => void | Promise<void>) => {
    wait(true)
    error('')
    try {
      await fn()
      close()
    } catch (e) {
      error(safeError(e))
    } finally {
      wait(false)
    }
  }
  function checkScope() {
    if (scope() !== owner) throw new Error('当前账号已变化，请重新选择材料。')
  }
  async function officeFiles() {
    const [{ createStudioItem }, { kindFromName }] = await Promise.all([
      import('../studio/library'),
      import('../studio/ingest'),
    ])
    let stored = 0
    for (const file of active) {
      checkScope()
      try {
        const [input] = await source([file])
        const item = /\.lywork$/i.test(file.name)
          ? await (await import('../studio/transfer')).restoreStudioItem(input.bytes, owner)
          : await createStudioItem({ id: id(), kind: kindFromName(file.name), file: input }, owner)
        stored++
        checkScope()
        if (single) openStudio({ kind: item.kind, itemId: item.id })
      } catch (e) {
        if (stored) toggle(new Set([...indices].sort((a, b) => a - b).slice(stored)))
        throw new Error('已导入 ' + stored + ' 份。' + file.name + ' · ' + safeError(e))
      }
    }
    if (!single) {
      openStudio()
      toast('已添加 ' + stored + ' 份作品')
    }
  }
  const talk = async (team: boolean) => {
    const materials = []
    for (const file of active) materials.push(await asMaterial(file, !team))
    checkScope()
    if (team) go('team', { teamRequest: { id: id(), mode: 'roles', attachments: materials, prompt: text } })
    else {
      newChat(text)
      show({ attachments: materials })
    }
  }
  const entry = (icon: Glyph, title: string, note: string, action: () => void | Promise<void>) => (
    <Row
      icon={icon}
      title={title}
      note={note}
      onClick={busy || renaming !== undefined ? undefined : () => void execute(action)}
    />
  )
  return (
    <Modal
      title="选择打开方式"
      headerControls={
        isAndroid &&
        files.length >= 3 && (
          <button
            type="button"
            className="text-btn"
            style={{ minWidth: 44, minHeight: 44, borderRadius: 8 }}
            disabled={busy || renaming !== undefined}
            onClick={() => {
              toggle(new Set(active.length === files.length ? [] : files.map((_, i) => i)))
              error('')
            }}
          >
            {active.length === files.length ? '取消全选' : '全选'}
          </button>
        )
      }
      hint={
        '已选 ' +
        active.length +
        ' / ' +
        files.length +
        ' 份，共 ' +
        formatBytes(active.reduce((sum, f) => sum + f.size, 0)) +
        queueHint(after)
      }
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="file-tally">
        {files.map((file, i) => (
          <div key={i} className="ly-intake-file">
            <label>
              <input
                type="checkbox"
                aria-label={
                  isAndroid
                    ? file.name + (indices.has(i) ? '，已选择' : '，未选择') + '，' + formatBytes(file.size)
                    : undefined
                }
                checked={indices.has(i)}
                disabled={busy}
                onChange={() => {
                  const next = new Set(indices)
                  if (next.has(i)) next.delete(i)
                  else next.add(i)
                  toggle(next)
                  error('')
                }}
              />
              <span>{file.name}</span>
              <small>{formatBytes(file.size)}</small>
            </label>
            <IconButton
              icon={Pencil}
              label={'修改副本名称 ' + file.name}
              size={15}
              disabled={busy}
              onClick={() => {
                rename(i)
                setName(file.name)
                error('')
              }}
            />
          </div>
        ))}
      </div>
      {renaming !== undefined && (
        <div className="ly-intake-rename">
          <p>只修改这份副本的名称。文件格式和原件不变。</p>
          <div className="row">
            <input
              className="input"
              aria-label="打开时使用的文件名"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                if (e.key === 'Enter') saveName()
                if (e.key === 'Escape') {
                  e.preventDefault()
                  rename(undefined)
                  error('')
                }
              }}
            />
            <IconButton icon={Check} label="采用名称" onClick={saveName} />
            <IconButton
              icon={X}
              label="取消改名"
              onClick={() => {
                rename(undefined)
                error('')
              }}
            />
          </div>
        </div>
      )}
      {text.trim() && (
        <details className="ly-intake-note">
          <summary>查看随附文字 · {text.length} 字符</summary>
          <p>{text}</p>
        </details>
      )}
      {issue && errorCaption(issue)}
      {errorCaption(problem)}
      {opening && (
        <p className="footnote">
          <Spinner /> 正在本机读取所选内容…
        </p>
      )}
      {preview && (
        <PocketFile
          file={first}
          kind={preview}
          caption={text}
          disabled={busy || renaming !== undefined}
          closeBatch={close}
        />
      )}
      {isAndroid && first && (chat || active.length > 10) && (
        <ShareDraft
          files={active}
          text={text}
          disabled={busy || renaming !== undefined}
          lock={lockDraft}
          close={close}
        />
      )}
      {first && (
        <div className="group-list">
          {!busy && renaming === undefined && <QuickEntry open={() => send('')} />}
          {compare &&
            entry(Columns2, '文字对照', '把两份材料按顺序放入原稿和修改稿，可在对照前交换。', () => {
              go('tools', {
                currentTool: 'compare',
                compareRequest: { id: id(), files: [first, active[1]] },
              })
            })}
          {forListening &&
            entry(AudioLines, '录音整理', '在本机打开音轨或字幕，检查后再开始转写。', () =>
              go('listen', { listenRequest: { id: id(), file: first } }),
            )}
          {cards &&
            entry(GraduationCap, '导入学习卡片', '核对问题和答案，选好条目后建立新卡组。', () =>
              go('study', { studyRequest: { id: id(), file: first } }),
            )}
          {formFile &&
            entry(FileStack, '核对任务模板', '检查固定要求和填空，再决定是否另存到技能市场。', () =>
              reviewFile(first),
            )}
          {proofFile &&
            entry(BookOpen, '查看返修单', '在本机打开选段或比对回稿。核对前不会修改原文。', () =>
              reviewFile(first),
            )}
          {single &&
            match(/\.lyvault$/i) &&
            entry(LockKeyhole, '打开加密备份', '在本机输入口令，预览后再导入', () =>
              go('vault', { vaultFile: first }),
            )}
          {single &&
            (match(/\.(ics|ical)$/i) || first.type === 'text/calendar') &&
            entry(CalendarDays, '日程与待办', '预览日历文件，选中需要的事项再导入', async () => {
              const [file] = await source([first])
              checkScope()
              openPlan({ file })
            })}
          {entry(FolderTree, '文件整理', '分类、重命名、去重与导出清单，原文件不变', () =>
            go('organize', {
              organizeRequest: { id: id(), files: active, source: shared ? 'shared' : 'picked' },
            }),
          )}
          {media &&
            entry(ScanLine, '随手扫描', '校正图片、选取 PDF 页面或提取文字', () =>
              go('scan', { scanRequest: { id: id(), files: active } }),
            )}
          {single &&
            match(/\.(txt|md|markdown|docx|pdf)$/i) &&
            entry(Languages, '双语精读', '先在本机选取段落，再决定是否翻译', () =>
              go('bilingual', { bilingualRequest: { id: id(), file: first } }),
            )}
          {match(/\.pdf$/i) &&
            entry(FileStack, 'PDF 组卷', '合并、提取、旋转与重排原始页面', () =>
              go('assemble', { assembleRequest: { id: id(), files: active } }),
            )}
          {office &&
            entry(
              BookOpen,
              '科研办公',
              single ? '保存可编辑副本或阅读 PDF' : '分别保存到作品列表',
              officeFiles,
            )}
          {zip &&
            entry(PackageOpen, '恢复成果包', '核对内容后选择要恢复的文件', () =>
              go('transfer', { archive: first }),
            )}
          {single &&
            match(/\.lyboard$/i) &&
            entry(Network, '打开图解白板', '保留节点与连线，可继续编辑', async () => {
              const content = await first.text()
              checkScope()
              go('board', { boardRequest: { id: id(), text: content } })
            })}
          {(match(/\.(glb|obj|mtl|ly3d|ly3d\.json)$/i) || zip) &&
            entry(FileBox, '打开三维场景', '选择 GLB、OBJ 和材质文件或场景包', async () => {
              const { openFiles, disposeImports } = await import('../creative/io')
              const { saveScene, newScene } = await import('../creative/library')
              const opened = await openFiles(active)
              try {
                checkScope()
                const item = await saveScene(owner, newScene(opened.scene))
                checkScope()
                go('creative', { creativeRequest: { id: id(), projectId: item.id } })
              } finally {
                disposeImports(opened.imports)
              }
            })}
          {single &&
            match(/\.(csv|tsv|xlsx)$/i) &&
            entry(ChartScatter, '本机分析表格', '预览和选择分析列，原始数据留在本机', () =>
              selectAnalysis({ file: first, fresh: true }),
            )}
          {match(/\.(py|ipynb|lypy|lypy\.json|csv|tsv|xlsx)$/i) &&
            entry(ChartScatter, 'Python 实验室', '先检查内容，点击运行才会执行脚本', async () => {
              const files = await source(active)
              checkScope()
              go('python', { pythonRequest: { id: id(), files } })
            })}
          {(code || zip) &&
            entry(Braces, '编程工作台', '在独立本机沙盒中打开项目', async () => {
              const ws = await getWorkspace()
              if (zip) await ws.importZip(first)
              else {
                const files = await Promise.all(
                  active.map(async (f) => ({ path: f.name, text: await f.text() })),
                )
                checkScope()
                await ws.fromFiles(first.name.split('.')[0], files)
              }
              checkScope()
              go('code')
            })}
          {!isAndroid &&
            chat &&
            entry(MessageCircle, '带入对话', '所选材料会填入草稿，发送前仍可修改', () => talk(false))}
          {chat && entry(UsersRound, '团队协作', '让多个模型或角色对照同一份材料', () => talk(true))}
          {match(/\.(txt|md|tex|docx|xlsx|pptx|csv|tsv|pdf)$/i) &&
            entry(FileStack, '添加到资料笔记', '读取可选择的文字，每个文件一个笔记', async () => {
              const items: Note[] = []
              for (const f of active) {
                const item = await asMaterial(f)
                if (!item.text) throw new Error('文稿没有可读取的文字')
                items.push({
                  id: id(),
                  title: f.name,
                  content: item.text,
                  created: Date.now(),
                  updated: Date.now(),
                  tags: ['导入'],
                  source: f.name,
                })
              }
              checkScope()
              update((s) => ({ notes: [...items, ...s.notes] }))
              go('library')
            })}
        </div>
      )}
      <small className="footnote">
        选择不同类型的文件时，可先取消部分勾选。只在你主动发送时才会提交给模型。
      </small>
    </Modal>
  )
}
