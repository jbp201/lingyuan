import type { CodeWorkspace } from '../workspace'
import type { CaseReport } from './cases'

// Reuse the *inputs*, never the previous executable or its approval. Only a
// new local action may include a freshly reviewed editor draft.
export async function prepareAgain(
  work: CodeWorkspace,
  prior: CaseReport,
  signal: AbortSignal,
  active?: () => boolean,
) {
  const check = () => {
    signal.throwIfAborted()
    work.assertCurrent(prior.lease)
    if (active && !active()) throw Error('本次对话、项目或运行权限已变化。')
  }
  check()
  const file =
    work.getState().tabs.find((tab) => tab.path === prior.path) ??
    (await work.read(prior.path, prior.lease))
  check()
  if (file.path !== prior.path) throw Error('入口已变化，请在编程台重新选择。')
  const ready = await work.prepareModules(file, signal, undefined, prior.lease)
  check()
  if (ready.type !== 'isolated' || !ready.bundle || ready.bundle.entry !== prior.path)
    throw Error('未获得完整的本机模块快照。')
  return { ...ready, checks: { spec: structuredClone(prior.spec), active } }
}
