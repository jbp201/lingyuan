import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  BookOpenText,
  ChevronDown,
  ChevronRight,
  Download,
  FolderOpen,
  Languages,
  LibraryBig,
  NotebookPen,
  Plus,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react'
import { IconButton, Loading, Spinner } from '../ui/primitives'
import type { BilingualProps } from './contract'
import { Collection, Settings } from './Collection'
import { EditDialog } from './EditDialog'
import { ExportDialog } from './ExportDialog'
import { Glossary } from './Glossary'
import { ImportDialog, type Seed } from './ImportDialog'
import { useLibrary } from './library'
import type { Reading, Term } from './model'
import { passages } from './passages'
import { Reader, SelectionDialog } from './Reader'
import { SendDialog } from './SendDialog'
import { accept } from './sources'
import { matcher } from './terms'
import { useTranslation } from './useTranslation'
import './bilingual.css'

export type { BilingualProps, BilingualRequest } from './contract'
type Dialog =
  | { kind: 'import'; seed: Seed }
  | { kind: 'terms'; entry?: Term }
  | { kind: 'edit'; index: number }
  | { kind: 'review'; selected: Set<number>; retry: boolean }
  | { kind: 'selection' | 'export' | 'collection' | 'settings' }

const sample = [
  ['A longer sampling interval may hide short peaks.', '较长的采样间隔可能掩盖短时峰值。'],
  [
    'We compared two observation schedules using a simulated signal. The first recorded a value every minute, while the second recorded one every ten minutes.',
    '使用同一组模拟信号，我们比较了两种观测安排。第一种每分钟记录一次，第二种每十分钟记录一次。',
  ],
  ['The sampling interval is denoted by $\\Delta t$. All timestamps refer to the same clock [1].', ''],
  [
    'In this example, the shorter interval captured a brief change that was absent from the other series.',
    '',
  ],
  ['Before comparing the peak values, verify that the two schedules share a common starting time.', ''],
]
function example(): Reading {
  const text = sample.map(([source]) => source).join('\n\n')
  const rows = passages([{ text }], 'blank').map((r, i) => ({
    ...r,
    target: sample[i][1],
    example: !!sample[i][1],
  }))
  return {
    id: crypto.randomUUID(),
    title: '采样间隔与短时变化 · 练习',
    origin: '精读示例',
    direction: 'en-zh',
    rows,
    skipped: [],
  }
}

function Welcome({ open, pick, demo }: { open: (seed: Seed) => void; pick: () => void; demo: () => void }) {
  return (
    <div className="lybi-welcome">
      <div>
        <div className="lybi-emblem" aria-hidden>
          <span>Aa</span>
          <Languages size={23} />
          <span>文</span>
        </div>
        <h1>把原文和译文放在一起读</h1>
        <p>在本机分段、整理术语与校改。勾选段落并确认后，才会交给模型翻译。</p>
        <div className="lybi-start">
          <button className="btn primary" onClick={() => open('paste')}>
            <NotebookPen size={17} />
            粘贴文字
          </button>
          <button className="btn" onClick={pick}>
            <FolderOpen size={17} />
            选择文件
          </button>
          <button className="btn" onClick={() => open('studio')}>
            <LibraryBig size={17} />
            科研办公
          </button>
        </div>
        <p className="lybi-hint">可导入 TXT、Markdown、DOCX 和 PDF 文字层</p>
        <button className="lybi-example" onClick={demo}>
          <strong>
            <BookOpenText size={17} />
            试读示例
            <ArrowRight size={16} />
          </strong>
          <span lang="en">
            A longer <mark>sampling interval</mark> may hide short peaks.
          </span>
          <span>
            较长的<mark>采样间隔</mark>可能掩盖短时峰值。
          </span>
        </button>
      </div>
    </div>
  )
}

function BilingualPage(props: BilingualProps) {
  const { library, index, book, loading, saving, problem } = useLibrary(props.scope)
  const [dialog, open] = useState<Dialog>()
  const [checked, check] = useState(() => new Set<number>())
  const [drag, over] = useState(false)
  const consumed = useRef<string | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const close = () => open(undefined)
  const source = (seed: Seed) => open({ kind: 'import', seed })
  const review = (selected: Set<number>, retry = false) => open({ kind: 'review', selected, retry })
  const { progress, notice, show, send, stop } = useTranslation(props, library, (completed) => {
    check((previous) => {
      const next = new Set(previous)
      completed.forEach((i) => next.delete(i))
      return next
    })
  })
  const match = useMemo(
    () => matcher(index?.terms ?? [], book?.direction ?? 'en-zh'),
    [index?.terms, book?.direction],
  )
  const failed = new Set(book?.rows.flatMap((r, i) => (r.failure ? [i] : [])))
  const retry = new Set([...failed].filter((i) => checked.has(i)))
  const busy = !!progress
  useLayoutEffect(() => {
    check(new Set())
    show('')
  }, [book?.id])
  useEffect(() => {
    const req = props.request
    if (!index || !req || req.id === consumed.current || dialog) return
    if (busy) {
      stop('收到新原文，已停止当前翻译')
      return
    }
    consumed.current = req.id
    source(req)
    props.onConsumed?.(req.id)
  }, [index, props.request?.id, dialog, busy])
  useEffect(() => {
    if (!notice || failed.size) return
    const timer = window.setTimeout(() => show(''), 6500)
    return () => window.clearTimeout(timer)
  }, [notice, failed.size])

  if (loading) return <Loading label="正在打开本机精读" />
  if (!index)
    return (
      <div className="blank">
        <p role="alert">{problem || '无法读取本机精读。'}</p>
        <button className="btn" onClick={() => void library.open()}>
          重新读取
        </button>
      </div>
    )

  function create(reading: Reading) {
    library.update(reading)
    void library.flush().catch(() => {})
    close()
  }
  function add(file: File) {
    source({ id: crypto.randomUUID(), file })
  }
  function drop(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.stopPropagation()
    if (busy || dialog) {
      e.dataTransfer.dropEffect = 'none'
      over(false)
      return
    }
    e.dataTransfer.dropEffect = 'copy'
    if (e.type === 'drop') {
      over(false)
      if (e.dataTransfer.files.length === 1) add(e.dataTransfer.files[0])
      else show('请一次拖入一份文稿或 PDF。')
    } else over(true)
  }
  return (
    <div
      className="lybi-root"
      data-bilingual=""
      onDragOver={drop}
      onDrop={drop}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over(false)
      }}
    >
      <input
        hidden
        type="file"
        accept={accept}
        ref={input}
        data-bilingual-input=""
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (chosen) add(chosen)
        }}
      />
      <header className="lybi-bar">
        {book && (
          <>
            <button className="btn sm" onClick={() => open({ kind: 'collection' })} disabled={busy}>
              <BookMarked size={16} />
              精读本
              <ChevronDown size={14} />
            </button>
            <button className="btn sm" onClick={() => source('paste')} disabled={busy}>
              <Plus size={16} />
              新建
            </button>
          </>
        )}
        <span className="lybi-saved" data-active={!!book} role="status">
          {saving ? <Spinner /> : <ShieldCheck size={15} />}
          {problem ? '保存未完成' : saving ? '保存中' : book ? '本机已保存' : '本机加密保存'}
        </span>
        <button className="lybi-plain" onClick={() => open({ kind: 'terms' })} disabled={busy}>
          <BookOpen size={16} />
          术语<span>{index.terms.length}</span>
        </button>
        {book && (
          <button className="btn sm" onClick={() => open({ kind: 'export' })} disabled={busy}>
            <Download size={16} />
            导出
          </button>
        )}
      </header>
      {problem && (
        <div className="lybi-alert" role="alert">
          <span>{problem}</span>
          <button className="text-btn" onClick={() => void library.flush().catch(() => {})}>
            重试保存
          </button>
        </div>
      )}
      {!busy && (notice || !!failed.size) && (
        <div className="lybi-alert" data-info={!failed.size} role="status">
          <span>{notice || `有 ${failed.size} 段翻译未完成。`}</span>
          {!!failed.size &&
            (retry.size ? (
              <button className="text-btn" onClick={() => review(retry, true)}>
                核对重试
              </button>
            ) : (
              <button className="text-btn" onClick={() => check(failed)}>
                勾选失败段
              </button>
            ))}
          {notice && <IconButton label="关闭提示" icon={X} onClick={() => show('')} size={15} />}
        </div>
      )}
      {book ? (
        <>
          <Reader
            key={book.id}
            book={book}
            library={library}
            checked={checked}
            check={check}
            busy={busy}
            match={match}
            edit={(i) => open({ kind: 'edit', index: i })}
            terms={(entry) => open({ kind: 'terms', entry })}
            settings={() => open({ kind: 'settings' })}
          />
          <footer className="lybi-bottom">
            {progress ? (
              <>
                <Spinner />
                <span role="status">
                  {progress.batch
                    ? `第 ${progress.batch}/${progress.total} 批 · 已译 ${progress.completed}/${progress.count} 段`
                    : '正在保存并准备翻译'}
                </span>
                <button className="btn sm negative" onClick={() => stop()}>
                  <Square size={14} />
                  停止
                </button>
              </>
            ) : (
              <>
                <button
                  className="lybi-counter"
                  title="按段号勾选"
                  onClick={() => open({ kind: 'selection' })}
                >
                  勾选 {checked.size} 段<ChevronDown size={14} />
                </button>
                {!!checked.size && (
                  <button className="text-btn subtle" onClick={() => check(new Set())}>
                    清空
                  </button>
                )}
                <button
                  className="lybi-model"
                  onClick={props.chooseModel}
                  disabled={!props.chooseModel}
                  title={props.model?.name}
                >
                  {props.model?.name || '选择模型'}
                  <ChevronRight size={14} />
                </button>
                <button
                  className="btn primary lybi-preview"
                  disabled={!checked.size}
                  onClick={() => review(checked)}
                >
                  <Languages size={17} />
                  预览翻译
                </button>
              </>
            )}
          </footer>
        </>
      ) : (
        <Welcome open={source} pick={() => input.current?.click()} demo={() => create(example())} />
      )}
      {drag && (
        <div className="lybi-drop">
          <FolderOpen size={24} />
          松开以读取原文
        </div>
      )}
      {dialog?.kind === 'import' && (
        <ImportDialog seed={dialog.seed} owner={props.scope} create={create} close={close} />
      )}
      {dialog?.kind === 'collection' && <Collection library={library} index={index} close={close} />}
      {dialog?.kind === 'terms' && (
        <Glossary
          library={library}
          terms={index.terms}
          initial={dialog.entry}
          saveFile={props.saveFile}
          close={close}
        />
      )}
      {book && (
        <>
          {dialog?.kind === 'settings' && <Settings library={library} book={book} close={close} />}
          {dialog?.kind === 'edit' && (
            <EditDialog
              library={library}
              book={book}
              index={dialog.index}
              match={match}
              openStudio={props.openStudio}
              close={close}
            />
          )}
          {dialog?.kind === 'export' && (
            <ExportDialog library={library} checked={checked} props={props} book={book} close={close} />
          )}
          {dialog?.kind === 'selection' && (
            <SelectionDialog
              book={book}
              checked={checked}
              apply={(next) => {
                check(next)
                close()
              }}
              close={close}
            />
          )}
          {dialog?.kind === 'review' && (
            <SendDialog
              book={book}
              terms={index.terms}
              props={props}
              checked={dialog.selected}
              retry={dialog.retry}
              submit={(plan, key) => {
                close()
                void send(book, plan, key)
              }}
              close={close}
            />
          )}
        </>
      )}
    </div>
  )
}

export default function Bilingual(props: BilingualProps) {
  return <BilingualPage key={props.scope} {...props} />
}
