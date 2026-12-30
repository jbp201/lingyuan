import { useState, type ReactNode } from 'react'
import { ChevronDown, CircleHelp } from 'lucide-react'
import './example-help.css'

/** Expensive sample previews are not mounted during ordinary work. */
export function ExampleHelp({ children, title = '帮助与示例' }: { children: ReactNode; title?: string }) {
  const [shown, set] = useState(false)
  return (
    <details className="lyx-assist-examples" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>
        <CircleHelp size={15} aria-hidden />
        {title}
        <ChevronDown size={13} aria-hidden />
      </summary>
      {shown && <div className="lyx-assist-body">{children}</div>}
    </details>
  )
}
