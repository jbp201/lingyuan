import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownToLine, ArrowRight, Copy, Eye, FileCheck2, Settings2 } from 'lucide-react'
import { openStudio, scope, toast, useStoreStatus } from '../../core/app'
import { createWork, removeWork } from '../../studio/library'
import { errorText, type Paper } from '../../studio/model'
import { mimeTypes } from '../../studio/ingest'
import { profiles, type Profile } from '../../studio/documents/thesis/profiles'
import { readFormat } from '../../studio/documents/thesis/format-file'
import { Modal, Spinner } from '../../ui/primitives'
import { Settings } from './Settings'
import { Preview, Report } from './Preview'
import {
  checkFormat,
  copyName,
  description,
  guard,
  loadDocument,
  type Choice,
  type ReadyWord,
  type Source,
} from './review'
import { formatFor, labelOf, presetFormat, recommend, styled } from './presets'
import './word.css'

type Props = { owner: string; id: string; close: () => void }
const base: Choice = { key: 'current', label: '本稿版式' }

function Dialog({
  work,
  owner,
  close,
  saved,
  issue,
}: Omit<Props, 'id'> & { work: Source; saved: Profile[]; issue: string }) {
  const [paper, set] = useState<Paper>(work.content)
  const rendering = useDeferredValue(paper)
  const [choice, pick] = useState<Choice>(base)
  const [comments, discuss] = useState(false)
  const [busy, wait] = useState<'import' | 'copy' | 'preview' | 'download'>()
  const [ready, review] = useState<ReadyWord>()
  const [error, fail] = useState('')
  const [reading, show] = useState(false)
  const [stale, stop] = useState(false)
  const live = useRef(true)
  const lock = useRef(false)
  const pane = useRef<HTMLElement>(null)
  const suggested = useMemo(() => recommend(work.title, work.content.text), [work])
  const warning = useMemo(() => checkFormat(paper), [paper])
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const allow = () => guard(owner, live.current)
  function dismiss() {
    if (busy === 'download' || busy === 'copy') return
    live.current = false
    close()
  }
  async function confirm() {
    allow()
    const latest = await loadDocument(owner, work.id)
    allow()
    if (
      latest.revision !== work.revision ||
      latest.updatedAt !== work.updatedAt ||
      latest.title !== work.title
    ) {
      stop(true)
      throw Error('原稿已更新，请关闭面板并从对话重新打开，核对最新内容。')
    }
  }
  async function run(action: NonNullable<typeof busy>, job: () => Promise<void>) {
    if (lock.current || stale) return
    lock.current = true
    wait(action)
    fail('')
    try {
      allow()
      await job()
    } catch (e) {
      if (live.current && scope() === owner) fail(errorText(e))
    } finally {
      lock.current = false
      if (live.current) wait(undefined)
    }
  }
  function switchTo(next: Choice, value: Paper) {
    pick(next)
    set(value)
    review(undefined)
    fail('')
  }
  async function loadTemplate(file: File) {
    if (/\.json$/iu.test(file.name)) {
      const format = await readFormat(file)
      allow()
      switchTo({ key: 'json', label: '导入的排版方案' }, styled(paper, format))
    } else {
      const { fromFile } = await import('../../studio/documents/thesis/sample')
      allow()
      const seed = formatFor(paper)
      if (!paper.layout?.thesis) seed.rules = presetFormat(paper, suggested).rules
      const result = await fromFile(file, seed)
      allow()
      switchTo(
        {
          key: 'sample',
          label: 'Word 范例版式',
          fields: result.fields,
          warnings: [...result.warnings, '未识别的项目沿用当前设置。请对照要求核对字体、分节与页边距。'],
        },
        styled(paper, result.format),
      )
    }
  }
  function editCopy() {
    void run('copy', async () => {
      await confirm()
      const item = await createWork(copyName(work.title, choice), paper, owner, {
        duplicateOnConflict: true,
      })
      if (!live.current || scope() !== owner || !useStoreStatus.getState().ready) {
        await removeWork(item.id, owner)
        return
      }
      close()
      openStudio({ kind: 'document', itemId: item.id })
    })
  }
  async function prepare() {
    if (warning) return
    await confirm()
    const { prepareWord } = await import('../../studio/documents/docx-export')
    allow()
    const result = await prepareWord(work.title, paper, comments)
    if (!result.bytes.byteLength) throw Error('没有生成有效的 Word 文件。')
    await confirm()
    review(result)
    show(false)
    pane.current?.scrollTo(0, 0)
  }
  const filename = copyName(work.title, choice, !!ready?.comments) + '.docx'
  async function save() {
    if (!ready) return
    const { saveToFolder } = await import('../../folders/delivery')
    await confirm()
    const result = await saveToFolder(undefined, filename, mimeTypes.docx, ready.bytes)
    allow()
    if (result) {
      close()
      toast('已另存 ' + result.name + '，原稿保持不变。')
    }
  }
  const action = ready ? '另存 Word' : '核对 Word'
  const current = ready ? '文件核对' : '选择版式'
  const locked = !!busy || stale
  return (
    <Modal
      wide
      extra="lyd-word"
      title={ready ? '核对 Word 文件' : '套用 Word 版式'}
      hint={work.title + ' · 只调整副本，原稿不变'}
      close={dismiss}
      foot={
        <>
          {error && (
            <p className="lyd-word-error" role="alert">
              {error}
            </p>
          )}
          {warning && (
            <p className="lyd-word-error" role="alert">
              {warning}
            </p>
          )}
          <button
            type="button"
            className="btn"
            disabled={!!busy}
            onClick={() => {
              if (ready && !stale) {
                review(undefined)
                show(false)
                pane.current?.scrollTo(0, 0)
              } else dismiss()
            }}
          >
            {ready && !stale ? '返回调整' : '关闭'}
          </button>
          <button
            type="button"
            className="btn lyd-word-copy"
            disabled={locked || !!warning}
            onClick={editCopy}
          >
            {busy === 'copy' ? <Spinner /> : <Copy size={15} />}另建副本编辑
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={locked || !!warning}
            onClick={() => void run(ready ? 'download' : 'preview', ready ? save : prepare)}
          >
            {busy && busy !== 'copy' ? (
              <Spinner />
            ) : ready ? (
              <ArrowDownToLine size={15} />
            ) : (
              <FileCheck2 size={15} />
            )}
            {action}
            {!ready && <ArrowRight size={14} />}
          </button>
        </>
      }
    >
      <div className="lyd-word-tabs" role="group" aria-label="文稿预览区域">
        <button type="button" aria-pressed={!reading} onClick={() => show(false)}>
          <Settings2 size={15} />
          {current}
        </button>
        <button type="button" aria-pressed={reading} onClick={() => show(true)}>
          <Eye size={15} />
          版面预览
        </button>
      </div>
      <div className="lyd-word-grid" data-reading={reading}>
        <aside ref={pane} aria-label={current}>
          {ready ? (
            <Report value={paper} output={ready} name={filename} />
          ) : (
            <fieldset disabled={locked}>
              <Settings
                value={paper}
                choice={choice}
                suggested={suggested}
                profiles={saved}
                issue={issue}
                set={(p) => {
                  set(p)
                  fail('')
                }}
                comments={comments}
                discuss={discuss}
                reset={() => {
                  switchTo(base, work.content)
                  discuss(false)
                }}
                choose={(id) =>
                  switchTo(
                    { key: id, label: labelOf(id), preset: id },
                    styled(paper, presetFormat(paper, id), id),
                  )
                }
                select={(p) => switchTo({ key: 'saved-' + p.id, label: p.name }, styled(paper, p.format))}
                importFile={(file) => {
                  void run('import', () => loadTemplate(file))
                }}
              />
            </fieldset>
          )}
        </aside>
        <section className="lyd-word-preview" aria-label="文稿排版预览">
          <header>
            <b>{choice.label}</b>
            <small>{description(paper)}</small>
          </header>
          <Preview title={work.title} paper={rendering} />
        </section>
      </div>
    </Modal>
  )
}

export default function WordReview({ owner, id, close }: Props) {
  const [work, load] = useState<Source>()
  const [saved, list] = useState<Profile[]>([])
  const [error, fail] = useState('')
  const [issue, alert] = useState('')
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    let live = true
    const leave = () => {
      if (live) ref.current()
      live = false
    }
    const sub = useStoreStatus.subscribe((s) => {
      if (!s.ready || s.scope !== owner) leave()
    })
    window.addEventListener('lingyuan:scope-leave', leave)
    void loadDocument(owner, id)
      .then((value) => {
        if (!live) return
        load(value)
        void profiles(owner)
          .then((items) => {
            if (live) list(items)
          })
          .catch((e) => {
            if (live) alert(errorText(e))
          })
      })
      .catch((e) => {
        if (live) fail(errorText(e))
      })
    return () => {
      live = false
      sub()
      window.removeEventListener('lingyuan:scope-leave', leave)
    }
  }, [owner, id])
  return createPortal(
    work ? (
      <Dialog owner={owner} work={work} saved={saved} issue={issue} close={close} />
    ) : (
      <Modal title="套用 Word 版式" small close={close}>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p role="status">
            <Spinner />
            正在读取本机文稿…
          </p>
        )}
      </Modal>
    ),
    document.body,
  )
}
