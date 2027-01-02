import { useSentText } from '../private-paste/useSentText'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReadingScroll } from './useReadingScroll'
import './thread-options.css'
import { restoreQuestion } from '../conversation-context/fresh'
import { activityKey, markTasks, unread } from '../core/activity'
import {
  ArrowDown,
  ArrowRight,
  Bookmark,
  CalendarDays,
  MonitorSmartphone,
  Mail,
  MailOpen,
  MessagesSquare,
  Ellipsis,
  ChevronDown,
  ChevronUp,
  Copy,
  FileDown,
  FileText,
  FolderOpen,
  GraduationCap,
  GitBranch,
  History,
  Layers3,
  Images,
  PenLine,
  Pin,
  Presentation,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react'
import {
  go,
  id,
  threadById,
  openStudio,
  openPlan,
  patchThread,
  saveAside,
  scope,
  short,
  show,
  ui,
  toast,
  update,
  useData,
  useUI,
  warn,
} from '../core/app'
import {
  busy,
  changeTask,
  decide,
  hasTurnOffer,
  permitTurnFiles,
  forkThread,
  isWaiting,
  notifyThread,
  removeThread,
  renameThread,
  submit,
} from '../core/runner'
import { skillById } from '../core/skills'
import { effortNames } from '../engine/effort'
import { WorkActions } from '../delivery/FileActions'
import { PaperCard } from '../paper-cards/Entry'
import { FileSetCard } from '../delivery/FileSetCard'
import { TaskFolderLink } from '../code/worktrees/TaskFolderLink'
import { CommitLink } from '../code/repository/agent/Entry'
import { LookupLinks } from '../code/lookup/LookupLinks'
import { LayoutLinks } from '../code/layout-check/LayoutLinks'
import ProjectResults from '../code/present/ProjectResults'
import { TurnEntry } from '../code/turns/TurnEntry'
import { replyFiles } from '../delivery/files'
import { openPdfExport } from '../core/pdf'
import { chooseAccess, fileAccess } from '../core/file-access'
import { priorRequest } from '../core/recovery'
import { canRewrite } from '../conversation-branches/model'
import { ShareHistory } from './ShareHistory'
import { reviseInChat } from '../core/material'
import { isEditable, type Editable } from '../office/follow'
import WritingFrame from '../writing/Frame'
import { canReviewAnswer } from '../answer-review/source'
import { ReplyCheck, ReviewButton } from '../calculation/Entry'
import {
  choosePaper,
  chooseSide,
  choosePreview,
  showResult,
  useWriter,
  changeTarget,
} from '../writing/state'
import { PanelRightOpen } from 'lucide-react'
import { usageCoverage } from '../core/receipts'
import type { ChatEntry, Thread as ChatThread } from '../core/types'
import type { StudioKind } from '../studio/contract'
import { Composer } from './Composer'
import { pending } from '../core/prompt-queue'
import { copyText } from '../core/clipboard'
import { inspectContext } from './ContextPanel'
import { ContextStatus } from './ContextStatus'
import { lazy, Suspense } from 'react'
import { localConsult } from '../team/consult/contract'
import { gitLocalOnly } from '../code/repository/agent/names'
import { npmReview, reviewOnDesktop } from '../code/project-tasks/protocol'
import { localReview as caseReview, localHint as caseHint } from '../code/module-cases/schema'
const ModuleApproval = lazy(() => import('../code/module-cases/Approval'))
import { pythonLocalOnly } from '../code/python-project/agent/names'
import { AnswerText, SentFiles } from './Materials'
const ProjectPatch = lazy(() => import('./ProjectPatch'))
const HistoryReview = lazy(() => import('../project-recall/Review'))
const DrawingPreview = lazy(() => import('../delivery/DrawingPreview'))
const ConsultApproval = lazy(() =>
  import('../team/consult/Panel').then((m) => ({ default: m.ConsultApproval })),
)
const ExportCheck = lazy(() => import('../office/verification/Report'))
const GoalSummary = lazy(() => import('../delivery-goal/Summary'))
const ConsultProgress = lazy(() =>
  import('../team/consult/Panel').then((m) => ({ default: m.ConsultProgress })),
)
const RepositoryApproval = lazy(() => import('../code/repository/agent/Review'))
const PythonApproval = lazy(() => import('../code/python-project/agent/Approval'))
const SharedFiles = lazy(() => import('../sync/files/SharedFiles'))
const RenewCopy = lazy(() => import('../sync/renewal/Actions').then((m) => ({ default: m.RenewCopy })))
const OfficeReview = lazy(() => import('../office/OfficeReview'))
const WindowReview = lazy(() => import('../computer/WindowReview'))
const FormReview = lazy(() => import('../computer/FormReview'))
const FormStatus = lazy(() => import('../computer/FormReview').then((m) => ({ default: m.FormStatus })))
import { formMarker } from '../computer/batch'
const ConversationTransfer = lazy(() => import('./ConversationTransfer'))
const DialogueExport = lazy(() => import('../dialogue'))
const AnswerReview = lazy(() => import('../answer-review'))
const SharePictures = lazy(() => import('../share-pictures'))
const Activity = lazy(() => import('../activity/Activity'))
const TaskUsage = lazy(() => import('./TaskUsage'))
const TurnProblem = lazy(() => import('./TurnProblem'))
const SegmentLog = lazy(() => import('../materials/SegmentLog'))
const TurnOutline = lazy(() => import('../turn-outline'))
const PromptQueue = lazy(() => import('./PromptQueue'))
const ContinueTask = lazy(() => import('./ContinueTask'))
const RetryContent = lazy(() => import('../delivery/RetryContent'))
const AnalysisResult = lazy(() => import('../python/agent').then((m) => ({ default: m.AnalysisResult })))
import { Confirm, IconButton, Mark, Modal, Row, Spinner } from './primitives'
import { ArchiveEntry } from '../conversation-import/ArchiveEntry'
import { kindLabels } from '../core/tools'
import { Sources, sourceList } from './Sources'
import { DispatchHistory } from './DispatchHistory'
import { RemoteStrip, WorkTile } from './DeviceActions'
import { useThreadPrivacy } from './ThreadPrivacy'
import { TaskFiles } from './TaskFiles'
import { Questions } from './Questions'
import { pendingQuestion } from '../core/questions'
import { entryText } from '../core/history'
import { ReadAloudAction, ReadAloudBar } from '../mobile/read-aloud'
import RetrySheet from '../mobile/RetrySheet'
import { PlanCard, PlanBar, StepTag, AnswerToPlan, StepFollowUp } from '../plans/PlanCard'
import { useHub, withdrawRequest, loadEarlier, stopSharing } from '../sync/coordinator'
import { waitingFor } from '../sync/dispatch'
import { platform } from '../platform'
import ActionTrace from './ActionTrace'
import { approvalTitle } from './operation-copy'
import { AppliedMethod } from '../method-match/AppliedMethod'
import '../activity/trigger.css'
import LiveRun from './LiveRun'
import TurnProgress from '../task-progress/TurnProgress'
import './reply.css'
const SlideCover = lazy(() => import('../delivery/SlideCover'))
const RevisionSheet = lazy(() => import('../office/RevisionSheet'))

type EditorAction = (entry: ChatEntry) => void
type MessageProps = { entry: ChatEntry; thread: ChatThread; edit?: EditorAction }
function ArtifactLabel({ id, title }: { id: string; title: string }) {
  const [display, set] = useState<string>()
  useEffect(() => {
    let live = true
    const owner = scope()
    let detach: (() => void) | undefined
    void import('../studio/library')
      .then(({ studioLabel, changeEvent }) => {
        if (!live) return
        const read = () =>
          void studioLabel(id, owner)
            .then((current) => {
              if (live && scope() === owner) set(current)
            })
            .catch(() => {})
        const updated = (event: Event) => {
          const item = (event as CustomEvent<{ scope: string; id: string }>).detail
          if (item?.scope === owner && item.id === id) read()
        }
        addEventListener(changeEvent, updated)
        detach = () => removeEventListener(changeEvent, updated)
        read()
      })
      .catch(() => {})
    return () => {
      live = false
      detach?.()
    }
  }, [id])
  return <strong title={display || title}>{display || title}</strong>
}
function stageAgain(thread: ChatThread, m: ChatEntry) {
  if (ui().thread !== thread.id) return
  if (ui().draft !== m.text || ui().attachments !== m.attachments) saveAside(thread.id)
  show({
    draft: restoreQuestion(m),
    attachments: m.attachments || [],
    mode: m.composerMode || m.mode || 'chat',
    effort: m.effort ?? thread.effort,
    skillId: m.skill,
    web: m.web || 'off',
    focusEntry: undefined,
  })
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
}
export function MessageActions({ entry, thread, edit }: MessageProps) {
  const inPaper = useWriter(
    (s) => s.target?.thread === thread.id && !!s.target.document && !s.target.result,
  )
  const coverage = usageCoverage(entry.usage, entry.rounds)
  const [open, setOpen] = useState(false)
  const [more, menu] = useState(false)
  const [pictures, setPictures] = useState(false)
  const [reviewing, review] = useState(false)
  const [replyUsage, showUsage] = useState(false)
  const [saving, setSaving] = useState(false)
  const create = async (kind: StudioKind, alongside = false) => {
    const origin = scope()
    setSaving(true)
    try {
      const { createStudioItem } = await import('../studio/library')
      const item = await createStudioItem(
        {
          id: id(),
          title: thread.title,
          kind,
          text: entry.text + (kind === 'document' ? sourceList(entry) : ''),
        },
        origin,
      )
      if (origin !== scope()) return
      if (!thread.origin) {
        patchThread(thread.id, (t) => ({
          updated: Math.max(t.updated + 1, Date.now()),
          entries: t.entries.map((m) =>
            m.id === entry.id
              ? {
                  ...m,
                  artifacts: [...(m.artifacts || []), { id: item.id, title: item.title, kind: item.kind }],
                }
              : m,
          ),
        }))
        notifyThread(thread.id, true)
      }
      setOpen(false)
      if (alongside && kind === 'document' && !thread.origin) choosePaper(thread.id, item.id)
      else openStudio({ kind, itemId: item.id })
    } catch (e) {
      warn(e)
    } finally {
      setSaving(false)
    }
  }
  const note = () => {
    const item = {
      id: id(),
      title: thread.title,
      content: entry.text + sourceList(entry),
      project: thread.project,
      tags: ['对话摘录'],
      created: Date.now(),
      updated: Date.now(),
    }
    update((s) => ({ notes: [item, ...s.notes] }))
    toast('已保存至资料库')
  }
  const draftFirst = entry.mode === 'execute' || entry.state === 'stopped' || entry.state === 'failed'
  const retry = (forceEdit = false) => {
    const source = priorRequest(thread, entry)
    if (source?.writing && !edit) {
      choosePaper(thread.id, source.writing.id)
      toast('从文稿重新选段，可以按当前内容再次提问。')
      return
    }
    if (source && edit) return edit(source)
    if (source && (forceEdit || draftFirst || ui().draft.trim() || ui().attachments.length))
      return stageAgain(thread, source)
    if (source)
      void submit({
        thread: thread.id,
        text: source.text,
        freshTurn: source.freshTurn,
        files: source.attachments,
        mode: source.mode || 'chat',
        composerMode: source.composerMode,
        effort: source.effort ?? thread.effort,
        web: source.web,
        skill: source.skill,
      }).catch(warn)
  }
  return (
    <div className="msg-actions">
      {entry.text && (
        <>
          <IconButton
            icon={Copy}
            size={15}
            label="复制回复"
            onClick={() =>
              void copyText(entry.text)
                .then(() => toast('已复制'))
                .catch(warn)
            }
          />
          <IconButton icon={Bookmark} size={16} label="保存到资料库" onClick={note} extra="mobile-hide" />
        </>
      )}
      {!thread.origin &&
        !busy(thread) &&
        (platform.kind === 'android' && !edit ? (
          <RetrySheet thread={thread} answer={entry} retry={retry} />
        ) : (
          <IconButton
            icon={RotateCcw}
            size={16}
            label={edit || draftFirst ? '重新编辑要求' : '重新生成'}
            onClick={() => retry()}
          />
        ))}
      {entry.text && (
        <>
          <button className="text-btn ly-to-work" onClick={() => setOpen(true)}>
            <FileText size={15} />
            转为作品
          </button>
          {inPaper && !thread.origin && !edit && !entry.writingResult && entry.state === 'done' && (
            <IconButton
              icon={PenLine}
              label="写入当前文稿"
              size={16}
              disabled={saving}
              onClick={() => changeTarget({ insert: entry.id, mobile: 'paper' })}
            />
          )}
          <IconButton label="更多回复操作" icon={Ellipsis} size={18} onClick={() => menu(true)} />
        </>
      )}
      {more && (
        <Modal title="回复操作" extra="ly-reply-menu" small close={() => menu(false)}>
          <div className="group-list">
            <div className="ly-note-touch">
              <Row
                icon={Bookmark}
                title="保存到资料库"
                onClick={() => {
                  menu(false)
                  note()
                }}
              />
            </div>
            {!edit && !thread.sourceUnavailable && entry.state === 'done' && !entry.windowTask && (
              <ReadAloudAction thread={thread.id} entry={entry.id} close={() => menu(false)} />
            )}
            <AnswerToPlan entry={entry} thread={thread} />
            {!edit && <ReviewButton thread={thread} entry={entry} />}
            {!edit && canReviewAnswer(thread, entry) && (
              <Row
                icon={ShieldCheck}
                title="交叉复核"
                note="选择复核角度与模型，核对摘录后再发"
                onClick={() => {
                  menu(false)
                  review(true)
                }}
              />
            )}
            {!thread.origin && !edit && !entry.writingResult && entry.state === 'done' && !inPaper && (
              <Row
                icon={PenLine}
                title="把回复建为并排文稿"
                onClick={() => {
                  if (!saving) {
                    menu(false)
                    void create('document', true)
                  }
                }}
              />
            )}
            {!entry.windowTask && entry.text.trim() && (
              <Row
                icon={Images}
                accent="teal"
                title="做成分享图"
                note="选消息、遮盖文字，导出长图或分页图"
                onClick={() => {
                  menu(false)
                  setPictures(true)
                }}
              />
            )}
            <Row
              icon={FileDown}
              title="导出回复为 PDF"
              onClick={() => {
                menu(false)
                openPdfExport({ kind: 'text', title: thread.title, text: entry.text + sourceList(entry) })
              }}
            />
            <Row
              icon={CalendarDays}
              title="从回复创建待办"
              onClick={() => {
                menu(false)
                openPlan({
                  thread: thread.id,
                  title: thread.title,
                  text: entry.text,
                  project: thread.project,
                })
              }}
            />
            <Row
              icon={GitBranch}
              title="在本机新建分支"
              note={
                thread.brief
                  ? '固定要点与整理摘录留在原对话'
                  : thread.localContext
                    ? '只带可用问答文字，整理摘录留在原对话'
                    : undefined
              }
              onClick={() => {
                menu(false)
                forkThread(thread, entry.id)
              }}
            />
          </div>
        </Modal>
      )}
      {reviewing && !edit && (
        <Suspense fallback={<Spinner />}>
          <AnswerReview key={entry.id} entry={entry} thread={thread} close={() => review(false)} />
        </Suspense>
      )}
      {pictures && (
        <Suspense fallback={<Spinner />}>
          <SharePictures
            initial={entry.id}
            items={thread.entries
              .filter((m) => !m.windowTask && !isWaiting(m) && m.state !== 'queued' && m.text?.trim())
              .map(({ id, role, text, state }) => ({
                id,
                role,
                text,
                partial: state === 'failed' || state === 'stopped',
              }))}
            close={() => setPictures(false)}
          />
        </Suspense>
      )}
      {replyUsage && (
        <Suspense fallback={<Spinner />}>
          <TaskUsage
            key={entry.id}
            title={[entry.model, new Date(entry.at).toLocaleString('zh-CN', { hour12: false })]
              .filter(Boolean)
              .join(' · ')}
            target={{ thread: thread.id, reply: entry.id }}
            close={() => showUsage(false)}
          />
        </Suspense>
      )}
      {(entry.usage || !!entry.rounds?.length) && (
        <details className="run-meta">
          <summary>
            {localConsult(thread, entry) ? '主对话 ' : ''}
            {!entry.usage || coverage === 'unknown'
              ? '用量未知'
              : (coverage === 'partial' ? '已知合计 ' : '') +
                entry.usage.total.toLocaleString() +
                ' tokens' +
                (coverage === 'partial' ? '（部分轮次未返回用量）' : '')}
          </summary>
          <div>
            {entry.usage && coverage !== 'unknown' ? (
              <>
                输入 {entry.usage.input}　输出 {entry.usage.output}　缓存 {entry.usage.cached}　思考{' '}
                {entry.usage.reasoning}
              </>
            ) : (
              '服务未返回用量，请对照站点使用记录。'
            )}
            {!thread.origin && (
              <div>
                {entry.rounds?.some((round) => !!round.context) && (
                  <button className="text-btn" onClick={() => inspectContext(thread, 'record', entry.id)}>
                    回查本次上下文
                  </button>
                )}
                <button className="text-btn" onClick={() => showUsage(true)}>
                  {localConsult(thread, entry) ? '核对主对话与成员用量' : '核对本次回复用量'}
                </button>
              </div>
            )}
            {entry.rounds?.map((r) => (
              <div key={r.round}>
                第 {r.round} 轮 · {(r.elapsedMs / 1000).toFixed(1)} 秒{' '}
                {r.requestId && (
                  <button
                    onClick={() =>
                      void copyText(r.requestId!)
                        .then(() => toast('已复制请求 ID'))
                        .catch(warn)
                    }
                    title={r.requestId}
                  >
                    复制回执
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      {open && (
        <Modal title="转为可编辑作品" small close={() => setOpen(false)} hint="原回复会保留在对话中。">
          {saving ? (
            <Spinner />
          ) : (
            <div className="group-list">
              <Row
                icon={FileText}
                title="Word 文稿"
                note="保留标题、表格和分段"
                onClick={() => void create('document')}
              />
              <Row
                icon={Table2}
                title="Excel 工作簿"
                note="适合 Markdown 表格或制表符数据"
                onClick={() => void create('sheet')}
              />
              <Row
                icon={Presentation}
                title="演示文稿"
                note="按章节或标题分页"
                onClick={() => void create('slides')}
              />
              <Row
                icon={GraduationCap}
                title="学习卡片"
                note="回看回复，选词填空或请模型出题"
                onClick={() => {
                  setOpen(false)
                  go('study', {
                    studyRequest: {
                      id: id(),
                      clips: [
                        {
                          text: entry.text,
                          source: short(thread.title, 196) + ' · 灵元回复',
                          origin: { key: 'answer:' + entry.id },
                        },
                      ],
                    },
                  })
                }}
              />
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
export function ApprovalBox({ entry, thread }: { entry: ChatEntry; thread: ChatThread }) {
  const [note, setNote] = useState('')
  const [feedback, showFeedback] = useState(false)
  const [more, showMore] = useState(false)
  const a = entry.approval
  const isSending = useHub(
    (s) =>
      !!thread.origin && !!a && s.reports.some((r) => waitingFor(r, 'decision/' + entry.id + '/' + a.id)),
  )
  if (!a) return null
  if (a.name === 'computer_act' && a.detail === formMarker)
    return thread.origin || !thread.private || !entry.windowTask ? (
      <p className="footnote">请在原电脑当前授权的对话中核对表单。</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <FormReview
          key={a.id}
          request={a}
          owner={scope()}
          thread={thread.id}
          resolve={(allow, note) => decide(thread, entry.id, a.id, allow, note)}
        />
      </Suspense>
    )
  if (thread.origin && npmReview(a)) return <p className="footnote">{reviewOnDesktop}</p>
  if (caseReview(a))
    return thread.origin ? (
      <p className="footnote">{caseHint}</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <ModuleApproval
          key={a.id}
          request={a}
          thread={thread.id}
          resolve={(allow, note) => decide(thread, entry.id, a.id, allow, note)}
        />
      </Suspense>
    )
  if (a.name === 'search_project_chats')
    return thread.origin ? (
      <p className="footnote">请在原设备选择项目对话。</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <HistoryReview
          key={a.id}
          entry={entry}
          thread={thread}
          resolve={(allow) => decide(thread, entry.id, a.id, allow)}
        />
      </Suspense>
    )
  if (a.name === 'consult_team')
    return thread.origin ? (
      <p className="footnote">请在原设备核对团队分工。</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <ConsultApproval
          thread={thread}
          entry={entry}
          resolve={(allow, note) => decide(thread, entry.id, a.id, allow, note)}
        />
      </Suspense>
    )
  if (gitLocalOnly(a.name))
    return thread.origin ? (
      <p className="footnote">请在运行仓库的电脑上确认。</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <RepositoryApproval
          thread={thread.id}
          request={a}
          resolve={(allow, note) => decide(thread, entry.id, a.id, allow, note)}
        />
      </Suspense>
    )
  if (pythonLocalOnly(a.name))
    return thread.origin ? (
      <p className="footnote">Python 项目和结果只在原设备核对。</p>
    ) : (
      <Suspense fallback={<Spinner />}>
        <PythonApproval
          request={a}
          thread={thread.id}
          resolve={(allow) => decide(thread, entry.id, a.id, allow)}
        />
      </Suspense>
    )
  const localWindow = a.name === 'computer_observe' || a.name === 'computer_act'
  const pageCheck = a.name === 'check_page'
  const request = a.name === 'edit_files' ? priorRequest(thread, entry) : undefined
  const allowFuture =
    thread.workspace &&
    !thread.origin &&
    request &&
    !request.sentBy &&
    !request.origin &&
    !request.planStep &&
    !request.windowTask &&
    fileAccess(thread.workspace.access) === 'ask'
  const turnFiles = !!allowFuture && hasTurnOffer(thread.id, entry.id, a.id)
  if (localWindow && thread.origin) return <p className="footnote">窗口操作需在原电脑确认。</p>
  if (pageCheck && thread.origin) return <p className="footnote">请在原电脑复核网页交互。</p>
  return (
    <section
      className="approval"
      data-file-grant={turnFiles || undefined}
      data-file-options={allowFuture ? (more ? 'open' : 'closed') : undefined}
    >
      <div className="row">
        <ShieldCheck size={17} />
        <strong>
          {localWindow
            ? a.name === 'computer_observe'
              ? '确认把下列窗口内容发给模型'
              : '确认对目标窗口执行一次操作'
            : pageCheck
              ? '确认运行这份网页副本'
              : a.name === 'present_files'
                ? '确认核对项目成果'
                : a.name === 'query_tasks'
                  ? '确认向模型提供日程'
                  : approvalTitle(a)}
        </strong>
        {turnFiles && !feedback && (
          <button type="button" className="ly-grant-note" onClick={() => showFeedback(true)}>
            补充反馈
          </button>
        )}
      </div>
      <p>{a.summary}</p>
      {npmReview(a) && (
        <p className="footnote">
          确认后只运行这一项。项目脚本使用本机权限，仅向模型回传状态、统计和精简诊断。
        </p>
      )}
      {a.detail &&
        (localWindow ? (
          <Suspense fallback={<pre>{a.detail}</pre>}>
            <WindowReview request={a} owner={scope()} thread={thread.id} />
          </Suspense>
        ) : !thread.origin && ['revise_document', 'revise_slides', 'revise_workbook'].includes(a.name) ? (
          <Suspense fallback={<Spinner />}>
            <OfficeReview request={a} />
          </Suspense>
        ) : ['edit_files', 'revise_files', 'revise_document', 'revise_slides'].includes(a.name) ? (
          <Suspense fallback={<pre>{a.detail}</pre>}>
            <ProjectPatch text={a.detail} />
          </Suspense>
        ) : (
          <pre>{a.detail}</pre>
        ))}
      {thread.origin && <p>此操作将在 {thread.origin.name} 上执行。</p>}
      {(!turnFiles || feedback) && (
        <input
          className="input"
          autoFocus={turnFiles && feedback}
          aria-label="附加反馈（可选）"
          placeholder="附加反馈（可选）"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      {allowFuture && (
        <button
          type="button"
          className="ly-more-grants"
          aria-expanded={more}
          onClick={() => showMore(!more)}
        >
          更多授权选项 <ChevronDown size={14} aria-hidden />
        </button>
      )}
      {allowFuture && (
        <small className="ly-grant-help">
          {turnFiles && '「本轮直接改」仅到这次任务结束。'}
          「本对话直接改」也适用于后续消息。直接改只限项目文件，命令和 Git 变更仍需确认。
        </small>
      )}
      <div className="row wrap end">
        <button
          className="btn"
          disabled={isSending}
          onClick={() => decide(thread, entry.id, a.id, false, note)}
        >
          拒绝
        </button>
        {allowFuture && (
          <button
            type="button"
            className="btn ly-grant-long"
            title="允许这次文件修改，此对话后续可直接修改项目文件"
            disabled={isSending}
            onClick={() => {
              if (
                thread.workspace &&
                threadById(thread.id)?.entries.some((e) => e.id === entry.id && e.approval?.id === a.id) &&
                chooseAccess(thread.id, thread.workspace.id, 'write')
              )
                decide(thread, entry.id, a.id, true, note)
            }}
          >
            本对话直接改
          </button>
        )}
        {turnFiles && (
          <button
            type="button"
            className="btn ly-grant-long"
            title="允许这次和本轮后续文件修改。下一条消息恢复确认。"
            onClick={() => permitTurnFiles(thread.id, entry.id, a.id, note)}
          >
            本轮直接改
          </button>
        )}
        <button
          className="btn primary"
          data-ly-computer-approve={localWindow ? a.id : undefined}
          data-ly-computer-run={localWindow ? a.runId : undefined}
          data-ly-check-call={pageCheck ? a.id : undefined}
          data-ly-check-run={pageCheck ? a.runId : undefined}
          disabled={isSending}
          onClick={() => decide(thread, entry.id, a.id, true, note)}
        >
          {isSending ? (
            '已提交，等待确认'
          ) : localWindow ? (
            a.name === 'computer_observe' ? (
              '同意发送预览'
            ) : (
              '批准这一步'
            )
          ) : pageCheck ? (
            '复核一次'
          ) : allowFuture ? (
            <span>
              允许本次<span className="ly-grant-suffix">操作</span>
            </span>
          ) : (
            '允许本次操作'
          )}
        </button>
      </div>
    </section>
  )
}
function QueuedAction({ entry, thread }: MessageProps) {
  const waiting = useHub((h) => h.reports.some((r) => waitingFor(r, 'withdraw/' + entry.id)))
  const canReturn = useHub((h) =>
    h.reports.some((r) => r.id === entry.id && !!r.draft && (r.stage === 'sent' || r.stage === 'waiting')),
  )
  return (
    <>
      <span>已在原设备排队</span>
      {thread.origin && entry.canWithdraw && canReturn && (
        <button
          className="text-btn"
          disabled={waiting}
          onClick={() => {
            if (thread.origin) void withdrawRequest(thread.origin, entry.id).catch(warn)
          }}
        >
          {waiting ? '正在取回' : '取回'}
        </button>
      )}
    </>
  )
}
function DeliveryText({ entry, thread }: { entry: ChatEntry; thread: ChatThread }) {
  const native = entry.outputs?.length
  const request =
    !native &&
    !thread.origin &&
    entry.state === 'done' &&
    !entry.artifacts?.length &&
    !entry.steps?.some((s) => s.status === 'denied' || s.risk !== 'read') &&
    /\x60{3}|~{3}|^\s*<(?:svg|html|\?xml|!doctype)/i.test(entry.text)
      ? (priorRequest(thread, entry)?.text ?? '')
      : undefined
  const inferred = useMemo(
    () => (request !== undefined && entry.text.length <= 200000 ? replyFiles(entry.text, request) : []),
    [request, entry.text],
  )
  const recovered = entry.steps?.some((step) => step.fromText && step.status === 'success')
  const raw = !!entry.text && <AnswerText thread={thread} entry={entry} />
  const outputs =
    entry.outputs ?? (inferred.length ? [{ id: entry.id, title: '回复中的文件', files: inferred }] : [])
  return (
    <>
      {recovered && raw ? (
        <details className="ly-raw-delivery">
          <summary>已从回复整理文件 · 查看原文</summary>
          {raw}
        </details>
      ) : (
        raw
      )}
      {!thread.origin &&
        outputs.map((set) => (
          <FileSetCard
            set={set}
            key={set.id}
            thread={thread}
            runId={entry.id}
            fromText={!!recovered || !native}
          />
        ))}
    </>
  )
}

export function Message({ entry: m, thread: t, edit }: MessageProps) {
  const [target, reviseTarget] = useState<Editable>()
  const sent = useSentText(m)
  const [timing, inspectTime] = useState(false)
  if (m.importedFrom) return <ArchiveEntry message={m} text={m.role === 'user' ? sent.text : m.text} />
  if (m.role === 'user' && m.plan)
    return (
      <div data-ly-turn-id={m.id}>
        <PlanCard thread={t} entry={m} />
      </div>
    )
  if (m.role === 'user')
    return (
      <div className="user-msg" data-ly-turn-id={m.id}>
        {m.planStep && <StepTag entry={m} thread={t} />}
        {m.freshTurn && (
          <small className="footnote" title="保留在对话中，自动带入上文时跳过本轮。">
            本轮不带上文
          </small>
        )}
        {!!m.attachments?.length && <SentFiles files={m.attachments} />}
        <div
          className="bubble"
          data-ly-prose={
            !sent.hidden && !t.origin && !m.windowTask && !m.sentBy && !m.origin && m.state !== 'queued'
              ? m.id
              : undefined
          }
        >
          {sent.text}
        </div>
        {t.origin && m.info && m.state !== 'stopped' && <small className="footnote">{m.info}</small>}
        {m.state === 'stopped' && <p className="footnote">{m.info || '排队已停止，本条未发送给模型。'}</p>}
        <div className="msg-aux">
          {m.state === 'queued' && !t.sourceUnavailable ? (
            <QueuedAction entry={m} thread={t} edit={edit} />
          ) : (
            <>
              {m.origin && <span>{m.origin}</span>}
              {sent.button}
              <IconButton
                icon={Copy}
                size={14}
                label={sent.hidden ? '复制遮挡后的消息' : '复制消息'}
                onClick={() =>
                  void copyText(sent.text)
                    .then(() => toast('已复制'))
                    .catch(warn)
                }
              />
              {!edit && canRewrite(t, m) && (
                <IconButton
                  icon={GitBranch}
                  size={14}
                  label="从这里改写"
                  onClick={() => forkThread(t, m.id)}
                />
              )}
              <IconButton
                icon={PenLine}
                size={14}
                label="重新编辑"
                onClick={() => (edit ? edit(m) : stageAgain(t, m))}
              />
            </>
          )}
        </div>
      </div>
    )
  const failure = !t.origin && m.state === 'failed' && m.failure
  const prior =
    failure && !busy(t) && !m.text && !m.steps?.length && !m.windowTask && !m.onlyReply
      ? priorRequest(t, m)
      : undefined
  const restore =
    prior &&
    prior.text.trim() &&
    !prior.attachments?.length &&
    !prior.writing &&
    !prior.plan &&
    !prior.planStep &&
    !prior.windowTask &&
    !prior.sentBy &&
    !prior.origin
      ? () => {
          if (edit) return edit(prior)
          if (ui().thread !== t.id) return
          const draft = restoreQuestion(prior, ui().draft)
          if (draft.length > 60000) return toast('合并后超过输入长度，请先缩短草稿。', 'alert')
          show({ draft, focusEntry: undefined })
          requestAnimationFrame(() => {
            if (ui().thread === t.id)
              document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus()
          })
        }
      : undefined
  return (
    <section className="agent-msg" data-ly-turn-id={m.id}>
      <div className="msg-name">
        <Mark size={25} />
        {m.usedMethod && !t.origin && !m.contextForeign ? (
          <AppliedMethod entry={m} thread={t} />
        ) : (
          <b>{m.skillName || skillById(m.skill)?.name || '灵元'}</b>
        )}
        <span>{m.model}</span>
        {m.effort && (m.effortOnce || m.effort !== 'auto') && (
          <small title="本轮思考强度">
            {m.effortOnce ? '单次 · ' : ''}
            {effortNames[m.effort]}
          </small>
        )}
        {!t.origin &&
        !m.contextForeign &&
        (m.state === 'done' || m.state === 'failed' || m.state === 'stopped') &&
        ((m.rounds?.length ?? 0) > 1 || !!m.steps?.length) ? (
          <button
            className="ly-time-trigger"
            type="button"
            aria-haspopup="dialog"
            aria-label="查看任务用时"
            title="查看任务用时"
            onClick={() => inspectTime(true)}
          >
            {m.duration == null ? '任务用时' : (m.duration / 1000).toFixed(1) + ' 秒'}
            <ChevronDown size={13} />
          </button>
        ) : (
          m.duration != null && <small>{(m.duration / 1000).toFixed(1)} 秒</small>
        )}
      </div>
      {timing && !t.origin && (
        <Suspense fallback={<Spinner />}>
          <Activity entry={m} close={() => inspectTime(false)} />
        </Suspense>
      )}
      {m.thinking && (
        <details className="fold" data-search-thinking="">
          <summary>
            <ChevronDown size={14} />
            模型思考过程
          </summary>
          <div>{m.thinking}</div>
        </details>
      )}
      {m.aim && !t.origin && (
        <Suspense fallback={null}>
          <GoalSummary entry={m} />
        </Suspense>
      )}
      <TurnProgress entry={m} thread={t} code={!!edit} />
      {!!localConsult(t, m) && (
        <Suspense fallback={null}>
          <ConsultProgress entry={m} thread={t} />
        </Suspense>
      )}
      <ActionTrace entry={m} thread={t} />
      {m.windowTask &&
        !t.origin &&
        m.steps?.some((s) => s.name === 'computer_act' && s.args?.action === 'fill_form') && (
          <Suspense fallback={null}>
            <FormStatus owner={scope()} thread={t.id} run={m.id} />
          </Suspense>
        )}
      {m.text || m.outputs?.length ? <DeliveryText entry={m} thread={t} /> : null}
      {!t.origin && m.drawing && (
        <Suspense fallback={null}>
          <DrawingPreview entry={m} thread={t} draft={m.drawing} />
        </Suspense>
      )}
      {!edit && !t.origin && !m.writingResult && <PaperCard threadId={t.id} entry={m} />}
      {!t.origin && <TurnEntry entry={m} thread={t} />}
      {!t.origin && <CommitLink entry={m} thread={t} />}
      {!t.origin && <LookupLinks entry={m} thread={t} />}
      {!t.origin && <LayoutLinks entry={m} thread={t} />}
      {!t.origin && m.steps?.some((s) => s.name === 'present_files') && (
        <ProjectResults entry={m} thread={t} />
      )}
      {!t.origin && <TaskFolderLink entry={m} thread={t} />}
      {!edit && !m.consultOnly && m.state === 'done' && <ReplyCheck entry={m} thread={t} />}
      {!edit && !t.origin && m.writingResult && m.state === 'done' && (
        <button className="ly-writing-review-jump" onClick={() => showResult(t, m)}>
          <PenLine size={16} />
          <span>
            {m.writingResult.resolution === 'copy'
              ? '查看修订副本'
              : m.writingResult.resolution === 'applied'
                ? '曾采用 ' + (m.writingResult.count || 1) + ' 处 · 查看记录'
                : m.writingResult.resolution === 'dismissed'
                  ? '已保留原文 · 查看建议'
                  : '对照选段与建议'}
          </span>
          <ArrowRight size={16} />
        </button>
      )}
      {m.plan && <PlanCard entry={m} thread={t} />}
      {!!m.questions?.length && <Questions entry={m} thread={t} />}
      {!t.sourceUnavailable && !m.consultOnly && m.state === 'running' && (
        <LiveRun entry={m} remote={!!t.origin} />
      )}
      {m.approval && !t.sourceUnavailable && <ApprovalBox key={m.approval.id} entry={m} thread={t} />}
      {failure ? (
        <Suspense fallback={<p className="footnote">{m.error}</p>}>
          <TurnProblem entry={m} thread={t} code={!!edit} restore={restore}>
            {!busy(t) && <ContinueTask thread={t} answer={m} edit={edit} inline />}
          </TurnProblem>
        </Suspense>
      ) : (
        m.error && (
          <div role="status" className={m.state === 'stopped' ? 'footnote' : 'alert-panel'}>
            {m.error}
          </div>
        )
      )}
      {m.info && <p className="footnote">{m.info}</p>}
      {!t.origin && !edit && m.deliveryOffer && t.entries.at(-1)?.id === m.id && !busy(t) && (
        <Suspense fallback={null}>
          <RetryContent key={m.id} answer={m} thread={t} />
        </Suspense>
      )}
      {!failure &&
        !m.consultOnly &&
        !t.origin &&
        !busy(t) &&
        (m.state === 'failed' || m.state === 'stopped') && (
          <Suspense fallback={null}>
            <ContinueTask thread={t} answer={m} edit={edit} />
          </Suspense>
        )}
      <Sources entry={m} thread={t} />
      {!t.origin && m.steps?.some((step) => step.name === 'read_material' && step.status === 'success') && (
        <Suspense fallback={null}>
          <SegmentLog entry={m} thread={t} />
        </Suspense>
      )}
      {m.planStep && <StepFollowUp entry={m} thread={t} />}
      {m.steps
        ?.filter((step) => step.status === 'success' && step.reference?.startsWith('planner:'))
        .map((step) => (
          <button
            key={step.id}
            className="artifact-link"
            onClick={() => openPlan({ taskId: step.reference!.slice(8) })}
          >
            <CalendarDays size={21} />
            <span className="row-data">
              <strong>{step.summary}</strong>
              <small>打开日程与待办</small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
      {m.steps
        ?.filter((s) => s.status === 'success' && s.reference?.startsWith('board:'))
        .map((s) => (
          <button
            className="artifact-link"
            key={s.id}
            onClick={() => go('board', { boardRequest: { id: id(), itemId: s.reference!.slice(6) } })}
          >
            <FolderOpen size={21} />
            <span className="row-data">
              <strong>{s.summary}</strong>
              <small>打开图解白板</small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
      {m.steps
        ?.filter((s) => s.status === 'success' && s.reference?.startsWith('creative:'))
        .map((s) => (
          <button
            className="artifact-link"
            key={s.id}
            onClick={() =>
              go('creative', {
                creativeRequest: { id: id(), projectId: s.reference!.slice('creative:'.length) },
              })
            }
          >
            <FolderOpen size={21} />
            <span className="row-data">
              <strong>{s.summary}</strong>
              <small>打开创作工坊</small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
      {m.steps
        ?.filter((s) => !t.origin && s.status === 'success' && s.reference?.startsWith('study:'))
        .map((s) => (
          <button
            className="artifact-link"
            key={s.id}
            onClick={() => go('study', { studyRequest: { id: id(), deck: s.reference!.slice(6) } })}
          >
            <GraduationCap size={21} />
            <span className="row-data">
              <strong>{s.summary}</strong>
              <small>打开学习卡组</small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
      {m.steps
        ?.filter((s) => s.status === 'success' && s.reference?.startsWith('note:'))
        .map((s) => (
          <button
            className="artifact-link"
            key={s.id}
            onClick={() => go('library', { noteId: s.reference!.slice(5) })}
          >
            <FileText size={21} />
            <span className="row-data">
              <strong>{s.summary}</strong>
              <small>打开资料笔记</small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
      {t.origin &&
        m.sharedWorks?.map((work) => <WorkTile thread={t} entry={m.id} work={work} key={work.id} />)}
      {t.origin && !!m.sharedFiles?.length && (
        <Suspense fallback={<Spinner />}>
          <SharedFiles thread={t} entry={m.id} offers={m.sharedFiles} />
        </Suspense>
      )}
      {!t.origin &&
        m.steps
          ?.filter((s) => s.status === 'success' && s.reference?.startsWith('python:'))
          .map((s) => (
            <Suspense fallback={<Spinner />} key={s.id}>
              <AnalysisResult scope={scope()} reference={s.reference!} />
            </Suspense>
          ))}
      {m.artifacts?.map((item) => {
        const revisionAction = isEditable(item) && (
          <button
            className="ly-revise-copy"
            title="选择当前版本并准备修订要求，原件不变"
            aria-label="修订副本"
            onClick={() => {
              if (t.origin || edit || ui().thread !== t.id)
                void reviseInChat(item.id, item.title).catch(warn)
              else reviseTarget(item)
            }}
          >
            <Sparkles size={14} />
            <span>
              修订<span className="ly-extension">副本</span>
            </span>
          </button>
        )
        return (
          <div className="ly-work-actions ly-chat-output" data-kind={item.kind} key={item.id}>
            <button
              className="artifact-link"
              onClick={() => openStudio({ kind: item.kind, itemId: item.id })}
            >
              {item.kind === 'slides' && !t.origin ? (
                <Suspense
                  fallback={
                    <span className="ly-slide-mini">
                      <Presentation size={22} />
                    </span>
                  }
                >
                  <SlideCover id={item.id} />
                </Suspense>
              ) : (
                <span className="ly-work-symbol">
                  {item.kind === 'sheet' ? (
                    <Table2 size={21} />
                  ) : item.kind === 'slides' ? (
                    <Presentation size={21} />
                  ) : item.kind === 'research' ? (
                    <GraduationCap size={21} />
                  ) : (
                    <FileText size={21} />
                  )}
                </span>
              )}
              <span className="row-data">
                <ArtifactLabel id={item.id} title={item.title} />
                <small>
                  {kindLabels[item.kind]}
                  {item.pageCount ? ' · 初稿 ' + item.pageCount + ' 页' : ''} ·{' '}
                  {item.kind === 'pdf' ? '打开阅读' : '打开编辑'}
                </small>
              </span>
              <ArrowRight size={16} />
            </button>
            {!!item.warnings?.length && (
              <details className="ly-result-notes">
                <summary>排版说明 · {item.warnings.length}</summary>
                {item.warnings.map((notice, index) => (
                  <p key={index}>{notice}</p>
                ))}
              </details>
            )}
            {t.origin ? (
              revisionAction
            ) : (
              <WorkActions
                item={item}
                thread={t}
                primary={
                  <>
                    {!t.origin && m.exportLinks?.some((l) => l.version.id === item.id) && (
                      <Suspense fallback={null}>
                        <ExportCheck item={item} thread={t} entry={m} />
                      </Suspense>
                    )}
                    {!edit && !t.origin && ['pdf', 'slides', 'sheet'].includes(item.kind) && (
                      <button
                        type="button"
                        className="ly-revise-copy"
                        aria-label={'并排查看 ' + item.title}
                        title="保留对话，在旁边打开文件"
                        onClick={() => choosePreview(t.id, item.id)}
                      >
                        <PanelRightOpen size={15} />
                        并排查看
                      </button>
                    )}
                    {item.kind === 'document' && !edit && !t.origin && (
                      <button className="ly-revise-copy" onClick={() => choosePaper(t.id, item.id)}>
                        <PenLine size={14} />
                        并排编辑
                      </button>
                    )}
                  </>
                }
                extra={revisionAction}
              />
            )}
          </div>
        )
      })}
      {target && (
        <Suspense fallback={<Spinner />}>
          <RevisionSheet items={[target]} thread={t} close={() => reviseTarget(undefined)} />
        </Suspense>
      )}
      {!isWaiting(m) && !m.consultOnly && <MessageActions entry={m} thread={t} edit={edit} />}
    </section>
  )
}
export function ThreadMenu({ t, close }: { t: ChatThread; close: () => void }) {
  const [choosing, select] = useState(false)
  const [delegating, delegate] = useState(false)
  const [extracting, extract] = useState(false)
  const [charges, account] = useState(false)
  const privacy = useThreadPrivacy(t, close)
  const peers = useHub((s) => s.peers.some((p) => p.permission.share))
  const sharing = useData((s) => s.syncConversations)
  const [title, setTitle] = useState(t.title)
  const [ask, setAsk] = useState(false)
  const save = () => {
    renameThread(t.id, title)
    close()
  }
  if (extracting)
    return (
      <Suspense fallback={<Spinner />}>
        <DialogueExport thread={t} close={close} />
      </Suspense>
    )
  if (delegating)
    return (
      <Suspense fallback={null}>
        <ConversationTransfer thread={t} close={close} />
      </Suspense>
    )
  if (charges)
    return (
      <Suspense fallback={null}>
        <TaskUsage title={t.title} target={{ thread: t.id }} close={close} />
      </Suspense>
    )
  return (
    <Modal title="对话选项" small extra="ly-thread-options" close={close}>
      {choosing && <ShareHistory task={t.id} close={close} />}
      <div className="inline-options">
        <input
          aria-label="对话名称"
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) save()
          }}
          maxLength={160}
        />
        <button className="btn" onClick={save}>
          重命名
        </button>
      </div>
      <div className="ly-thread-shortcuts" role="group" aria-label="整理对话">
        <Row
          icon={Pin}
          title={t.pinned ? '取消置顶' : '置顶对话'}
          onClick={() => {
            changeTask(t, { pinned: !t.pinned })
            close()
          }}
        />
        {!t.archived && !!t.entries.length && (
          <Row
            icon={unread(t) ? MailOpen : Mail}
            title={unread(t) ? '标为已读' : '标为未读'}
            onClick={() => {
              const current = threadById(t.id)
              if (current?.entries.length && !current.archived && current.activity === t.activity)
                markTasks(new Set([activityKey(current)]), { read: unread(current) })
              close()
            }}
          />
        )}
        <Row
          icon={History}
          title={t.archived ? '移回最近对话' : '归档'}
          onClick={() => {
            changeTask(t, { archived: !t.archived })
            close()
          }}
        />
      </div>
      <div className="ly-thread-commands">
        {!t.origin && ui().page === 'thread' && ui().thread === t.id && (
          <Row
            icon={MessagesSquare}
            title="打开侧聊"
            onClick={() => {
              close()
              chooseSide(t.id)
            }}
          />
        )}
        {!t.origin && ui().page === 'thread' && ui().thread === t.id && (
          <Row
            icon={Layers3}
            title="对话上下文"
            onClick={() => {
              close()
              inspectContext(t)
            }}
          />
        )}
        <Row
          icon={CalendarDays}
          title="关联待办"
          onClick={() => {
            close()
            openPlan({ thread: t.id, project: t.project, title: t.title })
          }}
        />
        {!t.origin && <Row icon={ReceiptText} title="对话用量" onClick={() => account(true)} />}
      </div>
      <div className="ly-thread-tools">
        {!t.origin && (
          <details name="ly-conversation-tools">
            <summary>
              <MonitorSmartphone size={17} />
              <span>设备与隐私</span>
              <small>{t.private ? '仅本机' : sharing ? '允许同步' : '同步未开启'}</small>
              <ChevronDown size={16} />
            </summary>
            <div>
              {peers && sharing && !t.origin && !t.private && !t.archived && (
                <>
                  <Row
                    title="同步到配对设备"
                    note="对方可以查看进度，回复仍由本机处理"
                    icon={MonitorSmartphone}
                    onClick={() => select(true)}
                  />
                  <Row
                    title="交给另一台设备继续"
                    note="可以只传摘录，或由对方新建任务并使用它的模型"
                    icon={GitBranch}
                    onClick={() => delegate(true)}
                  />
                </>
              )}
              {!t.origin && (
                <Row
                  icon={ShieldCheck}
                  title={t.private ? '允许同步这条对话' : '设为仅本机'}
                  note={t.private ? '开启后，可同步之前的消息' : '停止共享和远程操作，保留已送达的副本'}
                  onClick={privacy.toggle}
                />
              )}
            </div>
          </details>
        )}
        <details name="ly-conversation-tools">
          <summary>
            <FileDown size={17} />
            <span>导出与副本</span>
            <small>Word · PDF · MD</small>
            <ChevronDown size={16} />
          </summary>
          <div>
            <Row
              icon={GitBranch}
              title="复制到本机继续"
              onClick={() => {
                close()
                forkThread(t)
              }}
            />
            <Row
              icon={FileDown}
              title="整理对话节选"
              note="选择问答、隐去指定文字，保存为 Word、PDF 或笔记"
              onClick={() => extract(true)}
            />
            <Row
              icon={FileText}
              title="导出 Markdown"
              onClick={() =>
                void platform
                  .saveFile(
                    t.title + '.md',
                    'text/markdown',
                    new TextEncoder().encode(
                      '# ' +
                        t.title +
                        '\n\n' +
                        t.entries
                          .map(
                            (e) =>
                              '## ' +
                              (e.role === 'user' ? '我' : '灵元') +
                              '\n\n' +
                              entryText(e) +
                              sourceList(e),
                          )
                          .join('\n\n'),
                    ),
                  )
                  .then(close)
                  .catch(warn)
              }
            />
            <Row
              icon={FileDown}
              title="导出对话为 PDF"
              note="保存本机已收到的对话正文和来源"
              onClick={() => {
                const text = t.entries
                  .filter((m) => entryText(m) && m.state !== 'queued')
                  .map(
                    (m) =>
                      '## ' + (m.role === 'user' ? '我' : '灵元') + '\n\n' + entryText(m) + sourceList(m),
                  )
                  .join('\n\n')
                close()
                openPdfExport({ kind: 'text', text, title: t.title })
              }}
            />
          </div>
        </details>
      </div>
      <button type="button" className="ly-thread-remove" onClick={() => setAsk(true)}>
        <Trash2 size={16} />
        删除本机对话
      </button>
      {privacy.prompt}
      {ask && (
        <Confirm
          title="删除这条本机记录？"
          danger
          action="删除"
          close={() => setAsk(false)}
          confirm={() => {
            removeThread(t.id)
            if (sharing) stopSharing(t)
            close()
          }}
        >
          此操作无法撤销。已导出的本地文件不受影响。
        </Confirm>
      )}
    </Modal>
  )
}
function Earlier({ thread, before }: { thread: ChatThread; before: string }) {
  const [now, tick] = useState(() => Date.now())
  const issued = thread.historyWait?.at
  const waiting = !!issued && now - issued < 25000
  useEffect(() => {
    if (!issued || !waiting) return
    const timer = setTimeout(() => tick(Date.now()), Math.max(25, issued + 25100 - Date.now()))
    return () => clearTimeout(timer)
  }, [issued, waiting])
  if (!thread.historyEnabled)
    return <div className="footnote">当前只收到近期消息。请升级原设备并刷新对话，才能取回更早记录。</div>
  return (
    <button className="btn" disabled={waiting} onClick={() => void loadEarlier(thread, before).catch(warn)}>
      {waiting ? (
        <>
          <Spinner />
          等待原设备返回记录
        </>
      ) : issued ? (
        '重试获取更早记录'
      ) : (
        '从原设备取回更早记录'
      )}
    </button>
  )
}

// A reader who scrolled up may have missed a decision. This shortcut only
// navigates. Keep private excerpts, filenames and model text inside the card.
function ReturnToTask({ thread, latest }: { thread: ChatThread; latest: () => void }) {
  const active = busy(thread)
  const request = active?.approval
  let label = ''
  if (pendingQuestion(active)) label = '查看待答问题'
  else if (request?.name === 'search_project_chats') label = '查看引用请求'
  else if (request?.name === 'edit_files') label = '查看待确认的修改'
  else if (request) label = '查看待确认的操作'
  if (!label) return <IconButton label="回到底部" icon={ArrowDown} extra="jump" onClick={latest} />
  return (
    <button type="button" className="jump ly-jump-pending" aria-label={label} onClick={latest}>
      <ArrowDown size={15} aria-hidden="true" />
      {label}
    </button>
  )
}

export default function ThreadView() {
  const tid = useUI((s) => s.thread)
  const thread = useData((s) => s.threads.find((t) => t.id === tid))
  const focus = useUI((s) => s.focusEntry)
  const hit = useUI((s) => s.searchTarget)
  const trail = useUI((s) => s.searchTrail)
  const cursor = trail?.items[trail.cursor]
  const activeTrail =
    trail && trail.thread === tid && cursor?.entry === focus && cursor?.target === hit ? trail : undefined
  const scan = (direction: 1 | -1) => {
    if (!activeTrail || !thread) return
    const { items, cursor } = activeTrail
    const next = (cursor + direction + items.length) % items.length
    const match = items[next]
    if (!thread.entries.some((m) => m.id === match.entry))
      return show({ search: true, searchWithin: thread.id })
    show({
      focusEntry: match.entry,
      searchTarget: match.target,
      searchTrail: { ...activeTrail, cursor: next },
    })
  }
  const log = useMemo(
    () => (thread?.origin ? thread.entries : (thread?.entries.filter((m) => !pending(m)) ?? [])),
    [thread?.entries, thread?.origin],
  )
  const center = focus ? log.findIndex((m) => m.id === focus) : -1
  const target = useRef<HTMLDivElement>(null)
  const [followingCount, extend] = useState(14)
  const [limit, setLimit] = useState(32)
  const {
    scroller,
    messages,
    below,
    hold,
    latest,
    view,
    boundary,
    end: visibleEnd,
    later,
  } = useReadingScroll(thread, log, focus)
  const goBottom = () => {
    if (focus) show({ focusEntry: undefined, searchTarget: undefined, searchTrail: undefined })
    latest()
  }
  useLayoutEffect(() => {
    setLimit(32)
    extend(14)
    if (focus && target.current) target.current.scrollIntoView({ block: 'center' })
    else if (focus) show({ focusEntry: undefined })
  }, [tid, focus])
  useLayoutEffect(() => {
    if (!hit || hit.entry !== focus || !target.current || !thread || thread.origin) return
    const row = thread.entries.find((m) => m.id === focus)
    if (!row || row.windowTask || row.contextForeign) return
    if (hit.type === 'step' && row.steps?.[hit.index]?.id !== hit.step) return
    const selector =
      hit.type === 'step'
        ? 'details[data-ly-step-ordinal="' + hit.index + '"]'
        : 'details[data-search-thinking]'
    const panel = target.current.querySelector<HTMLDetailsElement>(selector)
    if (!panel) return
    const outer = panel.closest<HTMLDetailsElement>('details.ly-action-trace')
    if (outer) outer.open = true
    panel.open = true
    panel.setAttribute('data-search-hit', '')
    const frame = requestAnimationFrame(() => {
      if (!panel.isConnected || !panel.open || !target.current?.contains(panel)) return
      const title = panel.querySelector('summary')
      title?.focus({ preventScroll: true })
      title?.scrollIntoView({ block: 'center' })
    })
    return () => {
      cancelAnimationFrame(frame)
      panel.removeAttribute('data-search-hit')
    }
  }, [hit, tid, focus])
  if (!thread)
    return (
      <div className="blank">
        对话已移除
        <button className="btn" onClick={() => go('home')}>
          返回工作台
        </button>
      </div>
    )
  const end = center >= 0 ? Math.min(log.length, center + 1 + followingCount) : visibleEnd
  const start = Math.max(0, (center >= 0 ? center + 15 : boundary) - limit)
  return (
    <WritingFrame thread={thread}>
      <div className="thread-view">
        {center >= 0 && (
          <div className="ly-found-row">
            {activeTrail && activeTrail.items.length > 1 ? (
              <span className="ly-found-nav">
                <IconButton icon={ChevronUp} label="上一条结果" onClick={() => scan(-1)} />
                <span aria-live="polite" title={'第 ' + (center + 1) + ' 条消息'}>
                  {activeTrail.cursor + 1} / {activeTrail.items.length}
                </span>
                <IconButton icon={ChevronDown} label="下一条结果" onClick={() => scan(1)} />
              </span>
            ) : (
              <>第 {center + 1} 条消息</>
            )}
            <button className="text-btn" onClick={() => show({ search: true, searchWithin: tid })}>
              继续查找
            </button>
            <button className="text-btn" onClick={goBottom}>
              回到最新
            </button>
          </div>
        )}
        {thread.origin && <RemoteStrip thread={thread} />}
        <PlanBar thread={thread} />
        {!thread.origin && !thread.private && <TaskFiles key={thread.id} thread={thread.id} />}
        <div
          className="message-scroll"
          ref={scroller}
          {...view}
          onClickCapture={(e) => {
            if ((e.target as Element).closest('summary')) hold()
          }}
        >
          <div className="message-inner" ref={messages}>
            {start > 0 && (
              <button
                className="btn"
                onClick={() => {
                  const p = scroller.current!
                  const old = p.scrollHeight
                  hold()
                  setLimit(limit + 40)
                  requestAnimationFrame(() => (p.scrollTop += p.scrollHeight - old))
                }}
              >
                查看更早消息
              </button>
            )}
            {log.slice(start, end).map((m) => (
              <Fragment key={m.id}>
                {!thread.sourceUnavailable && thread.historyGaps?.includes(m.id) && (
                  <Earlier thread={thread} before={m.id} />
                )}
                {m.id === focus ? (
                  <div ref={target} key={m.id} className="ly-found-message">
                    <Message entry={m} thread={thread} />
                  </div>
                ) : (
                  <Message entry={m} key={m.id} thread={thread} />
                )}
              </Fragment>
            ))}
            {end < log.length && (
              <button className="btn" onClick={center >= 0 ? () => extend(followingCount + 32) : later}>
                查看后续消息
              </button>
            )}
          </div>
        </div>
        <div className="compose-dock">
          {!thread.origin && log.length >= 6 && (
            <Suspense fallback={null}>
              <TurnOutline
                key={thread.id}
                thread={thread}
                entries={log}
                scroller={scroller}
                focus={focus}
                jump={(entry) => show({ focusEntry: entry })}
                latest={goBottom}
              />
            </Suspense>
          )}
          <ReadAloudBar thread={thread.id} />
          <DispatchHistory thread={thread.id} compact />
          {below && !focus && <ReturnToTask thread={thread} latest={goBottom} />}
          {thread.sourceUnavailable && thread.needsShare && thread.origin ? (
            <Suspense fallback={<Spinner />}>
              <RenewCopy thread={thread} />
            </Suspense>
          ) : thread.sourceUnavailable ? (
            <p className="hint">共享已停止或配对已解除，当前显示最后一次同步的记录。</p>
          ) : (
            <>
              {!thread.origin && log.length !== thread.entries.length && (
                <Suspense fallback={null}>
                  <PromptQueue key={thread.id} thread={thread} />
                </Suspense>
              )}
              <Composer thread={thread} onSent={goBottom} />
              <ContextStatus thread={thread} />
            </>
          )}
        </div>
      </div>
    </WritingFrame>
  )
}
