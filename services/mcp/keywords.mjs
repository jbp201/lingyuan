// Index terms only. Answers still come from the public handbook or a real
// skill. Each handbook entry also identifies the paragraph to show.
const handbook = {
  accounts: [
    [
      '/api',
      'API Key',
      'API 密钥',
      '密钥',
      '接入 DeepSeek',
      'DeepSeek 接口',
      '第三方接口',
      '第三方 API',
      '三方 API',
      '添加模型',
      '接入模型',
      '自定义模型',
      '自己的 API',
      '模型配置',
      '配置 API',
      'API 设置',
    ],
    ['模型名即可切换', '切换模型', '模型切换', '换模型', '更换模型'],
    ['打开「模型与分组」', '模型分组', '切换分组', '分组切换', '选择分组', '令牌分组'],
  ],
  'conversation-context': [
    ['/compact', '压缩上下文', '精简上下文', '整理上下文', '上下文压缩', '长对话整理', '保留最近几轮'],
    ['/context', '上下文管理', '管理上下文', '上下文设置', '查看上下文', '对话记录占用'],
    ['/fresh', '不带上文', '不要历史记录', '临时提问', '单独问一次'],
  ],
  'chat-files': [
    [
      '/folder',
      '打开项目文件夹',
      '选择文件夹',
      '选择项目文件夹',
      '关联文件夹',
      '打开文件夹',
      '项目文件夹',
      '绑定目录',
      '切换项目目录',
      '关联目录',
    ],
    [
      '/permission',
      '文件权限',
      '项目权限',
      '文件夹权限',
      '修改权限',
      '切换权限',
      '写文件',
      '写入文件',
      '创建文件',
      '新建文件',
      '直接改文件',
      '写代码到文件',
    ],
    ['/git', 'Git 仓库', '仓库管理', 'Git 管理', 'Git 管理仓库'],
    ['/effort', '思考程度', '思考强度', '推理强度', '思考深度', '切换思考程度'],
  ],
  'team-consult': [
    [
      '/team',
      '团队分工',
      '多人分工',
      '分配任务',
      '成员分工',
      '协作团队',
      '并行分工',
      '团队协作',
      '并行协作',
      '多智能体',
      '多个模型分别做事',
      '给队友分工',
      '多人协作',
    ],
  ],
  computer: [
    ['选择窗口', '操控电脑', '控制电脑', '电脑控制', '操作电脑', '操作窗口', '桌面控制', 'Computer Use'],
  ],
  devices: [
    [
      '设备接力',
      '设备配对',
      '手机配对',
      '电脑配对',
      '手机连接电脑',
      '手机连电脑',
      '连接电脑',
      '局域网配对',
      '远程连接',
      '跨网配对',
      '手机同步',
      '对话同步',
      '同步对话',
      '同步任务',
      '手机回复电脑任务',
    ],
  ],
  scan: [
    [
      '拍照',
      '安卓拍照',
      '打开相机',
      '拍照',
      '拍照识字',
      '照片识字',
      '拍照扫描',
      'OCR',
      '文字识别',
      '识别图片文字',
    ],
  ],
  mcp: [['/mcp', 'MCP', 'MCP 服务器', '工具服务', '第三方工具', '连接工具', '接入 MCP', '添加 MCP']],
  skills: [['技能市场', '技能商店', '添加技能', '安装技能', 'Skill 商店', '技能市场', 'Skills 市场']],
  'chat-quotes': [
    ['可以搜标题', '旧对话', '查旧对话', '找到旧对话', '查找对话', '历史对话', '历史记录', '搜索聊天记录'],
  ],
  writing: [['改写', '文章润色', '写论文', '论文润色', '写文章', '改文稿', '修改论文']],
  'slide-composition': [['大纲', '生成 PPT', '制作 PPT', '做 PPT', '创建 PPT', '幻灯片', '写 PPT']],
  'paper-cards': [['检索', '查文献', '文献检索', '查论文', '搜索论文', '找文献']],
  'svg-animation': [['SVG', 'SVG 动画', '画动画', '做动画', '制作动画']],
}
const skills = {
  'research-team': [
    '科研团队',
    '科研',
    '开题',
    '开题报告',
    '论文开题',
    '写论文',
    '研究方案',
    '研究生论文',
    '课题研究',
  ],
  'office-clerk': ['文员', '行政文员', '办公文员', '办公室文员', '行政助理', 'Word', '整理公文', '写通知'],
  'game-modeler': ['三维建模', '游戏建模', '3D 建模', '三维游戏建模', '3D 游戏建模', '建模师', '游戏美术'],
  'scene-builder': ['三维建模', '三维场景', '3D 场景'],
  'full-stack': ['编程', '程序员', 'Python', '写代码', '开发软件', '写程序', '软件开发', 'Coding'],
  'thesis-structure': ['毕业论文', '论文写作', '研究生毕业论文', '学位论文', '论文结构'],
  'thesis-rules': ['毕业论文', '毕业论文格式', '论文排版', '论文格式'],
  'paper-map': ['写综述', '文献综述', '文献回顾', '综述论文'],
  evidence: ['文献检索', '找文献', '查文献', '筛选文献', '查论文'],
  slides: [
    'PPT',
    'PPTX',
    '制作 PPT',
    '做 PPT',
    '生成 PPT',
    '演示文稿',
    '幻灯片',
    'PowerPoint',
    '写 PPT',
    '汇报 PPT',
  ],
  spreadsheet: ['Excel', '电子表格', '做表格', '表格公式', '做 Excel', '表格处理'],
  statistics: ['数据分析', '统计分析', '分析数据'],
  academic: ['英文论文', '论文润色', '英文润色', '英文摘要'],
  meeting: ['会议纪要', '会议记录', '组会纪要'],
  fortune: ['算命', '民俗', '算命师傅'],
  product: ['产品经理', '需求分析', '产品调研'],
  debug: ['修复 Bug', '排查 Bug', '调试', '修复报错'],
}

const compact = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
function index(entries) {
  const result = new Map()
  for (const [id, groups] of Object.entries(entries)) {
    for (const [keyword, ...names] of groups) {
      for (const name of names) {
        const term = compact(name)
        if (!result.has(term)) result.set(term, new Map())
        result.get(term).set(id, compact(keyword))
      }
    }
  }
  return result
}
const bookIndex = index(handbook)
const skillIndex = index(
  Object.fromEntries(Object.entries(skills).map(([id, terms]) => [id, [['', ...terms]]])),
)
export function related(query, manual) {
  const map = manual ? bookIndex : skillIndex
  const key = compact(query)
  const question = key
    .replace(
      /^(?:请问|请|能不能|能否|麻烦|帮忙|帮我|我要|我想|灵元|如何|怎么|怎样|在哪里|在哪|让|直接|使用|用|找一个|找个|找到|找|有关|关于|接入|接)+/u,
      '',
    )
    .replace(/(?:的技能|的工具|的助手|的命令|的功能|有哪些|在哪儿|在哪里|在哪|入口|吗|呢|[?。!])+$/u, '')
    .replace(/(做|写|制作|生成|创建)一个/u, '$1')
    .replace(/怎么|如何/u, '')
  return map.get(key) || map.get(question)
}
