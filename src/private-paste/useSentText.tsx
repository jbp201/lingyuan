import { useEffect, useMemo, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { ChatEntry } from '../core/types'
import { maskText } from '../shared/credential-preview'
import { IconButton } from '../ui/primitives'

/** Sending the original is a separate choice. Only the visible text should
 * be copied by the message action when its display is masked. */
export function useSentText(entry: ChatEntry) {
  const value = entry.role === 'user' ? entry.text : ''
  const masked = useMemo(() => maskText(value), [value])
  const [shown, show] = useState<ChatEntry>()
  const sensitive = masked !== value
  const revealed = shown === entry && sensitive
  useEffect(() => {
    if (!shown) return
    const hide = () => show(undefined)
    if (shown !== entry) {
      hide()
      return
    }
    const timeout = setTimeout(hide, 15000)
    window.addEventListener('blur', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [shown, entry])
  return {
    text: revealed ? value : masked,
    hidden: sensitive && !revealed,
    button: sensitive ? (
      <IconButton
        label={revealed ? '立即隐藏原文' : '显示原文 15 秒'}
        size={14}
        icon={revealed ? EyeOff : Eye}
        onClick={() => show(revealed ? undefined : entry)}
      />
    ) : null,
  }
}
