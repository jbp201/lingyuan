import { usePrivatePaste } from '../private-paste/usePrivatePaste'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useDraftArea } from '../mobile/draft-area/useDraftArea'
import { useDraftKeys } from '../desktop-input/useDraftKeys'
import {
  ArrowUp,
  Camera,
  Image as Gallery,
  AtSign,
  Calculator,
  ChartScatter,
  Monitor,
  CodeXml,
  ChevronDown,
  ChevronRight,
  FileStack,
  FileText,
  FileOutput,
  Folder,
  FolderOpen,
  LayoutPanelTop,
  LibraryBig,
  Layers3,
  LockKeyhole,
  MonitorSmartphone,
  Paperclip,
  Plus,
  Search,
  SendHorizontal,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
  Zap,
  MessagesSquare,
  Globe2,
  ScanLine,
  UsersRound,
  Columns2,
  ClipboardList,
} from 'lucide-react'
import {
  data,
  go,
  id,
  newChat,
  patchThread,
  safeError,
  scope,
  short,
  show,
  ui,
  useData,
  useUI,
  warn,
  toast,
} from '../core/app'
import { useHub } from '../sync/coordinator'
import { peerKey } from '../sync/wire'
import { beginSend } from './Reach'
import { useThreadPrivacy } from './ThreadPrivacy'
import { CodeScope } from './CodeScope'
import { Blocks } from 'lucide-react'
import { chooseFolder, FolderButton } from '../folders'
import { handleFolderDrop } from '../folders/drop'
import { AlbumInput, CameraAction } from '../mobile/CaptureShortcuts'
import { takePhoto } from '../mobile/photo'
import { useDictation } from '../mobile/dictation'
import { useMedia } from './media'
import { AddActions } from './AddActions'
import { ownsComputer, stopComputer, useComputer } from '../computer/session'
import { windowRequest } from '../computer/request'
import type { WindowLevel } from '../computer/contracts'
import { levels as windowLevels } from '../computer/limits'
import ComputerBar from '../computer/ComputerBar'
import { useReplyChoice } from './Questions'
import { useMention } from '../materials/mentions/useMention'
import { useProjectCopies } from '../materials/mentions/copies'
import { revisionCandidates, type Editable } from '../office/follow'
import { recentSources, type SourceVersion } from '../delivery/source-review'
import { MathDesk } from '../calculation/Entry'
import { typedExpression } from '../calculation/observe'
import { waitingFor } from '../sync/dispatch'
import { selectAnalysis } from '../core/pick-data'
import { earlierMaterials } from '../core/history'
import { FollowUp } from './Materials'
import { DraftFiles } from '../mobile/draft-files'
import { attachmentTypes, attachNote, attachStudio, loadAttachments } from '../core/material'
import { moveChat } from '../core/move-space'
import { applyLabels, useConversationModel } from '../core/conversation-model'
import { webCapability } from '../engine/web-sources'
import { draftDocuments, pageInstruction } from '../pdf-plans/draft'
import { webNames, webTarget } from '../web-work/intent'
import { Target as GoalIcon } from 'lucide-react'
import { goalCommand } from '../delivery-goal/model'
import { freshRequest, withoutDirective } from '../conversation-context/fresh'
import { SuggestedDelivery } from '../delivery-goal/SuggestedDelivery'
import { teamCommand } from '../team/consult/contract'
import { hasQueue, nextLocal } from '../core/prompt-queue'
import QueueNext from './QueueNext'
import { busy, modeHelp, sendDraft, stopEntry, startDirectTeam } from '../core/runner'
import { composerNames as modeLabels, composeModes, requestRoute, taskHint } from '../core/task-mode'
import { modelChip, useAccount } from '../core/models'
import { commandSkill, skillById } from '../core/skills'
import { smart } from '../method-match/choice'
import { chooseAccess, fileAccess } from '../core/file-access'
import TurnEditNotice from './TurnEditNotice'
import { ContextPanel, inspectContext } from './ContextPanel'
import { rangeNames } from '../conversation-context/policy'
import { useModelRequest } from './model-request'
import { usePromptCommands } from './PromptCommands'
import { Plug } from 'lucide-react'
import { McpChip, openServices } from '../mcp/Chip'
import { picked } from '../mcp/selection'
import { chooseFiles as chooseProjectFiles, choosePaper, chooseSide } from '../writing/state'
import { openChatRepository } from '../code/repository/agent/Entry'
import { profiles } from '../guides/specialists'
import { stepMode } from '../plans/state'
import type { Skill, Thread, ComposerMode, ModelSet } from '../core/types'
import { ThinkingButton, ThinkingPicker } from './ThinkingPicker'
import { useNextEffort } from './use-next-effort'
import type { StudioSummary } from '../studio/contract'
import { isAndroid, isDesktop, platform } from '../platform'
import { icons } from './navigation'
import { Empty, IconButton, Modal, Row, Spinner, errorCaption } from './primitives'

const GoalDialog = lazy(() => import('../delivery-goal/Dialog'))
const DirectTeam = lazy(() => import('../team/consult/Direct'))
const ModelSets = lazy(() => import('./ModelSets'))
const QuickModels = lazy(() => import('./QuickModels'))
const ChooseSkill = lazy(() => import('./ChooseSkill'))
const ChatSearch = lazy(() => import('../knowledge/ChatSearch'))

export function SkillIcon({ skill, size = 20 }: { skill: Skill; size?: number }) {
  const Icon = icons[skill.icon] ?? Sparkles
  return (
    <span className={'tone skill-icon ' + skill.accent}>
      <Icon size={size} strokeWidth={1.75} />
    </span>
  )
}
export function invokeSkill(skill: Skill, prompt?: string) {
  const profile = profiles.get(skill.id)
  newChat(prompt || '', {
    skillId: skill.id,
    mode:
      data().defaultMode === 'auto'
        ? 'auto'
        : profile
          ? stepMode(profile[4])
          : ['full-stack', 'debug', 'architecture'].includes(skill.id)
            ? 'plan'
            : ['game-modeler', 'slides', 'office-clerk', 'spreadsheet'].includes(skill.id)
              ? 'execute'
              : data().defaultMode,
  })
}

function AttachPicker({ close }: { close: () => void }) {
  const [query, setQuery] = useState('')
  const notes = useData((s) => s.notes)
  const [items, setItems] = useState<StudioSummary[]>([])
  const [problem, error] = useState('')
  const [pending, setPending] = useState<string>()
  useEffect(() => {
    let valid = true
    import('../studio/library')
      .then((m) => m.listStudioItems(scope()))
      .then((r) => {
        if (valid) setItems(r)
      })
      .catch((e) => {
        if (valid) error(safeError(e))
      })
    return () => {
      valid = false
    }
  }, [])
  const pick = async (it: StudioSummary) => {
    if (pending) return
    error('')
    setPending(it.id)
    try {
      await attachStudio(it.id, it.title)
      close()
    } catch (e) {
      error(safeError(e))
    } finally {
      setPending(undefined)
    }
  }
  return (
    <Modal title="引用本机资料" hint="选中后可在输入框里点开附件，检查文字与使用范围。" close={close}>
      <div className="search-box">
        <Search size={16} />
        <input
          type="search"
          placeholder="查找作品或笔记"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {errorCaption(problem)}
      <div className="group-list">
        {notes
          .filter((n) => (n.title + n.content).includes(query))
          .map((n) => (
            <Row
              key={n.id}
              icon={FileText}
              title={n.title}
              note={short(n.content, 48)}
              onClick={() => {
                try {
                  attachNote(n)
                  close()
                } catch (e) {
                  error(safeError(e))
                }
              }}
            />
          ))}
        {items
          .filter((n) => (n.title + n.preview).includes(query))
          .map((it) => (
            <Row
              key={it.id}
              title={it.title}
              icon={LayoutPanelTop}
              note={short(it.preview, 48)}
              onClick={() => void pick(it)}
            >
              {pending === it.id && <Spinner />}
            </Row>
          ))}
      </div>
      {!items.length && !notes.length && (
        <Empty
          title="还没有资料"
          icon={FolderOpen}
          action={
            <button
              className="btn"
              onClick={() => {
                close()
                go('studio')
              }}
            >
              打开科研办公
            </button>
          }
        />
      )}
    </Modal>
  )
}
const WindowAccess = lazy(() => import('../computer/ComputerPanel'))
const RevisionSheet = lazy(() => import('../office/RevisionSheet'))
const ChooseSources = lazy(() => import('../delivery/ChooseSources'))
export function Composer({ thread, onSent }: { thread?: Thread; onSent?: () => void }) {
  const narrow = useMedia('(max-width: 760px)')
  const touch = isAndroid || narrow
  const {
    draft,
    draftRevision,
    mode,
    attachments,
    skillId,
    project,
    web,
    localOnly,
    knowledgeIds,
    nextBinding,
    nextWorkspace,
  } = useUI()
  const localChat = thread ? !!thread.private : !!localOnly
  const activeCode = thread ? thread.workspace : nextWorkspace
  const privacy = useThreadPrivacy(thread)
  const [modelMenu, openModels] = useState(false)
  const [sets, showSets] = useState(false)
  const [choosingGoal, aim] = useState(false)
  useEffect(() => aim(false), [thread?.id, activeCode?.id, project])
  const [consult, openTeam] = useState(false)
  useEffect(() => openTeam(false), [thread?.id, activeCode?.id, project])
  const openSets = () => {
    openModels(false)
    showSets(true)
  }
  const modelAnchor = useRef<HTMLButtonElement>(null)
  const [windowAccess, allowWindow] = useState<boolean | WindowLevel>(false)
  const [skipWindow, skip] = useState(false)
  useEffect(() => skip(false), [thread?.id, activeCode?.id, draft, mode, project])
  useEffect(() => allowWindow(false), [thread?.id, activeCode?.id, project])
  const [targets, reviewTargets] = useState<{ thread: string; items: Editable[] }>()
  const [fileChoices, showFiles] = useState<{ thread: string; items: SourceVersion[] }>()
  const computer = useComputer()
  const ownsWindow = ownsComputer(scope(), thread?.id)
  const showWindows = computer.available && !thread?.origin
  const reply = useReplyChoice(thread)
  const flipPrivacy = () => {
    setMenu(undefined)
    if (ownsWindow && localChat) return toast('请先撤销电脑操作授权，再更改同步范围。', 'alert')
    if (thread) return privacy.toggle()
    show({ localOnly: !localChat })
    toast(localChat ? '这条新对话可按设备权限同步。' : '已关闭设备同步。发送后仍会使用选定的模型服务。')
  }
  const projects = useData((s) => s.projects),
    defaultEffort = useData((s) => s.thinking)
  const preference = useUI((s) => s.effort)
  const effort = preference ?? thread?.effort ?? defaultEffort
  const plan = useConversationModel(thread, project, nextBinding)
  const { binding } = plan
  const station = useAccount((s) => s.snapshot)
  const reauth = useAccount((s) => s.reauth) && plan.saved?.route.kind === 'station'
  const promptRoute = binding && requestRoute(binding.route, mode === 'auto' ? 'execute' : mode, station)
  const once = useNextEffort(binding, promptRoute, [thread?.id, activeCode?.id, project])
  const kind = webCapability(binding?.route)
  const onlineDocument = webTarget(mode, web, draft)
  const [menu, setMenu] = useState<
    | 'add'
    | 'mode'
    | 'skills'
    | 'files'
    | 'calculate'
    | 'options'
    | 'projects'
    | 'web'
    | 'evidence'
    | 'reviewEvidence'
  >()
  useEffect(() => {
    if (
      web &&
      web !== 'off' &&
      ((mode !== 'chat' && mode !== 'auto') || !kind || (web === 'links' && kind !== 'deepseek'))
    )
      show({ web: 'off' })
  }, [kind, mode, web])
  const [loading, setLoading] = useState(false)
  const [codePanel, inspectCode] = useState(false)
  const [dragging, setDragging] = useState(false)
  const typing = useDraftKeys(thread?.id, activeCode?.id, draftRevision)
  const area = typing.area
  const file = useRef<HTMLInputElement>(null)
  const album = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const role = skillById(skillId),
    working = busy(thread),
    isRemote = !!thread?.origin
  const space = projects.find((p) => p.id === project)
  const analysis = attachments.some((a) => !!a.analysis)
  const folderDrop = !!window.lingyuan?.takeFolderDrop && !isRemote && !analysis && !ownsWindow && !loading
  const mention = useMention({
    draft,
    area,
    folder: isRemote ? undefined : activeCode,
    project: space,
    thread: thread?.id,
    remote: thread?.origin?.name,
    disabled: analysis || loading,
    menu: !!menu,
  })
  const fresh = !isRemote && freshRequest(draft)
  const earlier = thread && !isRemote && !analysis && !fresh ? earlierMaterials(thread, attachments) : []
  const copies = useProjectCopies(attachments, activeCode, thread, earlier)
  const linked = !!knowledgeIds?.length && !isRemote && !analysis
  const rememberSources = (sources: string[] | undefined) => {
    if (thread && !isRemote) patchThread(thread.id, () => ({ knowledgeIds: sources }))
    show({ knowledgeIds: sources })
  }
  const query = isRemote ? undefined : draft.match(/^\/([^\s]*)$/)?.[1]
  const pendingStop = useHub(
    (s) => isRemote && !!working && s.reports.some((r) => waitingFor(r, 'stop/' + working.id)),
  )
  const submitting = useRef(false)
  const close = () => setMenu(undefined)
  const voice = useDictation(area, loading, close)
  const switchModel = () => {
    close()
    if (!data().bindings.length && !station?.profile) show({ activeDialog: 'api' })
    else openModels(true)
  }
  useModelRequest(thread, false, switchModel)
  const updateEffort = (choice: typeof effort) => {
    once.clear()
    show({ effort: choice })
    if (thread && !thread.origin) patchThread(thread.id, () => ({ effort: choice }))
  }
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !document.querySelector('dialog[open]'))
        setMenu(undefined)
    }
    const escape = (e: Event) => {
      if (menu) {
        setMenu(undefined)
        e.preventDefault()
      }
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('lingyuan:back', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('lingyuan:back', escape)
    }
  }, [menu])
  const submitNow = () => {
    if (submitting.current) return
    if (copies.problem) return toast(copies.problem, 'alert')
    close()
    submitting.current = true
    void sendDraft(undefined, once.active)
      .then((tid) => {
        if (tid) once.consume()
        // A local send should follow its reply even after inspecting an old
        // message. Background updates and draft changes leave reading in place.
        if (tid && tid === thread?.id && ui().thread === tid && ui().page === 'thread') onSent?.()
      })
      .finally(() => {
        submitting.current = false
      })
  }
  const queueOrSend = () => {
    if (loading || submitting.current) return
    if (!draft.trim() && !attachments.length) {
      area.current?.focus()
      return
    }
    if (linked && draft.trim() && !attachments.some((f) => f.evidence) && attachments.length < 10) {
      setMenu('reviewEvidence')
      return
    }
    submitNow()
  }
  const localPDFs = isRemote || ownsWindow || working ? [] : draftDocuments(attachments)
  const usePages =
    !!localPDFs.length &&
    localPDFs.length === attachments.length &&
    mode === 'auto' &&
    !linked &&
    (!web || web === 'off') &&
    pageInstruction(draft)
  const pagePanel = () => {
    if (loading || submitting.current) return
    close()
    show({ activeDialog: 'pdfFromDraft' })
  }
  const goalReview = () => {
    close()
    if (fresh) return toast('请先移除 /fresh，再单独设定交付目标。')
    if (!binding) return switchModel()
    if (isRemote || loading || working || hasQueue(thread) || ownsWindow)
      return toast('请先结束窗口操作，并在空闲的本机对话设定目标。', 'alert')
    if ((mode !== 'auto' && mode !== 'execute') || (web && web !== 'off'))
      return toast('交付目标在智能或执行模式使用，请先关闭联网查证。', 'alert')
    if (attachments.some((f) => f.analysis || f.work || f.sourceVersion))
      return toast('请先处理已选择的专用任务材料。', 'alert')
    aim(true)
  }
  const teamReview = () => {
    close()
    if (fresh) return toast('请先移除 /fresh，再使用团队分工。')
    if (!binding) return switchModel()
    if (isRemote || working || hasQueue(thread) || ownsWindow || loading)
      return toast('请在空闲的本机对话分工，先结束窗口操作或处理队列。', 'alert')
    if (attachments.length) return toast('直接分工只用文字。有附件时，请在智能模式说明分工。', 'alert')
    openTeam(true)
  }
  const windowHint =
    showWindows &&
    !working &&
    !loading &&
    !hasQueue(thread) &&
    !attachments.length &&
    !analysis &&
    !linked &&
    !skipWindow &&
    !ownsWindow &&
    (mode === 'auto' || mode === 'execute') &&
    (!web || web === 'off')
      ? windowRequest(withoutDirective(draft))
      : undefined
  function connectWindow() {
    close()
    if (!binding) return switchModel()
    allowWindow(windowHint || true)
  }
  const send = () => {
    if (commands.submit()) return
    if (picked()) return queueOrSend()
    if (!isRemote && goalCommand.test(draft.trim())) return goalReview()
    if (!isRemote && teamCommand.test(draft.trim())) return teamReview()
    if (windowHint) return connectWindow()
    if (ownsWindow && computer.status === 'paused' && windowRequest(withoutDirective(draft)))
      return connectWindow()
    if (fresh) return queueOrSend()
    if (usePages) return pagePanel()
    if (attachments.length) return queueOrSend()
    reply.choose(
      draft,
      () => {
        if (
          thread &&
          binding &&
          !working &&
          !ownsWindow &&
          !linked &&
          (!web || web === 'off') &&
          (mode === 'auto' || mode === 'execute')
        ) {
          const items = revisionCandidates(thread, draft)
          if (items.length) {
            close()
            reviewTargets({ thread: thread.id, items })
            return
          }
          const files = recentSources(thread, draft)
          if (files.length) {
            close()
            showFiles({ thread: thread.id, items: files })
            return
          }
        }
        queueOrSend()
      },
      () => {
        if (ui().thread === thread?.id && ui().draft === draft) show({ draft: '' })
      },
    )
  }
  const select = (skill: Skill) => {
    show({ draft: query !== undefined ? '' : draft, skillId: skill.id })
    close()
    requestAnimationFrame(() => area.current?.focus())
  }
  const edit = (value: string) => {
    const command = value.match(/^\/(\S+)\s+([\s\S]*)/)
    if (
      command &&
      !isRemote &&
      !teamCommand.test(value) &&
      !goalCommand.test(value) &&
      !freshRequest(value)
    ) {
      const found = commandSkill(command[1])
      if (found) {
        show({ draft: command[2], skillId: found.id })
        close()
        return
      }
    }
    show({ draft: value })
  }
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    if (thread?.origin) {
      if (files.length !== 1) return toast('请每次给原设备发送一个文件。', 'alert')
      return beginSend({ remoteTask: thread.id, peer: peerKey(thread.origin), file: files[0] })
    }
    if (analysis) return toast('本机分析表需单独提交。请先移除表格，或新开对话添加普通文件。', 'alert')
    const items = [...files]
    close()
    setLoading(true)
    try {
      await loadAttachments(items)
    } catch (e) {
      warn(e)
    } finally {
      setLoading(false)
    }
  }
  const chooseFiles = () => {
    close()
    file.current?.click()
  }
  const setProject = (value?: string) => {
    try {
      if (thread && thread.project !== value) moveChat(thread, value)
      show({ project: value })
    } catch (e) {
      warn(e)
    }
    close()
  }
  const quick = (type: ComposerMode) => {
    if (type === 'chat' && ownsWindow) stopComputer()
    show({ mode: type })
    close()
    area.current?.focus()
  }
  const checkOnline = (action: 'search' | 'links') => {
    if (ownsWindow) stopComputer()
    // Smart mode already runs this one turn as chat. Keep the user's mode
    // so their next request for a file can still call the delivery tools.
    show({ mode: mode === 'auto' ? 'auto' : 'chat', web: action })
    close()
  }
  const repository =
    isDesktop && activeCode && /^[a-f0-9]{64}$/i.test(activeCode.id) ? activeCode : undefined
  const adopt = (setup: ModelSet) => {
    quick(setup.mode)
    updateEffort(setup.effort)
    show({ skillId: setup.skill })
  }
  const commands = usePromptCommands({
    preset: { code: false, adopt },
    thread,
    field: area,
    folder: activeCode?.id,
    draft,
    edit: (value) => show({ draft: value }),
    disabled:
      typing.composing ||
      isRemote ||
      loading ||
      !!menu ||
      mention.shown ||
      modelMenu ||
      sets ||
      consult ||
      choosingGoal,
    access: activeCode && {
      value: fileAccess(activeCode.access),
      pick: (access) => {
        if (!chooseAccess(thread?.id, activeCode.id, access))
          return toast('当前项目已变化，请重新选择。', 'alert')
        if (mode === 'chat' || mode === 'plan') toast('已保存文件权限，智能或执行模式下生效。')
      },
    },
    actions: {
      model: switchModel,
      api: () => show({ activeDialog: 'api' }),
      mcp: platform.kind !== 'browser' ? openServices : undefined,
      preset: openSets,
      team: teamReview,
      goal: goalReview,
      effort: () => setMenu('options'),
      mode: () => setMenu('mode'),
      skills: () => setMenu('skills'),
      attach: !analysis ? chooseFiles : undefined,
      folder: !analysis
        ? isDesktop && !activeCode
          ? () =>
              void chooseFolder({
                threadId: thread?.id,
                projectId: thread?.project ?? project,
                intent: 'bind',
              })
          : () => inspectCode(true)
        : undefined,
      files: thread && activeCode ? () => chooseProjectFiles(thread.id) : undefined,
      projects: () => setMenu('projects'),
      context: thread ? () => inspectContext(thread) : undefined,
      compact: thread ? () => inspectContext(thread, 'compact') : undefined,
      side: thread ? () => chooseSide(thread.id) : undefined,
      write: thread ? () => choosePaper(thread.id, thread.openPapers?.[0]) : undefined,
      search: () => show({ search: true, searchWithin: thread?.id }),
      web: kind ? () => setMenu('web') : undefined,
      help: () => show({ activeDialog: 'manual' }),
      git: repository ? () => void openChatRepository(repository, thread?.id).catch(warn) : undefined,
      worktree: repository
        ? () => void openChatRepository(repository, thread?.id, 'worktrees').catch(warn)
        : undefined,
    },
    skill: (skill) => show({ skillId: skill.id }),
  })
  const writing = useDraftArea(
    area,
    draft,
    thread?.id,
    typing.composing || !!menu || mention.shown || commands.opened,
  )
  const guarded = usePrivatePaste({
    area,
    text: draft,
    destination: JSON.stringify([thread?.id, activeCode?.id, project]),
    active: () => ui().draft === draft && ui().thread === thread?.id,
    write: (text) => {
      mention.close()
      commands.changed()
      show({ draft: text })
    },
  })
  const ModeIcon = mode === 'execute' ? Zap : mode === 'plan' ? ClipboardList : MessagesSquare
  const next =
    !working &&
    !draft.trim() &&
    !attachments.length &&
    !loading &&
    !commands.opened &&
    !typing.composing &&
    !ownsWindow &&
    nextLocal(thread)
  const plainTask =
    mode === 'chat' && !isRemote && !analysis && (!web || web === 'off') ? taskHint(draft) : undefined
  return (
    <div
      className={'compose-shell ' + (thread ? 'compact-compose' : '') + (dragging ? ' dragging' : '')}
      ref={box}
      data-project-drop={folderDrop ? 'local' : undefined}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (handleFolderDrop(e.nativeEvent, thread, folderDrop)) return
        void upload(e.dataTransfer.files)
      }}
    >
      <input
        hidden
        ref={file}
        multiple
        type="file"
        accept={attachmentTypes}
        onChange={(e) => {
          void upload(e.target.files)
          e.target.value = ''
        }}
      />
      {mention.layer}
      {copies.banner}
      {commands.layer}
      {thread && !isRemote && <ContextPanel key={thread.id} thread={thread} />}
      {menu === 'mode' && (
        <div className="composer-menu mode-menu">
          {composeModes.map((m) => (
            <button key={m} data-active={m === mode} onClick={() => quick(m)}>
              <span className="row-data">
                <strong>{modeLabels[m]}</strong>
                <small>{m === 'auto' ? '按需回答、生成文件或处理已关联的项目' : modeHelp[m]}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {touch && !isRemote && <AlbumInput inputRef={album} label="为对话选取照片" />}
      {menu === 'add' && (
        <AddActions
          mobile={touch}
          close={close}
          media={
            <>
              {' '}
              {platform.capturePage && (
                <button
                  aria-label="拍照提问"
                  disabled={analysis}
                  onClick={() => {
                    close()
                    void takePhoto()
                  }}
                >
                  <Camera size={17} />
                  {touch ? '拍照' : '拍照提问'}
                </button>
              )}
              {touch && (
                <button
                  aria-label="从相册选图"
                  disabled={analysis}
                  onClick={() => {
                    close()
                    album.current?.click()
                  }}
                >
                  <Gallery size={17} />
                  {touch ? '相册' : '从相册选图'}
                </button>
              )}
              <button aria-label="上传文件或图片" disabled={analysis} onClick={chooseFiles}>
                <Paperclip size={17} />
                {touch ? '文件' : '上传文件或图片'}
              </button>
              <button aria-label="扫描与识字" onClick={() => go('scan')}>
                <ScanLine size={17} />
                {touch ? '扫描' : '扫描与识字'}
              </button>
            </>
          }
          common={
            <>
              {' '}
              <button onClick={() => setMenu('skills')}>
                <Sparkles size={17} />
                选择技能
              </button>
              {platform.kind !== 'browser' && (
                <button
                  onClick={() => {
                    close()
                    openServices()
                  }}
                >
                  <Plug size={17} />
                  工具服务
                </button>
              )}
              {voice.alternative}
              {showWindows && (
                <button
                  disabled={analysis || !!working}
                  onClick={() => {
                    close()
                    allowWindow(true)
                  }}
                >
                  <Monitor size={17} />
                  电脑操作
                </button>
              )}
              <button
                onClick={() => {
                  close()
                  show({ activeDialog: 'outputs' })
                }}
              >
                <FolderOpen size={17} />
                对话文件
              </button>
              <button disabled={analysis} onClick={() => setMenu('files')}>
                <FileText size={17} />
                引用本机资料
              </button>
              <button disabled={analysis} onClick={() => setMenu('evidence')}>
                <Search size={17} />
                从知识库找证据
              </button>
            </>
          }
          secondary={
            <>
              {' '}
              <button
                disabled={analysis}
                onClick={() => {
                  close()
                  mention.open()
                }}
              >
                <AtSign size={17} />
                {activeCode ? '引用项目文件或资料' : '选取文字与回复'}
              </button>
              <button
                disabled={analysis}
                onClick={() => {
                  close()
                  inspectCode(true)
                }}
              >
                <CodeXml size={17} />
                {activeCode ? '查看代码范围' : '关联代码项目'}
              </button>
              <button
                disabled={attachments.length > 0 && !analysis}
                onClick={() => {
                  close()
                  selectAnalysis()
                }}
              >
                <ChartScatter size={17} />
                本机分析表格
              </button>
              {!isRemote && (
                <button
                  onClick={() => {
                    close()
                    show({ activeDialog: 'pdfPlans' })
                  }}
                >
                  <FileStack size={17} />
                  本机处理 PDF
                </button>
              )}
              {!analysis && !working && (
                <button onClick={goalReview}>
                  <GoalIcon size={17} />
                  交付目标
                </button>
              )}
              <button onClick={() => setMenu('calculate')}>
                <Calculator size={17} />
                本机核算
              </button>
              <button
                disabled={analysis}
                onClick={() =>
                  go('team', { teamRequest: { id: id(), prompt: draft, attachments, mode: 'roles' } })
                }
              >
                <UsersRound size={17} />
                邀请团队协作
              </button>
              <button
                disabled={analysis}
                onClick={() =>
                  go('team', { teamRequest: { id: id(), prompt: draft, attachments, mode: 'models' } })
                }
              >
                <Columns2 size={17} />
                对比多个模型
              </button>
              <button onClick={() => setMenu('projects')}>
                <Folder size={17} />
                关联项目
              </button>
              <button onClick={() => setMenu('options')}>
                <SlidersHorizontal size={17} />
                思考强度
              </button>
              <button onClick={() => setMenu('web')}>
                <Globe2 size={17} />
                联网查证
              </button>
            </>
          }
          privacy={
            <button onClick={flipPrivacy}>
              {localChat ? <MonitorSmartphone size={17} /> : <LockKeyhole size={17} />}
              {localChat ? '允许此对话同步给配对设备' : '此对话仅保存在本机'}
            </button>
          }
        />
      )}
      {menu === 'skills' && (
        <Suspense fallback={<Spinner />}>
          <ChooseSkill
            term={query || ''}
            draft={query === undefined ? draft : ''}
            touch={touch}
            pick={select}
            close={close}
          />
        </Suspense>
      )}
      {menu === 'files' && <AttachPicker close={close} />}
      {menu === 'calculate' && (
        <Suspense fallback={<Spinner />}>
          <MathDesk composer initial={typedExpression(draft)} close={close} />
        </Suspense>
      )}
      {!analysis && !isRemote && (menu === 'evidence' || menu === 'reviewEvidence') && (
        <Suspense fallback={<Spinner />}>
          <ChatSearch
            key={thread?.id || 'new'}
            automatic={menu === 'reviewEvidence'}
            question={draft}
            attachments={attachments}
            initial={knowledgeIds}
            close={close}
            apply={(files, ids, immediate) => {
              rememberSources(ids)
              if (files.length) show((s) => ({ attachments: [...s.attachments, ...files] }))
              if (immediate) submitNow()
              else close()
            }}
          />
        </Suspense>
      )}
      {menu === 'web' && (
        <Modal
          small
          title="联网查证"
          close={close}
          hint={
            (ownsWindow ? '开启后会结束当前窗口授权。' : '') +
            '只对下一次发送生效。模型服务会决定是否搜索和阅读网页，可能增加费用。'
          }
        >
          {kind ? (
            <div className="group-list">
              <Row
                icon={Globe2}
                title="搜索公开网页"
                note={
                  kind === 'deepseek'
                    ? '使用 DeepSeek 搜索与网页阅读'
                    : '使用 Responses 联网工具，需服务商支持'
                }
                onClick={() => checkOnline('search')}
              />
              {kind === 'deepseek' && (
                <Row
                  icon={FileText}
                  title="只读消息里的链接"
                  note="不主动搜索其他网页"
                  onClick={() => checkOnline('links')}
                />
              )}
              <Row
                icon={X}
                title="关闭联网"
                onClick={() => {
                  show({ web: 'off' })
                  close()
                }}
              />
            </div>
          ) : (
            <div className="soft-box stack">
              <p>可在 DeepSeek 官方直连或支持联网工具的 GPT Responses 方案中使用。</p>
              <button
                className="btn"
                onClick={() => {
                  close()
                  show({ activeDialog: 'route' })
                }}
              >
                选择模型
              </button>
            </div>
          )}
          <p className="footnote">
            「智能」下可以要求查询资料并制作 Word、Excel、PPT 或
            PDF。有网页出处时，灵元会在本机排版。仅需回答可选「对话」。请避免发送私有链接和含口令的网址。
          </p>
        </Modal>
      )}
      {privacy.prompt}
      {windowAccess && showWindows && (
        <Suspense fallback={<Spinner />}>
          <WindowAccess
            scope={scope()}
            threadId={thread?.id}
            suggested={typeof windowAccess === 'string' ? windowAccess : undefined}
            withoutWindow={
              typeof windowAccess === 'string'
                ? () => {
                    allowWindow(false)
                    skip(true)
                    requestAnimationFrame(() => area.current?.focus({ preventScroll: true }))
                  }
                : undefined
            }
            close={() => allowWindow(false)}
            activated={() => {
              if (thread && !thread.private) privacy.toggle()
              show({ localOnly: true, mode: mode === 'chat' ? 'auto' : mode, web: 'off' })
              if (typeof windowAccess === 'string') {
                allowWindow(false)
                requestAnimationFrame(() => area.current?.focus({ preventScroll: true }))
              }
            }}
          />
        </Suspense>
      )}
      {ownsWindow && showWindows && <ComputerBar open={() => allowWindow(true)} />}
      {reply.dialog}
      {fileChoices && thread?.id === fileChoices.thread && (
        <Suspense fallback={<Spinner />}>
          <ChooseSources
            thread={thread}
            choices={fileChoices.items}
            close={() => showFiles(undefined)}
            send={queueOrSend}
          />
        </Suspense>
      )}
      {targets && thread?.id === targets.thread && (
        <Suspense fallback={<Spinner />}>
          <RevisionSheet
            items={targets.items}
            thread={thread}
            close={() => reviewTargets(undefined)}
            send={queueOrSend}
          />
        </Suspense>
      )}
      {choosingGoal && binding && !isRemote && (
        <Suspense fallback={<Spinner />}>
          <GoalDialog
            draft={draft}
            selected={binding.id}
            model={binding.name}
            destination={JSON.stringify([
              project,
              activeCode?.id,
              thread?.id,
              mode,
              skillId,
              effort,
              once.active?.level,
              attachments.map((f) => f.id),
            ])}
            folder={activeCode}
            files={attachments.length}
            close={() => aim(false)}
            start={async (goal, text) => {
              const active = ui()
              if (
                active.thread !== thread?.id ||
                active.draft !== draft ||
                active.attachments !== attachments ||
                active.project !== project ||
                ownsComputer(scope(), thread?.id)
              )
                throw Error('对话或草稿已变化。')
              const tid = await sendDraft({ goal, text }, once.active)
              if (tid) once.consume()
              if (tid && ui().thread === tid && tid === thread?.id) onSent?.()
              return !!tid
            }}
          />
        </Suspense>
      )}
      {consult && binding && !isRemote && (
        <Suspense fallback={<Spinner />}>
          <DirectTeam
            text={draft}
            thread={thread?.id}
            target={JSON.stringify([project, activeCode?.id])}
            binding={binding.id}
            skill={skillId}
            close={() => openTeam(false)}
            start={async (batch) => {
              const s = ui()
              if (
                s.thread !== thread?.id ||
                s.draft !== draft ||
                s.attachments.length ||
                ownsComputer(scope(), s.thread) ||
                s.project !== project
              )
                throw Error('草稿或目标已经变化，请重新核对。')
              const tid = await startDirectTeam(batch, {
                private: s.localOnly,
                thread: s.thread,
                workspace: s.thread ? undefined : s.nextWorkspace,
                project: s.project,
                composerMode: s.mode,
                skill: s.skillId,
                effort: s.effort,
                nextBinding: s.thread ? undefined : s.nextBinding,
                knowledgeIds: s.knowledgeIds,
                binding,
              })
              if (ui().thread === tid && tid === thread?.id) onSent?.()
            }}
          />
        </Suspense>
      )}
      {sets && !isRemote && (
        <Suspense fallback={null}>
          <ModelSets
            key={thread?.id ?? 'draft'}
            thread={thread}
            project={project}
            draft={nextBinding}
            mode={mode}
            skill={skillId}
            effort={effort}
            close={() => showSets(false)}
            pick={adopt}
          />
        </Suspense>
      )}
      {modelMenu && !isRemote && (
        <Suspense fallback={null}>
          <QuickModels
            key={thread?.id ?? 'draft'}
            thread={thread}
            project={project}
            draft={nextBinding}
            route={promptRoute}
            effort={effort}
            think={updateEffort}
            sets={openSets}
            anchor={modelAnchor}
            close={() => {
              openModels(false)
              if (!touch)
                requestAnimationFrame(() => {
                  if (!document.querySelector('dialog[open]')) area.current?.focus()
                })
            }}
          />
        </Suspense>
      )}
      {menu === 'options' && (
        <ThinkingPicker
          route={promptRoute}
          wanted={effort}
          close={close}
          choose={updateEffort}
          temporary={once.active?.level}
          once={once.choose}
        />
      )}
      {menu === 'projects' && (
        <div className="composer-menu">
          <button onClick={() => setProject(undefined)}>不关联项目</button>
          {projects.map((p) => (
            <button key={p.id} onClick={() => setProject(p.id)}>
              <Folder size={16} />
              {p.title}
            </button>
          ))}
          <button className="accent" onClick={() => go('spaces')}>
            <Plus size={16} />
            新建或管理项目
          </button>
        </div>
      )}
      {(codePanel || activeCode) && !isRemote && (
        <CodeScope thread={thread} open={codePanel} setOpen={inspectCode} windowTask={ownsWindow} />
      )}
      {working && !isRemote && <TurnEditNotice run={working.id} />}
      {windowHint && (
        <button
          type="button"
          className="ly-deliver-mode"
          onClick={connectWindow}
          aria-haspopup="dialog"
          title="选择要操作的窗口，核对权限后再发送"
        >
          <Monitor size={16} />
          <span>电脑操作 · {windowLevels[windowHint]}</span>
          <strong>选择窗口</strong>
          <ChevronRight size={14} />
        </button>
      )}
      {binding &&
        !windowHint &&
        !isRemote &&
        !analysis &&
        !loading &&
        !working &&
        !hasQueue(thread) &&
        !linked &&
        !ownsWindow &&
        !usePages &&
        !choosingGoal &&
        (!web || web === 'off') &&
        (mode === 'auto' || mode === 'execute') &&
        !attachments.some((item) => item.analysis || item.work || item.sourceVersion) && (
          <SuggestedDelivery text={draft} open={goalReview} />
        )}
      {plainTask?.direct && plainTask.format && (
        <button type="button" className="ly-deliver-mode" onClick={() => quick('auto')}>
          <FileOutput size={16} />
          <span>当前只回复文字</span>
          <strong>切到智能生成文件</strong>
          <ChevronRight size={14} />
        </button>
      )}
      {!isRemote && <McpChip />}
      {(fresh ||
        localChat ||
        (!!(thread?.localContext || thread?.historyRange || thread?.brief) && !isRemote) ||
        role ||
        space ||
        loading ||
        attachments.length > 0 ||
        earlier.length > 0 ||
        linked ||
        (web && web !== 'off')) && (
        <div className="compose-chips">
          {fresh && (
            <button
              type="button"
              className="chip"
              title="本轮不读上文，后续自动整理也跳过这轮。点击恢复常规发送。"
              aria-label="取消本轮不带上文"
              onClick={() => {
                show({ draft: withoutDirective(draft) })
                area.current?.focus()
              }}
            >
              <Layers3 size={14} />
              本轮不带上文
              <X size={13} />
            </button>
          )}
          {!fresh && (thread?.localContext || thread?.historyRange || thread?.brief) && !isRemote && (
            <button className="chip" title="核对将带入的摘录和消息" onClick={() => inspectContext(thread)}>
              <Layers3 size={14} />
              {thread.historyRange
                ? rangeNames[thread.historyRange]
                : thread.brief
                  ? thread.localContext
                    ? '要点与摘录'
                    : '固定要点'
                  : '上下文摘录'}
            </button>
          )}
          {linked && (
            <span className="chip ly-compose-file">
              <button onClick={() => setMenu('evidence')} title="调整知识库检索范围">
                <LibraryBig size={14} />
                <span>随问检索 · {knowledgeIds?.length}</span>
              </button>
              <button
                onClick={() => rememberSources(undefined)}
                aria-label="关闭随问检索"
                title="关闭随问检索"
              >
                <X size={14} />
              </button>
            </span>
          )}
          {localChat && (
            <span title="不自动同步给其他设备。发给模型时仍会提交相应内容。" className="chip">
              <LockKeyhole size={13} />
              仅本机
            </span>
          )}
          {web && web !== 'off' && (
            <button className="chip selected" onClick={() => show({ web: 'off' })}>
              <Globe2 size={14} />
              {web === 'links' ? '阅读链接' : '联网查证'}
              {onlineDocument && ' · ' + webNames[onlineDocument]}
              <X size={13} />
            </button>
          )}
          {space && (
            <button className="chip" onClick={() => setProject(undefined)}>
              <Folder size={14} />
              {space.title}
              <X size={13} />
            </button>
          )}
          {role && (
            <button className="chip selected" onClick={() => show({ skillId: undefined })}>
              <Sparkles size={14} />
              {role.name}
              <X size={13} />
            </button>
          )}
          {thread && earlier.length > 0 && <FollowUp key={thread.id} thread={thread} earlier={earlier} />}
          {!!localPDFs.length && (
            <button
              className={'chip' + (usePages ? ' selected' : '')}
              type="button"
              onClick={pagePanel}
              disabled={loading}
              title="使用当前草稿中的原始 PDF，不发送给模型"
            >
              <FileStack size={14} />
              {usePages ? '先核对页序' : '本机排页'} · {localPDFs.length} 份
            </button>
          )}
          <DraftFiles
            files={attachments}
            execute={mode === 'execute' || mode === 'auto'}
            loading={loading}
            remote={isRemote}
          />
          {loading && (
            <span className="chip">
              <Spinner />
              读取材料…
            </span>
          )}
        </div>
      )}
      {!isRemote && plan.problem && (
        <button
          className="ly-plan-warning"
          onClick={() => show({ activeDialog: reauth ? 'login' : 'route' })}
        >
          {applyLabels[plan.source]} ·{' '}
          {reauth ? '登录已过期，点这里继续登录' : plan.problem + '，点击重新选择方案'}
        </button>
      )}
      {analysis && (
        <div className="ly-analysis-info">
          <ChartScatter size={14} />
          {mode !== 'execute' && mode !== 'auto'
            ? '切回执行模式后才能提交本机分析。'
            : '表格只提供列名、行数和权限标记。分析前需确认，按所选权限返回汇总。'}
        </div>
      )}
      {guarded.notice}
      {writing.button}
      <textarea
        key={typing.identity}
        id={writing.id}
        data-composer
        {...commands.attrs}
        rows={1}
        ref={area}
        value={draft}
        placeholder={
          dragging
            ? folderDrop
              ? '松开添加文件，或选择一个项目文件夹'
              : '松开以添加文件'
            : reply.question
              ? '回复或补充要求…'
              : isRemote
                ? '回复 ' + thread?.origin?.name + ' 上的任务…'
                : thread?.queueHold
                  ? '添加到待发队列…'
                  : working
                    ? ownsWindow
                      ? '窗口操作结束后再发送'
                      : '输入下一条消息…'
                    : role
                      ? role.id === smart.id
                        ? '输入任务，自动匹配技能…'
                        : '发给' + role.name + '…'
                      : linked
                        ? '在所选资料中查找…'
                        : activeCode
                          ? '描述任务，输入 @ 选择文件'
                          : thread
                            ? '继续提问…'
                            : '输入问题或任务…'
        }
        aria-label="输入任务"
        onChange={(e) => {
          commands.changed()
          const input = e.nativeEvent as InputEvent
          if (typing.literal(input)) {
            show({ draft: e.currentTarget.value })
            mention.close()
            return
          }
          edit(e.target.value)
          if (input.inputType === 'insertFromPaste' || input.inputType === 'insertFromDrop') mention.close()
          else if (!input.isComposing) mention.typed(e.currentTarget)
        }}
        onCompositionStart={typing.start}
        onCompositionEnd={(e) => {
          typing.finish()
          mention.typed(e.currentTarget)
        }}
        onBlur={typing.blur}
        onPointerDown={mention.close}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            void upload(e.clipboardData.files)
          } else guarded.pasted(e)
        }}
        onKeyDown={(e) => {
          if (typing.handled(e)) return
          if (mention.pressed(e)) return
          if (commands.handle(e)) return
          if (!menu && !mention.shown && !commands.opened && typing.indent(e, draft)) return
          if (e.key === 'Escape') {
            close()
            return
          }
          if (e.key === 'Enter' && !e.shiftKey && (!isAndroid || e.ctrlKey)) {
            e.preventDefault()
            send()
          }
        }}
      />
      <div className="compose-actions">
        {!isRemote ? (
          <>
            <IconButton
              icon={Plus}
              size={21}
              label="添加文件、技能或项目"
              extra="add-button"
              active={menu === 'add'}
              onClick={() => setMenu(menu === 'add' ? undefined : 'add')}
            />
            <button
              className="tool-btn"
              data-mode={mode}
              onClick={() => setMenu(menu === 'mode' ? undefined : 'mode')}
            >
              <ModeIcon size={16} />
              {modeLabels[mode]}
              <ChevronDown size={13} />
            </button>
            <button
              className="tool-btn wide-tool ly-skill-entry"
              aria-label="选择技能"
              title="选择技能"
              onClick={() => setMenu(menu === 'skills' ? undefined : 'skills')}
            >
              <Blocks size={15} />
              <span>技能</span>
            </button>
            {!analysis && !activeCode && (
              <FolderButton
                direct={!touch}
                className="wide-tool"
                thread={thread}
                projectId={thread?.project ?? project}
              />
            )}
            {showWindows && !windowHint && !ownsWindow && !analysis && !working && (
              <button
                type="button"
                className="tool-btn wide-tool ly-computer-entry"
                title="电脑操作"
                aria-label="授权电脑操作"
                onClick={() => {
                  close()
                  allowWindow(true)
                }}
              >
                <Monitor size={16} />
                <span>电脑操作</span>
              </button>
            )}
            <div className="flex-1" />
            {touch && platform.capturePage && thread && !analysis && !working && <CameraAction compact />}
            {kind && (mode === 'chat' || mode === 'auto') && (
              <IconButton
                icon={Globe2}
                active={!!web && web !== 'off'}
                label="联网查证"
                size={16}
                extra="wide-tool"
                onClick={() => setMenu('web')}
              />
            )}
            {voice.button}
            <button
              className="tool-btn model-switch"
              ref={modelAnchor}
              aria-haspopup="dialog"
              aria-expanded={modelMenu}
              onClick={switchModel}
              title={binding ? '切换模型' : '连接模型或添加 API'}
              aria-description={
                binding
                  ? [
                      applyLabels[plan.source],
                      binding.name,
                      binding.route.kind === 'station' ? binding.route.group : '',
                      binding.route.model,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : plan.problem
              }
            >
              <span>
                {reauth ? (
                  '重新登录'
                ) : plan.problem ? (
                  '重新选择模型'
                ) : binding ? (
                  <>
                    {binding.route.kind === 'station' && (
                      <span className="ly-model-group">{binding.route.group} · </span>
                    )}
                    {modelChip(binding)}
                  </>
                ) : station?.profile || data().bindings.length ? (
                  '选择模型'
                ) : (
                  '添加 API'
                )}
              </span>
              <ChevronDown size={14} />
            </button>
            <ThinkingButton
              route={promptRoute}
              wanted={effort}
              temporary={once.active?.level}
              active={menu === 'options'}
              open={() => setMenu('options')}
            />
          </>
        ) : (
          <>
            <IconButton
              icon={Paperclip}
              label="发文件给原设备"
              onClick={() =>
                thread?.origin && beginSend({ remoteTask: thread.id, peer: peerKey(thread.origin) })
              }
            />
            <IconButton icon={AtSign} label="引用文字到回复" onClick={mention.open} />
            <span className="remote-compose">
              <SendHorizontal size={14} />
              <span>由 {thread?.origin?.name} 执行</span>
            </span>
          </>
        )}
        {working && (
          <IconButton
            label={pendingStop ? '等待停止确认' : '停止任务'}
            disabled={pendingStop}
            icon={Square}
            onClick={() => stopEntry(thread!, working.id)}
            extra="stop-button"
            size={15}
          />
        )}
        {next && thread ? (
          <QueueNext thread={thread} item={next} onSent={onSent} />
        ) : (
          (!working || draft.trim() || attachments.length > 0) && (
            <button
              className="send"
              title={
                commands.opened
                  ? '执行所选快捷操作'
                  : windowHint
                    ? '选择窗口后再发送'
                    : usePages
                      ? '先在本机核对 PDF 页序，不发送附件'
                      : '发送'
              }
              aria-label={
                commands.opened
                  ? '执行所选快捷操作'
                  : windowHint
                    ? '选择窗口后再发送'
                    : usePages
                      ? '核对 PDF 页序'
                      : thread?.queueHold
                        ? '加入待发队列'
                        : '发送任务'
              }
              disabled={
                loading ||
                (analysis && mode !== 'execute' && mode !== 'auto') ||
                (!draft.trim() && !attachments.length)
              }
              onClick={send}
            >
              <ArrowUp size={21} strokeWidth={2.4} />
            </button>
          )
        )}
      </div>
    </div>
  )
}
