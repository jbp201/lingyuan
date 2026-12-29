import { lazy, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Check, ChevronRight, Download, LibraryBig } from 'lucide-react'
import { safeError, scope, show as setUI, useData, useUI } from '../core/app'
import { useConversationModel } from '../core/conversation-model'
import { account, engine } from '../core/models'
import { requestRoute } from '../core/task-mode'
import type { Binding } from '../core/types'
import type { Thinking } from '../engine'
import { Confirm, Modal, Spinner } from '../ui/primitives'
import { fileStem, partName, type Source } from '../assemble/pages'
import { suggest, type Envelope, type Endpoint, type Receipt } from './agent'
import { Consent, ReceiptInfo } from './Consent'
import { addBatch, available, capacity, deliver, generate, officeFiles, part, type Bundle } from './files'
import { localPlan } from './local'
import { expression, manifest, maxExpression, maxInstruction, riskCheck } from './plan'
import { RequestPanel, OfficePicker, type Mode } from './RequestPanel'
import { Adjust, Review } from './Review'
import { KeepDialog, Progress, Result } from './Result'
import { retain, type Choice, type Proposal, type Saved } from './retain'
import { useWork, type Task } from './work'
import { draftDocuments } from './draft'
import './plans.css'

const Refine = lazy(() => import('./Refine'))
type Props = {
  initial: string
  draftFiles?: File[]
  fromDraft?: boolean
  attachments: number
  binding?: Binding
  effort?: Thinking
  unavailable?: string
  close: () => void
}
type Dialog = 'office' | 'consent' | 'adjust' | 'refine' | 'keep' | 'leave' | 'redo'
type Stage = 'input' | 'review' | 'result'
const heading = { input: '本机处理 PDF', review: '核对排页方案', result: '本机成品' }
const caption = {
  input: '原件留在本机，与普通附件分开处理',
  review: '文件页码从 1 开始，不按页脚编号计数',
  result: '可逐份浏览、另存或留在本机对话',
}
function endpointOf(binding: Binding | undefined, mode: Mode, effort?: Thinking): Endpoint | undefined {
  if (!binding) return
  const route = requestRoute(binding.route, mode === 'json' ? 'chat' : 'execute', account().snapshot)
  return { route, effort, name: binding.name }
}
function nameIssue(title: string, proposal?: Proposal) {
  const stem = fileStem(title)
  if (!stem) return '请先填写新文件名。'
  if (!proposal) return ''
  const key = (s: string) => s.normalize('NFKC').toLowerCase()
  const old = new Set(proposal.sources.map((source) => key(source.file.name)))
  const parts = proposal.plan.parts
  const collision = parts.some((_, i) =>
    old.has(key(parts.length === 1 ? stem + '.pdf' : partName(stem, i))),
  )
  return collision ? '结果与原件同名，请另起一个名称。' : ''
}
function defaultName(proposal: Proposal) {
  const stem =
    proposal.plan.parts.length > 1 ? '拆分资料' : proposal.sources.length > 1 ? '合订资料' : '排页副本'
  let name = stem
  for (let i = 2; nameIssue(name, proposal); i++) name = stem + ' ' + i
  return name
}

// Keep the work session mounted while Home moves its composer between
// the center column and the phone dock at the responsive breakpoint.
export function PdfPlansDialog() {
  const { thread: id, project, nextBinding, draft, attachments, effort, activeDialog } = useUI()
  const thread = useData((state) => state.threads.find((t) => t.id === id))
  const defaultEffort = useData((state) => state.thinking)
  const plan = useConversationModel(thread, project, nextBinding)
  if (thread?.origin) return null
  return (
    <PdfPlans
      key={scope() + '/' + (id ?? 'home')}
      initial={draft}
      draftFiles={draftDocuments(attachments)}
      fromDraft={activeDialog === 'pdfFromDraft'}
      attachments={attachments.length}
      binding={plan.binding}
      unavailable={plan.problem}
      effort={effort ?? thread?.effort ?? defaultEffort}
      close={() => setUI({ activeDialog: undefined })}
    />
  )
}

export default function PdfPlans({
  initial,
  draftFiles = [],
  fromDraft,
  attachments,
  binding,
  effort,
  unavailable,
  close,
}: Props) {
  const flow = useWork(close)
  const [room] = useState(capacity)
  const [stage, show] = useState<Stage>('input')
  const [dialog, open] = useState<Dialog>()
  const [mode, chooseMode] = useState<Mode>('local')
  const [sources, setSources] = useState<Source[]>([])
  const [text, setText] = useState(initial)
  const [title, setTitle] = useState('')
  const [approved, approve] = useState(false)
  const [original, setOriginal] = useState<Proposal>()
  const [proposal, setProposal] = useState<Proposal>()
  const [bundle, setBundle] = useState<Bundle>()
  const [index, select] = useState(0)
  const [saved, remember] = useState<Saved>()
  const [exported, mark] = useState(false)
  const [consent, freeze] = useState<Endpoint>()
  const [last, receipt] = useState<Receipt>()
  const [textRetry, retry] = useState(false)
  const [version, bump] = useState(0)
  const [drag, highlight] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const { busy, job, owner } = flow
  const local = mode === 'local'
  const endpoint = local ? undefined : endpointOf(binding, mode, effort)
  const canPrepare =
    !!sources.length &&
    !!text.trim() &&
    text.trim().length <= (local ? maxExpression : maxInstruction) &&
    (local || !!endpoint)
  const review = useMemo(
    () => !!proposal && (!!proposal.receipt || riskCheck(proposal.plan, proposal.sources).review),
    [proposal],
  )
  const fileProblem = nameIssue(title, proposal)
  const durable = exported || !!(saved && bundle && saved.items.length === bundle.titles.length)
  const dismiss = () => open(undefined)
  function scrollTop() {
    requestAnimationFrame(() => {
      const panel = anchor.current?.closest('.modal-scroll')
      if (panel) panel.scrollTop = 0
    })
  }
  function leave() {
    if (busy) {
      flow.cancel()
      return
    }
    if (sources.length && !durable) open('leave')
    else close()
  }
  function replaceSources(next: Source[]) {
    if (proposal) {
      setOriginal(undefined)
      setProposal(undefined)
    }
    setSources(next)
    flow.clear()
  }
  function read(load: (task: Task) => Promise<File[]>, example = false) {
    if (busy) return
    dismiss()
    void flow.start(example ? '准备本机样例' : '读取 PDF', async (task) => {
      const files = await load(task)
      task.check()
      const next = await addBatch(sources, files, room, task)
      task.check()
      replaceSources(next)
      if (example && !text.trim() && next.length > 1) setText('A:1-2; B:1 | A:3; B:2')
      flow.tell('已添加 ' + files.length + ' 份。请按文件代号填写要求。')
    })
  }
  function add(files: File[]) {
    if (files.length) read(async () => files)
  }
  const remainingDraft = draftFiles.filter((file) => !sources.some((s) => s.file === file))
  const autoRead = useRef(fromDraft ? draftFiles : [])
  useEffect(() => {
    let here = true
    queueMicrotask(() => {
      if (here && autoRead.current.length) {
        const current = autoRead.current
        autoRead.current = []
        add(current)
      }
    })
    return () => {
      here = false
    }
  }, [])
  function drop(e: DragEvent) {
    // The surrounding composer has its own upload target. Never let a
    // drop inside this flow bubble to the normal attachment pipeline.
    e.stopPropagation()
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    const here = stage === 'input' && !dialog && !busy
    if (e.type === 'drop') {
      highlight(false)
      if (here) add(Array.from(e.dataTransfer.files))
    } else {
      e.dataTransfer.dropEffect = here ? 'copy' : 'none'
      highlight(here)
    }
  }
  function present(next: Proposal, fresh = false) {
    if (fresh) {
      setOriginal(next)
      setTitle(defaultName(next))
    }
    flow.clear()
    setProposal(next)
    select(fresh ? 0 : Math.min(index, next.plan.parts.length - 1))
    approve(false)
    bump((v) => v + 1)
    dismiss()
    show('review')
    scrollTop()
  }
  function prepare() {
    if (!canPrepare || busy) return
    flow.clear()
    if (!local) {
      freeze(endpoint)
      open('consent')
      return
    }
    try {
      const plan = localPlan(text, manifest(sources), room.pages)
      present({ plan, sources, request: text.trim() }, true)
    } catch (e) {
      flow.fail(safeError(e))
    }
  }
  function revise() {
    if (!proposal) return
    if (proposal.edited) chooseMode('local')
    setSources(proposal.sources)
    setText(proposal.edited ? expression(proposal.plan) : proposal.request)
    show('input')
    flow.clear()
    scrollTop()
  }
  function call(message: Envelope) {
    dismiss()
    if (!consent || !endpoint || JSON.stringify(consent) !== JSON.stringify(endpoint)) {
      flow.fail('已切换模型方案，请重新查看将发送的内容。')
      return
    }
    void flow.start(
      '准备独立模型请求',
      async (task) => {
        const attempt = await suggest(
          engine.run,
          consent,
          message,
          room.pages,
          task.signal,
          task.report,
          mode === 'json',
        )
        if (owner === scope()) receipt(attempt.receipt)
        task.check()
        retry(!!attempt.retryText || mode === 'json')
        if (!attempt.plan) throw Error(attempt.error || '未获得可用的页码建议。')
        present(
          {
            plan: attempt.plan,
            sources,
            request: text.trim(),
            receipt: attempt.receipt,
            issue: attempt.error,
          },
          true,
        )
      },
      '已停止排页，不会生成文件。此前发送的模型请求可能产生用量。',
    )
  }
  function build() {
    if (!proposal || busy || fileProblem || (review && !approved)) return
    void flow.start('正在准备本机 PDF', async (task) => {
      const result = await generate(proposal.plan, proposal.sources, title, room, task)
      task.check()
      setBundle(result)
      remember(undefined)
      mark(false)
      show('result')
      scrollTop()
    })
  }
  function output(share: boolean, position?: number) {
    if (busy || !bundle) return
    void flow.start('正在准备结果', async (task) => {
      const file = position === undefined ? bundle : part(bundle, position)
      const note = await deliver(file, share, task)
      task.check()
      if (!share && position === undefined) mark(true)
      if (note) flow.tell(note)
    })
  }
  function keep(choice: Choice) {
    if (!bundle || !proposal || busy || saved) return
    void flow.start(
      '准备保留作品',
      async (task) => {
        const record = await retain(proposal, bundle, choice, task)
        task.check()
        remember(record)
        dismiss()
        flow.tell(
          '已另存 ' + record.items.length + ' 份作品。' + (record.thread ? '已建立仅本机对话。' : ''),
        )
      },
      '已停止保留作品，临时成品仍可浏览。',
    )
  }
  function redo() {
    setBundle(undefined)
    remember(undefined)
    mark(false)
    approve(false)
    dismiss()
    flow.clear()
    show('review')
    scrollTop()
  }

  const footer = job ? (
    <Progress job={job} cancel={flow.cancel} />
  ) : (
    <>
      {(flow.problem || flow.notice) && (
        <p className="pdpl-feedback" role={flow.problem ? 'alert' : 'status'}>
          {flow.problem || flow.notice}
        </p>
      )}
      {stage === 'input' && (
        <>
          {proposal ? (
            <button className="text-btn pdpl-previous" onClick={() => present(proposal)}>
              回到上次预览
            </button>
          ) : (
            <span className="pdpl-privacy">{local ? '无需模型' : '先看发送内容'}</span>
          )}
          <button className="btn primary" disabled={!canPrepare} onClick={prepare}>
            {local ? '预览方案' : '检查模型请求'}
            <ChevronRight size={16} />
          </button>
        </>
      )}
      {stage === 'review' && proposal && (
        <>
          {(fileProblem || (review && !approved)) && (
            <button
              className="pdpl-check-note"
              onClick={() => {
                const field = anchor.current?.parentElement?.querySelector<HTMLInputElement>(
                  fileProblem ? '.pdpl-filename input' : '.pdpl-checkbox input',
                )
                field?.focus({ preventScroll: true })
                field?.scrollIntoView({ block: 'center' })
              }}
            >
              {fileProblem || '前往核对并勾选确认'} <ChevronRight size={14} />
            </button>
          )}
          <button className="btn" onClick={revise}>
            <ArrowLeft size={15} />
            修改要求
          </button>
          <button className="btn primary" disabled={!!fileProblem || (review && !approved)} onClick={build}>
            <Check size={15} />
            确认生成 {proposal.plan.parts.length} 份
          </button>
        </>
      )}
      {stage === 'result' && bundle && (
        <>
          <button className="text-btn" onClick={() => (durable ? redo() : open('redo'))}>
            返回方案
          </button>
          {!saved && (
            <button
              className="btn"
              onClick={() => {
                flow.clear()
                open('keep')
              }}
            >
              <LibraryBig size={15} />
              保留到本机
            </button>
          )}
          <button className="btn primary" onClick={() => output(false)}>
            <Download size={15} />
            另存 {bundle.titles.length > 1 ? 'ZIP' : 'PDF'}
          </button>
        </>
      )}
    </>
  )
  return createPortal(
    <div
      className="pdpl-boundary"
      onDragOver={drop}
      onDrop={drop}
      onDragLeave={(e) => {
        e.stopPropagation()
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) highlight(false)
      }}
    >
      <Modal
        wide
        extra={'pdpl-modal pdpl-main pdpl-stage-' + stage + (drag ? ' is-over' : '')}
        title={heading[stage]}
        hint={caption[stage]}
        close={leave}
        foot={footer}
      >
        <div ref={anchor} />
        <fieldset className="pdpl-body" disabled={busy}>
          {stage === 'input' && (
            <>
              <RequestPanel
                mode={mode}
                setMode={(next) => {
                  chooseMode(next)
                  flow.clear()
                }}
                room={room}
                sources={sources}
                setSources={replaceSources}
                prompt={text}
                setPrompt={(s) => {
                  setText(s)
                  flow.clear()
                }}
                attachments={attachments - (draftFiles.length - remainingDraft.length)}
                selectedDraft={draftFiles.length - remainingDraft.length}
                draftFiles={remainingDraft}
                endpoint={endpoint?.route.model}
                unavailable={unavailable}
                retryText={textRetry}
                add={add}
                works={() => open('office')}
                sample={() =>
                  read(async (t) => (await import('../assemble/sample')).exampleFiles(t.signal), true)
                }
              />
              {proposal && <p className="pdpl-hint">仅改文字可回到上次预览。更改文件列表后请重新排页。</p>}
              {last && (
                <div className="pdpl-last">
                  <span>上次模型排页</span>
                  <ReceiptInfo receipt={last} />
                </div>
              )}
              {drag && <p className="pdpl-drop">松开后只在本机加入 PDF</p>}
            </>
          )}
          {stage === 'review' && proposal && (
            <Review
              key={version}
              proposal={proposal}
              index={index}
              select={select}
              limit={room.pages}
              replace={(plan) => present({ ...proposal, plan, edited: true })}
              title={title}
              setTitle={(value) => {
                setTitle(value)
                flow.clear()
              }}
              accepted={approved}
              accept={approve}
              adjust={() => open('adjust')}
              refine={() => open('refine')}
              restore={() => {
                if (original) present(original)
              }}
            />
          )}
          {stage === 'result' && bundle && proposal && (
            <Result
              owner={owner}
              proposal={proposal}
              bundle={bundle}
              index={index}
              select={select}
              saved={saved}
              deliver={output}
              fail={flow.fail}
              close={close}
              durable={durable}
            />
          )}
        </fieldset>
      </Modal>
      {dialog === 'office' && (
        <OfficePicker
          owner={owner}
          room={available(sources, room)}
          close={dismiss}
          add={(ids) => read((t) => officeFiles(ids, available(sources, room), t))}
        />
      )}
      {dialog === 'consent' && consent && (
        <Consent
          sources={sources}
          text={text}
          endpoint={consent}
          textOnly={mode === 'json'}
          submit={call}
          close={dismiss}
        />
      )}
      {dialog === 'adjust' && proposal && (
        <Adjust
          proposal={proposal}
          limit={room.pages}
          close={dismiss}
          apply={(plan) => present({ ...proposal, plan, edited: true })}
        />
      )}
      {dialog === 'refine' && proposal && (
        <Suspense fallback={<Spinner />}>
          <Refine
            owner={owner}
            proposal={proposal}
            index={index}
            room={room}
            update={present}
            close={dismiss}
          />
        </Suspense>
      )}
      {dialog === 'keep' && proposal && bundle && (
        <KeepDialog
          proposal={proposal}
          bundle={bundle}
          index={index}
          job={job}
          cancel={flow.cancel}
          problem={flow.problem}
          notice={flow.notice}
          save={keep}
          close={() => {
            dismiss()
            flow.clear()
          }}
        />
      )}
      {dialog === 'leave' && (
        <Confirm title="关闭本机 PDF 处理？" action="关闭面板" close={dismiss} confirm={close}>
          将释放临时原件与未另存的结果。原 PDF、已保存的文件和作品都会保留。
        </Confirm>
      )}
      {dialog === 'redo' && (
        <Confirm title="返回排页方案？" action="返回方案" close={dismiss} confirm={redo}>
          未另存的临时成品会被清除，原页序方案和已经另存的文件都会保留。
        </Confirm>
      )}
    </div>,
    document.body,
  )
}
