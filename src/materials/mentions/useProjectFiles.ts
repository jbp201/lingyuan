import { useMemo, useSyncExternalStore } from 'react'
import { useCode } from '../../core/workspace'
import { ui } from '../../core/app'
import {
  fileChoices,
  readChoice,
  type FileChoice,
  type FileQuery,
  type ProjectQuote,
  codeMaterial,
} from './project'
import { stillHere, type Session } from './useMention'
import type { Attachment } from '../../core/types'
import { originOf } from './copies'

const none = () => () => {}
export function useProjectFiles(session: Session) {
  const folder = session.remote ? undefined : session.folder
  const work = useCode((s) => (folder && s.owner === session.owner ? s.workspace : null))
  const state = useSyncExternalStore(work?.subscribe ?? none, () => {
    const current = work?.getState()
    if (folder && current?.project?.id === folder.id && !current.opening) return current
  })
  const project = state?.project
  const files = useMemo(
    () => (state && project ? fileChoices(state, project, work?.codeSelection) : []),
    [project, state?.tabs, state?.files, state?.active, work],
  )
  const check = () => {
    const live = useCode.getState()
    if (
      !folder ||
      !project ||
      !work ||
      !stillHere(session) ||
      live.workspace !== work ||
      live.owner !== session.owner ||
      work.assertCurrent(project.lease).id !== folder.id
    )
      throw Error('项目或对话已切换，未添加内容。')
  }
  const read = (source: FileChoice, query: FileQuery) => {
    check()
    return readChoice(work!, source, query, check)
  }
  const refresh = async () => {
    check()
    if (!work?.desktop || project?.kind !== 'desktop') return
    if (work.getState().writing || work.getState().running)
      throw Error('项目正在使用，请等待本次操作完成。')
    await work.refresh()
    check()
  }
  const attach = async (quote: ProjectQuote, file: Attachment, value: Attachment, inline: boolean) => {
    check()
    const approved = await codeMaterial(quote, file, value, inline, () => ui().attachments)
    check()
    return { ...approved, source: originOf(session.owner, quote.projectId, project!.name) }
  }
  return { folder, project, files, read, refresh, attach, truncated: !!state?.truncated }
}
