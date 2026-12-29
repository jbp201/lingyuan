import { useMemo } from 'react'
import { formatPatch, parsePatch } from 'diff'
import { FileDiff } from 'lucide-react'
import { DiffView } from '../code/DiffView'
import '../code/code.css'
import './project-patch.css'

export default function ProjectPatch({ text }: { text: string }) {
  const files = useMemo(() => {
    try {
      const patches = parsePatch(text)
      if (patches.some((p) => !p.newFileName || !p.hunks.length)) return []
      return patches.map((p) => ({
        name: (p.newFileName === '/dev/null' ? p.oldFileName || '' : p.newFileName || '').replace(
          /^[ab]\//,
          '',
        ),
        removed: p.newFileName === '/dev/null',
        newFile: p.oldFileName === '/dev/null',
        body: formatPatch(p),
      }))
    } catch {
      return []
    }
  }, [text])
  if (!files.length) return <pre>{text}</pre>
  return (
    <div className="ly-approval-files">
      {files.map(({ name, newFile, removed, body }, index) => (
        <details key={name + index} open={files.length === 1 || index === 0}>
          <summary>
            <FileDiff size={14} />
            <b>{name}</b>
            <small>{newFile ? '新建' : removed ? '从副本移除' : '修改'}</small>
          </summary>
          <DiffView patch={body} />
        </details>
      ))}
      <details className="ly-approval-source">
        <summary>查看原始差异</summary>
        <pre>{text}</pre>
      </details>
    </div>
  )
}
