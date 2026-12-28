import { lazy, Suspense, useState } from 'react'
import {
  CalendarDays,
  BookOpenText,
  FileText,
  Folder,
  FolderOpen,
  GraduationCap,
  Layers3,
  LayoutGrid,
  Link2,
  LockKeyhole,
  MessageSquare,
  Monitor,
  MonitorSmartphone,
  Palette,
  Activity,
  PenLine,
  Plus,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react'
import {
  data,
  go,
  id,
  newChat,
  openPlan,
  newest,
  openThread,
  short,
  show,
  update,
  useData,
  useUI,
  when,
} from '../core/app'
import { useAccount, useBinding, bindingProblem } from '../core/models'
import type { Project, Theme } from '../core/types'
import { modeLabels } from '../core/runner'
import { IdentityRow, LogoutRow } from './Accounts'
import { Confirm, Empty, Field, IconButton, Modal, Page, Row } from './primitives'
import { PresenceSettings } from './Presence'
import { DownloadBox } from './Download'
import { clientVersion } from '../catalog/release'
const TaskUsage = lazy(() => import('./TaskUsage'))
const Diagnostics = lazy(() => import('./Diagnostics'))

export function Projects() {
  const { projects, threads, notes, bindings } = useData()
  const snapshot = useAccount((s) => s.snapshot)
  const [draft, setDraft] = useState<Project>()
  const [costs, account] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [open, setOpen] = useState<string | undefined>(useUI.getState().project)
  const current = projects.find((i) => i.id === open)
  const newItem = () =>
    setDraft({ id: id(), title: '', goal: '', color: 'indigo', created: Date.now(), updated: Date.now() })
  const save = () => {
    if (!draft?.title.trim()) return
    update((s) => ({
      projects: [
        { ...draft, title: draft.title.trim(), updated: Date.now() },
        ...s.projects.filter((p) => p.id !== draft.id),
      ],
    }))
    setDraft(undefined)
    setOpen(draft.id)
  }
  const remove = () => {
    if (!current) return
    update((s) => ({
      projects: s.projects.filter((t) => t.id !== current.id),
      threads: s.threads.map((t) =>
        t.project === current.id
          ? { ...t, project: undefined, chatBinding: t.chatBinding || current.chatBinding }
          : t,
      ),
      notes: s.notes.map((t) => (t.project === current.id ? { ...t, project: undefined } : t)),
    }))
    setOpen(undefined)
    show({ project: undefined })
  }
  return (
    <Page
      title={current?.title || '项目空间'}
      caption={current ? '同一项目的对话会带入下方的目标。' : '让资料、对话与目标保持关联。'}
      action={
        current ? (
          <button className="btn" onClick={() => setOpen(undefined)}>
            全部项目
          </button>
        ) : (
          <button className="btn primary" onClick={newItem}>
            <Plus size={16} />
            新建项目
          </button>
        )
      }
    >
      {current ? (
        <>
          <div className="soft-box stack">
            <div className="row spread">
              <Folder className="accent" size={24} />
              <div className="row">
                <IconButton icon={PenLine} label="编辑" onClick={() => setDraft(current)} />
                <IconButton icon={Trash2} label="解散项目" onClick={() => setConfirm(true)} />
              </div>
            </div>
            <p style={{ whiteSpace: 'pre-wrap' }}>{current.goal || '编辑项目以填写目标和说明'}</p>
            {current.due && <small>截止 {current.due}</small>}
            <small>
              项目对话方案 ·{' '}
              {current.chatBinding
                ? bindings.find((b) => b.id === current.chatBinding)?.name || '原方案已移除，请编辑项目'
                : '跟随全局默认'}
            </small>
            <div className="row wrap">
              <button className="btn primary" onClick={() => newChat('', { project: current.id })}>
                <Plus size={15} />
                新建项目对话
              </button>
              <button className="btn" onClick={() => account(true)}>
                <ReceiptText size={16} />
                项目对话用量
              </button>
              <button className="btn" onClick={() => go('library', { project: current.id })}>
                添加资料
              </button>
              <button
                className="btn"
                onClick={() =>
                  openPlan({
                    project: current.id,
                    title: current.title,
                    text: current.goal,
                    date: current.due,
                  })
                }
              >
                <CalendarDays size={15} />
                安排日程
              </button>
            </div>
          </div>
          <h2 className="section-title">对话</h2>
          <div className="group-list">
            {threads
              .filter((t) => t.project === current.id)
              .map((t) => (
                <Row
                  icon={MessageSquare}
                  title={t.title}
                  note={when(t.updated)}
                  key={t.id}
                  onClick={() => openThread(t.id)}
                />
              ))}
            <Row icon={Plus} title="开始新任务" onClick={() => newChat('', { project: current.id })} />
          </div>
          <h2 className="section-title">项目资料</h2>
          <div className="group-list">
            {notes
              .filter((t) => t.project === current.id)
              .map((t) => (
                <Row
                  icon={FileText}
                  title={t.title}
                  note={short(t.content, 68)}
                  key={t.id}
                  onClick={() => go('library', { project: current.id, noteId: t.id })}
                />
              ))}
            <Row icon={Plus} title="整理资料" onClick={() => go('library', { project: current.id })} />
          </div>
        </>
      ) : projects.length ? (
        <div className="skill-grid">
          {newest(projects).map((p) => (
            <button key={p.id} className="model-card" onClick={() => setOpen(p.id)}>
              <div className="row">
                <span className={'tone ' + p.color}>
                  <Folder size={22} />
                </span>
                <span className="row-data">
                  <strong>{p.title}</strong>
                  <small>
                    {threads.filter((t) => t.project === p.id).length} 个对话 ·{' '}
                    {notes.filter((n) => n.project === p.id).length} 份资料
                  </small>
                </span>
              </div>
              <p className="footnote">{short(p.goal, 80) || '还未填写项目说明'}</p>
            </button>
          ))}
        </div>
      ) : (
        <Empty
          icon={FolderOpen}
          title="把一件事放在一起做"
          hint="为研究课题、日常工作或软件开发建立独立空间。"
          action={
            <button className="btn" onClick={newItem}>
              创建第一个项目
            </button>
          }
        />
      )}
      {current && costs && (
        <Suspense fallback={null}>
          <TaskUsage target={{ project: current.id }} title={current.title} close={() => account(false)} />
        </Suspense>
      )}
      {draft && (
        <Modal
          small
          title="项目资料"
          close={() => setDraft(undefined)}
          foot={
            <button className="btn primary" disabled={!draft.title.trim()} onClick={save}>
              保存项目
            </button>
          }
        >
          <div className="form-stack">
            <Field label="项目名称">
              <input
                maxLength={96}
                value={draft.title}
                placeholder="例如，毕业论文"
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </Field>
            <Field label="目标和要求">
              <textarea
                rows={5}
                value={draft.goal}
                placeholder="将作为本项目对话的额外说明。"
                onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
              />
            </Field>
            <Field label="项目对话默认方案" hint="单条对话可另行固定。模型、分组和令牌以本机方案为准。">
              <select
                aria-label="项目对话默认方案"
                value={draft.chatBinding || ''}
                onChange={(e) => setDraft({ ...draft, chatBinding: e.target.value || undefined })}
              >
                <option value="">跟随全局默认</option>
                {draft.chatBinding && !bindings.some((b) => b.id === draft.chatBinding) && (
                  <option disabled value={draft.chatBinding}>
                    原方案已移除
                  </option>
                )}
                {bindings.map((b) => (
                  <option key={b.id} value={b.id} disabled={!!bindingProblem(b, snapshot)}>
                    {b.name}
                    {bindingProblem(b, snapshot) ? ' · 不可用' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="截止日期">
              <input
                type="date"
                value={draft.due ?? ''}
                onChange={(e) => setDraft({ ...draft, due: e.target.value })}
              />
            </Field>
          </div>
        </Modal>
      )}
      {confirm && (
        <Confirm
          title="解散这个项目？"
          danger
          confirm={remove}
          action="解散"
          close={() => setConfirm(false)}
        >
          对话和笔记仍可在各自的列表里查看。
        </Confirm>
      )}
    </Page>
  )
}
export function SettingsPage({ theme, setTheme }: { theme: Theme; setTheme: (v: Theme) => void }) {
  const [diagnostics, inspect] = useState(false)
  const [downloads, setDownloads] = useState(false)
  const { snapshot } = useAccount(),
    binding = useBinding()
  const { instructions, defaultMode } = useData()
  const [expanded, setExpanded] = useState(false)
  return (
    <Page title="我的灵元" extra="settings-page">
      <div className="group-list">
        <IdentityRow />
        <Row
          icon={Layers3}
          title="模型与分组"
          note={binding?.name || '连接灵元账号或使用自己的模型'}
          onClick={() => go('models')}
        />
        <Row
          icon={Wallet}
          title="使用记录"
          note="查看用量、消费明细和请求回执"
          onClick={() => go('usage')}
        />
        <Row
          icon={MonitorSmartphone}
          title="设备接力"
          note="同账号或同一局域网内连接"
          onClick={() => go('link')}
        />
      </div>
      <h2 className="section-title">使用偏好</h2>
      <div className="group-list">
        <Row
          title="工作台布局"
          icon={LayoutGrid}
          note="常用工具、桌面侧栏和手机底栏"
          onClick={() => show({ activeDialog: 'layout' })}
        />
        <Row title="外观" icon={Monitor}>
          <div className="switch-tabs">
            {(['system', 'light', 'dark'] as Theme[]).map((v, i) => (
              <button key={v} data-active={theme === v} onClick={() => setTheme(v)}>
                {['系统', '浅色', '深色'][i]}
              </button>
            ))}
          </div>
        </Row>
        <Row
          title="配色与阅读"
          icon={Palette}
          note="主题色、对话字号、行距与动效"
          onClick={() => show({ activeDialog: 'appearance' })}
        />
        <Row title="默认模式" icon={Sparkles}>
          <div className="switch-tabs">
            {(['chat', 'plan', 'execute'] as const).map((v) => (
              <button
                key={v}
                data-active={defaultMode === v}
                onClick={() => {
                  update({ defaultMode: v })
                  show({ mode: v })
                }}
              >
                {modeLabels[v]}
              </button>
            ))}
          </div>
        </Row>
        <PresenceSettings />
        <Row
          title="个性化"
          icon={PenLine}
          note={short(instructions, 38) || '设置你的写作习惯和工作偏好'}
          onClick={() => setExpanded(true)}
        />
      </div>
      <h2 className="section-title">帮助与数据</h2>
      <div className="group-list">
        <Row
          icon={Activity}
          title="连接检查"
          note="检查站点、配对和通知状态，不调用模型"
          onClick={() => inspect(true)}
        />
        <Row
          icon={BookOpenText}
          title="灵元使用手册"
          note="离线查找功能与操作步骤，电脑端可按 F1"
          onClick={() => show({ activeDialog: 'manual' })}
        />
        <Row
          icon={GraduationCap}
          title="练习材料"
          note="离线打开论文、批注、答辩演示和 Excel 练习"
          onClick={() => go('samples')}
        />
        <Row
          icon={LockKeyhole}
          title="资料加密备份"
          note="换机恢复对话、项目、笔记、技能和工作流"
          onClick={() => go('vault')}
        />
        <Row
          icon={FolderOpen}
          title="成果打包与恢复"
          note="交付文件、准备迁移副本或导入已有成果包"
          onClick={() => go('transfer')}
        />
        <Row
          icon={ShieldCheck}
          title="隐私与权限"
          note="了解哪些数据会被发送"
          onClick={() => show({ activeDialog: 'help' })}
        />
        <Row
          icon={Link2}
          title="版本与更新"
          note={'灵元 ' + clientVersion}
          onClick={() => setDownloads(true)}
        />
        {snapshot?.profile && <LogoutRow />}
      </div>
      {expanded && <Preferences close={() => setExpanded(false)} />}
      {diagnostics && (
        <Suspense fallback={null}>
          <Diagnostics close={() => inspect(false)} />
        </Suspense>
      )}
      {downloads && <DownloadBox close={() => setDownloads(false)} />}
    </Page>
  )
}
function Preferences({ close }: { close: () => void }) {
  const [value, setValue] = useState(data().instructions)
  const [notes, setNotes] = useState(data().memories.join('\n'))
  return (
    <Modal
      title="个性化"
      hint="随任务发给模型。请勿填入密码、密钥或私人信息。"
      close={close}
      foot={
        <button
          className="btn primary"
          onClick={() => {
            update({
              instructions: value,
              memories: notes
                .split('\n')
                .map((n) => n.trim())
                .filter(Boolean),
            })
            close()
          }}
        >
          保存
        </button>
      }
    >
      <div className="form-stack">
        <Field label="自定义指令">
          <textarea
            maxLength={4200}
            value={value}
            rows={5}
            placeholder="希望灵元怎样回答你？"
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <Field label="希望记住的偏好，每行一条">
          <textarea
            rows={5}
            maxLength={2600}
            value={notes}
            placeholder="所有项目计划都保留交付负责人和时间"
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  )
}
