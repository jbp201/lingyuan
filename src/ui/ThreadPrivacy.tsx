import { useState } from 'react'
import { data, patchThread, threadById, toast, scope } from '../core/app'
import { busy, notifyThread } from '../core/runner'
import type { Thread } from '../core/types'
import { stopSharing } from '../sync/coordinator'
import { Confirm } from './primitives'
import { ownsComputer } from '../computer/session'

// Both the composer and the conversation menu change the same sharing scope.
export function useThreadPrivacy(thread?: Thread, done?: () => void) {
  const [reopen, confirm] = useState<string>()
  const apply = (local: boolean) => {
    const current = threadById(thread?.id)
    if (!current || current.origin) return
    patchThread(current.id, () => ({ private: local }))
    if (data().syncConversations) {
      if (local) stopSharing(current)
      else if (busy(current)) notifyThread(current.id, true)
    }
    toast(local ? '已关闭设备同步。发送后仍会使用选定的模型服务。' : '此对话可按设备权限同步。')
    done?.()
  }
  const toggle = () => {
    if (!thread || thread.origin) return
    if (thread.private && ownsComputer(scope(), thread.id))
      return toast('请先撤销当前电脑操作授权，再更改同步范围。', 'alert')
    if (thread.private) confirm(thread.id)
    else apply(true)
  }
  const prompt = reopen && reopen === thread?.id && thread.private && (
    <Confirm
      title="允许配对设备同步这条对话？"
      action="允许同步"
      close={() => confirm(undefined)}
      confirm={() => apply(false)}
    >
      同步范围包括已有的提问、回答和后续更新。原始附件不会自动发送，消息中的摘录会一起分享。
      如果只想交接几段文字，请保留「仅本机」，另开一条对话。
    </Confirm>
  )
  return { toggle, prompt }
}
