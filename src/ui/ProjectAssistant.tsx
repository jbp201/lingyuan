import { usePrivatePaste } from '../private-paste/usePrivatePaste'
import { useDraftKeys } from '../desktop-input/useDraftKeys'
import { useProjectCaret } from '../desktop-input/useProjectCaret'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  Blocks,
  Check,
  ChevronDown,
  ChevronsDown,
  FileCode2,
  Files,
  History,
  LockKeyhole,
  Maximize2,
  MonitorSmartphone,
  Plus,
  Square,
  X,
} from 'lucide-react'
import {
  activeDraft,
  askFromEditor,
  editCodeDraft,
  markCodeSent,
  prepareProjectChat,
  projectReady,
  showCodeThread,
  useProjectChat,
} from '../core/project-chat'
import { newest, openThread, patchThread, show, toast, useData, warn } from '../core/app'
import { goalCommand, type Goal } from '../delivery-goal/model'
import { freshRequest, restoreQuestion, withoutDirective } from '../conversation-context/fresh'
import { SuggestedDelivery } from '../delivery-goal/SuggestedDelivery'
import { teamCommand } from '../team/consult/contract'
import { busy, modeHelp, stopEntry, submit, startDirectTeam } from '../core/runner'
import { composerNames, composeModes, modeForDraft, requestRoute } from '../core/task-mode'
import { fileAccess, chooseAccess } from '../core/file-access'
import { FolderGuideButton } from '../folder-guides/Button'
import FileAccessSwitch from './FileAccessSwitch'
import TurnEditNotice from './TurnEditNotice'
import { modelChip, useAccount } from '../core/models'
import { ThinkingButton, ThinkingPicker } from './ThinkingPicker'
import { useNextEffort } from './use-next-effort'
import { useThreadPrivacy } from './ThreadPrivacy'
import { selectConversation, useConversationModel } from '../core/conversation-model'
import { useVisibleActivity } from './useVisibleActivity'
import type { CodeWorkspace } from '../code/workspace'
import { chooseSide } from '../writing/state'
import { ContextPanel, inspectContext } from './ContextPanel'
import { rangeNames } from '../conversation-context/policy'
import { pending, hasQueue, nextLocal } from '../core/prompt-queue'
import QueueNext from './QueueNext'
import { useModelRequest } from './model-request'
import { usePromptCommands } from './PromptCommands'
import { builtin, commandSkill } from '../core/skills'
import { smart } from '../method-match/choice'
import type { ChatEntry, ComposerMode, FileAccess, Skill, ModelSet } from '../core/types'
import { isAndroid, platform } from '../platform'
import { McpChip, openServices } from '../mcp/Chip'
import { picked } from '../mcp/selection'
import { IconButton, Mark, Spinner } from './primitives'
import { Message } from './Thread'
import { useReplyChoice } from './Questions'
import './project-assistant.css'

const PromptQueue = lazy(() => import('./PromptQueue'))
const ChooseSkill = lazy(() => import('./ChooseSkill'))
const GoalDialog = lazy(() => import('../delivery-goal/Dialog'))
const DirectTeam = lazy(() => import('../team/consult/Direct'))
const ModelSets = lazy(() => import('./ModelSets'))
const QuickModels = lazy(() => import('./QuickModels'))
const starters = [
  ['熟悉项目', '从项目入口开始，说明主要模块和运行方式，列出关键文件和依赖。'],
  ['检查改动', '结合当前项目状态，检查可能影响已有功能的改动。按影响排序并指出可复查的文件位置。'],
  ['设计实现方案', '先阅读相关实现，列出可以独立交付的小步骤与验证方法。我的目标是：'],
]

export function ProjectAssistant({
  workspace,
  close,
  onManageContext,
  contextCount = 0,
}: {
  workspace: CodeWorkspace
  close: () => void
  onManageContext?: () => void
  contextCount?: number
}) {
  const project = useSyncExternalStore(workspace.subscribe, () => workspace.project)
  const path = useSyncExternalStore(workspace.subscribe, () => workspace.active?.path)
  const { session, focus } = useProjectChat()
  const s = projectReady(project) ? session : undefined
  const draft = activeDraft(s)
  const threads = useData((s) => s.threads)
  const list = newest(threads.filter((t) => t.workspace?.id === project?.id && !t.origin))
  const t = list.find((t) => t.id === s?.active)
  const { binding, problem, source } = useConversationModel(t, undefined, draft.nextBinding)
  const station = useAccount((s) => s.snapshot)
  const defaultEffort = useData((s) => s.thinking)
  const defaults = useData((s) => s.defaultFileAccess)
  const access = fileAccess(t ? t.workspace?.access : (draft.fileAccess ?? defaults))
  const effort = t?.effort ?? draft.effort ?? defaultEffort
  const [thinking, setThinking] = useState(false)
  const [modelMenu, openModels] = useState(false)
  const [sets, showSets] = useState(false)
  const [choosingGoal, aim] = useState(false)
  useEffect(() => aim(false), [s?.active, project?.id])
  const [consult, openTeam] = useState(false)
  useEffect(() => openTeam(false), [s?.active, project?.id])
  const openSets = () => {
    openModels(false)
    showSets(true)
  }
  const modelAnchor = useRef<HTMLButtonElement>(null)
  const [choosing, showSkills] = useState(false)
  const roleId = draft.role !== undefined ? draft.role : t ? t.skill : 'full-stack'
  const installed = useData((s) => s.skills)
  const role = roleId
    ? roleId === smart.id
      ? smart
      : (builtin.find((s) => s.id === roleId) ?? installed.find((s) => s.id === roleId))
    : undefined
  const skillId = role?.id
  const fresh = freshRequest(draft.text)
  const mode = modeForDraft(
    { mode: draft.mode, draft: withoutDirective(draft.text), attachments: [], skillId },
    true,
  )
  const route = binding && requestRoute(binding.route, mode, station)
  const once = useNextEffort(binding, route, [s?.active, project?.id, project?.lease])
  const hint = draft.mode === 'auto' ? '按需读取项目和处理文件' : modeHelp[draft.mode]
  const running = busy(t)
  const log = t?.entries.filter((item) => !pending(item)) ?? []
  const queued = hasQueue(t)
  const reply = useReplyChoice(t)
  const privacy = useThreadPrivacy(t, () => editCodeDraft({ local: !t?.private }))
  const [menu, toggle] = useState(false)
  const [locked, setLocked] = useState(false)
  const typing = useDraftKeys(s?.active, project?.lease)
  const area = typing.area
  const next = !locked && !running && !draft.text.trim() && !typing.composing && nextLocal(t)
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [below, more] = useState(false)
  const [limit, page] = useState(24)
  useVisibleActivity(t, scroller, below)
  const bottom = () => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
    follow.current = true
    more(false)
  }
  useEffect(() => {
    if (project) void prepareProjectChat(project).catch(warn)
  }, [project])
  useEffect(() => {
    if (s?.active && !t) showCodeThread('')
  }, [s?.active, t])
  useEffect(() => {
    if (!focus) return
    const task = requestAnimationFrame(() => {
      area.current?.focus({ preventScroll: true })
      if (useProjectChat.getState().focus === focus) useProjectChat.setState({ focus: undefined })
    })
    return () => cancelAnimationFrame(task)
  }, [focus])
  useLayoutEffect(() => {
    if (!area.current) return
    area.current.style.height = '1px'
    area.current.style.height = Math.min(158, Math.max(50, area.current.scrollHeight)) + 'px'
  }, [draft.text, area])
  const keepCaret = useProjectCaret(area, s?.active, project?.lease)
  useLayoutEffect(() => {
    page(24)
    bottom()
  }, [s?.active])
  useLayoutEffect(() => {
    if (follow.current) bottom()
  }, [t?.updated])
  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const changes = new ResizeObserver(() => {
      if (follow.current && element.clientHeight) bottom()
    })
    changes.observe(element)
    if (element.firstElementChild) changes.observe(element.firstElementChild)
    return () => changes.disconnect()
  }, [!!s, t?.id])
  const pickAccess = (value: FileAccess) => {
    if (!project || !projectReady(project) || useProjectChat.getState().session?.active !== s?.active)
      return
    if (t) chooseAccess(t.id, project.id, value)
    else if (!s?.active) editCodeDraft({ fileAccess: value })
  }
  const chooseRole = (item?: Skill) => {
    showSkills(false)
    if (!project || !projectReady(project) || useProjectChat.getState().session?.active !== s?.active)
      return
    editCodeDraft({ role: item?.id ?? null }, true)
  }
  useEffect(() => showSkills(false), [s?.active, project?.id])
  const chooseModel = () => {
    if (!useData.getState().bindings.length && !station?.profile) show({ activeDialog: 'api' })
    else openModels(true)
  }
  useModelRequest(t, true, chooseModel)
  const adopt = (setup: ModelSet) => {
    once.clear()
    if (t) patchThread(t.id, () => ({ effort: setup.effort }))
    editCodeDraft({ mode: setup.mode, role: setup.skill ?? null, effort: setup.effort }, true)
  }
  const goalReview = () => {
    if (fresh) return toast('请先移除 /fresh，再单独设定交付目标。')
    if (!binding) return chooseModel()
    if (!s || !project || locked || running || hasQueue(t))
      return toast('请等待本机当前任务或队列结束。', 'alert')
    if (draft.mode !== 'auto' && draft.mode !== 'execute')
      return toast('切换到智能或执行模式后可以设定交付目标。', 'alert')
    aim(true)
  }
  const teamReview = () => {
    if (fresh) return toast('请先移除 /fresh，再使用团队分工。')
    if (!binding) return chooseModel()
    if (!s || !project || locked || running || hasQueue(t))
      return toast('请等待本机项目的当前任务或队列结束。', 'alert')
    openTeam(true)
  }
  const commands = usePromptCommands({
    preset: { code: true, adopt },
    field: area,
    thread: t,
    folder: project?.id,
    draft: draft.text,
    disabled:
      typing.composing ||
      !s ||
      !project ||
      locked ||
      menu ||
      modelMenu ||
      thinking ||
      choosing ||
      sets ||
      consult ||
      choosingGoal,
    skill: chooseRole,
    edit: (text) => editCodeDraft({ text, location: undefined }),
    access: { value: access, pick: pickAccess },
    actions: {
      model: chooseModel,
      api: () => show({ activeDialog: 'api' }),
      mcp: platform.kind !== 'browser' ? openServices : undefined,
      preset: openSets,
      team: teamReview,
      goal: goalReview,
      skills: () => showSkills(true),
      effort: () => setThinking(true),
      files: onManageContext,
      git: project?.kind === 'desktop' ? () => workspace.showRepository() : undefined,
      worktree: project?.kind === 'desktop' ? () => workspace.showRepository('worktrees') : undefined,
      history: () => toggle(true),
      context: t ? () => inspectContext(t) : undefined,
      compact: t ? () => inspectContext(t, 'compact') : undefined,
      side: t
        ? () => {
            openThread(t.id)
            chooseSide(t.id)
          }
        : undefined,
    },
  })
  const guarded = usePrivatePaste({
    area,
    text: draft.text,
    destination: JSON.stringify([project?.id, project?.lease, s?.active]),
    active: () => {
      const current = useProjectChat.getState().session
      return (
        !!project &&
        !!s &&
        !!current &&
        projectReady(project) &&
        workspace.project?.lease === project.lease &&
        current.active === s.active &&
        activeDraft(current).text === draft.text
      )
    },
    write: (text) => {
      commands.changed()
      editCodeDraft({ text, location: text ? draft.location : undefined })
    },
  })
  if (!s || !project)
    return (
      <div className="loading">
        <Spinner />
      </div>
    )
  const isPrivate = t ? !!t.private : !!draft.local
  const send = () =>
    commands.submit() ||
    (fresh || picked(true)
      ? void sendRequest()
      : goalCommand.test(draft.text.trim())
        ? goalReview()
        : teamCommand.test(draft.text.trim())
          ? teamReview()
          : reply.choose(
              draft.text,
              () => void sendRequest(),
              () => {
                const current = useProjectChat.getState().session
                if (current?.active === t?.id && activeDraft(current).text === draft.text)
                  editCodeDraft({ text: '', location: undefined })
              },
            ))
  const sendRequest = async (goal?: Goal, text = draft.text) => {
    if (fresh) {
      if (goal) return false
      text = withoutDirective(text)
      if (!text.trim()) {
        toast('写下这一次的问题，或移除 /fresh。')
        return false
      }
    }
    if (locked || !text.trim()) return false
    const selected = selectConversation(t, undefined, draft.nextBinding)
    if (!selected) return false
    if (
      goal &&
      (!projectReady(project) ||
        useProjectChat.getState().session?.active !== s.active ||
        activeDraft(useProjectChat.getState().session).text !== draft.text ||
        workspace.project?.lease !== project.lease)
    )
      throw Error('当前项目或草稿已变化。')
    setLocked(true)
    try {
      const mcp = picked(true)
      const thread = await submit({
        thread: t?.id,
        text,
        goal,
        mcp,
        mode: goal || (mcp && draft.mode === 'auto') ? 'execute' : mode,
        composerMode: draft.mode,
        nextBinding: t ? undefined : draft.nextBinding,
        effort,
        nextEffort: once.active,
        freshTurn: fresh || undefined,
        skill: skillId,
        workspace: { id: project.id, name: project.name, access },
        binding: selected,
        quiet: true,
        private: isPrivate,
      })
      if (thread) {
        once.consume()
        if (projectReady(project) && workspace.project?.lease === project.lease) keepCaret(thread)
        markCodeSent(project, s.active, draft, thread)
        bottom()
        if ((t?.queueHold || running) && useProjectChat.getState().session?.active !== thread)
          toast('消息已排队')
      }
      return !!thread
    } catch (error) {
      if (goal) throw error
      warn(error)
      return false
    } finally {
      setLocked(false)
    }
  }
  const edit = (entry: ChatEntry) => {
    editCodeDraft(
      {
        text: restoreQuestion(entry, draft.text),
        mode: entry.composerMode ?? entry.mode ?? draft.mode,
        role: draft.text ? draft.role : (entry.skill ?? null),
      },
      true,
    )
  }
  const include = async () => {
    const { contextFor } = await import('../code/context')
    const incoming = contextFor(workspace, { intent: 'attach' })
    await askFromEditor(project, incoming.prompt, draft.mode, incoming.selection)
  }
  return (
    <div className="ly-project-assistant">
      {reply.dialog}
      {privacy.prompt}
      {choosing && (
        <Suspense fallback={null}>
          <ChooseSkill
            draft={draft.text}
            term=""
            pick={chooseRole}
            close={() => showSkills(false)}
            touch={isAndroid || window.innerWidth < 761}
          />
        </Suspense>
      )}
      {t && (
        <ContextPanel
          key={t.id}
          thread={t}
          draft={{ draft: draft.text, mode: draft.mode, attachments: [], skillId }}
        />
      )}
      {choosingGoal && binding && (
        <Suspense fallback={<Spinner />}>
          <GoalDialog
            code
            draft={draft.text}
            selected={binding.id}
            model={binding.name}
            destination={JSON.stringify([
              s.active,
              project.id,
              project.lease,
              draft.mode,
              skillId,
              effort,
              once.active?.level,
            ])}
            folder={{ id: project.id, name: project.name, access }}
            start={sendRequest}
            close={() => aim(false)}
          />
        </Suspense>
      )}
      {consult && binding && (
        <Suspense fallback={<Spinner />}>
          <DirectTeam
            code
            binding={binding.id}
            text={draft.text}
            target={project.id}
            thread={t?.id}
            skill={skillId}
            close={() => openTeam(false)}
            start={async (batch) => {
              const fresh = useProjectChat.getState().session
              if (
                !projectReady(project) ||
                fresh?.active !== s.active ||
                activeDraft(fresh).text !== draft.text ||
                workspace.project?.lease !== project.lease
              )
                throw Error('项目或草稿已经变化。')
              const tid = await startDirectTeam(batch, {
                thread: t?.id,
                composerMode: draft.mode,
                nextBinding: t ? undefined : draft.nextBinding,
                effort,
                skill: skillId,
                workspace: { id: project.id, name: project.name, access },
                binding,
                quiet: true,
                private: isPrivate,
              })
              markCodeSent(project, s.active, draft, tid)
              bottom()
            }}
          />
        </Suspense>
      )}
      {sets && (
        <Suspense fallback={null}>
          <ModelSets
            key={s.active}
            code
            thread={t}
            draft={draft.nextBinding}
            mode={draft.mode}
            skill={skillId}
            effort={effort}
            close={() => showSets(false)}
            pick={adopt}
          />
        </Suspense>
      )}
      {modelMenu && (
        <Suspense fallback={null}>
          <QuickModels
            key={s.active}
            code
            thread={t}
            draft={draft.nextBinding}
            effort={effort}
            route={route}
            anchor={modelAnchor}
            sets={openSets}
            close={() => openModels(false)}
            think={(choice) => {
              if (useProjectChat.getState().session?.active !== s.active || !projectReady(project)) return
              once.clear()
              if (t) patchThread(t.id, () => ({ effort: choice }))
              else editCodeDraft({ effort: choice })
            }}
          />
        </Suspense>
      )}
      {thinking && (
        <ThinkingPicker
          route={route}
          wanted={effort}
          temporary={once.active?.level}
          once={once.choose}
          close={() => setThinking(false)}
          choose={(choice) => {
            if (useProjectChat.getState().session?.active !== s.active || !projectReady(project)) return
            once.clear()
            if (t) patchThread(t.id, () => ({ effort: choice }))
            else editCodeDraft({ effort: choice })
          }}
        />
      )}
      <div className="ly-pa-toolbar">
        <Mark size={24} />
        <button className="ly-pa-title" aria-label="项目对话历史" onClick={() => toggle(!menu)}>
          <span>{t?.title || '项目助手'}</span>
          <ChevronDown size={14} />
        </button>
        <IconButton
          label="新建项目对话"
          icon={Plus}
          onClick={() => {
            toggle(false)
            showCodeThread('')
          }}
        />
        {t && (
          <IconButton label="在任务中心展开" icon={Maximize2} size={15} onClick={() => openThread(t.id)} />
        )}
        <IconButton label="收起项目助手" icon={X} onClick={close} />
      </div>
      {menu && (
        <div className="ly-pa-menu">
          <div>
            <History size={14} /> {project.name} 的对话
          </div>
          {list.map((thread) => (
            <button
              key={thread.id}
              data-active={thread === t}
              onClick={() => {
                showCodeThread(thread.id)
                toggle(false)
              }}
            >
              <span className="small-dot" data-state={busy(thread)?.state || 'done'} />
              <span>{thread.title}</span>
              {thread === t && <Check size={14} />}
            </button>
          ))}
          <button
            onClick={() => {
              showCodeThread('')
              toggle(false)
            }}
          >
            <Plus size={15} />
            新建项目对话
          </button>
        </div>
      )}
      <div
        className="ly-pa-scroll"
        ref={scroller}
        onClick={() => toggle(false)}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 78
          more(!follow.current)
        }}
      >
        {!t ? (
          <div className="ly-pa-intro">
            <span className="tone indigo">
              <FileCode2 size={23} />
            </span>
            <h2>{project.name}</h2>
            <details className="ly-pa-prompt-help">
              <summary>常用指令</summary>
              {starters.map(([label, text]) => (
                <button
                  key={label}
                  onClick={() =>
                    editCodeDraft(
                      { text: [draft.text, text].filter(Boolean).join('\n\n'), mode: 'plan' },
                      true,
                    )
                  }
                >
                  {label}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </details>
          </div>
        ) : (
          <div className="ly-pa-log">
            {log.length > limit && (
              <button className="text-btn" onClick={() => page(limit + 30)}>
                查看更早消息
              </button>
            )}
            {log.slice(-limit).map((entry) => (
              <Message key={entry.id} thread={t} entry={entry} edit={edit} />
            ))}
          </div>
        )}
      </div>
      <div className="ly-pa-compose">
        {commands.layer}
        {t && queued && (
          <Suspense fallback={null}>
            <PromptQueue key={t.id} thread={t} edit={edit} />
          </Suspense>
        )}
        {below && (
          <IconButton icon={ChevronsDown} label="滚动到项目回复" onClick={bottom} extra="ly-pa-bottom" />
        )}
        <div className="ly-pa-relate">
          {onManageContext && (
            <button
              className="ly-pa-context"
              onClick={onManageContext}
              title="选择多个文件与代码片段"
              aria-label="管理项目上下文"
            >
              <Files size={14} />
              项目片段{contextCount ? ' ' + contextCount : ''}
            </button>
          )}
          <FolderGuideButton folder={project} paused={mode === 'chat'} compact />
          {path && (
            <button onClick={() => void include().catch(warn)} title="添加当前文件片段到输入框">
              <Plus size={13} />
              <span>{path}</span>
            </button>
          )}
          <button
            className="ly-pa-access"
            aria-label="切换项目对话接力"
            title={isPrivate ? '仅本机，点击查看同步范围' : '可同步到已配对设备，点击设为仅本机'}
            onClick={() => {
              if (t) privacy.toggle()
              else editCodeDraft({ local: !isPrivate })
            }}
          >
            {isPrivate ? <LockKeyhole size={13} /> : <MonitorSmartphone size={14} />}{' '}
            {isPrivate ? '仅本机' : '可接力'}
          </button>
        </div>
        <div className="ly-pa-box">
          <McpChip code />
          {binding &&
            !locked &&
            !running &&
            !queued &&
            !choosingGoal &&
            (draft.mode === 'auto' || draft.mode === 'execute') && (
              <SuggestedDelivery text={draft.text} open={goalReview} />
            )}
          {role && (
            <div className="ly-pa-role">
              <button
                type="button"
                aria-label={'更换技能，当前为' + role.name}
                aria-haspopup="dialog"
                title={role.description}
                onClick={() => showSkills(true)}
              >
                <Blocks size={14} />
                <span>{role.name}</span>
                <ChevronDown size={12} />
              </button>
              <button
                type="button"
                title="移除技能"
                aria-label="移除项目助手技能"
                onClick={() => chooseRole()}
              >
                <X size={13} />
              </button>
            </div>
          )}
          {fresh && (
            <button
              type="button"
              className="text-btn ly-pa-source"
              aria-label="取消本轮不带上文"
              title="本轮不读上文，后续自动整理也跳过这轮。点击恢复常规发送。"
              onClick={() => editCodeDraft({ text: withoutDirective(draft.text) }, true)}
            >
              本轮不带上文
              <X size={13} />
            </button>
          )}
          {!fresh && (t?.localContext || t?.historyRange || t?.brief) && (
            <button type="button" className="text-btn ly-pa-source" onClick={() => inspectContext(t)}>
              {t.historyRange
                ? rangeNames[t.historyRange]
                : t.brief
                  ? t.localContext
                    ? '要点与摘录'
                    : '固定要点'
                  : '上下文摘录'}
            </button>
          )}
          {draft.location && (
            <span className="ly-pa-source">
              {draft.location.path} · L{draft.location.fromLine}–{draft.location.toLine}
              {draft.location.dirty ? ' · 未保存' : ''}
            </span>
          )}
          {guarded.notice}
          <textarea
            key={typing.identity}
            onPaste={guarded.pasted}
            ref={area}
            rows={2}
            aria-label="项目助手输入"
            {...commands.attrs}
            placeholder={
              reply.question
                ? '回复或补充要求…'
                : t?.queueHold
                  ? '添加到待发队列…'
                  : running
                    ? '输入下一条消息…'
                    : '询问项目或描述一项改动…'
            }
            value={draft.text}
            onCompositionStart={typing.start}
            onCompositionEnd={typing.finish}
            onBlur={typing.blur}
            onChange={(e) => {
              commands.changed()
              const text = e.currentTarget.value
              const input = e.nativeEvent as InputEvent
              const named =
                !input.isComposing && !typing.literal(input) && text.match(/^\/(\S+)\s+([\s\S]*)/)
              const chosen =
                named &&
                !teamCommand.test(text) &&
                !goalCommand.test(text) &&
                !freshRequest(text) &&
                commandSkill(named[1])
              if (named && chosen)
                editCodeDraft({
                  text: named[2],
                  role: chosen.id,
                  location: named[2] ? draft.location : undefined,
                })
              else editCodeDraft({ text, location: text ? draft.location : undefined })
            }}
            onKeyDown={(e) => {
              if (typing.handled(e)) return
              if (commands.handle(e)) return
              if (!menu && !commands.opened && !locked && typing.indent(e, draft.text)) return
              if (e.key === 'Enter' && !e.shiftKey && (!isAndroid || e.ctrlKey)) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <div className="ly-pa-controls">
            <select
              aria-label="项目工作模式"
              value={draft.mode}
              title={hint}
              onChange={(e) => editCodeDraft({ mode: e.target.value as ComposerMode })}
            >
              {composeModes.map((m) => (
                <option key={m} value={m}>
                  {composerNames[m]}
                </option>
              ))}
            </select>
            {!role && (
              <IconButton
                label="选择项目助手技能"
                extra="ly-pa-choose-role"
                icon={Blocks}
                size={15}
                onClick={() => showSkills(true)}
              />
            )}
            <button
              className="ly-pa-model"
              ref={modelAnchor}
              aria-haspopup="dialog"
              aria-expanded={modelMenu}
              onClick={chooseModel}
              title={binding?.name || '选择模型'}
            >
              <span>
                {problem
                  ? '重新选择模型'
                  : binding
                    ? (source === 'default' ? '' : '固定 · ') + modelChip(binding)
                    : station?.profile || useData.getState().bindings.length
                      ? '选择模型'
                      : '添加 API'}
              </span>
              <ChevronDown size={12} />
            </button>
            <ThinkingButton
              route={route}
              wanted={effort}
              temporary={once.active?.level}
              active={thinking}
              open={() => setThinking(true)}
            />
            {running && t && (
              <IconButton
                icon={Square}
                label="停止项目任务"
                size={13}
                onClick={() => stopEntry(t, running.id)}
              />
            )}
            {next && t && !commands.opened ? (
              <QueueNext code thread={t} item={next} onSent={bottom} />
            ) : (
              (!running || !!draft.text.trim()) && (
                <IconButton
                  icon={ArrowUp}
                  label={
                    commands.opened ? '执行所选快捷操作' : t?.queueHold ? '加入待发队列' : '发送项目任务'
                  }
                  extra="ly-pa-send"
                  disabled={locked || !draft.text.trim()}
                  onClick={() => void send()}
                />
              )
            )}
          </div>
        </div>
        {running && <TurnEditNotice run={running.id} />}
        {mode === 'execute' ? (
          <div className="ly-pa-permission">
            <span>文件权限</span>
            <FileAccessSwitch value={access} label="编程助手文件权限" pick={pickAccess} />
          </div>
        ) : (
          <small>{hint}</small>
        )}
      </div>
    </div>
  )
}
