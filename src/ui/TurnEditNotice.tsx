import { Files } from 'lucide-react'
import { useTurnEdits } from '../core/turn-edits'
import { toast } from '../core/app'
import './turn-edits.css'

export default function TurnEditNotice({ run }: { run: string }) {
  const revoke = useTurnEdits(run)
  if (!revoke) return null
  return (
    <div className="ly-edit-grant" role="status">
      <Files size={14} aria-hidden />
      <span>仅本轮可直接改项目文件</span>
      <button
        type="button"
        title="下一次文件修改起恢复逐次确认"
        onClick={() => {
          revoke()
          toast('下一次文件修改起逐次确认。')
        }}
      >
        撤回
      </button>
    </div>
  )
}
