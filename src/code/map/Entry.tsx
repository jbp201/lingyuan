import { lazy, Suspense, useMemo, useState } from 'react'
import { Network } from 'lucide-react'
import { eligible } from './names'
import type { CodeWorkspace, CodeState } from '../workspace'
import { Spinner } from '../../ui/primitives'
import './entry.css'

const Diagram = lazy(() => import('./ProjectMap'))
export type Open = (
  path: string,
  line?: number,
  column?: number,
  length?: number,
  expected?: string,
) => void

export function MapEntry({
  workspace,
  state,
  open,
}: {
  workspace: CodeWorkspace
  state: CodeState
  open: Open
}) {
  const [lease, show] = useState('')
  const available = useMemo(() => state.files.some((file) => eligible(file.path)), [state.files])
  const project = state.project
  if (!project || !available || typeof Worker === 'undefined') return null
  return (
    <>
      <button
        type="button"
        className="lymap-entry"
        aria-haspopup="dialog"
        title="查看模块关系和所在代码范围"
        disabled={state.opening || state.writing || state.running}
        onClick={() => show(project.lease)}
      >
        <Network size={15} />
        项目结构
      </button>
      {lease && lease === project.lease && (
        <Suspense fallback={<Spinner />}>
          <Diagram workspace={workspace} project={project} open={open} close={() => show('')} />
        </Suspense>
      )}
    </>
  )
}
