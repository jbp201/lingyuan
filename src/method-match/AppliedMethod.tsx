import { useState } from 'react'
import { ChevronDown, Check, Download } from 'lucide-react'
import { data, show, threadById, toast, ui, useStoreStatus, safeError } from '../core/app'
import type { ChatEntry, Thread } from '../core/types'
import { builtin } from '../core/skills'
import { editCodeDraft, useProjectChat } from '../core/project-chat'
import { install, localCatalog, useMarket } from '../catalog/market'
import { Modal } from '../ui/primitives'
import type { Method } from './choice'
import './method.css'

function same(a: Method, b: { id: string; system: string; version?: number; name: string }) {
  return a.id === b.id && a.system === b.system && a.version === b.version && a.name === b.name
}
export function AppliedMethod({ entry, thread }: { entry: ChatEntry; thread: Thread }) {
  const [owner] = useState(useStoreStatus.getState)
  const [open, view] = useState(false)
  const [working, wait] = useState(false)
  const [error, fail] = useState('')
  const method = entry.usedMethod
  if (!method || thread.origin || entry.contextForeign) return null
  const extra = entry.steps?.find(
    (s) => s.name === 'load_skill' && s.status === 'success' && s.reference?.startsWith('skill:'),
  )
  const ready =
    method.origin === 'builtin' || data().skills.some((s) => s.source === 'catalog' && same(method, s))
  async function useAgain(role: Method) {
    if (working) return
    wait(true)
    fail('')
    try {
      if (role.origin === 'catalog') await localCatalog()
      const current = threadById(thread.id)
      const screen = ui()
      const session = useProjectChat.getState().session
      if (
        !owner.ready ||
        owner !== useStoreStatus.getState() ||
        !current ||
        current.origin ||
        current.archived ||
        !current.entries.some((m) => m.id === entry.id && m.usedMethod && same(role, m.usedMethod)) ||
        !(
          (screen.page === 'thread' && screen.thread === thread.id) ||
          (screen.page === 'code' && session?.active === thread.id)
        )
      )
        throw Error('请回到原对话再选择。')
      const source =
        role.origin === 'builtin'
          ? builtin.find((x) => x.id === role.id)
          : useMarket.getState().catalog?.skills.find((x) => x.id === role.id)
      if (!source || !same(role, source)) throw Error('技能已调整，请重新选择要使用的版本。')
      const skill = role.origin === 'builtin' ? source : install(source)
      if (!same(role, skill)) throw Error('已安装的版本不同，请重新核对。')
      if (screen.page === 'code') editCodeDraft({ role: role.id }, true)
      else show({ skillId: role.id })
      view(false)
      toast('已选「' + role.name + '」，下条消息可以继续用。')
    } catch (e) {
      fail(safeError(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button
        type="button"
        className="ly-method-trigger"
        aria-label={'查看本次技能 ' + method.name}
        title="查看本次技能"
        onClick={() => {
          fail('')
          view(true)
        }}
      >
        <b>{method.name}</b>
        <ChevronDown size={13} />
      </button>
      {open && (
        <Modal
          title={method.name}
          hint={
            '自动匹配 · ' + (method.origin === 'builtin' ? '灵元内置' : '灵元精选 · 版本 ' + method.version)
          }
          extra="ly-method-sheet"
          close={() => view(false)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => view(false)}>
                关闭
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={working}
                onClick={() => void useAgain(method)}
              >
                {ready ? <Check size={15} /> : <Download size={15} />}
                {ready ? '下次仍用这个技能' : '安装并使用这个技能'}
              </button>
            </>
          }
        >
          <p className="ly-method-lead">{method.description}</p>
          <details>
            <summary>查看本次处理方法</summary>
            <div className="ly-method-text">{method.system}</div>
          </details>
          {extra?.result && (
            <details>
              <summary>{extra.summary}</summary>
              <p>
                {extra.result
                  .replace(/^补充参考 · [^\n]+\n/, '')
                  .replace(/\n按原任务和当前授权处理。[^\n]+$/u, '')}
              </p>
            </details>
          )}
          {error && (
            <p className="alert-panel" role="alert">
              {error}
            </p>
          )}
          <p className="footnote">沿用主要技能会保留草稿、附件和模型设置。文件权限和操作审批不变。</p>
        </Modal>
      )}
    </>
  )
}
