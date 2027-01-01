import { useSyncExternalStore } from 'react'
import { Row, Toggle } from '../../ui/primitives'
import { checkEdits, subscribeCheck, setCheckEdits, sessionOnly } from './options'

export function CheckSetting({ compact = false }: { compact?: boolean }) {
  const enabled = useSyncExternalStore(subscribeCheck, checkEdits)
  const label = '助手写入后检查语法'
  const temporary = sessionOnly() ? ' · 仅本次启动' : ''
  const control = <Toggle value={enabled} label={label} onChange={setCheckEdits} />
  if (compact)
    return (
      <div className="lyc-after-option">
        <span>本机自动检查{temporary}</span>
        {control}
      </div>
    )
  return (
    <Row
      title={label}
      note={
        '默认开启，仅在本机检查已写入的小文件。只回传检查类别、文件名和允许显示的行列，不运行项目。' +
        temporary
      }
    >
      {control}
    </Row>
  )
}
