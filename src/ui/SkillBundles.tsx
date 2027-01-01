import { useState } from 'react'
import {
  BookOpenCheck,
  Box,
  ChartScatter,
  ChevronRight,
  ClipboardCheck,
  CloudDownload,
  GraduationCap,
  Languages,
  School,
  PanelsTopLeft,
  Orbit,
  Feather,
  Workflow,
} from 'lucide-react'
import { go, id, safeError, toast } from '../core/app'
import { skillById } from '../core/skills'
import { installBundle, type Listing } from '../catalog/market'
import { Modal, errorCaption } from './primitives'
import './skill-bundles.css'
import { generalBundles } from './general-bundles'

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
  {
    title: '论文送审',
    icon: GraduationCap,
    tone: 'indigo',
    caption: '核对学校要求、论文一致性、匿名线索和交稿安排',
    roles: ['thesis-rules', 'thesis-structure', 'blind-copy', 'defense-kit'],
  },
  {
    title: '双语精读',
    icon: Languages,
    tone: 'teal',
    caption: '整理术语、读懂长句、校勘译文与准备组会领读',
    roles: ['paper-glossary', 'sentence-lab', 'translation-review', 'reading-seminar'],
  },
  {
    title: '校园教务',
    icon: School,
    tone: 'blue',
    caption: '设计教学活动、协调场地、准备讲义和发送前的通知',
    roles: ['training-plan', 'room-planner', 'class-materials', 'cohort-message'],
  },
  {
    title: '项目交付',
    icon: PanelsTopLeft,
    tone: 'violet',
    caption: '从用户反馈细化到改动范围、验收表和维护交接单',
    roles: ['feature-brief', 'change-map', 'acceptance-table', 'release-handover'],
  },
  {
    title: '三维动作',
    icon: Orbit,
    tone: 'rose',
    caption: '为原创游戏道具设计分镜、枢轴、关键帧和交付检查',
    roles: ['motion-script', 'pivot-guide', 'clip-coach', 'game-motion-review'],
  },
  {
    title: '国风创作',
    icon: Feather,
    tone: 'amber',
    caption: '采集节令材料、解读传统意象、创作短篇和复核出处',
    roles: ['calendar-story', 'image-lexicon', 'folk-story', 'culture-proof'],
  },
  ...generalBundles,
  {
    title: '动画与展示',
    icon: Orbit,
    tone: 'teal',
    caption: '规划动作、生成 SVG、检查循环并制作互动展示页',
    roles: ['svg-blocking', 'svg-animator', 'loop-inspector', 'gallery-builder'],
  },
  {
    title: '项目检查与复测',
    icon: ClipboardCheck,
    tone: 'green',
    caption: '挑选脚本、核对结果、定位报错和修复后复测',
    roles: ['check-selector', 'script-test', 'failure-location', 'retest-change'],
  },
  {
    title: '改稿与交接',
    icon: BookOpenCheck,
    tone: 'blue',
    caption: '接续旧对话、梳理变更、追踪修订和准备交接说明',
    roles: ['recap-bridge', 'decision-ledger', 'review-map', 'version-brief'],
  },
]
type Collection = (typeof collections)[number]
const topics = new Map<string, string>()
for (const item of collections) {
  for (const id of item.roles)
    topics.set(id, [topics.get(id), item.title, item.caption].filter(Boolean).join(' '))
}
export const bundleWords = (id: string) => topics.get(id)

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
export function Bundles({ catalog, matching }: { catalog: Listing[]; matching?: Map<string, number> }) {
  const [open, pick] = useState<Collection>()
  const [expanded, expand] = useState(false)
  const available = collections.filter(
    (c) =>
      (!matching || c.roles.some((id) => matching.has(id))) &&
      listings(catalog, c).length === c.roles.length,
  )
  if (!available.length) return null
  if (matching) {
    const rank = (c: Collection) => Math.min(...c.roles.map((id) => matching.get(id) ?? Infinity))
    available.sort((a, b) => rank(a) - rank(b))
  }
  return (
    <>
      <div className="ly-bundle-heading">
        <strong>{matching ? '相关专题包' : '按任务安装'}</strong>
        {available.length > 4 && (
          <button className="text-btn" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? '收起专题包' : '全部 ' + available.length + ' 个专题包'}
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      <div className="ly-bundles">
        {available.slice(0, expanded ? available.length : 4).map((c) => {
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
