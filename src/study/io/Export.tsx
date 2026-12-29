import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Send,
  ShieldCheck,
  TableProperties,
} from 'lucide-react'
import { platform } from '../../platform'
import { MAX_TRANSFER, formatBytes } from '../../shared/lan'
import { Modal, Spinner } from '../../ui/primitives'
import type { StudyExportProps } from '../types'
import { limits, message, type Included } from './cards'
import { defaults, formats, plan, render, type Format, type Plan } from './delivery'
import {
  Disclosure,
  Pager,
  Preview,
  Range,
  Title,
  Toggle,
  pageSize,
  positions,
  useProfileExit,
} from './parts'
import './io.css'

const icons = {
  json: FileJson,
  xlsx: FileSpreadsheet,
  tsv: TableProperties,
  csv: TableProperties,
  docx: FileText,
}
const types = Object.keys(formats) as Format[]

function Review({ file }: { file: Plan }) {
  const [page, setPage] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const quiz = file.kind === 'docx'
  const details = [
    file.hint && '提示',
    file.tags && '标签',
    file.source && '来源',
    file.quote && '原句',
  ].filter(Boolean)
  const go = (index: number) => {
    setPage(index)
    root.current?.closest('.modal-scroll')?.scrollTo({ top: 0 })
  }
  return (
    <div className="lycard-stack" ref={root}>
      <section className="lycard-summary">
        <h3>{file.filename}</h3>
        <p>
          {file.cards.length} {quiz ? '题' : '张'} ·{' '}
          {quiz
            ? '每题留 ' + file.lines + ' 行，' + (file.answers ? '参考答案另起一页' : '不含答案')
            : '按正面、反面排列'}
          {details.length ? ' · ' + details.join('、') : ''}
        </p>
        <small>
          <ShieldCheck size={15} /> 不含内部编号、复习记录或学习档案。
        </small>
      </section>
      <div className="lycard-check" role="note">
        {quiz && file.answers && <p>本文件包含答案。发给学生前请确认是否应移除答案页。</p>}
        {file.protectedCount > 0 && (
          <p>有 {file.protectedCount} 个单元格含类似公式的开头，已加单引号保护。下方为实际导出文字。</p>
        )}
        {(file.kind === 'tsv' || file.kind === 'csv') && (
          <p>表格软件可能自动转换编号和日期。需要保留前导零时建议使用 Excel。</p>
        )}
        <p>文件未加密。请核对标题和卡片内容，尤其是姓名、联系方式和引用。</p>
      </div>
      <div className="lycard-bar">
        <h3>核对{quiz ? '试题' : '卡片'}</h3>
        <Pager total={file.cards.length} page={page} set={go} />
      </div>
      <div className="lycard-cards">
        {file.cards.slice(page * pageSize, (page + 1) * pageSize).map((card, i) => {
          const index = page * pageSize + i + 1
          return (
            <article className="lycard-item" key={index}>
              <b>
                第 {index} {quiz ? '题' : '张'}
              </b>
              <Preview card={card} include={file} format={file.kind} />
            </article>
          )
        })}
      </div>
      <Pager total={file.cards.length} page={page} set={go} />
    </div>
  )
}

export default function Export({ title, rows, close }: StudyExportProps) {
  const [name, rename] = useState(title)
  const [first, start] = useState('1')
  const [last, end] = useState(String(rows.length))
  const [settings, configure] = useState(() => defaults('json'))
  const [file, review] = useState<Plan>()
  const [issue, fail] = useState('')
  const [notice, tell] = useState('')
  const [phase, progress] = useState('')
  const [system, handed] = useState(false)
  const active = useRef<AbortController | null>(null)
  const settingsRef = useRef<HTMLDivElement>(null)
  const { kind } = settings
  const quiz = kind === 'docx'
  const included = rows.slice(Math.max(0, Number(first) - 1), Number(last))
  const withData = (key: keyof Included) => included.filter((row) => row[key]?.length).length
  const counts = { source: withData('source'), quote: withData('quote') }
  const busy = !!phase
  const update = (patch: Partial<typeof settings>) => {
    configure({ ...settings, ...patch })
    fail('')
  }
  const clear = () => {
    fail('')
    tell('')
  }
  const range = (a: string, b: string) => {
    start(a)
    end(b)
    clear()
  }
  const back = () => {
    if (active.current) return
    review(undefined)
    clear()
  }
  const cancel = () => {
    if (system) return
    if (active.current) active.current.abort()
    else close()
  }
  useEffect(() => () => active.current?.abort(), [])
  useProfileExit(() => {
    active.current?.abort()
    close()
  })
  useEffect(() => {
    settingsRef.current?.closest('.modal-scroll')?.scrollTo({ top: 0 })
  }, [file])
  function prepare() {
    clear()
    try {
      if (!rows.length) throw new Error('没有可导出的卡片。')
      const [from, to] = positions(rows.length, first, last)
      const cards = rows.slice(from, to)
      const visible = {
        ...settings,
        source: settings.source && !!counts.source,
        quote: settings.quote && !!counts.quote,
      }
      review(plan(name, cards, visible))
    } catch (error) {
      fail(message(error))
    }
  }
  async function deliver(send: boolean) {
    if (!file || active.current) return
    const controller = new AbortController()
    active.current = controller
    clear()
    const { signal } = controller
    try {
      const output = await render(file, signal, progress)
      signal.throwIfAborted()
      if (send) {
        if (output.bytes.length > MAX_TRANSFER)
          throw new Error('文件超过 16 MB 的设备接力上限，请减少卡片数量或保存到本机。')
        const { beginSend } = await import('../../ui/Reach')
        signal.throwIfAborted()
        const transfer = new File([Uint8Array.from(output.bytes)], output.name, { type: output.mime })
        beginSend({ file: transfer })
        close()
        return
      }
      handed(true)
      progress('请在系统中选择保存位置')
      await platform.saveFile(output.name, output.mime, output.bytes)
      if (!signal.aborted) tell('已交给系统保存 ' + output.name + ' · ' + formatBytes(output.bytes.length))
    } catch (error) {
      if (signal.aborted) tell('已停止生成，卡片未改变。')
      else if (
        error instanceof Error &&
        (error.message === '已取消保存' || ('code' in error && error.code === 'CANCELLED'))
      )
        tell('已取消保存，仍可核对内容。')
      else fail(message(error))
    } finally {
      if (active.current === controller) {
        active.current = null
        handed(false)
        progress('')
      }
    }
  }
  return (
    <Modal
      title={file ? '核对导出内容' : '导出学习卡片'}
      extra="lycard-dialog"
      wide
      hint={
        file ? '确认后可保存。设备接力单个文件最多 16 MB。' : '只处理本次选中的卡片，生成文件不需要联网。'
      }
      close={cancel}
      foot={
        <>
          {(issue || phase || notice) && (
            <div className="lycard-status" data-error={!!issue} role={issue ? 'alert' : 'status'}>
              {busy && <Spinner />}
              {issue || phase || notice}
            </div>
          )}
          {file ? (
            <>
              {busy ? (
                <button type="button" className="btn" onClick={cancel} disabled={system}>
                  {system ? '等待系统保存' : '停止生成'}
                </button>
              ) : (
                <>
                  <button type="button" className="btn lycard-start" onClick={back}>
                    <ArrowLeft size={15} />
                    返回设置
                  </button>
                  {platform.kind !== 'browser' && (
                    <button type="button" className="btn" onClick={() => void deliver(true)}>
                      <Send size={15} />
                      选择设备
                    </button>
                  )}
                  <button type="button" className="btn primary" onClick={() => void deliver(false)}>
                    <Download size={15} />
                    保存文件
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={cancel}>
                取消
              </button>
              <button type="button" className="btn primary" onClick={prepare} disabled={!rows.length}>
                核对导出内容
                <ArrowRight size={16} />
              </button>
            </>
          )}
        </>
      }
    >
      <div ref={settingsRef}>
        {file ? (
          <Review file={file} />
        ) : (
          <div className="lycard-stack">
            <div role="group" aria-label="选择导出格式" className="lycard-formats">
              {types.map((key) => {
                const Icon = icons[key]
                const label = key === 'json' ? '灵元卡片 JSON' : formats[key].label
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={key === kind}
                    aria-label={label}
                    onClick={() => {
                      if (kind !== key) {
                        configure(defaults(key))
                        clear()
                      }
                    }}
                  >
                    <Icon size={20} />
                    <span>
                      <b>{label}</b>
                      <small>{formats[key].detail}</small>
                    </span>
                    {key === kind && <Check size={15} />}
                  </button>
                )
              })}
            </div>
            <Title
              value={name}
              set={(s) => {
                rename(s)
                clear()
              }}
            />
            <div className="lycard-section">
              <h3>
                导出范围 <small>本次共 {rows.length} 张</small>
              </h3>
              <Range total={rows.length} start={first} end={last} change={range}>
                <button
                  className="text-btn"
                  type="button"
                  onClick={() => range('1', String(Math.min(rows.length, limits.export)))}
                >
                  {rows.length > limits.export ? '选前 3000 张' : '全部'}
                </button>
              </Range>
              {rows.length > limits.export && (
                <p className="lycard-warning">每次最多导出 3000 张，请分段选择。</p>
              )}
            </div>
            <section className="lycard-section">
              <h3>{quiz ? '课堂测验卷' : '文件内容'}</h3>
              {quiz && (
                <>
                  <div className="lycard-bar">
                    <label>
                      每题答题区{' '}
                      <select
                        value={settings.lines}
                        aria-label="每题答题区"
                        onChange={(e) => update({ lines: Number(e.currentTarget.value) })}
                      >
                        {[1, 2, 3, 5].map((n) => (
                          <option key={n} value={n}>
                            {n} 行
                          </option>
                        ))}
                      </select>
                    </label>
                    <Toggle value={settings.answers} onChange={(answers) => update({ answers })}>
                      另起一页附参考答案
                    </Toggle>
                  </div>
                  <small>用正面出题。未勾选答案页时，文件里不会写入反面答案。</small>
                </>
              )}
              {kind === 'json' ? (
                <p>保留正面、反面、提示和标签，可在另一台设备上重新导入。</p>
              ) : (
                <>
                  {!quiz && <p>默认导出正面和反面两列。可增加提示、标签等列。</p>}
                  <div className="lycard-toggles">
                    {!!withData('hint') && (
                      <Toggle value={settings.hint} onChange={(hint) => update({ hint })}>
                        带入提示
                      </Toggle>
                    )}
                    {!!withData('tags') && (
                      <Toggle value={settings.tags} onChange={(tags) => update({ tags })}>
                        带入标签
                      </Toggle>
                    )}
                  </div>
                </>
              )}
            </section>
            <Disclosure counts={counts} value={settings} set={(key, on) => update({ [key]: on })} />
            <small>文件不加密。请在下一步核对标题和每张卡片的内容。</small>
          </div>
        )}
      </div>
    </Modal>
  )
}
