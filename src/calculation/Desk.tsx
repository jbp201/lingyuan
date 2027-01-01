import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { openStudio, safeError, scope, show, toast, ui } from '../core/app'
import { copyText } from '../core/clipboard'
import { errorCaption, Field, IconButton, Modal, Spinner } from '../ui/primitives'
import { calculationBook, inspectLine, lineText, readable, outputText, type Line } from './math'
import { forms, fromParts } from './recipes'
import './math.css'

type Item = Line & { key: string; original?: Line }
type Props = { initial?: Line[]; close: () => void; composer?: boolean }
function item(line: Line): Item {
  return { ...line, key: crypto.randomUUID(), original: { ...line } }
}
const blank = (): Item => item({ label: '计算', expression: '' })

function angleHint(expression?: string) {
  if (!expression) return
  const degrees = /\bDEGREES\s*\(/.test(expression)
  if (/\bATAN2\s*\(/.test(expression))
    return degrees
      ? 'ATAN2 先横坐标后纵坐标，DEGREES 将弧度转为度。'
      : 'ATAN2 先横坐标后纵坐标，返回弧度。用 DEGREES 转为度。'
  if (!degrees && /\bA(?:SIN|COS|TAN)\s*\(/.test(expression))
    return '反三角函数返回弧度。用 DEGREES 转为度。'
  if (/\b(?:SIN|COS|TAN)\s*\(/.test(expression) && !/\b(?:PI|RADIANS)\s*\(/.test(expression))
    return '三角函数按弧度计算。度数可写成 SIN(30°) 或 SIN(RADIANS(30))。'
}

function Recipe({
  which,
  choose,
  close,
}: {
  which: number
  choose: (line: Line) => void
  close: () => void
}) {
  const form = forms[which]
  const [values, write] = useState(form.inputs.map(() => ''))
  const [unit, describe] = useState(form.unit)
  const filledExample = values === form.sample
  const canFill = !values.some((value) => value.trim()) && unit === form.unit
  const [issue, fail] = useState('')
  let line: Line | undefined
  let notice = ''
  try {
    line = fromParts(which, values, unit)
  } catch (reason) {
    notice = safeError(reason)
  }
  const check = line ? inspectLine(line) : undefined
  return (
    <Modal
      title={form.name}
      small
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            onClick={() => {
              if (line && check?.result) {
                choose(filledExample ? { ...line, label: line.label + ' · 示例' } : line)
                close()
              } else fail(notice || check?.error || '请检查填写内容。')
            }}
          >
            <Plus size={15} />
            加入核算
          </button>
        </>
      }
    >
      <div className="form-stack">
        <div className="ly-math-inputs">
          {form.inputs.map((label, i) => (
            <Field key={label} label={label}>
              <input
                value={values[i]}
                inputMode="decimal"
                maxLength={22}
                placeholder="输入数字"
                onChange={(e) => {
                  fail('')
                  write(values.map((old, n) => (i === n ? e.target.value : old)))
                }}
              />
            </Field>
          ))}
          <Field label="结果单位">
            <input
              value={unit}
              maxLength={16}
              readOnly={form.unit === '%'}
              onChange={(e) => describe(e.target.value)}
            />
          </Field>
        </div>
        {form.unit === '%' && <small>将比率换算成百分数</small>}
        {check?.result && (
          <div className="ly-math-formula">
            {filledExample && '示例 · '}
            {line?.expression} <b>{outputText(check.result, unit)}</b>
          </div>
        )}
        {errorCaption(issue || check?.error)}
        <details className="ly-math-practice">
          <summary>
            查看计算示例
            <ChevronDown size={14} />
          </summary>
          <p>{form.expression(form.sample)}</p>
          {canFill || filledExample ? (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                write(filledExample ? form.inputs.map(() => '') : form.sample)
                fail('')
              }}
            >
              {filledExample ? '清空示例数字' : '填入示例'}
            </button>
          ) : (
            <small>保留你已填的数字和单位。</small>
          )}
        </details>
      </div>
    </Modal>
  )
}

export default function Desk({ initial = [], close, composer = false }: Props) {
  const [rows, replace] = useState<Item[]>(() => (initial.length ? initial.map(item) : [blank()]))
  const [which, recipe] = useState<number>()
  const [issue, fail] = useState('')
  const [busy, save] = useState(false)
  const [owner] = useState(scope)
  const result = useMemo(() => rows.map(inspectLine), [rows])
  const usable = rows.filter((v) => v.expression.trim())
  const valid = !!usable.length && rows.every((row, i) => !row.expression.trim() || !!result[i].result)
  const patch = (index: number, p: Partial<Line>) => {
    fail('')
    replace(rows.map((v, i) => (i === index ? { ...v, ...p } : v)))
  }
  const append = (line?: Line) => {
    const next = line ? item(line) : blank()
    replace((old) => {
      const first = old[0]
      const untouched =
        old.length === 1 &&
        !first.expression.trim() &&
        first.label === '计算' &&
        !first.original?.expression &&
        !first.unit &&
        !first.claim &&
        !first.source
      return line && untouched ? [next] : [...old, next]
    })
    fail('')
  }
  const transfer = async (mode: 'copy' | 'book' | 'draft') => {
    if (!valid || scope() !== owner || busy) return
    fail('')
    save(true)
    try {
      const summary = usable.map(lineText).join('\n')
      if (mode === 'copy') {
        await copyText(summary)
        toast('已复制核算结果。')
      } else if (mode === 'draft') {
        const draft = [ui().draft.trimEnd(), summary].filter(Boolean).join('\n\n')
        if (draft.length > 60000) throw Error('草稿过长，请先减少要写入的项目。')
        show({ draft })
        close()
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-composer]')?.focus())
      } else {
        const { createWork } = await import('../studio/library')
        if (scope() !== owner) return
        const work = await createWork(
          '核算明细 · ' + new Date().toLocaleDateString('zh-CN'),
          calculationBook(usable),
          owner,
        )
        if (scope() !== owner) return
        close()
        openStudio({ kind: 'sheet', itemId: work.id })
      }
    } catch (reason) {
      fail(safeError(reason))
    } finally {
      save(false)
    }
  }
  return (
    <Modal
      title="本机核算"
      hint="编辑算式即时复算，不调用模型。关闭前可转到工作簿保留公式。"
      extra="ly-math-desk"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="btn" disabled={!valid || busy} onClick={() => void transfer('copy')}>
            <Copy size={15} />
            复制
          </button>
          {composer && (
            <button className="btn" disabled={!valid || busy} onClick={() => void transfer('draft')}>
              写入草稿
            </button>
          )}
          <button className="btn primary" disabled={!valid || busy} onClick={() => void transfer('book')}>
            {busy ? <Spinner /> : <FileSpreadsheet size={15} />}转工作簿
          </button>
        </>
      }
    >
      <div className="ly-math-recipes">
        {forms.map((sample, i) => (
          <button key={sample.name} disabled={rows.length >= 20} onClick={() => recipe(i)}>
            {sample.name}
          </button>
        ))}
      </div>
      {rows.some((v) => v.inferred) && (
        <div className="ly-math-hint">
          <CircleHelp size={16} />
          <p>从简短文字尝试还原了算式。请核对分组、增减项、是否重复计算和单位。回答末尾的数字只供对照。</p>
        </div>
      )}
      <div className="ly-math-rows">
        {rows.map((row, i) => {
          const check = result[i],
            status = check.agreement,
            hint = angleHint(check.result?.expression),
            original = row.original
          const changed =
            original &&
            (original.expression !== row.expression ||
              original.claim !== row.claim ||
              original.label !== row.label ||
              original.unit !== row.unit)
          return (
            <article key={row.key}>
              <header>
                <span>{i + 1}</span>
                <input
                  className="ly-math-name"
                  value={row.label}
                  aria-label={'项目 ' + (i + 1)}
                  maxLength={72}
                  onChange={(e) => patch(i, { label: e.target.value })}
                />
                {changed && original && (
                  <IconButton
                    icon={RotateCcw}
                    label="还原初始值"
                    size={15}
                    onClick={() => patch(i, { ...original, claim: original.claim, unit: original.unit })}
                  />
                )}
                <IconButton
                  icon={Trash2}
                  size={15}
                  label="移除算式"
                  onClick={() => replace(rows.length === 1 ? [blank()] : rows.filter((_, n) => n !== i))}
                />
              </header>
              {row.source && <p className="ly-math-source">{row.source}</p>}
              <div className="ly-math-edit">
                <textarea
                  className="input"
                  rows={row.expression.length > 16 ? 2 : 1}
                  spellCheck={false}
                  aria-label={'算式 ' + (i + 1)}
                  value={row.expression}
                  maxLength={500}
                  placeholder="例如 (35 + 13) × 2"
                  onChange={(e) => patch(i, { expression: e.target.value })}
                />
                <input
                  className="input"
                  aria-label={'单位 ' + (i + 1)}
                  placeholder="单位"
                  maxLength={16}
                  value={row.unit || ''}
                  onChange={(e) => patch(i, { unit: e.target.value })}
                />
              </div>
              <div className="ly-math-out" data-conflict={status === 'different'}>
                <output aria-label={'结果 ' + (i + 1)}>
                  {check.result
                    ? outputText(check.result, row.unit)
                    : row.expression.trim()
                      ? '请检查算式'
                      : '等待输入'}
                </output>
                {row.claim && (
                  <span>
                    对照值 {row.claim}
                    <ArrowRight size={13} />
                    {status === 'same'
                      ? '数值一致'
                      : status === 'rounded'
                        ? '小数近似一致'
                        : status === 'different'
                          ? '结果不同，请复核'
                          : '待核算'}
                  </span>
                )}
              </div>
              {row.expression.trim() && check.error && errorCaption(check.error)}
              {hint && <small>{hint}</small>}
              <details>
                <summary>
                  核对另一个数
                  <ChevronDown size={14} />
                </summary>
                <Field label="对照值">
                  <input
                    value={row.claim || ''}
                    aria-label={'对照值 ' + (i + 1)}
                    maxLength={28}
                    placeholder="可用小数或百分数"
                    onChange={(e) => patch(i, { claim: e.target.value })}
                  />
                </Field>
                {row.claim && !status && check.result && (
                  <small>请输入数字或百分数，例如 0.25 或 25%。</small>
                )}
                {check.result && (
                  <small>
                    实际计算　{readable(check.result.expression)} = {check.result.text} {row.unit}
                  </small>
                )}
              </details>
            </article>
          )
        })}
      </div>
      <div className="row spread ly-math-add">
        <button className="text-btn" disabled={rows.length >= 20} onClick={() => append()}>
          <Plus size={15} />
          添加算式
        </button>
        <small>{rows.length} / 20</small>
      </div>
      <details className="ly-math-help">
        <summary>
          <Check size={14} />
          输入与核对说明
          <ChevronDown size={14} />
        </summary>
        <p>
          支持四则运算、括号、百分数、乘方及常用工作簿函数。例如 ROUND(25/3, 2)、AVERAGE(3, 6,
          9)、SQRT(81)。输入数值不要使用千位分隔符，百分数 5% 按 0.05 计算。单位只作标注，不会自动换算。
        </p>
        <p>
          圆周率用 PI()。SIN、COS、TAN 的参数为弧度。这里的 SIN(30°) 会写成
          SIN(RADIANS(30))。ASIN、ACOS、ATAN 和 ATAN2 的结果为弧度。DEGREES(ATAN2(3,4)) 求点 (3,4)
          相对正横轴的角度，逆时针为正。 LN 是自然对数，LOG(8,2) 求以 2 为底的对数，省略底数时按 10 计算。
        </p>
        <p>
          使用本机工作簿的数值精度和运算顺序。负数乘方请用括号明确顺序。对照值中的百分号会参与换算。核对结果反映当前数值关系，无法代替原始数据或题意核实。转成工作簿后，公式随修改重算，对照列保留生成时的记录。
        </p>
      </details>
      {errorCaption(issue)}
      {which !== undefined && <Recipe which={which} choose={append} close={() => recipe(undefined)} />}
    </Modal>
  )
}
