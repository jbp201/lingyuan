import { useState, lazy, Suspense } from 'react'
import { ArrowRight, BookOpen, ChevronDown } from 'lucide-react'
import { id, newChat, show, update, go, toast, scope, openPlan, safeError } from '../core/app'
import { Modal, Field, Toggle, Spinner } from '../ui/primitives'
import type { WorkPlan } from '../plans/state'
import { toPlan } from '../guides/brief'
import { skillById } from '../core/skills'
import type { Cue, Transcript } from './exports/model'
import { duration } from './edit'
import { flush } from './session'
import { arrange } from './agenda'
const Editor = lazy(() => import('../plans/Editor'))

const presets = [
  {
    name: '整理会议纪要',
    role: 'meeting',
    prompt:
      '请按原发言整理会议纪要。区分讨论、明确决定、待确认事项和负责人。每项给出可回听的时间位置，没有确认的信息不要猜，数字、姓名和日期需要复核。',
  },
  {
    name: '分析访谈',
    role: 'research-team',
    prompt:
      '请按时间梳理访谈中的主题、原话与不同解释。引用短句并保留时间。明确缺口、反例和需要回听的地方，不推断发言人的身份。',
  },
  {
    name: '课堂笔记',
    role: 'tutor',
    prompt: '整理课程逻辑、核心概念和复习问题。给出重点内容的时间，忠实区分课堂原话与延伸说明。',
  },
]
export default function Send({
  record,
  rows,
  close,
}: {
  record: Transcript
  rows: Cue[]
  close: () => void
}) {
  const [template, pick] = useState(0)
  const [text, change] = useState(presets[0].prompt)
  const [names, allow] = useState(false)
  const [verified, filter] = useState(false)
  const [issue, fail] = useState('')
  const [ready, prepare] = useState<WorkPlan>()
  const [owner] = useState(scope)
  const list = rows.filter((c) => c.text.trim() && (!verified || c.verified))
  const content = list
    .map(
      (cue) =>
        '[' + duration(cue.start) + '] ' + (cue.speaker && names ? cue.speaker + '　' : '') + cue.text,
    )
    .join('\n\n')
  const valid = !!list.length && content.length <= 120000
  const makeCards = async () => {
    try {
      await flush()
      if (scope() !== owner) return
      const clips = list.map((c) => ({
        source: record.title.slice(0, 190) + ' · ' + duration(c.start),
        text: c.text,
        origin: { key: 'transcript/' + record.id, cue: c.id },
      }))
      close()
      go('study', { studyRequest: { id: id(), clips } })
    } catch (error) {
      fail(safeError(error))
    }
  }
  const actions = list.filter((c) => c.mark === 'action')
  const reviewSchedule = async () => {
    try {
      const meeting = arrange(record, actions)
      await flush()
      if (scope() === owner) {
        close()
        openPlan({ meeting })
      }
    } catch (error) {
      fail(safeError(error))
    }
  }
  const plan = async () => {
    if (!valid || !text.trim() || text.length > 430) return
    try {
      await flush()
      if (scope() !== owner) return
      const item = presets[template]
      const role = skillById(item.role)
      if (!role) return fail('请先重新选择技能。')
      prepare(
        toPlan(
          role,
          {
            topic: item.name + ' · 根据时间摘录准备交付',
            audience: template === 0 ? '组会后核对' : template === 1 ? '访谈分析' : '课后复习',
            focus: text.trim(),
            constraints: '逐项保留可回听的时刻。待核对的文字请原样标明，不补造决定、结论和负责人。',
            spec: template === 2 ? ['document', 'slides'] : ['document', 'sheet'],
            check: true,
          },
          [
            {
              id: id(),
              name: '带时间的文字摘录',
              kind: 'file',
              text: content,
              size: new Blob([content]).size,
            },
          ],
        ),
      )
    } catch {
      fail('当前文字稿未能保存，请先检查本机存储。')
    }
  }
  const send = async (local: boolean) => {
    if (!valid) return
    try {
      await flush()
      if (scope() !== owner) return
      if (local) {
        const note = {
          id: id(),
          title: record.title.slice(0, 128),
          content,
          tags: ['时间摘录'],
          created: Date.now(),
          updated: Date.now(),
        }
        update((s) => ({ notes: [note, ...s.notes] }))
        close()
        go('library', { noteId: note.id })
        toast('已保存为本机文字笔记。')
      } else {
        close()
        newChat(text.trim(), {
          mode: 'chat',
          skillId: presets[template].role,
          attachments: [
            {
              id: id(),
              kind: 'file',
              name: '带时间的文字摘录',
              text: content,
              size: new Blob([content]).size,
              reuse: false,
            },
          ],
        })
        show({ localOnly: true })
      }
    } catch {
      fail('无法保存当前文字稿，请检查可用空间。')
    }
  }
  if (ready)
    return (
      <Suspense fallback={<Spinner />}>
        <Editor fromFlow="guide" privateFirst initial={ready} close={() => prepare(undefined)} />
      </Suspense>
    )
  return (
    <Modal
      title="使用文字摘录"
      hint="音频、私人备注、责任人字段和识别分数均不带入。请特别核对正文中写明的姓名、数字和地点。"
      close={close}
      extra="lya-form"
      foot={
        <>
          <button className="btn" disabled={!valid} onClick={() => void send(true)}>
            <BookOpen size={15} />
            存笔记
          </button>
          <button
            className="btn primary"
            disabled={!valid || !text.trim()}
            onClick={() => void send(false)}
          >
            放入草稿
            <ArrowRight size={15} />
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="lya-tags">
          {presets.map((it, i) => (
            <button
              key={i}
              aria-pressed={template === i}
              onClick={() => {
                pick(i)
                change(it.prompt)
              }}
            >
              {it.name}
            </button>
          ))}
        </div>
        <Field label="提问草稿">
          <textarea rows={4} value={text} onChange={(e) => change(e.target.value)} maxLength={4000} />
        </Field>
        <div className="row spread">
          只带已核对的片段
          <Toggle label="只带已核对的片段" value={verified} onChange={filter} />
        </div>
        <div className="row spread">
          附上发言人标签
          <Toggle label="附上发言人标签" value={names} onChange={allow} />
        </div>
        <details className="lya-send-excerpt" open>
          <summary>
            核对摘录 · {list.length} 段 · {content.length.toLocaleString()} 字符 <ChevronDown size={14} />
          </summary>
          <pre>{content}</pre>
        </details>
        {!!actions.length && (
          <button type="button" className="lya-plan" onClick={() => void reviewSchedule()}>
            <span>
              <b>安排 {actions.length} 条会议待办</b>
              <small>在本机核对日期和项目，保留原句、时间、负责人和期限。需要手动确认添加。</small>
            </span>
            <ArrowRight size={15} />
          </button>
        )}
        <button type="button" className="lya-plan" disabled={!valid} onClick={() => void makeCards()}>
          <span>
            <b>做学习卡片</b>
            <small>只带正文和本机来源，保留回听位置。可选词填空或核对原句后请模型出题。</small>
          </span>
          <ArrowRight size={15} />
        </button>
        {!valid && (
          <p role="alert">
            {list.length ? '请选取更少片段。一次最多带入 12 万个字符。' : '请选择有文字的片段。'}
          </p>
        )}
        <button
          type="button"
          className="lya-plan"
          disabled={!valid || !text.trim() || text.length > 430}
          onClick={() => void plan()}
        >
          <span>
            <b>转成分步计划</b>
            <small>
              先核对摘录并暂停，再制作 {template === 2 ? 'Word 讲义和演示' : 'Word 文稿与 Excel 表格'}
            </small>
          </span>
          <ArrowRight size={15} />
        </button>
        {text.length > 430 && <small>精简到 430 字内可以创建分步计划。</small>}
        <p className="footnote">
          存笔记只保存上面的摘录。提问将打开仅本机对话的草稿，点击发送后，模型服务会收到提问和摘录，并按相应方案计费。
        </p>
        {issue && <p role="alert">{issue}</p>}
      </div>
    </Modal>
  )
}
