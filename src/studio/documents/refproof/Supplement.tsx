import { lazy, Suspense, useMemo, useState } from 'react'
import type { Paper, Source } from '../../model'
import { Button, Dialog, useStudio } from '../../shared'
import { active } from './catalog'
import { brief, type Entry } from './audit'
import { blankFields, supplement } from './fields'

const SourceEditor = lazy(() =>
  import('../../research/SourceDialogs').then((m) => ({ default: m.SourceEditor })),
)

export default function Supplement({
  paper,
  row,
  back,
  apply,
}: {
  paper: Paper
  row: Entry
  back: () => void
  apply: (next: Paper) => void
}) {
  const { scope } = useStudio()
  const allowed = useMemo(() => blankFields(paper, row), [paper, row])
  const [proposal, display] = useState<ReturnType<typeof supplement>>()
  const [draft, edit] = useState(row.source)
  const [failure, warn] = useState('')
  const preview = (v: Source) => {
    try {
      const plan = supplement(paper, row, v)
      warn('')
      display(plan)
      edit(plan.edited)
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法补全这条题录。')
    }
  }
  if (!proposal)
    return (
      <Suspense
        fallback={
          <div className="lyx-busy" role="status">
            准备题录编辑…
          </div>
        }
      >
        <SourceEditor
          close={back}
          current={draft}
          save={preview}
          error={failure}
          notesOnly={false}
          blankFields={allowed}
        />
      </Suspense>
    )
  const { next, changes, after } = proposal
  const count = row.calls.length
  const beforeLabel = row.calls[0]?.label,
    afterLabel = after.calls[0]?.label
  return (
    <Dialog
      title="确认补全本稿题录"
      wide
      onClose={back}
      footer={
        <>
          <Button onClick={back}>取消</Button>
          <Button onClick={() => display(undefined)}>继续填写</Button>
          <Button
            tone="primary"
            onClick={() => {
              try {
                active(scope)
                apply(next)
              } catch {
                warn('文稿已有变化，未写入新的题录字段。请重新核对。')
              }
            }}
          >
            确认补全
          </Button>
        </>
      }
    >
      <div className="lyrp">
        <p>
          只补全本稿 [@{row.key}] 的 {changes.length} 个空白项。
          {count ? '本稿有 ' + count + ' 处引文使用这条题录。' : '此题录目前未被引用。'}
          正文标记和来源文献库保持不变。
        </p>
        <div className="lyrp-proposal">
          {changes.map((v) => (
            <p key={v.name}>
              <b>{v.name}</b>　{v.value}
            </p>
          ))}
        </div>
        <small>补全前</small>
        <p>{row.formatted || '缺少可显示的著录信息'}</p>
        <small>补全后</small>
        <p>{after.formatted}</p>
        {beforeLabel && afterLabel && beforeLabel !== afterLabel && (
          <p>
            首处显示　{brief(beforeLabel)} → <mark>{brief(afterLabel)}</mark>
          </p>
        )}
        {!!after.problems.length && <p className="lyrp-caution">{after.problems.join('　')}</p>}
        {failure && (
          <p role="alert" className="lyx-error">
            {failure}
          </p>
        )}
      </div>
    </Dialog>
  )
}
