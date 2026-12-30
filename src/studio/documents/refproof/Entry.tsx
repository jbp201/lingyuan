import { lazy, Suspense, useState } from 'react'
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react'
import { Button } from '../../shared'
import type { Paper } from '../../model'
import { brief, type Call, type Entry, type Proof } from './audit'
import type { Evidence, Witness } from './word'
import { blankFields } from './fields'

const CitationPages = lazy(() => import('../../reading/CitationPages'))

export function excerpt(call: Call) {
  return (
    <>
      {call.left}
      <mark>{call.raw}</mark>
      {call.right}
    </>
  )
}
export const nameOf = (v: Entry) =>
  v.source
    ? v.source.title || v.source.doi || '未填题名'
    : v.manual
      ? (v.calls.length ? '手写数字 ' : '手写书目 ') + '[' + v.key + ']'
      : '未关联标记 [@' + v.key + ']'

export function issueCount(row: Entry, word?: Evidence) {
  if (row.manual) return 0
  const listed = row.order && word && word.listed.get(row.order)?.state !== 'match' ? 1 : 0
  const body = word ? row.calls.filter((c) => word.positions.get(c.at)?.state !== 'match').length : 0
  return row.problems.length + listed + body
}
function Readout({ result, missing }: { result?: Witness; missing?: boolean }) {
  if (!result) return null
  if (result.state === 'manual') return <small>Word 中未能唯一比对，请人工核对。</small>
  if (result.state === 'difference')
    return (
      <small className="lyrp-caution">
        {result.place} · Word 中{result.actual ? '读到「' + result.actual + '」' : '未读到对应文字'}
      </small>
    )
  return (
    <small className={missing ? undefined : 'lyrp-ok'}>
      Word {result.place} · {missing ? '保留未关联标记' : '文字一致'}
    </small>
  )
}

interface Props {
  paper: Paper
  proof: Proof
  row: Entry
  word?: Evidence
  expanded: boolean
  toggle: () => void
  locate: (call: Pick<Call, 'at' | 'raw'>) => void
  match: (call: Call) => void
  supplement: () => void
}
function Detail({ row, proof, paper, locate, match, word, supplement }: Props) {
  const [start, show] = useState(0)
  const size = 5
  const source = row.source
  return (
    <section className="lyrp-details">
      {source && (
        <>
          <p className="lyrp-reference">{row.formatted || '字段不足，尚无法排出这条参考文献。'}</p>
          {!!row.order && <Readout result={word?.listed.get(row.order)} />}
          {!row.order && <small>这条本稿题录没有进入自动生成的参考文献列表。</small>}
          {!!blankFields(paper, row).size && (
            <div>
              <Button tone="outline" onClick={supplement}>
                补全本稿题录
              </Button>
            </div>
          )}
          {!!row.peers.size && (
            <div className="lyrp-peers">
              <b>请与本稿中的以下题录核对</b>
              {[...row.peers].slice(0, 4).map((i) => {
                const peer = proof.attached[i]
                return (
                  <small key={i}>
                    第 {i + 1} 条 · [@{peer.key}] · {brief(peer.formatted || nameOf(peer), 180)}
                    {peer.order ? '' : ' · 未引用'}
                  </small>
                )
              })}
            </div>
          )}
          {!!row.order && !!source.readings?.length && (
            <Suspense fallback={<small>准备原页入口…</small>}>
              <CitationPages paper={{ ...paper, references: [source] }} />
            </Suspense>
          )}
        </>
      )}
      {row.manual && row.calls.length > 0 && (
        <p>这是普通文字。数字不代表本稿题录的次序。若确属引文，请手动选择来源。</p>
      )}
      {!!row.written.length && (
        <div className="lyrp-peers">
          <b>文末手写书目 · 同号 {row.written.length} 条</b>
          {row.written.slice(0, 8).map((item) => (
            <div key={item.at}>
              <button type="button" className="lyrp-written" onClick={() => locate(item)}>
                <MapPin size={14} />第 {item.line} 行 · {brief(item.raw, 220)}
              </button>
              <Readout result={word?.written.get(item.at)} />
            </div>
          ))}
          {row.written.length > 8 && <small>此处仅列前 8 条，请回原文核对其余条目。</small>}
        </div>
      )}
      {!!row.calls.length && (
        <ol className="lyrp-lines">
          {row.calls.slice(start, start + size).map((call) => (
            <li key={call.at}>
              <div className="lyrp-line">
                <span>第 {call.line} 行</span>
                {source && <b>{brief(call.label, 100)}</b>}
                <div className="lyrp-actions">
                  <Button
                    label={'定位第 ' + call.line + ' 行原句'}
                    icon={MapPin}
                    onClick={() => locate(call)}
                  />
                  {!call.lock && (
                    <Button tone="outline" onClick={() => match(call)}>
                      {source ? '更换来源' : '匹配题录'}
                    </Button>
                  )}
                </div>
              </div>
              <p>{excerpt(call)}</p>
              {call.lock && <small>{call.lock}</small>}
              {call.pageNote && <small>{call.pageNote}</small>}
              <Readout result={word?.positions.get(call.at)} missing={!source} />
            </li>
          ))}
        </ol>
      )}
      {row.calls.length > size && (
        <div className="lyrp-pager">
          <Button disabled={!start} onClick={() => show(start - size)}>
            上一组
          </Button>
          <small>
            {start + 1}–{Math.min(start + size, row.calls.length)} / {row.calls.length}
          </small>
          <Button disabled={start + size >= row.calls.length} onClick={() => show(start + size)}>
            下一组
          </Button>
        </div>
      )}
    </section>
  )
}
export default function EntryView(props: Props) {
  const { row, expanded, toggle, word } = props
  const Icon = expanded ? ChevronDown : ChevronRight
  const wordIssues = issueCount(row, word) - row.problems.length
  return (
    <li data-open={expanded}>
      <button className="lyrp-item" type="button" aria-expanded={expanded} onClick={toggle}>
        <Icon size={15} aria-hidden />
        <span className="lyrp-summary">
          <strong>{brief(nameOf(row), 92)}</strong>
          <small>
            {row.source && (
              <>
                [@{row.key}] · {row.source.authors[0] && brief(row.source.authors[0], 32) + ' · '}
                {row.source.year && row.source.year + ' · '}
                {row.source.provenance === 'local' ? '本机录入' : row.source.provenance} ·{' '}
              </>
            )}
            {row.calls.length
              ? row.calls.length + ' 处' + (row.order ? ' · 文后第 ' + row.order + ' 条' : '')
              : row.manual
                ? '未识别到同号原句'
                : '未引用'}
            {!!row.written.length && ' · 手写书目 ' + row.written.length + ' 条'}
          </small>
          {((!!row.source && !!row.problems.length) || wordIssues > 0) && (
            <span className="lyrp-caution">
              {[...row.problems, wordIssues ? 'Word 有 ' + wordIssues + ' 项待核' : '']
                .filter(Boolean)
                .join('　')}
            </span>
          )}
        </span>
      </button>
      {expanded && <Detail {...props} />}
    </li>
  )
}
