import { useState } from 'react'
import { Copy, FilePlus2, FileText } from 'lucide-react'
import { blankPaper, errorText, type Paper } from '../../model'
import { Button, Dialog, Tabs, useCopy, useStudio } from '../../shared'
import PaperExport from '../PaperExport'
import { responseText, reviewOf } from './notes'
import { AddComment, ThreadList, type ReviewActions } from './ThreadList'
import { Versions } from './Versions'
import './review.css'

type Pane = 'notes' | 'versions' | 'response'
interface Props {
  title: string
  paper: Paper
  range: number[]
  close: () => void
  update: (value: Paper) => void
  focus: (at: number, end: number, scroll: boolean) => void
}
export default function ReviewDesk({ paper, title, range, close, focus, update }: Props) {
  const [page, tab] = useState<Pane>('notes')
  const [writing, compose] = useState(!reviewOf(paper).threads.length && range[1] > range[0])
  const [error, fail] = useState('')
  const [status, message] = useState('')
  const [preview, show] = useState(false)
  const { start } = useStudio()
  const copy = useCopy()
  const apply: ReviewActions['apply'] = (task, notice = '') => {
    try {
      const next = task()
      update(next)
      fail('')
      message(notice)
      return true
    } catch (e) {
      message('')
      fail(errorText(e))
      return false
    }
  }
  const actions = {
    paper,
    range,
    apply,
    focus: (at: number, end: number) => {
      close()
      focus(at, end, true)
    },
  }
  const threads = reviewOf(paper).threads
  const report = page === 'response' ? responseText(title, paper) : ''
  return (
    <>
      <Dialog
        title="导师审阅"
        wide
        onClose={close}
        footer={
          <>
            <span className="lyx-flex lyx-muted" role="status">
              {status}
            </span>
            {!!threads.length && !writing && (
              <Button icon={FileText} tone="outline" onClick={() => show(true)}>
                含批注 Word
              </Button>
            )}
            <Button onClick={close}>完成</Button>
          </>
        }
      >
        <div className="lyx-stack lyx-review-desk">
          {!writing && (
            <Tabs<Pane>
              label="审阅工作区"
              value={page}
              onChange={(p) => {
                tab(p)
                message('')
                fail('')
              }}
              options={[
                ['notes', '批注与修订'],
                ['versions', '版本对照'],
                ['response', '修改说明'],
              ]}
            />
          )}
          {error && (
            <p className="lyx-error" role="alert">
              {error}
            </p>
          )}
          {writing ? (
            <AddComment {...actions} cancel={() => compose(false)} />
          ) : page === 'notes' ? (
            <ThreadList
              {...actions}
              create={() => {
                compose(true)
                fail('')
                message('')
              }}
            />
          ) : page === 'versions' ? (
            <Versions paper={paper} apply={apply} openComments={() => tab('notes')} />
          ) : (
            <div className="lyx-stack">
              <p className="lyx-muted">
                按批注列出最初原文、当前文字、处理决定与回复。另存为文稿后可以继续编辑，导出前请核对批注人及隐私信息。
              </p>
              <textarea aria-label="逐条修改说明" readOnly value={report} rows={12} />
              <div className="lyx-wrap lyx-end">
                <Button icon={Copy} disabled={!threads.length} onClick={() => void copy(report)}>
                  复制说明
                </Button>
                <Button
                  tone="primary"
                  icon={FilePlus2}
                  disabled={!threads.length}
                  onClick={() => {
                    close()
                    start(title + ' · 逐条修改说明', blankPaper(report))
                  }}
                >
                  另存为文稿
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>
      {preview && <PaperExport title={title} paper={paper} kind="review" close={() => show(false)} />}
    </>
  )
}
