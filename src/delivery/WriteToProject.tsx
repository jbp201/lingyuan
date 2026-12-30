import { go, warn } from '../core/app'
import type { ChangePlan } from '../code/contracts'
import type { CodeWorkspace } from '../code/workspace'
import { ReviewChanges } from '../code/Review'
import '../code/code.css'

export default function WriteToProject({
  plan,
  workspace,
  close,
  check,
  saved,
}: {
  plan: ChangePlan
  workspace: CodeWorkspace
  close: () => void
  check?: () => boolean
  saved?: () => void
}) {
  return (
    <ReviewChanges
      review={{ plan, editor: false }}
      workspace={workspace}
      dismiss={close}
      check={check}
      saved={saved}
      locate={(path, line, column, length) => {
        go('code')
        void workspace.openFile(path, line, column, false, length).catch(warn)
      }}
    />
  )
}
