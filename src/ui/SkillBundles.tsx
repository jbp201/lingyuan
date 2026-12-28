import { useState } from 'react'
import {
  BookOpenCheck,
  Box,
  ChartScatter,
  ChevronRight,
  ClipboardCheck,
  CloudDownload,
  Workflow,
} from 'lucide-react'
import { go, id, safeError, toast } from '../core/app'
import { skillById } from '../core/skills'
import { installBundle, type Listing } from '../catalog/market'
import { Modal, errorCaption } from './primitives'
import './skill-bundles.css'

const collections = [
  {
    title: '论文与综述',
    icon: BookOpenCheck,
    tone: 'indigo',
    caption: '文献筛查、证据提取、论证核对和中英摘要',
    roles: ['screening-librarian', 'evidence-grid', 'claims-editor', 'bilingual-abstract'],
  },
  {
    title: '统计与复现',
    icon: ChartScatter,
    tone: 'teal',
    caption: '数据字典、研究设计、结果复核和复现说明',
    roles: ['codebook-editor', 'study-design', 'results-audit', 'reproduction-guide'],
  },
  {
    title: '日常办公',
    icon: ClipboardCheck,
    tone: 'blue',
    caption: '跟踪会议行动、编写手册、整理报销和审阅汇报',
    roles: ['meeting-actions', 'instructions-writer', 'expense-index', 'brief-review'],
  },
  {
    title: '游戏与产品',
    icon: Box,
    tone: 'rose',
    caption: '移动交互、道具设定、模型检查和版本说明',
    roles: ['mobile-spec', 'game-prop-sheet', 'mesh-delivery', 'release-notes'],
  },
]
type Collection = (typeof collections)[number]
function installable(item: Listing) {
  const old = skillById(item.id)
  return !old || (old.source === 'catalog' && (old.version ?? 0) < item.version)
}
const conflict = (item: Listing) => {
  const existing = skillById(item.id)
  return existing && existing.source !== 'catalog'
}
const listings = (items: Listing[], c: Collection) =>
  c.roles.flatMap((key) => items.filter((item) => item.id === key))
export function Bundles({ catalog }: { catalog: Listing[] }) {
  const [open, pick] = useState<Collection>()
  const available = collections.filter((c) => listings(catalog, c).length === c.roles.length)
  if (!available.length) return null
  return (
    <>
      <div className="ly-bundles">
        {available.map((c) => {
          const items = listings(catalog, c)
          const ready = items.filter((item) => !installable(item) && !conflict(item)).length
          const Icon = c.icon
          return (
            <button key={c.title} onClick={() => pick(c)}>
              <span className={'tone ' + c.tone}>
                <Icon size={19} />
              </span>
              <span>
                <strong>{c.title}</strong>
                <small>{ready === items.length ? '已就绪' : items.length + ' 项技能'}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          )
        })}
      </div>
      {open && <ChooseBundle group={open} skills={listings(catalog, open)} close={() => pick(undefined)} />}
    </>
  )
}
function ChooseBundle({
  group,
  skills,
  close,
}: {
  group: Collection
  skills: Listing[]
  close: () => void
}) {
  const [keys, set] = useState(() => skills.filter((item) => !conflict(item)).map((s) => s.id))
  const [error, issue] = useState('')
  const selected = skills.filter((s) => keys.includes(s.id))
  const count = selected.filter(installable).length
  const apply = (compose: boolean) => {
    try {
      const n = installBundle(selected)
      close()
      if (compose) {
        go('workflow', {
          flowDraft: {
            id: id(),
            title: group.title + '流程',
            description: selected.map((s) => s.name).join(' · '),
            steps: selected.map((item) => ({
              id: id(),
              role: item.id,
              title: item.name,
              task: item.description + ' 请结合输入材料和前一步已核对的结果。缺失内容单独列出。',
            })),
          },
        })
      }
      toast(n ? '已安装或更新 ' + n + ' 个技能。' : '所选技能可用。')
    } catch (e) {
      issue(safeError(e))
    }
  }
  return (
    <Modal
      title={group.title + '技能包'}
      hint={group.caption}
      close={close}
      foot={
        <>
          <button className="btn" disabled={!selected.length} onClick={() => apply(true)}>
            <Workflow size={15} />
            编排工作流
          </button>
          <button className="btn primary" disabled={!count} onClick={() => apply(false)}>
            <CloudDownload size={15} />
            {count ? '安装 ' + count + ' 项' : '已就绪'}
          </button>
        </>
      }
    >
      <div className="ly-pack-items">
        {skills.map((item) => {
          const local = conflict(item)
          return (
            <section key={item.id}>
              <label>
                <input
                  aria-label={item.name}
                  type="checkbox"
                  disabled={local}
                  checked={keys.includes(item.id)}
                  onChange={(e) =>
                    set(e.target.checked ? [...keys, item.id] : keys.filter((k) => k !== item.id))
                  }
                />
                <b>{item.name}</b>
                <small>
                  {local ? '已有同名个人技能' : installable(item) ? 'v' + item.version : '已安装'}
                </small>
              </label>
              <p>{item.description}</p>
              <details>
                <summary>查看指令和示例</summary>
                <p>{item.system}</p>
                <ul>
                  {item.examples.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </details>
            </section>
          )
        })}
      </div>
      <p className="footnote">
        编排工作流会先安装所选技能，再打开可编辑草稿。运行前可以修改每一步的要求和模型。只安装不会调用模型或产生模型费用。
      </p>
      {errorCaption(error)}
    </Modal>
  )
}
