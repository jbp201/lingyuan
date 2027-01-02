import { lazy, Suspense, useEffect } from 'react'
import { Plug, X } from 'lucide-react'
import { show, useUI } from '../core/app'
import { platform } from '../platform'
import { clearPicked, usePicked, watchSelection, sameTarget } from './selection'
import './chip.css'
const ServiceDialog = lazy(() => import('./ServiceDialog'))

export const openServices = () => show({ activeDialog: 'mcp', sidebar: false })

export function McpDialog() {
  const active = useUI((s) => s.activeDialog === 'mcp')
  useEffect(watchSelection, [])
  if (!active || platform.kind === 'browser') return null
  return (
    <Suspense fallback={null}>
      <ServiceDialog />
    </Suspense>
  )
}

export function McpChip({ code = false }: { code?: boolean }) {
  const item = usePicked((s) => s.choice)
  if (!item || !sameTarget(item.target) || code !== (item.target.page === 'code')) return null
  const list = item.tools.map((t) => t.name).join('、')
  return (
    <div className="ly-mcp-tag">
      <button
        type="button"
        title={item.label + ' · ' + list}
        onClick={openServices}
        aria-label={'本次使用工具 ' + item.label + '，' + list}
      >
        <Plug size={14} />
        <span>{item.label}</span>
        <small>{item.tools.length === 1 ? list : item.tools.length + ' 个工具'} · 仅下一条</small>
      </button>
      <button type="button" aria-label="移除本次工具" onClick={clearPicked}>
        <X size={14} />
      </button>
    </div>
  )
}
