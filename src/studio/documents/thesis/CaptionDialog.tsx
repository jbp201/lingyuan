import { useMemo, useState } from 'react'
import { Button, Dialog } from '../../shared'
import { captionTargets } from './plan'
import type { Paper } from '../../model'

interface Props {
  paper: Paper
  cursor: number
  close: () => void
  replace: (start: number, end: number, value: string) => void
  references: () => void
}
export default function CaptionDialog({ paper, cursor, close, replace, references }: Props) {
  const targets = useMemo(() => captionTargets(paper.text), [paper.text])
  const [index, choose] = useState(() =>
    Math.max(
      0,
      targets.findIndex((t) => t.blockEnd >= cursor),
    ),
  )
  const [title, type] = useState(targets[index]?.title ?? '')
  const item = targets[index]
  const [discard, ask] = useState(false)
  const dirty = !!item && title !== item.title
  const invalid = item?.figure && /[\[\]]/.test(title)
  const cancel = () => (dirty ? ask(!discard) : close())
  function save() {
    const label = title.trim()
    const fresh = item.at === item.end
    const value = item.figure
      ? label
      : !label
        ? ''
        : (fresh && item.at && !paper.text.slice(0, item.at).endsWith('\n\n') ? '\n' : '') +
          '表题：' +
          label +
          (fresh ? '\n\n' : '')
    close()
    replace(item.at, item.end, value)
  }
  return (
    <Dialog
      title="图题与表题"
      onClose={cancel}
      footer={
        discard ? (
          <>
            <Button onClick={() => ask(false)}>继续编辑</Button>
            <Button tone="danger" onClick={close}>
              放弃修改
            </Button>
          </>
        ) : (
          <>
            <Button onClick={cancel}>{item ? '取消' : '返回'}</Button>
            {item && (
              <Button
                tone="primary"
                disabled={!dirty || !!invalid || title.trim() === item.title}
                onClick={save}
              >
                {title.trim() ? '保存题注' : '移除题注'}
              </Button>
            )}
          </>
        )
      }
    >
      {item ? (
        <div className="lyx-stack" inert={discard}>
          <label className="lyx-field">
            选择图或表
            <select
              value={index}
              disabled={dirty}
              onChange={(e) => {
                choose(+e.target.value)
                type(targets[+e.target.value].title)
              }}
            >
              {targets.map((row, i) => (
                <option key={row.at} value={i}>
                  第 {row.line} 行 · {row.figure ? '图' : '表'} · {row.label.slice(0, 80)}
                </option>
              ))}
            </select>
          </label>
          <label className="lyx-field">
            {item.figure ? '图下说明' : '表上标题'}
            <input
              value={title}
              onChange={(e) => type(e.target.value)}
              placeholder="只填写标题，自动编号在论文排版中设置"
            />
          </label>
          {invalid && (
            <p className="lyx-error" role="alert">
              图题中请勿使用方括号。
            </p>
          )}
          <p className="lyx-muted">
            {item.figure
              ? '图题会写入本机插图的说明文字。'
              : '表题会写到表格上方的独立一行，使用“表题：”标记。'}
            {paper.layout?.thesis
              ? '预览和 Word 会根据当前论文方案排版。'
              : '可在「排版 → 论文排版方案」中启用三线表和题注编号。'}
          </p>
          {dirty && <Button onClick={() => type(item.title)}>还原本条</Button>}
        </div>
      ) : (
        <p>先插入本机图片或 Markdown 表格。图片和表格均需独占一行或一个段落。</p>
      )}
      {!dirty && (
        <Button tone="outline" onClick={references} style={{ marginTop: 10 }}>
          核对图表引用
        </Button>
      )}
    </Dialog>
  )
}
