import {
  BookOpenCheck,
  ChartScatter,
  ChevronRight,
  FileStack,
  GitCompareArrows,
  Languages,
  LibraryBig,
  MessageCircle,
  Send,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { go, id, newChat, scope as activeScope, show, ui } from '../core/app'
import { reviseInChat, studioMaterial } from '../core/material'
import { startFromPaper } from '../writing/state'
import { reviewPaper } from '../exchange/host'
import { selectAnalysis } from '../core/pick-data'
import { loadAttachment } from './library'
import type { Draft } from './session'
import { Dialog, useStudio } from './shared'
import './actions.css'

interface Props {
  draft: Draft
  close: () => void
  review: () => void
  compare: () => void
}
export default function StudioActions({ draft, close, review, compare }: Props) {
  const { scope, run } = useStudio()
  const { work } = draft.read()
  const current = () =>
    activeScope() === scope && ui().page === 'studio' && draft.read().work.id === work.id
  const action = (
    Icon: LucideIcon,
    name: string,
    description: string,
    onReady: () => void | Promise<void>,
  ) => (
    <button
      type="button"
      className="lyx-action-choice"
      onClick={() => {
        close()
        run('正在准备' + name, async () => {
          await draft.flush()
          if (current()) await onReady()
        })
      }}
    >
      <span>
        <Icon size={20} />
      </span>
      <span>
        <strong>{name}</strong>
        <small>{description}</small>
      </span>
      <ChevronRight size={15} />
    </button>
  )
  return (
    <Dialog title="灵元工具" onClose={close}>
      <div className="lyx-actions-list">
        <p>当前作品 · {work.title}</p>
        {(work.kind === 'document' || work.kind === 'sheet') &&
          action(
            GitCompareArrows,
            work.kind === 'sheet' ? '对照旧表' : '对照旧稿',
            work.kind === 'sheet'
              ? '按编号核对两版表格，导出变化清单。'
              : '选本机旧稿，核对正文差异，另存 Word 修订稿。',
            compare,
          )}
        {work.kind === 'document' &&
          action(
            MessageCircle,
            '打开并排写作',
            '回到这份文稿的本机写作对话，首次使用时新建。可以只发选段，逐处选择建议。',
            () => startFromPaper(work.id, work.title),
          )}
        {work.kind === 'document' &&
          action(Send, '跨设备返修', '选一段或一章发到另一台设备，收到回稿后逐处决定是否采用。', () =>
            reviewPaper(work.id),
          )}
        {work.kind === 'sheet' &&
          action(ChartScatter, '本机分析表格', '选择数据列，在本机运行统计与绘图。', () =>
            selectAnalysis({ workbookId: work.id, fresh: true }),
          )}
        {work.kind === 'document' &&
          action(
            BookOpenCheck,
            '论文送审检查',
            '核对身份线索、审阅信息与插图，生成独立 Word 副本。',
            review,
          )}
        {work.kind === 'pdf' &&
          action(FileStack, '到 PDF 组卷编排原件', '旋转、重排和拆分页码，阅读批注留在原件。', async () => {
            const bytes = await loadAttachment(work.id, scope)
            if (!current()) return
            const file = new File([Uint8Array.from(bytes)], work.title.replace(/\.pdf$/i, '') + '.pdf', {
              type: 'application/pdf',
            })
            go('assemble', { assembleRequest: { id: id(), files: [file] } })
          })}
        {['document', 'sheet', 'slides'].includes(work.kind) &&
          action(Sparkles, '交给灵元修订副本', '准备修订要求，先看差异再确认保存。', () =>
            reviseInChat(work.id, work.title),
          )}
        {(work.kind === 'pdf' || work.kind === 'document') &&
          action(Languages, '打开双语精读', '按段对照阅读，按需翻译和校改。', () => {
            const content = draft.read().work.content
            go('bilingual', {
              bilingualRequest: {
                id: id(),
                itemId: work.id,
                page: content.kind === 'pdf' ? content.page : undefined,
              },
            })
          })}
        {action(LibraryBig, '加入知识库并提问', '建立本机索引，提问时选取相关段落。', async () => {
          const { chatAbout } = await import('../knowledge/start-chat')
          if (current()) await chatAbout(work.id, scope)
        })}
        {action(
          MessageCircle,
          '作为文字材料提问',
          '将当前作品的可读文字带到草稿，发送前可选段。',
          async () => {
            const material = await studioMaterial(work.id, work.title)
            if (!current()) return
            newChat('', { mode: 'chat' })
            show({ attachments: [{ ...material, work: undefined }] })
          },
        )}
        <small>打开工具或准备草稿不会调用模型。提交前请核对当前方案与材料范围。</small>
      </div>
    </Dialog>
  )
}
