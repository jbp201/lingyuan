import { useMemo, useState } from 'react'
import { Braces, Plus } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { Button, Dialog, Tabs } from '../shared'
import { ExampleHelp } from '../ExampleHelp'
import './academic.css'

const examples: Record<string, string> = {
  分数: '\\frac{a+b}{c}',
  根式: '\\sqrt[n]{x}',
  上下标: 'x_i^2',
  求和: '\\bar{x}=\\frac{1}{n}\\sum_{i=1}^{n}x_i',
  积分: '\\int_0^1 x^2\\,dx=\\frac{1}{3}',
  矩阵: 'A=\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
  分段函数: 'f(x)=\\begin{cases}x^2&x>0\\\\0&x\\le 0\\end{cases}',
}
type Style = 'inline' | 'block'
export function FormulaDialog({
  selected,
  insert,
  close,
}: {
  selected: string
  insert: (value: string) => void
  close: () => void
}) {
  const initial = selected.trim()
  const [style, display] = useState<Style>(initial.startsWith('$$') ? 'block' : 'inline')
  const [tex, type] = useState(initial.replace(/^\${1,2}|\${1,2}$/g, '').trim())
  const [prior, remember] = useState<{ tex: string; style: Style }>()
  const value = useMemo(
    () => (style === 'inline' ? '$' + tex.trim() + '$' : '$$\n' + tex.trim() + '\n$$'),
    [tex, style],
  )
  return (
    <Dialog
      title="插入数学公式"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button
            tone="primary"
            icon={Braces}
            disabled={!tex.trim()}
            onClick={() => insert(style === 'block' ? '\n\n' + value + '\n\n' : value)}
          >
            插入公式
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <Tabs<Style>
          label="公式排列"
          value={style}
          options={[
            ['inline', '行内'],
            ['block', '独立居中'],
          ]}
          onChange={display}
        />
        <label className="lyx-field">
          LaTeX 公式
          <textarea
            aria-label="LaTeX 公式"
            placeholder="输入公式主体，无需添加 $ 符号"
            rows={3}
            spellCheck={false}
            maxLength={12000}
            value={tex}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        {!!tex.trim() && (
          <div className="lyx-math-sheet">
            <ReactMarkdown
              remarkPlugins={[remarkMath]}
              rehypePlugins={[[rehypeKatex, { trust: false, strict: false, maxExpand: 400, maxSize: 40 }]]}
              components={{ img: () => null, a: ({ children }) => <>{children}</> }}
            >
              {value}
            </ReactMarkdown>
          </div>
        )}
        {prior && (
          <Button
            onClick={() => {
              type(prior.tex)
              display(prior.style)
              remember(undefined)
            }}
          >
            恢复原输入
          </Button>
        )}
        <ExampleHelp title="公式模板">
          <div className="lyx-wrap">
            {Object.entries(examples).map(([name, value]) => (
              <Button
                key={name}
                tone={value === tex ? 'soft' : 'outline'}
                onClick={() => {
                  if (!prior) remember({ tex, style })
                  type(value)
                  if (['矩阵', '分段函数', '积分', '求和'].includes(name)) display('block')
                }}
              >
                {name}
              </Button>
            ))}
          </div>
          <p>选用模板后可继续编辑。导出 Word 前会列出需要保留源码的公式。</p>
        </ExampleHelp>
      </div>
    </Dialog>
  )
}

export function FootnoteDialog({
  keyName,
  close,
  insert,
}: {
  keyName: string
  close: () => void
  insert: (text: string) => void
}) {
  const [note, type] = useState('')
  return (
    <Dialog
      title="插入脚注"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>取消</Button>
          <Button tone="primary" icon={Plus} disabled={!note.trim()} onClick={() => insert(note.trim())}>
            插入脚注
          </Button>
        </>
      }
    >
      <div className="lyx-stack">
        <label className="lyx-field">
          脚注内容
          <textarea
            rows={4}
            autoFocus
            value={note}
            maxLength={8000}
            placeholder="补充术语、资料出处或说明，可写入行内公式。"
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <p className="lyx-muted">
          在光标或选区末尾插入 [^{keyName}]，定义保存在文末。导出 Word 后脚注随正文分页。
        </p>
      </div>
    </Dialog>
  )
}
