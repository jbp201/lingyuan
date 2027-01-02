import { wantsRecall, recallName } from '../project-recall/policy'
import { teamToolName, wantsTeam } from '../team/consult/contract'
import { repositoryActions, repositoryReads } from '../code/repository/agent/names'
import { availableModels } from '../engine/catalog'
import type { Mode, Model, Protocol, Route, StationSnapshot, Tool, WebMode } from '../engine'
import type { Attachment, ChatEntry, ComposerMode } from './types'

export const composeModes = ['auto', 'chat', 'plan', 'execute'] as const
export const composerNames: Record<ComposerMode, string> = {
  auto: '智能',
  chat: '对话',
  plan: '规划',
  execute: '执行',
}

const responsesFirst = /(?:^|\/)(?:gpt-(?:[56](?:[.-]\d+)?|codex)(?:[.-]|$)|o[134](?:-|$))/i

export function preferredProtocol(model: Pick<Model, 'name' | 'protocols'>): Protocol {
  if (responsesFirst.test(model.name) && model.protocols.includes('responses')) return 'responses'
  return model.protocols.includes('chat') ? 'chat' : (model.protocols[0] ?? 'chat')
}

/** Keep the exact model, group, account and token. Legacy chat-only pins can use
 * the station's advertised tool endpoint. Never redirect a user-specified base URL. */
export function requestRoute(route: Route, mode: Mode, snapshot?: StationSnapshot): Route {
  if (
    mode === 'chat' ||
    route.kind !== 'station' ||
    route.protocol !== 'chat' ||
    !snapshot?.profile ||
    snapshot.profile.id !== route.accountId ||
    !responsesFirst.test(route.model)
  )
    return route
  const token = snapshot.tokens.find((item) => item.id === route.tokenId && item.group === route.group)
  return token && availableModels(snapshot, token, 'responses').some((m) => m.name === route.model)
    ? { ...route, protocol: 'responses' }
    : route
}

export type WorkFormat = 'slides' | 'document' | 'sheet' | 'pdf' | 'files'
export type TaskHint = {
  format?: WorkFormat
  direct: boolean
  research: boolean
  schedule: boolean
  study: boolean
  scene: boolean
  board: boolean
  notes: boolean
  code: boolean
  explain: boolean
}

const artifactPattern =
  /\b(?:pptx?|power[\s-]?point|slides?|presentation|deck)\b|(?:pptx?|幻灯片|演示文稿|演示稿|路演稿|汇报演示|答辩演示)/iu
const reportPattern =
  /\.docx?\b|\bdocx\b|\bword\b\s*(?:文档|报告|版|文件|格式)?|文稿|文档|公文|报告书|策划书|申请书|计划书|说明书|简历|会议纪要|会议记录|行政通知|课程讲义|教学讲义|研究计划|开题报告/iu
const dataPattern =
  /\.xlsx?\b|excel|xlsx|spreadsheet|工作簿|电子表格|统计表|数据表|明细表|排班表|登记表|表格/iu
const filePattern =
  /\.(?:html?|svg|jsx?|mjs|cjs|tsx?|vue|py|rb|go|rs|css|less|toml|json|xlsx?|ya?ml|xml|csv|tsv|md|markdown|txt|java|cpp|hpp|sql|jsx|kt|swift|svelte|cs|tex|srt|vtt|zip)\b|\b(?:SVG|HTML5?|JavaScript|TypeScript|Python|JSON|Markdown|CSV|TSV|YAML|CSS|React|Vue|zip)\b|网页|网站|前端|小游戏|应用程序|脚本|动画|源文件|工程文件|压缩包|源代码|写代码|小程序|小工具/iu
const createPattern =
  /(?:新建|创建|制作|生成|写(?:一|个|出|份|入|好|成|下|到|点|代码)|撰写|编写|编制|起草|画一|绘制|开发|实现|搭(?:建|个)|做|设计|整理成|制(?:成|作|备)|建个|建一|交付|导出|另存|下载|保存为?|打包|排版成|给(?:我|我们)(?:个|一|做|生成)|转成|转换为|改成|变成|产出|出一|直接给|输出|提供一|补齐)|\b(?:make|create|build|code|implement|draft|write|save|convert|deliver|generate|export|prepare|produce|design)\b/iu
const advicePattern =
  /^(?:请(?:问|教)?[，,\s]*|你|我想知道|帮我|给我|麻烦|想请教|能否|可以|能不能|先|只|仅|给|一下)*(?:介绍|说明|讲解|讲讲|解释|说说|怎么看|说一下|为什么|如何|怎么|怎样|有哪些|能做什么|是否|教我|告诉我|看下|评价|分析一下|什么是)|\b(?:what(?:'s| is)|why|explain|describe|how (?:to|do|can|does)|teach me)\b/iu
const noChanges =
  /(?:不要|不用|无需|别|不能|禁止|不必|暂不|先不|请勿)(?:再|替我|给我|直接|实际|自动|进行|任何|操作|创建|生成|新建|输出|创建或|执行|编辑|改动|\s){0,4}(?:文件|项目|代码|写入|运行|操作|执行|调用|修改|变更|工具|生成|创建|落盘|保存|改动)|(?:只|仅)(?:要|需|想|给|输出|返回|提供|看|想要|需要|是|做|\s){0,3}(?:文字|思路|建议|步骤|解释|分析|大纲|方案|计划|示例|伪代码|代码块|说明|回答|讨论|聊天|读|参考)|\b(?:read[ -]only|do not (?:write|modify|create|edit|execute)|just explain|only (?:explain|show|answer))\b/iu

/** In “把 PPT 转成 Word” the first format is the source. Limit each match
 * to its target phrase so later constraints do not change that choice. */
function destination(text: string): WorkFormat | undefined {
  const action =
    /(?:转换?成|转换?为|转存为?|整理成|整理为|另存为?|改写成|改成|导出(?:为|成)?|保存(?:为|成)|做成|生成|输出(?:为|成)?|排版成|制成|\b(?:convert(?:ed)?\s+to|export\s+(?:as|to)|save\s+as)\s+|转(?=\s*(?:pdf|ppt|word|docx?|excel|xlsx?|md\b|html|csv)))[\s“「《]*([^，。！？、\n,;；]{1,36})/giu
  for (const match of text.matchAll(action)) {
    const before = text.slice(0, match.index)
    if (
      !/(?:pdf|材料|附件|内容|文件|代码)/i.test(before) &&
      !artifactPattern.test(before) &&
      !dataPattern.test(before) &&
      !reportPattern.test(before) &&
      !filePattern.test(before)
    )
      continue
    const phrase = match[1].replace(/^.*?关于.{1,20}的/, '')
    const tests: [RegExp, WorkFormat][] = [
      [artifactPattern, 'slides'],
      [/\bpdf\b/i, 'pdf'],
      [dataPattern, 'sheet'],
      [reportPattern, 'document'],
      [filePattern, 'files'],
    ]
    const found = tests.map(([rx, kind]) => ({ pos: phrase.search(rx), kind })).filter((v) => v.pos >= 0)
    if (found.length) return found.sort((a, b) => a.pos - b.pos)[0].kind
  }
}

/** A specific negative instruction wins over a format name elsewhere in the request. */
export function declinedFile(raw: string) {
  const compact = raw.replace(/\s+/gu, '')
  return (
    /(?:不要|不用|无需|暂不|不必|不想|请勿|别)(?:再|替我|给我|另外|自动|直接|实际|帮我){0,4}(?:做成|制作|创建|生成|输出|提供|交付|整理成|写成|转成|另存为?|保存为?|导出为?)?(?:新的?|单独的?|一份|任何|可下载的?){0,3}(?:文件|文档|表格|工作簿|演示稿|演示文稿|简报|报告|word|docx?|pptx?|pdf|excel|xlsx?)|(?:不用|不要|无需|请勿)(?:再)?(?:另存|写入|保存|导出|落盘)/iu.test(
      compact,
    ) ||
    /\b(?:do not|don't|never)\s+(?:make|generate|write|create|save|export)\s+(?:a(?:ny)?\s+)?(?:files?|docx?|xlsx?|word|pptx?|pdf|documents?)\b/iu.test(
      raw,
    )
  )
}

/** This is a hint for the tool palette and local file recovery, never authorization. */
export function taskHint(input: string): TaskHint {
  const text = input
    .slice(0, 4800)
    .normalize('NFKC')
    .replace(/```[\s\S]*?(?:```|$)/gu, ' ')
    .trim()
  const wantingFile =
    /(?:直接|请|帮我|给我)(?:做成|生成|输出|保存|交付|给我|创建).{0,12}(?:文档|演示稿|文件|pptx?|excel|word|pdf|html|svg)/iu.test(
      text,
    )
  const explain =
    declinedFile(text) ||
    (!wantingFile &&
      (noChanges.test(text) ||
        (advicePattern.test(text) &&
          !/直接(?:生成|保存|帮我做|创建|输出)|并(?:生成|保存|创建|导出)|and (?:create|save|make)/iu.test(
            text,
          ))))
  const code = filePattern.test(text)
  const target = destination(text)
  const requestedPaper =
    /(?:\bword\b|\bdocx?\b|会议纪要|课程讲义|教学讲义|研究计划书?|开题报告|行政通知)/iu.test(text) &&
    !/(?:\.md\b|\.txt\b|markdown|excel|xlsx?|工作簿|\.csv|\.tsv|\.json)/iu.test(text)
  const format: WorkFormat | undefined =
    target ??
    (artifactPattern.test(text)
      ? 'slides'
      : /pdf/i.test(text) && !/pdf.{0,25}(?:成|转|为|写|整理|总结|提取)/iu.test(text)
        ? 'pdf'
        : requestedPaper
          ? 'document'
          : dataPattern.test(text) && !/(?:\.csv|\.tsv|\.json)\b/iu.test(text)
            ? 'sheet'
            : reportPattern.test(text) && !/(?:\.md|\.txt|markdown)/iu.test(text)
              ? 'document'
              : code || /(?:文件|代码|编程|程序|\bfile\b)/iu.test(text)
                ? 'files'
                : undefined)
  const direct =
    !explain &&
    (!!target ||
      createPattern.test(text) ||
      (format === 'files' &&
        /^(?:(?:请|麻烦)?画|(?:please\s+)?(?:draw|animate|illustrate)\b)(?=.{0,120}\bsvg\b)/iu.test(
          text,
        )) ||
      (!!format &&
        /(?:准备|来一|来份|来个|搞个|搞一|搞份|给我|需要|我要|想要|帮我|\.pptx|\.docx|\.xlsx)/iu.test(
          text,
        )))
  return {
    format,
    direct,
    explain,
    code,
    schedule: /日程|行程|日历|排期|提醒|待办|时间表|预约|会议时间|schedule|calendar|remind|todo/iu.test(
      text,
    ),
    research: /文献|论文|研究|学术|引用来源|期刊|题录|科研|arxiv|pubmed|literature|paper|doi\b/iu.test(
      text,
    ),
    study: /制卡|学习卡|复习卡|词汇卡|问答卡|单词卡|抽认卡|闪卡|记忆卡|卡组|flash\s*cards?/iu.test(text),
    scene: /3d|三维|建模|模型动画|立体|glb|网格|材质|blender|scene/iu.test(text),
    board: /白板|思维导图|流程图|脑图|架构图|拓扑图|导图|mind.?map|diagram|flowchart/iu.test(text),
    notes: /笔记|备忘录|知识库|资料库|记在|记下|记住|记一下|notes?\b/iu.test(text),
  }
}

const withoutCode = (prompt: string) =>
  prompt
    .slice(0, 4800)
    .normalize('NFKC')
    .replace(/[\x60]{3}[\s\S]*?(?:[\x60]{3}|$)/gu, ' ')
const noTools =
  /(?:不要|不用|不准|不许|请勿|无需|别|禁止|不能|不必|不可以|不允许)(?:再|自动|调用|使用|动用|借助|通过|用|任何|本机|内置|的|\s){0,8}工具(?!箱|栏|人|包|类)|\b(?:do not|don't|never|without|no)\s+(?:call(?:ing)?\s+|us(?:e|ing)\s+|any\s+|the\s+|a\s+|local\s+){0,5}tools?\b/iu

// “只回数字” describes the answer, not how to compute it. Keep a narrow
// set of local utilities when the user explicitly asks for a verified answer.
function requestedUtilities(prompt: string, hint: TaskHint) {
  if (
    !hint.explain ||
    hint.schedule ||
    hint.notes ||
    hint.research ||
    wantsTeam(prompt) ||
    wantsRecall(prompt)
  )
    return
  const text = withoutCode(prompt)
  if (advicePattern.test(text) || /(?:如何|怎样|怎么)\s*(?:使用|调用|用)|\bhow to use\b/iu.test(text))
    return
  if (
    /(?:不要|别|请勿|无需|不用|禁止|不许|不必|不能)\s*(?:再|调用|使用|动用|借助|任何|本机|内置|外部|的|\s){0,8}(?:工具|计算器|核算|计算|读取时间)|\b(?:do not|don't|without|no|never)\s+(?:call(?:ing)?\s+|us(?:e|ing)\s+|any\s+|the\s+|a\s+|local\s+)*(?:calculator|tools?|calculate|local_time)\b/iu.test(
      text,
    )
  )
    return
  const calculate =
    /(?:调用|使用|用|通过|借助)(?:一下|内置|本机|本地|的|自带|数值|\s){0,5}(?:计算器|计算工具|核算工具|算术工具|calculate\b)|\b(?:use|call|run)\s+(?:the\s+)?(?:calculator|calculate|arithmetic tool)\b/iu.test(
      text,
    )
  const clock =
    /(?:调用|使用|用|读取|查一下|核对)(?:一下|系统|本机|设备|当地|内置|当前|本地|的|\s){0,6}(?:时间工具|时钟|local_time\b)|(?:读取|查询|核对)(?:当前|这台|的|\s){0,3}(?:设备|系统|本机)(?:当前|的|\s){0,3}(?:日期|时间|时区)|\b(?:use|call)\s+(?:the\s+)?local_time\b/iu.test(
      text,
    )
  if (calculate || clock)
    return new Set([
      'ask_user',
      'read_material',
      ...(calculate ? ['calculate'] : []),
      ...(clock ? ['local_time'] : []),
    ])
}

export function modeForDraft(
  input: { mode: ComposerMode; draft: string; attachments: Attachment[]; web?: WebMode; skillId?: string },
  workspace: boolean,
  computer = false,
): Mode {
  if (input.mode !== 'auto') return input.mode
  if (input.web && input.web !== 'off') return 'chat'
  if (toolsDeclined(input.draft)) return 'chat'
  if (
    input.attachments.some((a) => a.analysis || a.work || a.sourceVersion || a.onDemand) ||
    computer ||
    workspace
  )
    return 'execute'
  const prompt = input.draft.trim()
  if (wantsTeam(prompt) || wantsRecall(prompt)) return 'execute'
  if (
    !input.attachments.length &&
    !input.skillId &&
    /^(?:你好|嗨|您好|早上好|晚上好|谢谢|谢谢你|在吗|哈哈|hi|hey|hello|thanks?|你是谁|你叫什么|你能做什么)[?？!！。.\s]*$/iu.test(
      prompt,
    )
  )
    return 'chat'
  // Let the model decide on ambiguous follow-ups. Only a user action can grant
  // the active project, desktop window, or local resources to a tool.
  const hint = taskHint(prompt)
  if (requestedUtilities(prompt, hint)) return 'execute'
  return hint.explain && !hint.schedule && !hint.research && !hint.notes ? 'chat' : 'execute'
}

export const toolsDeclined = (draft: string) => noTools.test(withoutCode(draft))

export function autoPalette(tools: Tool[], turn: ChatEntry, hasWorkspace: boolean): Tool[] {
  if (
    turn.composerMode !== 'auto' ||
    turn.mode !== 'execute' ||
    turn.planStep ||
    turn.writing ||
    turn.attachments?.some((a) => a.analysis || a.work || a.sourceVersion)
  )
    return tools
  const h = taskHint(turn.text)
  const utilities = !hasWorkspace && !turn.windowTask && !turn.goal && requestedUtilities(turn.text, h)
  if (utilities) return tools.filter((tool) => tool.risk === 'read' && utilities.has(tool.name))
  const role = turn.skill ?? ''
  const names = new Set([
    'ask_user',
    'load_skill',
    'read_material',
    recallName,
    'update_progress',
    'calculate',
    'create_work',
    'check_office',
    'check_page',
    'create_files',
    'compose_svg',
    'local_time',
  ])
  if (wantsTeam(turn.text) || role === 'research-team') names.add(teamToolName)
  if (h.research || /research|thesis|evidence|review|librarian/.test(role)) names.add('find_papers')
  if (h.notes) {
    names.add('save_note')
    names.add('project_notes')
  }
  if (h.study || role === '_ly_card-coach') names.add('create_study_cards')
  if (h.scene || /game-modeler|scene-builder|assembly-guide/.test(role)) names.add('create_scene')
  if (h.board) names.add('create_board')
  if (h.schedule || /planner|calendar-study/.test(role)) {
    names.add('plan_tasks')
    names.add('query_tasks')
  }
  if (hasWorkspace)
    for (const name of [
      'list_files',
      'read_file',
      'read_image',
      'search_files',
      'edit_files',
      'check_syntax',
      'code_lookup',
      'check_layout',
      'present_files',
      'run_project',
      'project_tasks',
      'run_python_project',
      ...repositoryActions,
      ...repositoryReads,
    ])
      names.add(name)
  return tools.filter((tool) => names.has(tool.name) || tool.name.startsWith('computer_'))
}
