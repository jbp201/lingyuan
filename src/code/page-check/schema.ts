import type { ChatEntry, Thread } from '../../core/types'
import type { Tool } from '../../engine/contracts'
import { actions, checkPageName, maxSteps } from './contract'

export function offerPageCheck(thread: Thread, turn: ChatEntry) {
  return (
    typeof window !== 'undefined' &&
    !!window.lingyuan?.pageCheck &&
    turn.mode === 'execute' &&
    !turn.onlyReply &&
    !turn.planStep &&
    !turn.goal &&
    !turn.writing &&
    (!turn.web || turn.web === 'off') &&
    !turn.sentBy &&
    !turn.origin &&
    !turn.windowTask &&
    !turn.contextForeign &&
    !turn.consultOnly &&
    !thread.origin &&
    !thread.sourceUnavailable &&
    thread.workspace?.access !== 'read' &&
    !turn.attachments?.some((f) => f.analysis || f.work || f.sourceVersion) &&
    /网页|页面|前端|网站|浏览器|小工具|小游戏|计算器|计时器|\b(?:html?|h5|web|website)\b/iu.test(turn.text)
  )
}

export const pageSchema: Omit<Tool, 'execute'> = {
  name: checkPageName,
  risk: 'command',
  description:
    '用户要求交付网页并验证交互时，先用 create_files 生成单页网页，给控件和结果唯一 id，用 type=button 和本地脚本。再申请离线复核本轮最新副本，批准后运行一次。不能检查磁盘项目。按 id（不加 #）操作后核对新状态。fill 只填短数字或 A、B、demo、演示甲、演示乙。text 用简短公开文字完全匹配。不得传私密信息。未通过不能宣称可用。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['steps'],
    properties: {
      steps: {
        type: 'array',
        minItems: 2,
        maxItems: maxSteps,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['op', 'id'],
          properties: {
            op: { type: 'string', enum: [...actions] },
            id: { type: 'string', minLength: 1, maxLength: 64 },
            value: {
              type: 'string',
              minLength: 1,
              maxLength: 80,
              description: '仅 fill 输入或 text 预期文字',
            },
          },
        },
      },
    },
  },
}
