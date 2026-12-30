import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Download, LoaderCircle } from 'lucide-react'
import { createWork, openEditor, studioRevision } from '../../library'
import { errorText, type Work, type Workbook } from '../../model'
import { Button, Dialog, useStudio } from '../../shared'
import type { Range } from '../ranges'
import { active, currentBatch, verify } from './files'
import { inspectInputs, plan } from './plan'
import { buildReview, outputProblem, resultBook, type Review } from './review'
import { type Input, type Run } from './model'
import Sources from './Sources'
import MappingPane from './Mapping'
import Preview from './Preview'
import './stack.css'

interface Props {
  book: Workbook
  id: string
  title: string
  selection?: Range
  close: () => void
}
const steps = ['选择来源', '对应列', '核对明细'] as const
export default function StackSheets({ book, id, title, selection, close }: Props) {
  const { scope, open, save } = useStudio()
  const current = useMemo(() => currentBatch(book, id, title), [book, id, title])
  const [step, setStep] = useState(0)
  const [inputs, store] = useState<Input[]>([])
  const [trace, include] = useState(true)
  const [marked, mark] = useState<ReadonlySet<string>>(new Set())
  const [name, setName] = useState('汇总明细')
  const [review, preview] = useState<Review>()
  const [skip, exclude] = useState<ReadonlySet<number>>(new Set())
  const [restored, restore] = useState(false)
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const [discard, ask] = useState(false)
  const [done, finish] = useState<Work>()
  const [locked, lock] = useState(false)
  const job = useRef<AbortController | null>(null)
  const committing = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const setup = useMemo(
    () => (step === 1 ? plan(inputs, trace, marked) : undefined),
    [inputs, trace, marked, step],
  )
  const errorAtStep = useMemo(() => {
    if (done) return ''
    if (step === 0) return inputs.length >= 2 ? inspectInputs(inputs) : ''
    if (step === 1) return setup?.error
    if (!name.trim()) return '请填写新副本名称。'
    return review ? outputProblem(review, skip) : '请先核对明细。'
  }, [step, inputs, review, skip, name, setup, done])

  const scroll = () =>
    requestAnimationFrame(() => root.current?.closest('.lyx-dialog-content')?.scrollTo(0, 0))
  const run: Run = (message, task) => {
    if (job.current) return
    const controller = new AbortController()
    job.current = controller
    wait(message)
    fail('')
    void (async () => {
      try {
        active(scope, controller.signal)
        await task(controller.signal)
      } catch (e) {
        if (!controller.signal.aborted) {
          fail(errorText(e))
          scroll()
        }
      } finally {
        if (job.current === controller) {
          job.current = null
          committing.current = false
          lock(false)
          wait('')
        }
      }
    })()
  }
  const stop = () => {
    if (!job.current || committing.current) return
    job.current.abort()
    wait('正在停止，请稍候…')
  }
  const quit = () => {
    if (job.current) {
      stop()
      return
    }
    if (done || !inputs.length) close()
    else {
      ask(!discard)
      scroll()
    }
  }
  useEffect(() => {
    const leave = () => {
      job.current?.abort()
      job.current = null
      close()
    }
    window.addEventListener('lingyuan:scope-leave', leave)
    window.addEventListener('lingyuan:sign-out', leave)
    return () => {
      job.current?.abort()
      job.current = null
      window.removeEventListener('lingyuan:scope-leave', leave)
      window.removeEventListener('lingyuan:sign-out', leave)
    }
  }, [scope, id])

  function resetPreview() {
    fail('')
    if (skip.size) restore(true)
    if (review) preview(undefined)
    if (skip.size) exclude(new Set())
  }
  const change = (items: Input[]) => {
    resetPreview()
    store(items)
  }
  function go(next: number) {
    fail('')
    setStep(next)
    scroll()
  }
  function advance() {
    if (errorAtStep || inputs.length < 2) return
    if (step === 0) go(1)
    else if (step === 1 && setup) {
      if (review) {
        go(2)
        return
      }
      run('正在按表头整理明细', async (signal) => {
        const next = await buildReview(setup, signal)
        active(scope, signal)
        preview(next)
        go(2)
      })
    } else if (step === 2 && review) {
      run('正在复核来源', async (signal) => {
        await verify(inputs, scope, id, signal)
        active(scope, signal)
        const output = resultBook(review, skip)
        // The only write happens after confirmation, with a new ID. Do
        // not flush, update or replace the original editor's Draft.
        committing.current = true
        lock(true)
        wait('正在保存新副本')
        const created = await createWork(name.trim(), output, scope)
        active(scope, signal)
        finish(created)
        store([])
        preview(undefined)
        exclude(new Set())
        scroll()
      })
    }
  }
  const download = () => {
    if (!done || done.content.kind !== 'sheet') return
    const value = done.content
    run('正在生成 Excel', async (signal) => {
      const { writeWorkbook } = await import('../excel')
      active(scope, signal)
      const bytes = await writeWorkbook(value)
      active(scope, signal)
      const stamp = await studioRevision(done.id, scope)
      active(scope, signal)
      if (
        !stamp ||
        stamp.revision !== done.revision ||
        stamp.updatedAt !== done.updatedAt ||
        stamp.createdAt !== done.createdAt
      )
        throw Error('副本已在别处修改或移除，请从作品库核对最新版本。')
      committing.current = true
      lock(true)
      wait('等待系统保存')
      await save(done.title, 'xlsx', bytes)
    })
  }
  function openCopy() {
    if (!done) return
    if (openEditor(id, scope)?.read().status !== 'ready') {
      fail('请先留在原表核对保存状态，稍后可从作品库打开新副本。')
      return
    }
    try {
      active(scope)
      close()
      open(done.id)
    } catch (e) {
      fail(errorText(e))
    }
  }
  return (
    <Dialog
      title="多表汇总"
      wide
      onClose={quit}
      footer={
        busy ? (
          <>
            <span className="lyss-status" role="status">
              <LoaderCircle className="lyx-spin" size={16} />
              {busy}
            </span>
            {!locked && <Button onClick={stop}>取消处理</Button>}
          </>
        ) : discard ? (
          <>
            <Button onClick={() => ask(false)}>继续汇总</Button>
            <Button tone="danger" onClick={close}>
              关闭并清空
            </Button>
          </>
        ) : done ? (
          <>
            <Button onClick={close}>留在原表</Button>
            <Button icon={Download} tone="outline" onClick={download}>
              导出 Excel
            </Button>
            <Button tone="primary" onClick={openCopy}>
              打开副本
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => (step ? go(step - 1) : quit())}>{step ? '上一步' : '取消'}</Button>
            <Button tone="primary" disabled={inputs.length < 2 || !!errorAtStep} onClick={advance}>
              {step === 0
                ? '对应列'
                : step === 1
                  ? '预览明细'
                  : '新建副本 · ' + ((review?.rows.length ?? 0) - skip.size) + ' 行'}
            </Button>
          </>
        )
      }
    >
      <div ref={root} className="lyss">
        {discard && <p role="alert">关闭将清空本次汇总设置和临时选择。原工作簿及其编辑内容不变。</p>}
        <div hidden={discard}>
          <div className="lyss-body" inert={!!busy}>
            {done && done.content.kind === 'sheet' ? (
              <div className="lyss-done">
                <CheckCircle2 size={30} />
                <strong>{done.title} 已保存到作品库</strong>
                <p>
                  {done.content.sheets[0].rows.length - 1} 行明细 · {done.content.sheets[0].rows[0].length}{' '}
                  列。可以继续做透视报表、分析或批量通知。
                </p>
                <small>打开副本会离开当前编辑会话。要保留本次撤销记录，请先留在原表。</small>
              </div>
            ) : (
              <>
                <ol className="lyss-steps">
                  {steps.map((label, i) => (
                    <li key={i} aria-current={step === i ? 'step' : undefined}>
                      {i + 1}　{label}
                    </li>
                  ))}
                </ol>
                {step === 0 && (
                  <Sources
                    current={current}
                    workId={id}
                    inputs={inputs}
                    tab={book.active}
                    selection={selection}
                    run={run}
                    change={change}
                  />
                )}
                {step === 1 && setup && setup.sheets.length > 0 && (
                  <MappingPane
                    plan={setup}
                    change={change}
                    trace={trace}
                    setTrace={(v) => {
                      resetPreview()
                      include(v)
                    }}
                    marked={marked}
                    setText={(v) => {
                      resetPreview()
                      mark(v)
                    }}
                  />
                )}
                {step === 2 && review && (
                  <>
                    {restored && (
                      <p role="status" className="lyss-note">
                        来源或对应关系已调整，上次排除的行已恢复。请重新核对。
                      </p>
                    )}
                    <Preview
                      review={review}
                      name={name}
                      setName={setName}
                      skip={skip}
                      setSkip={(v) => {
                        exclude(v)
                        restore(false)
                      }}
                    />
                  </>
                )}
                {!error && errorAtStep && !setup?.sheets.some((s) => s.issues > 0) && (
                  <p role="alert" className="lyss-error">
                    {errorAtStep}
                  </p>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="lyss-error">
                {error}
              </p>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
