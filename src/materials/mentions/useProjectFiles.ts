import { useMemo, useSyncExternalStore } from 'react'
import { useCode } from '../../core/workspace'
import { ui, threadById } from '../../core/app'
import {
  fileChoices,
  allowedPath,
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
export function useProjectFiles(session: Session, opened?: string) {
  const local = () => session.remote === undefined && !threadById(session.thread)?.origin
  const folder = local() ? session.folder : undefined
  const work = useCode((s) => (local() && s.owner === session.owner ? s.workspace : null))
  const state = useSyncExternalStore(work?.subscribe ?? none, () => {
    const current = work?.getState()
    if (current?.project && !current.opening && (!folder || current.project.id === folder.id))
      return current
  })
  const project = state?.project
  const editor = !folder && state?.tabs.some((tab) => allowedPath(tab.path)) ? project : undefined
  const tabsOnly = !!editor && editor.lease === opened
  const files = useMemo(
    () =>
      state && project && (folder || tabsOnly)
        ? fileChoices(state, project, work?.codeSelection, tabsOnly)
        : [],
    [project, folder, tabsOnly, state?.tabs, state?.files, state?.documents, state?.active, work],
  )
  const check = () => {
    const live = useCode.getState()
    if (
      !local() ||
      (!folder && !tabsOnly) ||
      !project ||
      !work ||
      !stillHere(session) ||
      live.workspace !== work ||
      live.owner !== session.owner ||
      work.assertCurrent(project.lease).id !== (folder ?? editor)?.id
    )
      throw Error('项目或对话已切换，未添加内容。')
  }
  const read = (source: FileChoice, query: FileQuery) => {
    check()
    if (!!source.tabOnly !== tabsOnly) throw Error('请重新选择当前标签。')
    return readChoice(work!, source, query, check)
  }
  const refresh = async () => {
    check()
    if (!folder || !work?.desktop || project?.kind !== 'desktop') return
    if (work.getState().writing || work.getState().running)
      throw Error('项目正在使用，请等待本次操作完成。')
    await work.refresh()
    check()
  }
  const attach = async (quote: ProjectQuote, file: Attachment, value: Attachment, inline: boolean) => {
    check()
    const approved = await codeMaterial(quote, file, value, inline, () => ui().attachments)
    check()
    return { ...approved, source: originOf(session.owner, quote.projectId, project!.name, tabsOnly) }
  }
  return {
    folder,
    project,
    editor,
    files,
    read,
    refresh,
    attach,
    truncated: !!folder && !!(state?.truncated || state?.documentsTruncated),
  }
}
