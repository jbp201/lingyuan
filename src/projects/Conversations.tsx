import { maskText } from '../shared/credential-preview'
import { lazy, Suspense, useState } from 'react'
import {
  ArrowRight,
  CornerDownRight,
  FolderInput,
  ListChecks,
  LockKeyhole,
  MessageCircle,
  Plus,
  Unlink,
} from 'lucide-react'
import { newChat, newest, openThread, short, toast, useData, warn, when } from '../core/app'
import { busy } from '../core/runner'
import { pendingQuestion } from '../core/questions'
import type { Thread } from '../core/types'
import { latestPlan } from '../plans/state'
import { usePlanJobs } from '../plans/actions'
import { Confirm, IconButton, Modal, Spinner } from '../ui/primitives'
import { moveChat } from '../core/move-space'
import { Find } from './Files'
import type { Space } from './model'

const PlanEditor = lazy(() => import('../plans/Editor'))
export function ThreadLine({ thread, remove }: { thread: Thread; remove?: () => void }) {
  const entry = busy(thread)
  const active = latestPlan(thread)
  const running = usePlanJobs((s) => !!s.active[thread.id])
  const question = pendingQuestion(entry)
  const badge = thread.sourceUnavailable
    ? '已停止共享'
    : question
      ? '待补答'
      : entry?.approval
        ? '待审批'
        : entry || running
          ? '进行中'
          : thread.archived
            ? '归档'
            : active
              ? '待继续'
              : ''
  const last = thread.entries.findLast((m) => m.text && !m.plan)
  const summary = active
    ? active.summary.finished + ' / ' + active.summary.total + ' 步 · ' + active.summary.next?.step.title
    : short(maskText(last?.text || thread.title), 94)
  return (
    <div className="ly-project-thread">
      <button
        onClick={() => openThread(thread.id, entry?.id || (!thread.archived ? active?.origin : undefined))}
      >
        <span className="ly-project-mini">
          {active ? <ListChecks size={17} /> : <MessageCircle size={17} />}
        </span>
        <span>
          <b>
            {thread.private && <LockKeyhole size={12} aria-label="仅本机" />}
            {thread.title}
          </b>
          <small>{summary}</small>
        </span>
        <span>
          {badge && <em data-hot={!!(question || entry?.approval)}>{badge}</em>}
          <time>{when(thread.updated)}</time>
        </span>
      </button>
      {remove && (
        <IconButton
          label={'移出项目「' + thread.title + '」'}
          icon={Unlink}
          size={15}
          disabled={!!entry || running}
          onClick={remove}
        />
      )}
    </div>
  )
}

function ImportThread({ space, close }: { space: Space; close: () => void }) {
  const threads = useData((s) => s.threads)
  const [filter, change] = useState('')
  const [limit, more] = useState(50)
  const list = newest(
    threads.filter(
      (t) =>
        !t.origin &&
        !t.project &&
        !t.archived &&
        !busy(t) &&
        t.title.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
    ),
  )
  return (
    <Modal
      title="加入已有对话"
      hint="选择尚未关联项目的本机对话。之后的请求将带上项目目标，未固定方案的对话会跟随项目默认方案。"
      close={close}
      extra="ly-project-modal"
    >
      <Find value={filter} change={change} placeholder="搜索未归属项目的对话" />
      <div className="ly-project-choose">
        {!list.length && <p className="footnote">暂无符合条件的空闲对话。</p>}
        {list.slice(0, limit).map((item) => (
          <button
            key={item.id}
            onClick={() => {
              try {
                moveChat(item, space.project.id)
                toast('已加入项目「' + space.project.title + '」')
                close()
              } catch (e) {
                warn(e)
              }
            }}
          >
            <MessageCircle size={16} />
            <span>
              <b>{item.title}</b>
              <small>
                {item.private ? '仅本机 · ' : ''}
                {when(item.updated)} · {item.entries.length} 条消息
              </small>
            </span>
            <ArrowRight size={15} />
          </button>
        ))}
        {list.length > limit && (
          <button className="text-btn" onClick={() => more(limit + 50)}>
            更多对话
          </button>
        )}
      </div>
    </Modal>
  )
}

export default function Conversations({ space }: { space: Space }) {
  const [mode, pick] = useState<'plan' | 'attach'>()
  const [remove, confirm] = useState<Thread>()
  const [query, search] = useState('')
  const [limit, more] = useState(50)
  const [tab, choose] = useState('最近')
  const project = space.project.id
  const list = space.chats
    .filter((t) => {
      if (tab === '归档' ? !t.archived : t.archived) return false
      if (tab === '任务计划' && !t.entries.some((e) => e.plan)) return false
      if (tab === '待处理' && !busy(t) && !latestPlan(t)) return false
      const key = query.trim().toLocaleLowerCase()
      return (
        !key ||
        t.title.toLocaleLowerCase().includes(key) ||
        t.entries.some(
          (e) =>
            e.text.toLocaleLowerCase().includes(key) ||
            e.plan?.steps.some((s) => s.title.toLocaleLowerCase().includes(key)),
        )
      )
    })
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  return (
    <section>
      <div className="ly-project-heading">
        <h2>
          任务与对话 <small>{space.chats.length}</small>
        </h2>
        <div className="row wrap">
          <button className="btn sm" onClick={() => pick('attach')}>
            <FolderInput size={15} />
            加入已有对话
          </button>
          <button className="btn sm" onClick={() => pick('plan')}>
            <ListChecks size={15} />
            新建任务计划
          </button>
          <button className="btn sm primary" onClick={() => newChat('', { project })}>
            <Plus size={15} />
            新建项目对话
          </button>
        </div>
      </div>
      <div className="ly-project-bar">
        <div className="ly-project-filter" role="group" aria-label="项目任务筛选">
          {['最近', '待处理', '任务计划', '归档'].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                choose(name)
                more(50)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <Find value={query} change={search} placeholder="搜索对话或计划步骤" />
      </div>
      <div className="ly-project-list">
        {list.slice(0, limit).map((t) => (
          <ThreadLine key={t.id} thread={t} remove={() => confirm(t)} />
        ))}
      </div>
      {list.length > limit && (
        <button className="btn sm" onClick={() => more(limit + 50)}>
          显示更多
        </button>
      )}
      {!list.length && (
        <div className="ly-project-blank">
          <MessageCircle size={25} />
          <b>{space.chats.length ? '没有匹配的对话' : '开启这个项目的第一条对话'}</b>
          <p>项目目标会自动带入，材料由你选择。</p>
          <button className="text-btn" onClick={() => newChat('', { project })}>
            开始对话 <CornerDownRight size={14} />
          </button>
        </div>
      )}
      {mode === 'attach' && (
        <ImportThread
          space={space}
          close={() => {
            pick(undefined)
            search('')
            choose('最近')
          }}
        />
      )}
      {mode === 'plan' && (
        <Suspense fallback={<Spinner />}>
          <PlanEditor project={project} close={() => pick(undefined)} />
        </Suspense>
      )}
      {remove && (
        <Confirm
          title="从项目移出这条对话？"
          close={() => confirm(undefined)}
          action="移出项目"
          confirm={() => moveChat(remove)}
        >
          「{remove.title}
          」仍可在任务中心找到。移出后新请求不再带入项目目标，未单独指定的方案会跟随全局默认。已产生的内容、调用记录和原件保留。
        </Confirm>
      )}
    </section>
  )
}
