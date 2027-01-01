import { BookOpenText, FolderOpen, ListChecks, Files, BookOpenCheck } from 'lucide-react'
import { openTour } from '../onboarding/tour'
import { go, openStudio, show } from '../core/app'
import { shortcut, type Shortcut } from './layout'
import { pages } from './navigation'

export type Entry = Shortcut & { keywords: string; quick: boolean }
type Item = readonly [key: string, title: string, about: string, aliases: string]
type Group = { name: string; items: Item[] }
const groups: Group[] = [
  {
    name: '文档办公',
    items: [
      [
        'outputs',
        '对话文件',
        '打开、保存或找回聊天生成的文件',
        '导出 下载 作品 文件夹 生成结果 对话附件 Word Excel PPT PDF 源码 ZIP SVG',
      ],
      [
        'word',
        'Word 文稿',
        '新建论文、报告或公文',
        'docx 论文 标题 目录 批注 公函 排版 打印 正文 附录 答辩',
      ],
      [
        'excel',
        'Excel 表格',
        '公式、透视报表与双表核对',
        'xlsx 工作簿 匹配 清单 对账 财务 核销 名单 回填 xls csv tsv 汇总 数据',
      ],
      ['ppt', 'PPT 演示', '制作汇报、课件和讲稿', 'pptx powerpoint 幻灯片 演讲 讲义 答辩'],
      [
        'studio',
        '科研办公',
        '打开作品库和论文工具',
        'word excel ppt 文献 文档 PDF 学术海报 展板 证据页 答辩 送审 匿名',
      ],
      [
        'compare',
        '文字对照',
        '逐处核对两版文字与数字',
        'diff 修改 对比 比较 修订 合并 合同 检查 差异 文稿 校对 新旧 word docx pdf',
      ],
      [
        'local',
        '打开本地文档',
        '选择办公文件、PDF 或题录',
        'Word Excel PPT pptx docx xlsx csv ris bib 导入 文件',
      ],
    ],
  },
  {
    name: '科研学习',
    items: [
      [
        'listen',
        '录音整理',
        '离线转写、回听和字幕',
        '课堂 听写 会议 语音 逐字稿 音频 字幕 记录 待办 访谈 纪要 WAV MP3 M4A SRT VTT WebM FLAC',
      ],
      [
        'study',
        '学习卡片',
        '选词填空、默写和测验卷',
        '刷题 复习 自测 卡组 题库 考试 记忆 原句 间隔复习 闪卡 Word 试卷 课堂 作业',
      ],
      [
        'papers',
        '研究文献',
        '检索题录与文献筛选',
        '论文 证据 摘要 引文 筛选 综述 RIS BibTeX DOI Zotero 查重 导入',
      ],
      [
        'knowledge',
        '知识库',
        '资料检索、出处与综述矩阵',
        '笔记 对话 证据 来源 RAG 引文 多篇 文献 查询 PDF',
      ],
      ['bilingual', '双语精读', '对照翻译、审校和术语表', '中英 语言 原文 PDF 译文 术语'],
      [
        'python',
        'Python 实验室',
        '本机统计、研究分析和图表',
        'pandas 数据 分析 科研 问卷 量表 交叉表 回归 置信区间 前后测 excel csv xlsx 代码 清洗',
      ],
      ['library', '资料笔记', '撰写、整理或找回笔记', '草稿 Markdown 想法 记录 检索 标签 回收站'],
    ],
  },
  {
    name: '扫描与整理',
    items: [
      [
        'scan',
        '随手扫描',
        '校正、遮挡与图转表格',
        'OCR 照片 相机 票据 扫描件 图片识字 隐去 提取 Excel PDF',
      ],
      ['assemble', 'PDF 组卷', '合并、拆分与重排页面', '文件 装订 裁剪 整理 提取 PDF 图像 扫描件'],
      ['ocr', '图片识字', '读取图片中的文字', 'OCR 照片 识别 复制 提取 文字 中文 英文'],
      ['organize', '文件整理', '分类、改名与重复文件检查', '去重 清单 批量 重命名 zip 目录'],
      ['text', '文字整理', '统计字数与清理空格重复行', '去重 整理 排序 词数 英文 中文 字符 txt 空行'],
      ['math', '本机核算', '算式、占比、人数和总计', '计算器 简易计算 公式 预算 数字 金额 增长率 复核'],
      ['qr', '制作二维码', '文本或链接生成本机图片', '二维码 PNG QR code 分享 网址 链接'],
    ],
  },
  {
    name: '项目与创作',
    items: [
      [
        'personal',
        '我的小工具',
        '从对话或文件添加自己的离线工具',
        '我的应用 网页 程序 HTML ZIP 离线 运行 小应用 计时 分账 答辩 自用 小工具',
      ],
      [
        'code',
        '编程',
        '编辑项目、预览与 Git 提交',
        '代码 IDE typescript javascript HTML CSS 页面 文件 目录 Git 沙盒 变更 时间线 开发',
      ],
      [
        'creative',
        '创作工坊',
        '三维建模、动画与部件拆解',
        '3d GLB OBJ 模型 道具 分镜 复装 拆装 导出 三维 游戏 设计',
      ],
      ['board', '图解白板', '思维导图、流程和项目排期', '图表 图示 白板 看板 结构图 时间线 计划 SVG'],
      ['planner', '日程待办', '提醒、清单与重复安排', '日历 任务 联动 提醒 时间表 答辩 倒排 ics'],
      ['spaces', '项目空间', '目标、资料与交付进度', '课题 里程碑 共享 工作区'],
      ['transfer', '成果打包', '打包作品或恢复副本', '导出 办公 ZIP 文件 迁移 白板 研读'],
      ['tasks', '任务中心', '查看进度、补答与审批', '手机 电脑 同步 远程 控制 传回 回执 计划'],
    ],
  },
  {
    name: '智能助手',
    items: [
      ['intro', '新手引导', '六步了解灵元主要操作', '欢迎 入门 媒体 引导 新人 帮助 教程 怎么开始'],
      [
        'skills',
        '技能市场',
        '选择角色、安装与制作技能',
        'skills agent 技能包 算命 办公文员 研究生 游戏建模',
      ],
      ['forms', '任务模板', '填好要求，按计划交付', '任务单 模板 新建 自定义 学习卡组 组会 文献 月报'],
      ['team', '协作团队', '并行作答、评审和汇总', '多模型 多智能体 对比 研究 团队 辩论'],
      ['workflow', '工作流', '让多个助手按步骤接手', '编排 串行 自动化 任务 步骤'],
      ['samples', '练习材料', '从模拟论文和月报开始', '演练 示例 新人 使用 入门 试用'],
    ],
  },
  {
    name: '账号与设备',
    items: [
      [
        'link',
        '设备接力',
        '配对、消息和文件互传',
        '扫码 配对 LAN 局域网 跨网 安卓 手机 同步 账号 发送 接收',
      ],
      [
        'models',
        '模型与分组',
        '配置灵元、DeepSeek 或自定义服务',
        'API Key 令牌 newapi 分组 模型 账号 切换 v4 flash 方案 目录',
      ],
      ['usage', '使用记录', '查看账单与分组表现', 'NewAPI 用量 消费 费用 余额 实扣 历史 复盘 成本 回执'],
      ['vault', '资料加密备份', '换机与恢复学习进度', '备份 搬家 迁移 口令 卡片 对话 文字稿 lyvault'],
      [
        'chatImport',
        '导入旧对话',
        '选取 DeepSeek 或 ChatGPT 的对话',
        '对话 旧记录 历史 迁移 搬家 JSON ZIP conversations',
      ],
      ['settings', '设置', '管理登录、外观和通知', '主题 模型 检查 更新 下载 登录 偏好 布局'],
      ['guide', '灵元使用手册', '离线查看操作步骤', '指南 帮助 文档 F1 教程'],
    ],
  },
]
function entry([key, title, desc, aliases]: Item): Entry {
  const item = shortcut(key)
  const own: Record<string, Pick<Shortcut, 'icon' | 'open' | 'tone'>> = {
    local: { icon: FolderOpen, open: () => openStudio(), tone: 'blue' },
    guide: { icon: BookOpenText, open: () => show({ activeDialog: 'manual' }), tone: 'indigo' },
    outputs: { icon: Files, open: () => show({ activeDialog: 'outputs' }), tone: 'teal' },
    intro: { icon: BookOpenCheck, open: () => openTour(true), tone: 'green' },
    forms: { icon: ListChecks, open: () => go('skills', { focusForm: '@templates' }), tone: 'violet' },
    tasks: { icon: pages.tasks[1], open: () => go('tasks'), tone: 'rose' },
    settings: { icon: pages.settings[1], open: () => go('settings'), tone: 'indigo' },
    vault: { icon: pages.vault[1], open: () => go('vault'), tone: 'amber' },
    chatImport: { icon: pages.chatImport[1], open: () => go('chatImport'), tone: 'teal' },
  }
  const action = item || own[key]
  return {
    key,
    title,
    desc,
    icon: action.icon,
    open: action.open,
    tone: action.tone,
    quick: !!item,
    keywords: [title, desc, key, aliases].join(' ').normalize('NFKC').toLocaleLowerCase(),
  }
}
export const directory = groups.map((g) => ({ name: g.name, items: g.items.map(entry) }))
export const flatDirectory = directory.flatMap((g) => g.items)
