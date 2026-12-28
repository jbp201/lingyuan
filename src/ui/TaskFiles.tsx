import { useState } from 'react'
import { ChevronRight, Download, FolderOpen, Paperclip, Plus } from 'lucide-react'
import { scope, toast, ui, useData, warn, when } from '../core/app'
import { attachmentTypes, loadAttachments } from '../core/material'
import { platform } from '../platform'
import { formatBytes, type Packet } from '../shared/lan'
import { markReceived, openReceivedFile, useHub } from '../sync/coordinator'
import { inboxKey } from '../sync/wire'
import { downloadLocal, useLocal } from '../sync/local'
import { openDelivered } from './Intake'
import { IconButton, Modal, Spinner } from './primitives'
import './task-files.css'

interface Incoming {
  key: string
  name: string
  mime: string
  bytes: number
  sender: string
  at: number
  temporary?: boolean
  load: () => Promise<Uint8Array>
}
const types = attachmentTypes.split(',')

export function TaskFiles({ thread }: { thread: string }) {
  const inbox = useHub((s) => s.inbox)
  const peers = useHub((s) => s.peers)
  const shared = useData((s) => s.syncConversations)
  const { host, pc, room, connected } = useLocal()
  const [show, open] = useState(false)
  const [active, read] = useState('')
  const files: Incoming[] = []
  for (const file of inbox) {
    if (!file.filename || file.thread !== thread) continue
    files.push({
      key: inboxKey(file),
      name: file.filename,
      mime: file.mime || 'application/octet-stream',
      bytes: file.size || 0,
      sender: file.peer.name,
      at: file.when,
      load: async () => {
        const bytes = await openReceivedFile(file)
        void markReceived([file]).catch(warn)
        return bytes
      },
    })
  }
  const lan = (packet: Packet, device: string) => {
    if (packet.kind !== 'file' || !packet.filename || packet.ref !== thread) return
    const sender = peers.find((p) => p.channel === 'lan' && p.device === device)
    if (!sender?.permission.share) return
    files.push({
      key: 'lan/' + device + '/' + packet.id,
      name: packet.filename,
      mime: packet.mime || 'application/octet-stream',
      bytes: packet.size || 0,
      sender: sender.name,
      at: packet.at,
      temporary: true,
      load: () => downloadLocal(device, packet.id),
    })
  }
  if (connected && shared) {
    if (host?.active)
      for (const packet of host.packets) if (packet.from === 'phone') lan(packet, packet.deviceId)
    if (room && pc) for (const packet of room.items) if (packet.from === 'desktop') lan(packet, pc.id)
  }
  if (!files.length) return null
  files.sort((a, b) => b.at - a.at)
  const receive = async (file: Incoming, action: 'open' | 'save' | 'attach') => {
    if (active) return
    const owner = scope()
    read(file.key)
    try {
      const bytes = await file.load()
      if (scope() !== owner || ui().thread !== thread) return
      if (action === 'save') await platform.saveFile(file.name, file.mime, bytes)
      else {
        if (action === 'open') await openDelivered(owner, file.name, file.mime, bytes)
        else {
          await loadAttachments([new File([Uint8Array.from(bytes)], file.name, { type: file.mime })])
          if (scope() === owner && ui().thread === thread) toast('已加入当前草稿，核对后再发送。')
        }
        open(false)
      }
    } catch (error) {
      warn(error)
    } finally {
      read('')
    }
  }
  return (
    <>
      <button className="ly-task-files" onClick={() => open(true)} aria-label="查看设备发来的文件">
        <Paperclip size={15} />
        <strong>设备来件 · {files.length}</strong>
        <span>{files[0].name}</span>
        <ChevronRight size={15} />
      </button>
      {show && (
        <Modal
          title="设备来件"
          hint="这是配对设备发给本对话的文件。加入草稿后，点击发送才会交给模型。"
          close={() => {
            if (!active) open(false)
          }}
        >
          <div className="group-list">
            {files.map((f) => (
              <div className="ly-task-file" key={f.key}>
                <div className="row-data">
                  <strong>{f.name}</strong>
                  <small>
                    {f.sender} · {f.temporary ? '局域网' : '账号'} · {formatBytes(f.bytes)} · {when(f.at)}
                  </small>
                </div>
                <div className="row wrap">
                  {active === f.key && <Spinner />}
                  <IconButton
                    label="另存为"
                    icon={Download}
                    disabled={!!active}
                    onClick={() => void receive(f, 'save')}
                  />
                  <button className="btn sm" disabled={!!active} onClick={() => void receive(f, 'open')}>
                    <FolderOpen size={15} />
                    用灵元打开
                  </button>
                  {types.some((type) => f.name.toLowerCase().endsWith(type)) && (
                    <button
                      className="btn sm primary"
                      disabled={!!active}
                      onClick={() => void receive(f, 'attach')}
                    >
                      <Plus size={15} />
                      加入草稿
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {files.some((f) => f.temporary) && (
            <p className="footnote">局域网文件临时保存在电脑上，关闭连接前请先另存。</p>
          )}
        </Modal>
      )}
    </>
  )
}
