import { useEffect, useRef, useState } from 'react'
import { Check, Database, FileCode2, Play, RotateCw } from 'lucide-react'
import { Modal, Spinner } from '../../ui/primitives'
import { formatBytes } from '../../shared/lan'
import type { BufferTab, CodeWorkspace } from '../workspace'
import {
  confirmProject,
  dataLimit,
  discover,
  moduleLimit,
  prepare,
  type Inventory,
  type Review,
  type ReviewedPython,
} from './project'
import './project.css'

type Props = {
  workspace: CodeWorkspace
  close: () => void
  run: (snapshot: ReviewedPython) => void
} & (
  | { entry: BufferTab; proposal?: never }
  | {
      entry: string
      proposal: { args: string[]; stdin: string }
    }
)
const message = (e: unknown) => (e instanceof Error ? e.message : '无法准备本次项目，请重新核对。')

function Warnings({ items }: { items: string[] }) {
  return items.length ? (
    <details className="lyc-py-notes">
      <summary>有 {items.length} 条导入提示</summary>
      {items.map((item) => (
        <p key={item}>{item}</p>
      ))}
    </details>
  ) : null
}

function PickFiles({
  inventory,
  selected,
  change,
  data,
  workspace,
}: {
  inventory: Inventory
  selected: Set<string>
  change: (selection: Set<string>) => void
  data: boolean
  workspace: CodeWorkspace
}) {
  const [query, find] = useState('')
  const [limit, more] = useState(60)
  const order = new Map([...inventory.suggested.keys()].map((path, i) => [path, i]))
  const items = [...inventory.candidates.values()]
    .filter((item) => item.data === data)
    .sort(
      (a, b) =>
        (order.get(a.path) ?? moduleLimit) - (order.get(b.path) ?? moduleLimit) ||
        a.path.localeCompare(b.path),
    )
  const shown = items.filter((item) => item.path.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <p>
        {data
          ? 'CSV、TSV 和 JSON 默认不选。核对时只读取你勾选的文本。最多 8 份，每份 2 MiB，合计 6 MiB。'
          : '已选入口及静态导入的本地模块。可手动补充动态依赖。最多 24 个文件，共 160,000 字符。'}
      </p>
      {items.length > 9 && (
        <input
          type="search"
          aria-label="筛选本机项目文件"
          className="lyc-py-filter"
          placeholder="按文件名或路径筛选"
          value={query}
          onChange={(e) => {
            find(e.target.value)
            more(60)
          }}
        />
      )}
      <div className="lyc-py-picker">
        {shown.slice(0, limit).map((item) => {
          const path = item.path
          const picked = selected.has(path)
          const pinned = inventory.required.has(path)
          const unit = inventory.suggested.get(path)
          const Icon = data ? Database : FileCode2
          return (
            <label key={path} data-picked={picked}>
              <input
                aria-label={'选择 ' + path}
                type="checkbox"
                checked={picked}
                disabled={pinned}
                onChange={() => {
                  const next = new Set(selected)
                  if (picked) next.delete(path)
                  else next.add(path)
                  change(next)
                }}
              />
              <Icon size={16} />
              <span>
                <bdi>{path}</bdi>
                <small>
                  {unit?.reason || (data ? '本机数据' : '其他模块')}
                  {workspace.isDirty(path) && ' · 使用草稿'}
                  {pinned && ' · 必选'}
                </small>
              </span>
              {!workspace.isDirty(path) && <small>{formatBytes(item.size)}</small>}
            </label>
          )
        })}
        {!shown.length && <p>{query ? '没有匹配的文件。' : '本项目没有可选的数据文件。'}</p>}
        {shown.length > limit && (
          <button type="button" className="text-btn" onClick={() => more(limit + 60)}>
            显示更多 · 还剩 {shown.length - limit} 份
          </button>
        )}
      </div>
    </>
  )
}

function Inspect({ review }: { review: Review }) {
  const [index, select] = useState(0)
  const current = review.files[index]
  const data = review.files.filter((f) => f.data)
  const drafts = review.files.filter((f) => f.draft)
  return (
    <>
      <p className="lyc-py-summary">
        {review.files.length - data.length} 个 Python 文件 · {data.length} 个数据文件
        {!!drafts.length && ' · 含 ' + drafts.length + ' 份未保存草稿'}
      </p>
      <p>程序可以读取下列所有副本。仅在本次临时目录运行，使用这里显示的版本，原项目和草稿保持不变。</p>
      <Warnings items={review.warnings} />
      <div className="lyc-py-review">
        <div role="group" aria-label="核对快照中的文件">
          {review.files.map((file, i) => (
            <button
              type="button"
              key={file.path}
              aria-pressed={i === index}
              onClick={() => select(i)}
              title={file.path}
            >
              {file.data ? <Database size={15} /> : <FileCode2 size={15} />}
              <span>
                <bdi>{file.path}</bdi>
                <small>
                  {file.draft ? '草稿' : file.opened ? '已打开' : '项目文件'} · {formatBytes(file.size)}
                </small>
              </span>
            </button>
          ))}
        </div>
        <section>
          <bdi>{current.path}</bdi>
          <small>
            {current.reason} · {current.draft ? '取自编辑器草稿' : 'UTF-8 文本副本'}
          </small>
          <pre tabIndex={0} key={current.path} aria-label={current.path + ' 的运行内容'}>
            {current.text || '（空文件）'}
          </pre>
        </section>
      </div>
      {!!(review.stdin || review.args.length) && (
        <details className="lyc-py-notes" open>
          <summary>本次程序输入</summary>
          {!!review.args.length && <pre>sys.argv[1:] = {JSON.stringify(review.args)}</pre>}
          {!!review.stdin && (
            <pre>
              input(){'\n'}
              {review.stdin}
            </pre>
          )}
        </details>
      )}
      <small>执行限时 45 秒，可在输出栏停止。请在切换项目或生成新结果之前另存所需文件。</small>
    </>
  )
}

export default function ProjectDialog({ workspace, entry, proposal, close, run }: Props) {
  const path = typeof entry === 'string' ? entry : entry.path
  const [step, section] = useState<'模块' | '数据' | '输入'>('模块')
  const [inventory, list] = useState<Inventory>()
  const [selected, choose] = useState(new Set<string>())
  const [review, inspect] = useState<Review>()
  const [stdin, input] = useState(proposal?.stdin ?? '')
  const [args, parameters] = useState(() => proposal?.args.join('\n') ?? '')
  const [attempt, repeat] = useState(0)
  const [busy, wait] = useState(true)
  const [error, issue] = useState('')
  const pending = useRef<AbortController | null>(null)
  const launched = useRef(false)
  useEffect(() => {
    const controller = (pending.current = new AbortController())
    list(undefined)
    issue('')
    wait(true)
    const active = typeof entry === 'string' ? entry : workspace.active
    void (async () => {
      if (!active || (typeof active !== 'string' && active.path !== path))
        throw Error('入口已变化，请重新打开项目运行。')
      const prepared = await discover(workspace, active, controller.signal)
      if (controller.signal.aborted) return
      list(prepared)
      choose(new Set(prepared.suggested.keys()))
    })()
      .catch((e) => {
        if (!controller.signal.aborted) issue(message(e))
      })
      .finally(() => {
        if (controller === pending.current) {
          wait(false)
          pending.current = null
        }
      })
    return () => {
      pending.current?.abort()
      pending.current = null
    }
  }, [workspace, entry, path, attempt])

  const data = [...selected].filter((path) => inventory?.candidates.get(path)?.data).length
  const modules = selected.size - data
  const tooMany = data > dataLimit || modules > moduleLimit
  function change(paths: Set<string>) {
    choose(paths)
    issue('')
  }
  function cancel() {
    pending.current?.abort()
    pending.current = null
    close()
  }
  async function capture() {
    if (!inventory || pending.current || tooMany) return
    const controller = (pending.current = new AbortController())
    wait(true)
    issue('')
    try {
      const value = await prepare(workspace, inventory, selected, stdin, args, controller.signal)
      if (!controller.signal.aborted) inspect(value)
    } catch (e) {
      if (!controller.signal.aborted) issue(message(e))
    } finally {
      if (controller === pending.current) {
        pending.current = null
        wait(false)
      }
    }
  }
  function execute() {
    if (!review || launched.current) return
    try {
      const snapshot = confirmProject(workspace, review)
      launched.current = true
      run(snapshot)
    } catch (e) {
      issue(message(e))
    }
  }
  return (
    <Modal
      title={review ? '核对项目快照' : '运行 Python 项目'}
      wide
      extra="lyc-modal lyc-py-modal"
      hint={
        '入口 · ' +
        path +
        (proposal ? '　仅在本机执行，输出文字需另行确认才能回传。' : '　仅本机运行，不联网，不发给模型')
      }
      close={cancel}
      foot={
        <>
          {!review && !busy && (
            <button
              type="button"
              className="text-btn lyc-py-reset"
              onClick={() => {
                section('模块')
                repeat((n) => n + 1)
              }}
            >
              <RotateCw size={14} />
              重新准备
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={
              review
                ? () => {
                    inspect(undefined)
                    issue('')
                  }
                : cancel
            }
          >
            {review ? '返回选择' : busy ? '停止准备' : '取消'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!inventory || busy || tooMany || !!(review && error)}
            onClick={review ? execute : () => void capture()}
          >
            {busy ? <Spinner /> : review ? <Play size={15} /> : <Check size={15} />}
            {review ? (proposal ? '批准并运行一次' : '执行一次') : '核对快照'}
          </button>
        </>
      }
    >
      <div className="lyc-py-stack">
        {review ? (
          <Inspect review={review} />
        ) : inventory ? (
          <>
            <div className="switch-tabs" role="group" aria-label="本次运行范围">
              {(['模块', '数据', '输入'] as const).map((name) => (
                <button
                  type="button"
                  key={name}
                  data-active={step === name}
                  disabled={busy}
                  onClick={() => section(name)}
                >
                  {name}
                  {name === '模块' ? ' ' + modules : name === '数据' ? ' ' + data : ''}
                </button>
              ))}
            </div>
            {proposal && !!(stdin || args) && step !== '输入' && (
              <p>本次带有程序参数或标准输入，可在「输入」中修改或清空。</p>
            )}
            {inventory.warnings.length > 0 && <Warnings items={inventory.warnings} />}
            {step === '输入' ? (
              <>
                <label>
                  标准输入 · 每行供一次 input() 读取，最多 32,000 字符
                  <textarea
                    rows={4}
                    disabled={busy}
                    value={stdin}
                    onChange={(e) => input(e.target.value)}
                  />
                </label>
                <label>
                  程序参数 · 每行一个，最多 100 行、8,000 字符。保留空格，跳过空行
                  <textarea
                    rows={3}
                    disabled={busy}
                    value={args}
                    onChange={(e) => parameters(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <fieldset disabled={busy}>
                <PickFiles
                  key={step}
                  inventory={inventory}
                  workspace={workspace}
                  selected={selected}
                  change={change}
                  data={step === '数据'}
                />
              </fieldset>
            )}
            <details className="lyc-py-notes">
              <summary>项目路径和可用库</summary>
              <p>
                工作目录为临时项目根目录。模块依次从 {inventory.roots.map((r) => r || '根目录').join('、')}{' '}
                查找。
                {inventory.packageName && '入口所属包为 ' + inventory.packageName + '。'}
              </p>
              <p>可使用自带标准库、NumPy 和 pandas。不能安装第三方包或调用系统命令。</p>
              <p>在入口文件中可用 files[0] 取得首份所选数据的相对路径，也可直接写项目内相对路径。</p>
              <pre>
                {
                  "df = pd.read_csv(files[0])\ndisplay(df.head())\ndf.to_csv('output/结果.csv', index=False)"
                }
              </pre>
              <p>输出保留在临时 output/ 顶层，最多 12 个文件、合计 8 MiB。原项目的同名目录不会带入。</p>
            </details>
          </>
        ) : (
          busy && <p role="status">正在识别入口和项目内的静态导入…</p>
        )}
        {tooMany && (
          <p className="lyc-error" role="alert">
            最多 24 个 Python 文件和 8 个数据文件。
          </p>
        )}
        {error && (
          <p className="lyc-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
