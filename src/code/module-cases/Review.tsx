import { useMemo, useState } from 'react'
import { Plus, Undo2, X } from 'lucide-react'
import { Modal } from '../../ui/primitives'
import type { LocalModule } from '../modules'
import type { LocalCommand } from '../workspace'
import { boundText, displayJSON, limits, specification, type Specification } from './cases'
import './cases.css'

type Row = { args: string; expected: string }
const initial = (): Row => ({ args: '[]', expected: '' })
type Props = {
  action: Extract<LocalCommand, { type: 'isolated' }>
  run: (action: LocalCommand) => void
  close: () => void
}

export function Files({ bundle }: { bundle: LocalModule }) {
  return (
    <section className="ly-mc-files">
      <strong>本次代码快照 · {bundle.units.length} 个文件</strong>
      {bundle.sources.map((file, i) => (
        <details key={file.path} open={i === 0 && file.text.length < 1400}>
          <summary>
            <span>{i === 0 ? '入口' : i < bundle.units.length ? '依赖' : '路径配置'}</span>{' '}
            <bdi>{file.path}</bdi> <small>{file.draft ? '未保存草稿' : '保存版'}</small>
          </summary>
          <pre dir="ltr">{file.text}</pre>
        </details>
      ))}
      <p>
        每例在独立的离线环境重新加载入口和依赖。无法使用
        Node、第三方包或浏览器页面。仅验证这里列出的输入，不代表整个项目通过测试。
      </p>
    </section>
  )
}

export function Examples({ spec }: { spec: Specification }) {
  return (
    <ol className="ly-mc-examples">
      {spec.cases.map((item, i) => (
        <li key={i}>
          <span>第 {i + 1} 例</span>
          <code dir="ltr">{displayJSON(JSON.stringify(item.args))}</code>
          <span>预期</span>
          <code dir="ltr">{displayJSON(JSON.stringify(item.expect))}</code>
        </li>
      ))}
    </ol>
  )
}

function parse(text: string, label: string) {
  if (!text.trim()) throw Error(label + '不能为空。空值要明确写 null。')
  if (text.length > limits.units) throw Error(label + '过长，请缩短到 4,000 字符内。输入已保留。')
  try {
    return JSON.parse(text)
  } catch {
    throw Error(label + '需要合法 JSON，字符串请用双引号。')
  }
}

function draft(name: string, rows: Row[]) {
  try {
    let raw = 0
    for (const [index, row] of rows.entries()) {
      const count = row.args.length + row.expected.length
      if (count > limits.units)
        throw Error('第 ' + (index + 1) + ' 例超过 4,000 字符，请缩短后再试。输入已保留。')
      raw += count
    }
    if (raw > limits.total) throw Error('合计超过 12,000 字符，请分次验证。输入已保留。')
    return {
      spec: specification(
        name,
        rows.map((row, i) => ({
          args: parse(row.args, '第 ' + (i + 1) + ' 例参数'),
          expect: parse(row.expected, '第 ' + (i + 1) + ' 例预期'),
        })),
      ),
    }
  } catch (error) {
    return { problem: error instanceof Error ? error.message : '请核对用例。' }
  }
}

export default function Review({ action, run, close }: Props) {
  const previous = action.checks?.spec
  const candidates = action.bundle?.functions ?? []
  const [testing, test] = useState(!!previous)
  const [name, rename] = useState(previous?.exportName ?? '')
  const [rows, change] = useState<Row[]>(
    () =>
      previous?.cases.map((item) => ({
        args: JSON.stringify(item.args),
        expected: JSON.stringify(item.expect),
      })) ?? [initial()],
  )
  const [undo, restore] = useState<{ position: number; row: Row }>()
  const { problem, spec } = useMemo(() => draft(name, rows), [name, rows])
  const set = (i: number, item: Partial<Row>) =>
    change((current) => current.map((row, n) => (i === n ? { ...row, ...item } : row)))
  const all = rows.reduce((n, item) => n + item.args.length + item.expected.length, 0)
  const drafts = action.bundle!.sources.filter((s) => s.draft).length
  return (
    <Modal
      title="运行本地模块"
      close={close}
      hint={
        testing
          ? '核对命名导出、用例和本次代码副本。不会保存项目文件或发送给模型。'
          : '请核对将运行的代码，未保存的内容仅使用这次的快照。'
      }
      extra="ly-mc-modal"
      wide
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          {testing ? (
            <button
              className="btn primary"
              disabled={!spec}
              onClick={() => {
                if (spec) run({ ...action, checks: { spec } })
              }}
            >
              核对并运行 {rows.length} 例
            </button>
          ) : (
            <button className="btn primary" onClick={() => run({ ...action, checks: undefined })}>
              执行一次
            </button>
          )}
        </>
      }
    >
      <div className="ly-mc-tabs" role="group" aria-label="运行方式">
        <button type="button" aria-pressed={!testing} onClick={() => test(false)}>
          运行入口
        </button>
        <button type="button" aria-pressed={testing} onClick={() => test(true)}>
          本机用例
        </button>
      </div>
      {testing ? (
        <div className="ly-mc-review">
          <div className="ly-mc-name">
            <div className="ly-mc-source">
              <bdi>{action.source.path}</bdi>
              <button
                type="button"
                className="text-btn"
                onClick={(e) => {
                  const view = e.currentTarget
                    .closest('.ly-mc-review')
                    ?.querySelector<HTMLElement>('.ly-mc-files summary')
                  view?.focus({ preventScroll: true })
                  view?.scrollIntoView({ block: 'center', behavior: 'instant' })
                }}
              >
                查看 {action.bundle!.units.length} 个文件
                {drafts ? ' · 含 ' + drafts + ' 份草稿' : ' · 保存版'}
              </button>
            </div>
            <label>
              命名导出
              <input
                className="input"
                placeholder="函数名"
                value={name}
                onChange={(e) => rename(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </label>
          </div>
          {!!candidates.length && (
            <div className="ly-mc-picks" role="group" aria-label="当前文件中的候选函数">
              <small>候选函数</small>
              {candidates.slice(0, 3).map((fn) => (
                <button
                  type="button"
                  key={fn.name}
                  aria-pressed={name === fn.name}
                  aria-label={'选择导出函数 ' + fn.name}
                  onClick={() => rename(fn.name)}
                >
                  <bdi>
                    {fn.name}({fn.parameters})
                  </bdi>
                </button>
              ))}
              {candidates.length > 3 && (
                <select
                  aria-label="更多候选函数"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) rename(e.target.value)
                  }}
                >
                  <option value="">更多 {candidates.length - 3} 个</option>
                  {candidates.slice(3).map((fn) => (
                    <option key={fn.name} value={fn.name}>
                      {fn.name}({fn.parameters})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <p>参数填 JSON 数组，无参数用 []。预期填一个 JSON 值，类型和内容都要相同。对象属性顺序不限。</p>
          <div className="ly-mc-fields">
            {rows.map((item, i) => (
              <div className="ly-mc-row" key={i}>
                <span>{i + 1}</span>
                <label>
                  参数数组
                  <textarea
                    rows={2}
                    value={item.args}
                    spellCheck={false}
                    aria-label={'第 ' + (i + 1) + ' 例参数'}
                    onChange={(e) => set(i, { args: e.target.value })}
                  />
                </label>
                <label>
                  预期值
                  <textarea
                    rows={2}
                    value={item.expected}
                    spellCheck={false}
                    aria-label={'第 ' + (i + 1) + ' 例预期'}
                    onChange={(e) => set(i, { expected: e.target.value })}
                  />
                </label>
                <button
                  className="text-btn"
                  type="button"
                  aria-label={'移除第 ' + (i + 1) + ' 例'}
                  disabled={rows.length === 1}
                  onClick={() => {
                    restore({ position: i, row: item })
                    change(rows.filter((_, n) => n !== i))
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          <div className="row wrap">
            <button
              className="btn"
              disabled={rows.length >= limits.cases}
              onClick={() => change([...rows, initial()])}
            >
              <Plus size={15} />
              添加用例
            </button>
            {undo && (
              <button
                className="text-btn"
                disabled={rows.length >= limits.cases}
                onClick={() => {
                  const next = [...rows]
                  next.splice(undo.position, 0, undo.row)
                  change(next)
                  restore(undefined)
                }}
              >
                <Undo2 size={14} />
                恢复移除项
              </button>
            )}
            <small>
              {rows.length} / {limits.cases} 例 · 已填 {all.toLocaleString()} 字符
            </small>
          </div>
          <p>{boundText} 单批最多 8 秒。超时会停止后续用例。</p>
          {problem && (name || rows.some((r) => r.expected || r.args !== '[]')) && (
            <span className="ly-mc-warning" role="status">
              {problem}
            </span>
          )}
          {spec && (
            <details className="ly-mc-resolved">
              <summary>核对解析后的 JSON</summary>
              <Examples spec={spec} />
            </details>
          )}
          <Files bundle={action.bundle!} />
        </div>
      ) : (
        <pre className="lyc-readout">{action.preview}</pre>
      )}
    </Modal>
  )
}
