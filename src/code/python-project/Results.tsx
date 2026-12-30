import { useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { platform } from '../../platform'
import { formatBytes } from '../../shared/lan'
import { Modal, Spinner } from '../../ui/primitives'
import type { PythonFile } from '../../python/contracts'
import { Grid } from '../../python/Output'
import { Figure } from '../../python/Figure'
import type { TerminalEntry } from '../workspace'
import '../../python/python.css'
import './project.css'

function mime(name: string) {
  if (/\.csv$/i.test(name)) return 'text/csv'
  if (/\.tsv$/i.test(name)) return 'text/tab-separated-values'
  if (/\.json$/i.test(name)) return 'application/json'
  if (/\.(txt|md|log)$/i.test(name)) return 'text/plain'
  if (/\.png$/i.test(name)) return 'image/png'
  return 'application/octet-stream'
}

export default function Results({
  run,
  close,
  ephemeral,
}: {
  run: Pick<TerminalEntry, 'title' | 'result' | 'pythonResult'>
  close: () => void
  ephemeral?: boolean
}) {
  const [error, issue] = useState('')
  const [busy, wait] = useState('')
  const pending = useRef(false)
  const result = run.pythonResult
  if (!result) return null
  const warn = (e: unknown) => issue(e instanceof Error ? e.message : '无法保存文件。')
  async function save(file: PythonFile) {
    if (pending.current) return
    pending.current = true
    wait(file.name)
    issue('')
    try {
      await platform.saveFile(file.name, mime(file.name), file.bytes)
    } catch (error) {
      warn(error)
    } finally {
      pending.current = false
      wait('')
    }
  }
  return (
    <Modal
      wide
      title="本机结果"
      hint={run.title}
      extra="lyc-py-modal lyp-modal"
      close={() => {
        if (!pending.current) close()
      }}
    >
      <div className="lyc-py-stack">
        <p>
          {ephemeral
            ? '关闭试运行窗口前请另存需要的文件。'
            : '仅保留在当前项目的运行记录中。新结果会替换上一份，请及时另存所需文件。'}
        </p>
        {run.result?.status !== 'finished' && (
          <p className="alert-panel">程序没有正常结束，这些结果可能不完整。</p>
        )}
        {result.files.length > 0 && (
          <div className="lyc-py-files">
            {result.files.map((file) => (
              <div key={file.name}>
                <bdi>{file.name}</bdi>
                <small>{formatBytes(file.bytes.length)}</small>
                <button
                  type="button"
                  className="btn sm"
                  aria-label={'另存 ' + file.name}
                  disabled={!!busy}
                  onClick={() => void save(file)}
                >
                  {busy === file.name ? <Spinner /> : <Download size={14} />}另存
                </button>
              </div>
            ))}
          </div>
        )}
        {error && (
          <p className="alert-panel" role="alert">
            {error}
          </p>
        )}
        {result.output.map((item, i) =>
          item.type === 'figure' ? (
            <Figure key={i} figure={item} saveFile={platform.saveFile} warn={warn} />
          ) : (
            <section key={i}>
              <h3>
                {item.title} · 共 {item.total} 行
              </h3>
              {item.total > item.rows.length && <small>只预览前 {item.rows.length} 行。</small>}
              <Grid columns={item.columns} values={item.rows} />
            </section>
          ),
        )}
      </div>
    </Modal>
  )
}
