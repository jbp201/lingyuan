import { useState } from 'react'
import { create } from 'zustand'
import {
  BookOpen,
  Braces,
  CalendarDays,
  ChartScatter,
  FileBox,
  FileStack,
  FolderTree,
  LockKeyhole,
  MessageCircle,
  Network,
  PackageOpen,
  ScanLine,
  UsersRound,
} from 'lucide-react'
import { go, id, newChat, openPlan, openStudio, safeError, scope, show, toast, update } from '../core/app'
import { asMaterial } from '../core/material'
import { getWorkspace } from '../core/workspace'
import type { SharePayload } from '../platform/contracts'
import type { Note } from '../core/types'
import { formatBytes } from '../shared/lan'
import { Modal, Row, Spinner, errorCaption, type Glyph } from './primitives'

type Payload = { key: string; files: File[]; text: string; shared?: boolean }
const useInbox = create<{ current?: Payload }>(() => ({}))
const close = () => useInbox.setState({ current: undefined })
window.addEventListener('lingyuan:scope-leave', close)
export function intake(files: File[], text = '', shared = false) {
  if (!files.length) {
    if (text) newChat(text)
    return
  }
  useInbox.setState({ current: { key: id(), files, text, shared } })
}
export function receiveShared(payload: SharePayload) {
  const items = payload.files?.length ? payload.files : payload.file ? [payload.file] : []
  const files = items.map((f) => new File([Uint8Array.from(f.bytes)], f.name, { type: f.mime || '' }))
  intake(files, payload.text, true)
}
async function source(files: File[]) {
  return Promise.all(
    files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
  )
}
export function IncomingFiles() {
  const current = useInbox((s) => s.current)
  return current ? (
    <Intake key={current.key} text={current.text} files={current.files} shared={current.shared} />
  ) : null
}
function Intake({ files, text, shared }: Omit<Payload, 'key'>) {
  const [indices, toggle] = useState(() => new Set(files.map((_, i) => i)))
  const [problem, error] = useState('')
  const [busy, wait] = useState(false)
  const owner = scope()
  const active = files.filter((_, i) => indices.has(i))
  const first = active[0],
    single = active.length === 1
  const match = (ext: RegExp) => active.length > 0 && active.every((f) => ext.test(f.name))
  const zip = single && match(/\.zip$/i)
  const media =
    active.length > 0 &&
    active.every(
      (f) =>
        f.type === 'application/pdf' ||
        f.type.startsWith('image/') ||
        /\.(jpe?g|png|webp|avif|heic|bmp|pdf)$/i.test(f.name),
    )
  const office = match(/\.(lywork|docx|xlsx|pptx|pdf|md|txt|csv|tsv|ris|bib|bibtex)$/i)
  const code = match(
    /\.(c|h|cpp|cs|java|py|js|mjs|cjs|jsx|ts|tsx|rs|html?|svg|css|json|yaml|yml|xml|kt|swift|md|go|rb|php|vue|sql|toml)$/i,
  )
  const chat =
    active.length > 0 &&
    active.length <= 10 &&
    !zip &&
    !active.some((f) => /\.(lywork|ly3d|obj|glb|lyboard|lyvault)$/i.test(f.name))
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
        const item = await createStudioItem({ id: id(), kind: kindFromName(file.name), file: input }, owner)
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
    for (const file of active) materials.push(await asMaterial(file))
    checkScope()
    if (team) go('team', { teamRequest: { id: id(), mode: 'roles', attachments: materials, prompt: text } })
    else {
      newChat(text)
      show({ attachments: materials })
    }
  }
  const entry = (icon: Glyph, title: string, note: string, action: () => void | Promise<void>) => (
    <Row icon={icon} title={title} note={note} onClick={busy ? undefined : () => void execute(action)} />
  )
  return (
    <Modal
      title="选择打开方式"
      hint={
        '已选 ' +
        active.length +
        ' / ' +
        files.length +
        ' 份，共 ' +
        formatBytes(active.reduce((sum, f) => sum + f.size, 0))
      }
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="file-tally">
        {files.map((file, i) => (
          <label key={i}>
            <input
              type="checkbox"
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
        ))}
      </div>
      {errorCaption(problem)}
      {busy && (
        <p className="footnote">
          <Spinner /> 正在本机读取所选内容…
        </p>
      )}
      {first && (
        <div className="group-list">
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
          {(match(/\.(glb|obj|mtl|ly3d)$/i) || zip) &&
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
          {match(/\.(py|ipynb|lypy\.json|csv|tsv|xlsx)$/i) &&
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
          {chat &&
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
