import { useEffect, useRef, useState } from 'react'
import { AudioLines, HardDrive, Save, Trash2 } from 'lucide-react'
import { safeError, toast } from '../core/app'
import { formatBytes } from '../shared/lan'
import { Confirm, IconButton, Modal, Spinner, errorCaption } from '../ui/primitives'
import { keepAudio, restoreMedia, storeAudio, useSession } from './session'
import { recordingBytes } from './library'

export default function ArchiveAudio({ pause, disabled }: { pause: () => void; disabled: boolean }) {
  const { record, audio, localAudio, fromArchive } = useSession()
  const [visible, open] = useState(false)
  const [ask, confirm] = useState<'keep' | 'remove'>()
  const [busy, set] = useState(false)
  const [progress, advance] = useState<number>()
  const [error, fail] = useState('')
  const current = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => current.current?.abort(), [])
  if (!record) return null
  const active = !!audio && !fromArchive
  const tooBig = !!audio && audio.size > recordingBytes
  const transfer = async (action: 'keep' | 'save' | 'open' | 'remove') => {
    if (busy) return
    const ctrl = new AbortController()
    current.current = ctrl
    fail('')
    set(true)
    try {
      if (action === 'save') await keepAudio()
      if (action === 'open') await restoreMedia()
      if (action === 'keep' || action === 'remove') {
        if (action === 'keep' && !audio) return
        advance(0)
        await storeAudio(action === 'keep' ? audio : undefined, advance, ctrl.signal)
        toast(action === 'keep' ? '重新打开文字稿时可以直接回听。' : '本机录音副本已移除，文字稿保留。')
      }
      open(false)
    } catch (reason) {
      fail(ctrl.signal.aborted ? '已停止保存，原资料保留。' : safeError(reason))
    } finally {
      current.current = undefined
      advance(undefined)
      set(false)
    }
  }
  const choose = () => {
    pause()
    fail('')
    open(true)
  }
  return (
    <>
      <IconButton
        icon={HardDrive}
        active={!!localAudio}
        label="录音保管"
        size={17}
        disabled={disabled}
        onClick={choose}
      />
      {visible && (
        <Modal
          title="录音保管"
          small
          extra="lya-form"
          hint={record.title}
          close={() => {
            if (!busy) open(false)
          }}
          foot={
            <>
              {busy && progress !== undefined ? (
                <button className="btn" onClick={() => current.current?.abort()}>
                  停止保存
                </button>
              ) : (
                <button className="btn" disabled={busy} onClick={() => open(false)}>
                  关闭
                </button>
              )}
              {active && (
                <button className="btn primary" disabled={busy || tooBig} onClick={() => confirm('keep')}>
                  {busy ? <Spinner /> : <HardDrive size={15} />}
                  {localAudio ? '替换录音副本' : '保留本机副本'}
                </button>
              )}
            </>
          }
        >
          <div className="form-stack">
            {audio && (
              <div className="lya-file-info">
                <AudioLines size={17} />
                <span>
                  {audio.name}
                  <small>
                    {formatBytes(audio.size)} · {fromArchive ? '正在使用本机副本' : '本次打开的音频'}
                  </small>
                </span>
              </div>
            )}
            {tooBig && (
              <p className="footnote">
                另存及保留副本限 {formatBytes(recordingBytes)}，此文件可在当前会话使用。请保管好原件。
              </p>
            )}
            {localAudio && (
              <div className="lya-file-storage">
                <strong>已随文字稿保留</strong>
                <small>
                  {localAudio.name} · {formatBytes(localAudio.size)}
                </small>
                <div className="row wrap">
                  {!fromArchive && (
                    <button className="text-btn" disabled={busy} onClick={() => void transfer('open')}>
                      打开已存副本
                    </button>
                  )}
                  <button className="text-btn lya-remove" disabled={busy} onClick={() => confirm('remove')}>
                    <Trash2 size={15} />
                    移除录音副本
                  </button>
                </div>
              </div>
            )}
            <p className="footnote">
              副本在本机加密保存，按账号隔开，会占用额外空间。如果选择了视频，副本包含完整画面。录音不会随文字稿导出、接力、智能校对或换机备份。删除本机文字稿会同时移除副本。
            </p>
            {audio && !tooBig && (
              <button className="btn" disabled={busy} onClick={() => void transfer('save')}>
                <Save size={16} />
                另存原始文件
              </button>
            )}
            {progress !== undefined && <small role="status">正在保存到本机 · {progress}%</small>}
            {errorCaption(error)}
          </div>
          {ask && (
            <Confirm
              title={
                ask === 'remove'
                  ? '移除随稿录音？'
                  : localAudio
                    ? '用当前音频替换已有副本？'
                    : '将音频保存在本机？'
              }
              action={ask === 'remove' ? '确认移除' : localAudio ? '确认替换' : '加密保留'}
              danger={ask === 'remove' || !!localAudio}
              close={() => confirm(undefined)}
              confirm={() => {
                const selected = ask
                confirm(undefined)
                void transfer(selected)
              }}
            >
              {ask === 'remove'
                ? '本机只保留文字稿。若这是唯一的录音副本，请先另存为音频文件。'
                : '请先确认有权保存这份完整文件，包含视频时会一并保留画面。以后可以从「我的文字稿」回听。' +
                  (localAudio ? '原副本将被替换，外部文件保持不变。' : '')}
            </Confirm>
          )}
        </Modal>
      )}
    </>
  )
}
