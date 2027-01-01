import { useEffect, useRef, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { localStamp } from '../../core/filename'
import { toast } from '../../core/app'
import { platform, isDesktop } from '../../platform'
import { saveNewDesktopFile } from '../../platform/desktop'
import { Confirm } from '../../ui/primitives'
import { maxRows } from '../../studio/sheets/delimited'
import type { Workbook } from '../../studio/model'
import { localSession, type Context } from '../manuscript/access'
import type { View } from '../manuscript/Desk'
import { lineCount } from './compare'
import type { Output } from './report'

type Props = Context & { data: Output; view: View<Workbook> }
function ConfirmFile({ sessionData, close }: { sessionData: Props; close: () => void }) {
  const { data, view } = sessionData
  const [session] = useState(() => localSession<Workbook>(sessionData, 'sheet'))
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const amount = lineCount(data.rows)
  async function verify() {
    if (!alive.current || !view.older || !session.active()) return false
    await session.verify(view.older)
    await session.verify(view.current)
    return alive.current && session.active()
  }
  async function save() {
    if (!(await verify())) return
    const { writeReport } = await import('./report')
    if (!alive.current || !session.active()) return
    const bytes = await writeReport(data)
    if (!(await verify())) return
    const write = isDesktop ? saveNewDesktopFile : platform.saveFile
    await write(
      '表格核对-' + localStamp() + '.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes,
    )
    if (alive.current && session.active()) toast('已保存表格核对清单。')
  }

  return (
    <Confirm title="导出核对表" close={close} action="保存 XLSX" confirm={save}>
      <p>
        {data.category} · 当前筛选共 {data.rows.length} 组，将写入 {amount} 行明细，包含当前页外的匹配结果。
      </p>
      <p>文件未加密，包含工作簿名称、字段对应、编号和源位置。只列变化字段的旧值与现值，公式按文字保存。</p>
    </Confirm>
  )
}
export default function Export(props: Props) {
  const [request, show] = useState<Props>()
  const n = lineCount(props.data.rows)
  if (!n) return null
  if (n >= maxRows)
    return <small className="ly-scmp-warning">共 {n} 行，超过自动导出上限。请缩小筛选范围。</small>
  return (
    <>
      <button type="button" className="btn" disabled={props.view.busy} onClick={() => show(props)}>
        <FileSpreadsheet size={16} />
        导出核对表
      </button>
      {request && <ConfirmFile sessionData={request} close={() => show(undefined)} />}
    </>
  )
}
