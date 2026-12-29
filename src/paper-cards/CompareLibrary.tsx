import { useEffect, useRef, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { openStudio } from '../core/app'
import { Modal, Spinner } from '../ui/primitives'
import { listStudioItems, loadWork } from '../studio/library'
import type { PaperRow } from './model'
import { localMatches } from './local'

type Results = Awaited<ReturnType<typeof localMatches>> & { revision: number }
export default function CompareLibrary({
  owner,
  rows,
  validate,
  skip,
  close,
}: {
  owner: string
  rows: PaperRow[]
  validate: () => void
  skip: (dois: Set<string>) => void
  close: () => void
}) {
  const [choices, setChoices] = useState<{ id: string; title: string }[]>()
  const [chosen, setChosen] = useState('')
  const [busy, setBusy] = useState(false)
  const [limit, setLimit] = useState(40)
  const [result, setResult] = useState<Results>()
  const [error, setError] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    void (async () => {
      try {
        validate()
        const list = await listStudioItems(owner)
        if (controller.signal.aborted) return
        validate()
        setChoices(list.filter((item) => item.kind === 'research').map(({ id, title }) => ({ id, title })))
      } catch {
        if (!controller.signal.aborted) setError('暂时无法列出本机文献库。')
      }
    })()
    return () => controller.abort()
  }, [owner, validate])
  async function check(key?: string) {
    const controller = active.current
    if (!controller || busy || !chosen) return
    setBusy(true)
    setError('')
    if (!key) setResult(undefined)
    try {
      validate()
      const work = await loadWork(chosen, owner)
      controller.signal.throwIfAborted()
      validate()
      if (work.content.kind !== 'research') throw Error('请选择文献库。')
      if (key) {
        if (work.revision !== result?.revision || !work.content.sources.some((s) => s.key === key)) {
          setResult(undefined)
          throw Error('文献库已经更改，请重新对照。')
        }
        openStudio({ kind: 'research', itemId: work.id, locator: { sourceKey: key } })
        return
      }
      const data = await localMatches(rows, work.content.sources, controller.signal)
      controller.signal.throwIfAborted()
      validate()
      setLimit(40)
      setResult({ ...data, revision: work.revision })
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : '无法读取所选文献库，请重试。')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <Modal
      extra="pc-modal pc-local"
      title="对照已有文献库"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            {busy ? '停止并返回' : '返回列表'}
          </button>
          {!!result?.exact.size && (
            <button className="btn primary" disabled={busy} onClick={() => skip(result.exact)}>
              取消勾选相同 DOI {result.exact.size} 条
            </button>
          )}
        </>
      }
    >
      <p className="pc-hint">
        在本机用已选的 {rows.length} 个 DOI 与一份已保存的文献库比对。不会修改原库、上传内容或改变待核状态。
      </p>
      <div className="pc-export">
        <select
          value={chosen}
          aria-label="已有文献库"
          disabled={busy || !choices?.length}
          onChange={(e) => {
            setChosen(e.target.value)
            setResult(undefined)
            setError('')
          }}
        >
          <option value="">{choices ? '选择一份文献库' : '正在读取列表'}</option>
          {choices?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <button className="btn" disabled={!chosen || busy} onClick={() => void check()}>
          {busy && <Spinner />}开始对照
        </button>
      </div>
      {error && (
        <p role="alert" className="pc-warning">
          {error}
        </p>
      )}
      {choices && !choices.length && (
        <p className="pc-hint">当前工作区还没有文献库。返回后可保存一份新副本。</p>
      )}
      {result && (
        <>
          <p role="status">
            <b>相同 DOI {result.exact.size} 个</b> · 共找到 {result.matches.length} 条相关题录
          </p>
          <p className="pc-hint">库中未填 DOI 时，对可用题录比对题名、年份和第一作者。相似项请手动确认。</p>
          {result.matches.slice(0, limit).map((item, i) => (
            <div className="pc-source" key={i}>
              <strong>
                {item.exact ? 'DOI 相同' : '可能相同，库中未填 DOI'} · {item.doi}
              </strong>
              <b>{item.title}</b>
              <p>{item.metadata}</p>
              {item.different && <p className="pc-warning">题名、作者或年份有出入，请查看原题录。</p>}
              <button className="text-btn" disabled={busy} onClick={() => void check(item.key)}>
                <FolderOpen size={14} />
                打开库中题录
              </button>
            </div>
          ))}
          {result.matches.length > limit && (
            <button className="btn sm" onClick={() => setLimit((value) => value + 40)}>
              显示更多
            </button>
          )}
        </>
      )}
    </Modal>
  )
}
