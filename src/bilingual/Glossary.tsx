import { useRef, useState } from 'react'
import { Download, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { safeError } from '../core/app'
import { IconButton, Modal, Spinner } from '../ui/primitives'
import type { BilingualProps } from './contract'
import { csvMime, glossaryCsv } from './delivery'
import type { Library } from './library'
import { maxTermChars, maxTerms, type Term } from './model'
import { keyOf, pasteTerms, withTerm } from './terms'

export function Glossary({
  library,
  terms,
  initial,
  saveFile,
  close,
}: {
  library: Library
  terms: Term[]
  initial?: Term
  saveFile: BilingualProps['saveFile']
  close: () => void
}) {
  const [query, search] = useState('')
  const [editing, select] = useState<Term | undefined>(initial)
  const [removing, ask] = useState<Term>()
  const [en, english] = useState(initial?.en ?? '')
  const [zh, chinese] = useState(initial?.zh ?? '')
  const [many, bulk] = useState(false)
  const [lines, change] = useState('')
  const [problem, fail] = useState('')
  const [busy, save] = useState(false)
  const englishField = useRef<HTMLInputElement>(null)
  const shown = terms.filter((term) => keyOf(term.en + ' ' + term.zh).includes(keyOf(query)))
  function reset(term?: Term) {
    select(term)
    english(term?.en ?? '')
    chinese(term?.zh ?? '')
    ask(undefined)
    fail('')
    bulk(false)
  }
  function add() {
    try {
      const next = many
        ? pasteTerms(terms, lines)
        : withTerm(terms, { en, zh }, editing ? terms.indexOf(editing) : undefined)
      library.terms(next)
      reset()
      change('')
      search('')
    } catch (e) {
      fail(safeError(e))
    }
  }
  async function csv() {
    save(true)
    fail('')
    try {
      await saveFile('双语精读 · 术语表.csv', csvMime, glossaryCsv(terms))
    } catch (e) {
      fail(safeError(e))
    } finally {
      save(false)
    }
  }
  return (
    <Modal
      title="我的术语表"
      extra="lybi-modal lybi-glossary"
      close={() => {
        if (!busy) close()
      }}
      foot={
        <>
          <button className="text-btn" onClick={() => void csv()} disabled={!terms.length || busy}>
            {busy ? <Spinner /> : <Download size={15} />}导出 CSV
          </button>
          <button className="btn" onClick={close} disabled={busy}>
            完成
          </button>
        </>
      }
    >
      <div className="stack" inert={busy}>
        <p className="lybi-hint">
          本机当前账号的各篇精读共用。只有在发送前勾选附带术语，才会提交原文中命中的条目。
        </p>
        <div className="lybi-inline">
          <strong>{editing ? '编辑术语' : '添加术语'}</strong>
          <button
            className="text-btn"
            onClick={() => {
              if (editing) reset()
              else {
                bulk(!many)
                fail('')
              }
            }}
          >
            {editing ? '取消编辑' : many ? '单条输入' : '批量粘贴'}
          </button>
        </div>
        {many ? (
          <label className="field">
            <textarea
              aria-label="批量术语"
              value={lines}
              rows={4}
              placeholder="每行两列，用制表符或英文逗号分隔"
              onChange={(e) => change(e.target.value)}
            />
            <small>从表格复制英文、中文两列，完全相同的术语会跳过。冲突时保留原表。</small>
          </label>
        ) : (
          <div className="field-pair">
            <label className="field">
              <span>英文</span>
              <input
                ref={englishField}
                value={en}
                maxLength={maxTermChars}
                placeholder="sampling interval"
                onChange={(e) => english(e.target.value)}
              />
            </label>
            <label className="field">
              <span>中文</span>
              <input
                value={zh}
                maxLength={maxTermChars}
                placeholder="采样间隔"
                onChange={(e) => chinese(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) add()
                }}
              />
            </label>
          </div>
        )}
        {problem && (
          <p className="lybi-error" role="alert">
            {problem}
          </p>
        )}
        <button className="btn primary" onClick={add}>
          {!editing && <Plus size={16} />}
          {editing ? '保存修改' : '添加到术语表'}
        </button>
        <div className="lybi-inline">
          <span className="lybi-hint">
            {terms.length} / {maxTerms} 条
          </span>
          <label className="search-box">
            <Search size={16} />
            <input
              placeholder="查找术语"
              aria-label="查找术语"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
        <div className="lybi-list">
          {shown.map((term) => (
            <div key={term.en}>
              <span>
                <strong lang="en">{term.en}</strong>
                <small>{term.zh}</small>
              </span>
              {removing === term ? (
                <>
                  <button className="text-btn" onClick={() => ask(undefined)}>
                    取消
                  </button>
                  <button
                    className="btn sm negative"
                    onClick={() => {
                      library.terms(terms.filter((entry) => entry !== term))
                      if (editing === term) reset()
                      ask(undefined)
                    }}
                  >
                    确认移除
                  </button>
                </>
              ) : (
                <>
                  <IconButton
                    icon={Pencil}
                    label={`编辑术语 ${term.en}`}
                    onClick={() => {
                      reset(term)
                      requestAnimationFrame(() => englishField.current?.focus())
                    }}
                  />
                  <IconButton icon={Trash2} label={`移除术语 ${term.en}`} onClick={() => ask(term)} />
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
