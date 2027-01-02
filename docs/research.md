# 灵元设计参考

更新于 2027 年 1 月 2 日

我们把一项工作的连续性放在第一位。学生在路上收集的 PDF 能回到课题中，办公室收到的名单能成为通知，开发者在手机上可以看清电脑准备改动哪些内容。这里记录研究来源和设计取舍，功能是否交付以各版本发布说明为准。

| 参考 | 可借鉴的做法 | 灵元的设计选择 |
| --- | --- | --- |
| [Open WebUI 的 Artifacts](https://docs.openwebui.com/features/artifacts/) | 把可反复使用的交互网页从消息里单独保存并管理版本 | 用户选择入口和源码，独立保存到本机工具箱。仅手动打开时运行，默认不保留页面输入 |
| [ChatGPT Canvas](https://openai.com/index/introducing-canvas/) | 对已有内容选取一部分进行迭代 | 文件夹中的表格按行、演示按页、Word 按段核对，代码修订按文件选择后另存 |
| [Android 系统相册](https://developer.android.com/training/data-storage/shared/photo-picker) | 由用户选取一张或多张指定照片 | 使用所选文件的临时读取能力，逐张生成本机副本，保留调整和核对顺序，不申请整册访问 |
| [Codex 移动工作](https://developers.openai.com/blog/mastering-codex-remote-for-engineering) | 离开电脑后查看进展、反馈和审阅 | 手机与电脑之间有独立的收件箱、任务状态和请求确认 |
| [Claude Code Remote Control](https://code.claude.com/docs/zh-CN/remote-control) | 在其他设备接着处理原电脑上的会话 | 工作区仍属于原设备，手机能独立发起任务，连接只授权指定内容 |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 将工具、技能与会话策略分开 | 统一工具契约，普通技能只包含说明和示例，不能改变本地权限 |
| [WorkBuddy 任务管理](https://www.codebuddy.ai/docs/zh/workbuddy/Task-Management)和[结果查看](https://www.codebuddy.ai/docs/zh/workbuddy/Results) | 按项目查找任务，在旁边看成果 | 对话可生成可编辑文稿、表格、幻灯片和代码。小屏切换到全屏编辑 |
| [LocalSend 协议](https://github.com/localsend/protocol) | 多种发现方法与本地设备传输 | 局域网服务发现、二维码和手动地址共存。配对时核对设备身份 |
| [Zotero PDF 阅读器](https://www.zotero.org/support/pdf_reader) | 摘录关联原文和引文 | 文献保留页码、题录和原文位置，区分未验证条目与已匹配题录 |
| [Cherry Studio](https://github.com/CherryHQ/cherry-studio)和[CC Switch](https://github.com/farion1231/cc-switch) | 多种模型与工作配置 | 把分组、模型、令牌与对应费用放在同一处选择，保留实际请求记录 |
| [ChatGPT 项目](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) | 把相关对话和文件放在一个上下文中 | 资料按项目组织，选择需要提交的片段，再发给模型 |

## 对照 DeepSeek Harness 0.4.1 测试版

2027 年 1 月 1 日重新核对 [dsh-v0.4.1-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)。下表以其 [361c7c0 提交](https://github.com/deepseek-ai/deepseek-harness/commit/361c7c02f1cdfd9afb63042cbbdf7f909d127754) 和灵元 4.10.0 的可用能力为准。灵元保留独立客户端、模型连接与权限体系，运行时无需安装该项目。

| 任务 | 参考实现 | 灵元中的处理 | 适用边界 |
| --- | --- | --- | --- |
| 连续完成任务 | [智能体循环](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/core/agent-loop/README.zh.md)把模型输出、工具批次和新输入分开处理。[目标驱动](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/goal/goal-round-driver/README.zh.md)可以在限定轮数内续行。 | 新建文件按实际工具结果显示。独立 SVG 动画拆成完整图层，收到成品回执可以直接结束。普通文件和修改项目仍按各自流程确认。 | 没有完整回执时不能声称写入。网络错误需要核对，未收完的动作不会重放。 |
| 长任务和上下文 | [自动压缩](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/compaction/compaction-basic/README.zh.md)及[工具反馈裁剪](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/compaction/compaction-tool-result-pruner/README.zh.md)处理长会话中的信息取舍。 | 大型文件已经生成后，可用确认过的回执代替大段工具输入。保留用户在任务途中追加的要求，按次查看材料的带入范围。 | 使用字符预算，没有假定每个模型的分词完全相同。仍可手动整理旧对话。拒绝记录不会被当成成功交付。 |
| 控制电脑 | [电脑操作](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/user/guide/computer-use.zh.md)和[工具挂载](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/computer-use/tool-cua/README.zh.md)把应用许可与每个智能体的可见能力分开。 | Windows 本机选择窗口，可手动还原并重新核对。填表时可在同一轮使用同一页的其他已观察字段，每次写入都能核对位置与内容。 | 范围限于获准窗口。窗口切换、布局变化、暂停或授权到期后需要重新确认。不会自行切换虚拟桌面。 |
| 文件与编程 | [工作区文件树](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-sidebar-files/README.zh.md)、[预览编辑](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-sidebar-documentpreview/README.zh.md)、[语言服务](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/lsp/tool-lsp/README.zh.md)和[文件工具](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/fs/tool-fs/README.zh.md)让读、写、定位与交付可分别核对。 | 侧栏和编程台共享同一份草稿。保存按当前项目权限处理，并核实磁盘版本。智能体可以在 JS、TS 和 Python 中查找符号与引用。 | 项目语言和构建环境各异，不能把内置查询等同于任意外部语言服务器。 |
| 输入与附件 | [本版变更](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)包含长输入展开与中文输入法选区修正。 | 长稿在同一个输入框中展开，改变窗口宽度时保留编辑状态。安卓多份附件收进一行，发送前可逐一核对和调整顺序。 | 网页端的合成输入事件和键盘仿真无法代表所有设备输入法。 |

### 4.25.1 的 DeepSeek 输出预算

用「帮我做个网页版的赛车游戏」对照检查了实际请求。4.25.0 的文件任务上限是 32,768 Token。一次实测中，模型在首个工具请求里输出了 28,137 Token，思考占 18,549 Token。即使把方案数值调大，原先的文件任务上限仍会截低请求。新版把直连模型的自动值和用户手动选择分开处理，核对发送内容和中断时显示的上限。

范围与计量参考 [DeepSeek Chat Completions](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/) 和[思考模式](https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/)。同名中转模型不自动套用官方接口上限。生成内容被截断时不会执行未完成的工具参数或自动重发。

### 4.25 发布后的实测与调整

用 [DeepSeek Harness 0.4.1-alpha.2 的 MCP 客户端](https://github.com/deepseek-ai/deepseek-harness/tree/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/mcp/mcp-client)发布包里的目录探测和连接模块读取灵元公开服务，核对了模型接入说明、三维建模与文献综述的命令。另用同一版客户端依赖 `@modelcontextprotocol/client@2.2.0` 检查自动协商和默认握手。两种路径现在都能读取目录和调用查询。客户端不依赖 Harness 进程。接入方法见[公开工具服务](../services/mcp/README.md)。

在 4.25 Windows 正式版中，Astra 按项目说明创建了离线字数统计页。输入空白、汉字、扩展区汉字和表情，核对计数与清空行为。DeepSeek Flash 读取四个独立文件，调用计算工具后把合计和周报写入项目，四份输入保持原样。两次都使用单独的测试目录。

两种模型都生成并导出了自行车动画。逐帧查看时发现一处局部错位。图形用平移定位，同一组的缩放动画又替换了平移，导致眼睛跳到画布边缘。分开外层定位和内层缩放后，眨眼时仍保留位置。发布后的源码新增了对这种写法的提醒，保留原图，由作者决定是否调整。该提醒尚未包含在 4.25.0 安装包里。

### 4.25 的工具服务

参考 [Harness 的 MCP 客户端](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/mcp/mcp-client/README.zh.md)，把读取目录、选择工具、模型提出调用、用户确认和接收结果分开。只把本次勾选的定义发给模型。执行前核对目录版本、参数、资料空间和目标对话。每次调用都要确认，超时不会自动重发操作。工具选择不跟随队列或设备接力。

按 [Streamable HTTP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) 和 [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 分别处理请求元数据和会话握手。本版只开放 HTTP 工具与常用参数类型，连接范围和限制见[工具服务](mcp.md)。

在 Windows 客户端用 DeepSeek Flash 分别调用本机带令牌的测试服务和公网手册。前者用事件流返回座位数与核对编号，后者用 JSON 返回手册章节和命令。另行检查拒绝时不会发送查询、下一轮不沿用工具。灵元的[公开服务](../services/mcp/README.md)只读取发布目录里的手册与已验签的技能目录。

### 4.24 的协作、输入和队列

对照 [Harness 的智能体分工](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/subagent/tool-subagent/README.zh.md)和[团队](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/team/agent-team/README.zh.md)。灵元保留同题作答，也允许把本次的个人任务绑定到成员。发送前可检查每份请求。用同一 DeepSeek Flash 分两次独立请求验证，成员分别起草通知和核算余座，发出的每份消息都只有共同背景和一项分工。

参考 [0.4.1-alpha.2 的中文输入和长草稿修复](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)和[消息收取方式](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/core/agent-loop/src/inbox.ts)。用输入法组字、同文不同对话、连续按键和长草稿复现问题后，按资料空间、项目及对话区分输入框的原生撤销记录。队列暂停时可以只发下一条，余下消息不自动跟进。

### 4.23 的工具调度与上下文

参考 [Harness 的批量工具调度](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/core/tools/src/batch.ts)，灵元在模型调用和 Windows 文件队列两层为独立读取安排并行。连续的不同文件一次最多读四份，返回顺序跟随原请求。读相同文件、需要审批、写入和执行命令时先等待前一批完成。停止后不再启动余下的读取或写操作。

对照 [近期消息的保留方式](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/compaction/compaction-basic/src/recent-messages.ts)和[模型设置](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-settings-models/src/client/DeepSeekModelsEditor.tsx)。灵元按完整问答保留用户选定的近期正文。较早部分可在本机手写摘录，整理不发送额外请求。模型设置分开标明本机字符预算和每次生成的 Token 上限。

在独立访客目录用 DeepSeek Flash 实测四份合成 JSON。首个回复并列读取四份，实际读取时段重叠，随后核算到 105 册，文件未改变。另一组五轮对话保留最近两轮和已改的摘录，得到 17 + 23 + 12 = 52。核对请求确认已删除的旧句未再发送，独立提问不携带这些问答。

[Harness 0.4.1-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)提到了最小化窗口。灵元的还原动作要求用户在本机核对，原窗口还原后仍保持暂停，原有的授权时限不变。模拟窗口检查覆盖身份、位置和焦点变化，第三方窗口的实际行为取决于系统和应用。

### 4.22 的模型、搜索与文件编辑

参考 [Harness 的服务模型列表](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-settings-models/src/client/ModelListEditor.tsx)和[密钥输入](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-settings-models/src/client/ApiKeyInput.tsx)。灵元按凭据和地址区分服务，多选只影响模型列表，当前对话只使用一个模型。修改地址不会把原密钥交给新地址。

对照 [Harness 的会话字段提取](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/session-search/session-search-sqlite/src/extract.ts)，灵元在本机按消息对象缓存工具摘要，搜索命中后按消息 ID 与步骤序号定位。原始工具结果不入索引，只有手动选择「思考记录」才会查找模型显示过的思考文字。

任务状态参考 [Harness 对话界面的中文文本](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-chat/src/client/locale.ts)和[操作审批](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-approval/src/client/ApprovalCard.tsx)。准备、执行和收到结果分开显示，未完成项可直接定位，不自动重试。

[0.4.1-alpha.2 发布说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)列出侧栏编辑与保存。灵元原有侧栏编辑，本轮解决编辑过程中磁盘文件也发生变化的情况。草稿与磁盘内容都对照开始编辑时的版本，合并后仍由用户决定是否保存。

### 4.21 的模型入口

参考 [DeepSeek Harness 的模型设置](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/user/guide/providers.zh.md)和[设置界面的凭据管理](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/client/ui-settings-models/README.zh.md)，灵元把账号登录和第三方 API 分开。官方接入默认使用 [DeepSeek 文档](https://api-docs.deepseek.com/zh-cn/)中的 `deepseek-flash`。自定义服务可直接录入模型 ID。

在独立桌面资料目录验证官方入口和自定义入口。两条路径都只向 DeepSeek 官方域名发送测试请求，分别获取模型列表并实际提问。另用离线服务验证从已有对话切换接口，保留未发送的草稿与其他对话的默认模型。读取列表不代表该服务支持所有工具。兼容协议和模型 ID 由服务商提供。

### 4.20 的上下文选择、任务收尾和故障恢复

[DeepSeek Harness 的编辑工具配置](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/.agents/notes/archived/feature/2026-11-23-apply-patch-follows-edit.zh.md)讨论了补丁编辑与常规编辑的一致性。灵元在已有的 `edit_files` 上扩展[单文件统一差异](coding.md)，沿用同一组读写记录、审批和撤销，不执行外部补丁命令。原文、路径、行号和读取范围都需要对应。多文件重命名和 Git 补丁格式不属于这次扩展。

- 使用两份独立的 TypeScript 练习项目。DeepSeek Flash 和 GPT-PRO 的 Astra 都只读取第 2 至 4 行，核对后把第三行的借期从 6 改成 7，文件头、首尾行和 Windows 换行保留。Astra 首次返回 HTTP 200 后在事件流中报告服务错误，当次没有工具操作。另一次真实请求成功。重试按钮用受控的错误帧验证，产生新请求必须由用户决定。
- [独立一轮](conversation-context.md)分别在本机主对话、项目助手和队列中检查。用官方 DeepSeek Flash 在纯对话模式核对四轮传输，前后独立问题均不带上文，中间常规提问沿用第一轮和固定要点。两次真实运行的范围一致，具体回答随问题表述变化。另核对手动整理、旧附件和历史思考的选择。
- [末轮交付](delivery-goal.md)只用于符合条件的本机办公目标。实测同类要求有提早收尾及工具参数不符的情况。一次真实 DeepSeek Flash 运行先分别计算 77、105 和 35，第四次请求生成 Word、Excel、PPT 并在本机打包。独立核对分区数字、求和公式、三页演示和原生表格。计算不通过或明显缺项时，仍须先处理错误。
- 用 Windows 4.19.0 正式构建、已选项目、全栈开发工程师技能和 Astra 深入档，对「做一个画鹈鹕骑自行车的svg动画」原句复测。四次模型调用生成 960 × 640 独立 SVG。离线浏览器在三个时点取帧，车轮、脚踏与围巾发生变化，未请求外部资源。项目未被改写。4.20 另以合成两层验证显式执行模式仍保留项目工具和逐层核对。
- 文稿编辑在保存原文和输入框的换行位置之间双向换算。用包含空行的两份 TXT 重现并修正跨行误选，触屏定位不主动弹出键盘。对照操作只改变编辑器位置。

### 4.19 的电脑操作入口与独立对照

[DeepSeek Harness 的自动电脑操作](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/user/guide/computer-use.zh.md)从对话进入应用授权，支持实时预览、操作动画和可选应用授权偏好。灵元本次重点缩短从要求到选窗的路径。Windows 端只使用本人选定窗口开放的可见控件，保留五分钟授权、本机审核和撤销。没有引入常驻应用授权、整屏截取或全局键鼠接管。

- 在开发版离屏 Electron 使用相同的中文填表要求，分别由官方 DeepSeek Flash 和 GPT-PRO 组的 Astra 发起观察与填写。没有向模型提供调用名或字段编号。两组都取得本机核准，独立测试桌面里的 WPF 三个字段分别写入一次，未提交。窗口枚举、前台判定和命中位置使用测试替身。没有在使用者的桌面或第三方业务应用上验证。
- 快速点击授权页遇到过不可见校验失败。记录显示首帧透明度为零。改为面板直接显示、遮罩淡入后，首帧通过可见性检查。另测「本条不用窗口」，不授权、不调用模型，保留草稿。
- 科研办公里的[文稿](manuscript-diff.md)和[工作簿](sheet-diff.md)按当前编辑器与保存版本核对。用两份 TXT 回读带标记的 DOCX，用两份 CSV 验证前导零编号、变化清单和新旧单元格定位。未创建对话。
- 用真实 DeepSeek Flash 制作并在 Windows 端[打包本轮](delivery-goal.md)三份文件。打开 ZIP，分别核对正文、表格公式和演示文稿中的分区值。打包前后模型请求次数不变。

### 4.18 的完成提醒、办公清单与正文修订

参考 [DeepSeek Harness 的会话阅读设计](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/.agents/notes/archived/feature/2026-10-23-session-reading-memory.zh.md)区分自然阅读和主动提醒。灵元将标记保存在当前设备，在窗口可见且聚焦、消息实际进入阅读区域后确认。切窗、浏览历史、从搜索结果进入、对话菜单遮住结果、同设备从两个通道收到同一进度均单独验证。设备之间不广播已读状态。

- [多份办公文件](delivery-goal.md)按当前任务的成功操作、作品标识和类型判断，不按文件名或回复文字猜算。使用受控回包观察一次补齐、拒绝、作品被删除、等待用户补答和同轮重复申请。没有新增默认模型调用。清单内的多轮请求仍按服务计费。
- 开发版分别用 DeepSeek Flash 和 GPT-PRO 组的 Astra 制作「旧书新读」三份文件。两次都调用一次计算、三次生成和三次文件检查。独立解包六份原件，Word 正文的分区数值、Excel 的 B2 至 B4 和 B5 合计公式、三页演示中第二页的原生表相符。该例仅核对指定数字与结构。
- [正文修订](manuscript-diff.md)在本机另建文字副本，保留 Word 插入、删除及段落标记。18 组自建文稿分别接受、拒绝全部后，36 次独立回读与对应原文一致。另核对仅接受一处修改以及窄屏导出。没有在 Microsoft Word 中逐版本验证显示效果。隐藏修订仍会保留删文。

### 4.17 的单次思考与本机用例

[DeepSeek Harness 的推理强度设计](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/.agents/notes/archived/architecture/2026-07-24-adapter-owned-reasoning-effort-capabilities.zh.md)把能力列表交由模型适配器声明。灵元这次着重区分对话设置和单条消息选择。参考 [DeepSeek 的思考模式说明](https://api-docs.deepseek.com/guides/thinking_mode/)保留同一轮中模型继续使用工具所需的上下文。不同兼容接口对档位的解释可能不同，灵元无法仅从一个模型名推断所有实际支持的档位。

- 在开发版桌面应用上用 DeepSeek Flash 连发三条消息，核对发出的轻量、关闭、深入请求。另用可控响应验证排队、切换对话、项目助手恢复与窄屏操作。接收状态只反映客户端收到的内容，无法估计服务端完成百分比。
- 在两个独立临时项目中分别用 DeepSeek Flash 与 GPT-PRO 组的 Astra 申请同一组 TypeScript 装箱计算。第三个预期故意与实现不符。核对后两者均收到前两项通过、第三项不符。工具回执只有例号和状态。源文件未改写。
- 在编程台另用阅读积分函数核对三例。从保存版两例通过，到修改草稿后三例通过，旧记录仍保留。可直接用[本机用例](module-cases.md)复测，避免为同一组输入再次请求模型。此功能面向内置环境支持的函数，涉及系统能力的完整项目检查仍请使用[项目任务](project-tasks.md)。

### 4.16 的迁移与作品交付

参考 [DeepSeek Harness 的聊天导入说明](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/user/guide/deepseek-chat-import.zh.md)及其[归档格式说明](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/account/deepseek-chat-import/src/format.ts)。[DeepSeek 的导出入口](https://cdn.deepseek.com/policies/zh-CN/deepseek-privacy-policy.html)和 [ChatGPT 的对话 JSON 与分片说明](https://help.openai.com/zh-hans-cn/articles/9106926-transfer-exported-conversations-between-chatgpt-accounts)分别由对应服务维护。

- [导入旧对话](import-chats.md)按本机文件工作。通过合成的分支、重复分片、旧版样例和说明文字测试。只保留可见文字。模式和项目权限从灵元重新选择。没有拿用户的真实导出包作兼容性验证。
- 用真实模型生成三页「旧书新读」，检查 PowerPoint 文件中第二页的原生表格、三项数字和合计。另用短分隔线作为输入时，修订前得到普通文字，修订后得到四行两列的原生表。列数不一致时先保留原文并提示核对。电子表格中的同一组八个表格值未改变。
- [技能市场](skills.md)保留原有目录，新增动画交付、项目复测和历史讨论核对技能。离线安装两个勾选项后可以独立安装与使用另一个技能。实际调用结果取决于模型是否支持工具、项目授权和当前资料，不会因为安装技能获得新权限。

### 4.15 的窗口操作、接力和任务记忆

- [窗口操作](computer.md)保留用户选定的窗口和权限时限，按 Windows 能提供的控件逐项确认。独立桌面的 WPF 合成表单实测勾选四项中的三项，地点字段保留原值。旧式 WinForms 在未能确认控件状态时停止了剩余动作。测试以替身提供前台焦点、命中检测和桌面归属。未验证所有第三方应用。
- 除了[整理长对话](conversation-context.md)，还可固定本对话的目标和用词。参考了 [DeepSeek Harness 的上下文组成](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/subsystems/system-prompt.zh.md)。实测 6 次官方 deepseek-flash 调用，原要求仅在预计的第 2 和第 5 次请求中作为本轮固定要点带入。切到最近三轮后，已发出的回答仍可能复述同一信息。
- Windows 与 Android 17 模拟器相连时，电脑收到手机补充后由本人手动确认，再把结果同步到手机。手机本地副本只在主动选取后传回。局域网协议用回环网络与合成对话验证。账号中继另用两个临时测试客户端通过公开服务验证已配对的双向收发、重复投递和延迟接收，两台临时设备都已移除。未覆盖实体手机和蜂窝网络。
- [账单](accounts.md)按站点返回的消费记录核对。New API 支持[批量更新](https://github.com/QuantumNous/new-api/blob/v1.0.0/common/init.go)。实测临时令牌的一次早期读取与明细不一致，完成结算后六条消费记录的总数与汇总相符。已将同一登录会话中短时间结束的模型任务合并刷新。刷新不重新发送模型请求。

### 4.14 的项目、上下文与版本对照

本次沿用测试版 [dsh-v0.4.1-alpha.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2)，重点核对[目标的完成与激活](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/subsystems/goal.zh.md)和[上下文压力触发条件](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/docs/upgrade-guide/v0.4.0-alpha.1/compaction-pressure-trigger/guide.zh.md)。灵元按本轮约定的成果与模型请求次数收尾。不同中转模型允许的窗口有差异，灵元按字符估算空间，优先保留最近一组工具调用和答复，较早的项目检查可以只保留可核对的执行状态与统计。不会把失败变成通过，也不会为压缩额外调用一次模型。

- 在已经关联项目文件夹的测试对话里，经 GPT-PRO 分组选 gpt-6.3-astra 与深入思考，输入「做一个画鹈鹕骑自行车的svg动画」。四次响应都正常结束，收到 960 × 640、6,048 字节的 SVG。原项目不变，手动写入入口可用。浏览器离线播放三帧观察到动作变化。本次结果不能排除上游超时。
- [项目检查](project-tasks.md)的隔离案例使用官方 deepseek-flash。初次测试 2 项通过、1 项失败。助手读取配置、仅将天数由 6 改为 7。复测 3 项通过，退出码由 1 变为 0。两次命令和一次文件写入分别确认。共六次模型请求，31,404 Token。项目脚本为本次试验编写，两次使用相同的脚本。实际项目需要自行确认脚本、配置和依赖可信。
- 文稿和工作簿均在本机比较保存版。使用原图内容已变但标识不变、编号前导零、复合编号、换列和公式按文本存储的合成材料，核对原稿定位及导出表。工作簿的[版本对照](sheet-diff.md)关注保存内容，金额容差和回填沿用[双表核对](match.md)。

### 4.13 的范围与交付核对

- 在[对话整理](conversation-context.md)里可以指定下一次提问的历史范围。官方 DeepSeek Flash 真实测试中，前四轮普通问答后选择最近三轮，第五次请求包含第二至第四轮和本次问题。切换不带上文后，第六次请求只有本次问题。切回连续后，历史仍在。验证按客户端提交的请求内容计数。
- 一份 111,582 字符的合成手册在第 4,025 行给出最终集合点。开启按需查阅后，首轮不含答案，后续查到目标短语的实际行列。模型答对了集合点和时间，但也曾在附加说明中提错开头的行号。原文卡按本机副本核对位置，不保证模型的补充说明准确。
- [网页交互复核](page-check.md)只面向当次新建的页面副本。实测中模型先交付阅读时长计算页，再请求输入 30、点击计算、核对 210 分钟。第一次拒绝申请后文件仍在。另用相同字节和操作在隔离测试界面复验，三步均通过。
- [办公修订](office-check.md)使用合成课题组材料检查。对演示的正文、讲稿、表格、图表与图片做导出回读。对文稿列出引文与脚注标记变化，对原公式展示输入变化造成的连带错误。仍需在目标办公软件中复核排版、放映和业务口径。

### 4.12 对项目任务的验证

- [DeepSeek Harness 的按需加载设计](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/.agents/notes/archived/feature/2026-10-08-mcp-on-demand-tool-loading.zh.md)把工具目录和调用时的声明分开。灵元只从本轮已经获准的工具中分组。加载下一组会占用模型请求预算，不能替代文件、仓库和运行权限。
- [DeepSeek 思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)对启用工具的历史字段有要求。保留必要字段，减少无关工具的声明。同一份合成配置文件和提示词，各运行五次请求。调整前 28 个工具、总计 34,179 Token，调整后 14 个工具、总计 22,569 Token。两次都完成修改、复核并修正语法。这是单组案例，缓存、回复长度和服务定价都会影响实际用量和费用。
- 对 1,400 行的 TypeScript 文件定位第 740 行。一次测试中模型在写完后反复查找引用，达到测试上限。区分按行定位和按模块查引用后，复测只把第 728 至 752 行的源码带入读文件回执，只修改了第 740 行，并正确列出引用者与测试文件。结构检查在本机处理保存版，不能证明项目测试已经执行。
- 复核站点的 Astra 文件任务时选择深入思考，四次调用分层生成、预览并保存 960 × 640 的独立动画。对独立 SVG 预览，比较的是取样点的图形几何与样式。遮挡、运动自然度和构图仍需目视核对。

### 4.11 的实际复核

- 对照 [文件读取的观察策略](https://github.com/deepseek-ai/deepseek-harness/tree/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/fs) 与 [DeepSeek 图片输入](https://api-docs.deepseek.com/guides/vision/)，把项目目录授权和图片发送分开。使用同一份自制路线图，在官方 DeepSeek Flash 与站点 Astra 各收到一次看图请求。两者都在接收核准副本后答对两个区域、入口和时间。后续清除用模拟的多轮工具请求另行检查。
- 使用有多余逗号的配置文件，让 DeepSeek Flash 按顺序改标签并依据保存回执处理。先收到第 5 行语法提示，随后重读、修正并重新检查。新文件能被本机 JSON 解析器读取，原字段值和无关文件未变化。一次功能测试不能推断任意程序正确，静态语法提示也不替代运行测试。
- 按 [Android 版本规则](https://developer.android.com/studio/publish/versioning) 使用构建号比较安装包。离线时仍能显示本机版本。普通重发和失败恢复分别处理，带文件的重发先显示清单，轻量捷径只面向尚无成果且没有敏感操作的独立文件请求。

### 绘图失败的复核方法

使用同一个站点分组、模型和思考强度制作包含脚踏、车轮和滚动背景的独立动画。一次长响应可以在拿到 HTTP 200 以后再收到失败事件，因此按模型结束事件、工具回执、本地文件和实际预览四项分别检查。仅增大输出额度没有解决这次故障。分层版本在一次同条件对照中经过四个完整的图层调用交付了可播放的文件。这是一项功能验证，未据此估算全部模型的成功率。

在离线试验中，第二层收到一半时模拟服务失败。重启后仅有第一层草稿。选取这份草图并确认继续后，新文件包含旧层和新层。未完成的参数没有进入文件。

## 实现依据

- [DeepSeek 官方接口](https://api-docs.deepseek.com/zh-cn/)和[工具调用](https://api-docs.deepseek.com/guides/tool_calls/)用于确认直连模型名称、参数以及工具结果的格式。站点模型目录按实际返回值展示。
- Android 17 开始应在使用局域网功能时处理[本地网络权限](https://developer.android.com/privacy-and-security/local-network-permission)。拒绝权限时仍应能使用本机功能和互联网服务。
- 桌面窗口遵循 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)，秘密由系统密钥存储提供保护。项目文件操作和远端内容分别处理。

这些资料用于理解用户任务及公开协议。灵元的工程、智能体、界面与配对服务独立开发。各依赖的署名及许可归其作者。

## 2026 年 12 月 29 日的迭代

- [Anki 的学习流程](https://docs.ankiweb.net/studying.html)、[文本导入格式](https://docs.ankiweb.net/importing/text-files.html)与 [RemNote 的来源关联](https://help.remnote.com/en/articles/6030712-document-sources)提供了制卡和回查的参考。灵元在设备内按自评排期，保留原句和学习位置。每次练习可在默写、选择和回忆三种方式中挑选。

- [Vosk 模型清单](https://alphacephei.com/vosk/models)、[Vosk 浏览器端实现](https://github.com/ccoreilly/vosk-browser)和 [Mediabunny](https://github.com/Vanilagy/mediabunny)用于评估普通话识别、离线打包和分段读取。灵元使用独立的本机工作线程加载小型中文模型，按停顿、时长和字数切段，并保留原始时间。没有训练或收集用户语音。
- [pinyin-pro](https://github.com/zh-lx/pinyin-pro)提供拼音转换。灵元把候选改词和原文并排，允许逐处回听后采纳。听辨提示、常用词和模型校对各自独立，原件不参与在线校对。
- [Electron Session](https://www.electronjs.org/docs/latest/api/session) 提供权限检查和请求处理。电脑端把麦克风许可限定到当前前台的录音操作，窗口失焦、暂停和结束时释放输入。
- [PRISMA 流程图](https://www.prisma-statement.org/prisma-2020-flow-diagram)和 [Cochrane 文献查找与选择章节](https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-04)提示了对去重、筛选和排除依据分开计数的需要。灵元保留分歧和来源行，供审阅者复核。

- [Claude Code 的交互式问题](https://code.claude.com/docs/en/tools-reference#askuserquestion-tool-behavior)提供了选择与自填并用的参考。灵元把补答和具体操作的审批分成不同请求，配对手机可以只回答问题，实际写入仍单独确认。
- [DeepSeek 工具调用](https://api-docs.deepseek.com/guides/tool_calls/)将模型提出的调用交给客户端执行。灵元以实际工具回执核对计划中每个交付步骤，将成功创建的作品带到交付页。没有收到文件创建结果时保留为待核对。
- Android 的[处理选中文本接口](https://developer.android.com/reference/android/content/Intent#ACTION_PROCESS_TEXT)允许用户从其他应用交出文字。灵元先显示确认页，按用户选择进入笔记、对话或双语精读。
- [AnythingLLM 的文档范围](https://docs.anythingllm.com/chatting-with-documents/introduction)和 [Open WebUI 的知识库](https://docs.openwebui.com/features/knowledge/knowledge-bases/)提供了资料组织方式的参考。灵元区分本机作品链接与文字副本，固定常用资料后，仍需选择才会附入请求。
- [Gemini Notebook 的笔记来源](https://support.google.com/gemininotebook/answer/16262519?hl=en)支持勾选资料。灵元在计划的每一步单独记录选择，并允许从回答回看当轮实际附入的范围。
- [GitHub Projects 的项目视图](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/quickstart-for-projects)为跟踪进展提供了参考。灵元的项目日程使用同一批本机记录生成里程碑、看板和进度简报。
- [New API 用户日志导出](https://github.com/QuantumNous/new-api/blob/v1.0.0-rc.53/controller/log.go)在逐条传输后返回最终状态和总数。灵元核对这个数目后再生成用量分析，按[记录类型](https://github.com/QuantumNous/new-api/blob/v1.0.0-rc.53/model/log.go)分开消费、退款与错误。
- [Open WebUI Notes](https://docs.openwebui.com/features/notes/)、[ChatGPT for Word](https://help.openai.com/zh-hans-cn/articles/20001526-chatgpt-for-word) 和 [Gemini Canvas](https://support.google.com/gemini/answer/16047321?co=GENIE.Platform%3DAndroid&hl=en-SC) 为对话与稿件之间的切换提供了参考。灵元从本机作品直接打开并排写作，按选段独立发送，保留旧稿与逐处取舍后的实际文字。
- [WorkBuddy 的创建任务流程](https://www.codebuddy.ai/docs/zh/workbuddy/Create-Task)、[Open WebUI 的提示词变量](https://docs.openwebui.com/features/prompts/)与 [Dify 的用户输入](https://docs.dify.ai/en/cloud/use-dify/nodes/user-input)提供了复用输入和文件选择的参考。灵元把角色、固定要求和交付格式保存在本机模板中，各次运行重新选择项目和材料。

## 2026 年 12 月 30 日的迭代

本轮对照 [DeepSeek Harness v0.4.1-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) 的公开实现，按版本提交固定参考位置。

- [会话权限控件](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-permission-presets/src/client/PermissionSelect.tsx)与[新会话默认项](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-permission-presets/src/client/PermissionRow.tsx)处理不同作用域。灵元把项目文件权限放到对话和编程助手输入区，始终显示三档。只有当前项目写入可以设为直接执行，命令、仓库操作和外部窗口仍单独核对。
- [变更与交付文件](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-deliverables/README.zh.md)把每轮实际产物和操作进度区分开。灵元从本机写入记录生成路径列表，对应文件可直接打开差异。独立作品、另存、项目写入与本地提交分别有回执。
- [工作区会话导航](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-workspace/src/client/index.ts)和 [ChatGPT Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) 都把持续任务及相关上下文组织在一起。灵元里，同目录的对话共用实际文件，各自保留模型、思考与权限。业务项目空间也可独立使用。
- 文件夹的版本控制使用真实 Git。[MinGit](https://gitforwindows.org/mingit) 提供 Windows 应用可随包分发的命令行环境。[获取](https://git-scm.com/docs/git-fetch)和[快进](https://git-scm.com/docs/git-merge)分开核对，推送仅允许指定的单个分支。关于启用独立工作树配置的普通主仓，参见 [Git 工作树配置](https://git-scm.com/docs/git-worktree)。

## 灵元 4.0 的对话和项目工作区

DeepSeek Harness 的 [0.4.1 测试版](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) 是这轮交互调研的主要参考。记录下面的版本链接，便于之后核对设计决策。灵元的客户端和模型调用链独立运行，安装包无需其他智能体客户端。

- [输入触发器](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/input-trigger/README.zh.md)和[命令菜单](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-commands/README.zh.md)将输入、选项和执行分开。灵元用同一套快捷操作服务普通对话和项目助手，按当前项目筛选入口。独立搜索保留草稿，选模型和改权限只更新本机状态。用户主动发送才提交问题。
- [侧聊](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/experimental/client-ui-sidechat/README.zh.md)启发了选段问答。灵元复用并排文稿和文件预览的侧栏，在小屏上改用标签切换。选段只接受当前本机对话中同一条消息的正文，附加资料和窗口观察不会自动跟过去。侧聊与主任务分别记录用量，另存时独立决定要保留的问答。
- [整理命令](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/compaction/command-compact/README.zh.md)和[上下文整理](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/compaction/compaction-basic/README.zh.md)对应长任务中的材料取舍。灵元在本机选择候选原句，用户校正后应用。请求记录会保留取舍位置和容量数字，支持按轮核对。没有后台摘要请求或额外费用。
- [会话状态](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-session-status/README.zh.md)和[错误类型](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/util/error/README.zh.md)把失败阶段和可操作的提示联系起来。灵元分别识别读取令牌、发出模型请求和处理返回内容时的问题。当前方案失效时，可以就在原问题处切换。
- [终端侧栏](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-sidebar-terminal/README.md)和 [VS Code 集成终端](https://code.visualstudio.com/docs/terminal/basics)提供了任务目录与本机会话的交互参考。灵元使用独立的 Windows 伪控制台、隔离的 Electron 子视图和按项目管理的进程组。模型的命令请求保留原有审核流程。
- [Git 的部分暂存](https://git-scm.com/docs/git-add#Documentation/git-add.txt---patch)允许只记录本次想提交的修改。灵元按前后版本的固定位置选择改动块，写入前核对来源。历史评审用明确选择的行和对应提交编号，避免把仓库其他历史放入草稿。

## 灵元 4.1 的输入与阅读

- [待发队列](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-conversation/src/client/queue/QueueDock.tsx)和[会话输入](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-conversation/README.zh.md)说明了如何区分已发送内容与等待处理的要求。灵元把待发要求放在编辑框上方，保留提交时的模型与项目。任务停止或失败后，下一条需由使用者主动继续。旧请求不会在应用重启时自动运行。
- [轮次目录](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/session/session-turn-outline/README.zh.md)以一轮提问作为导航单位。灵元按问题定位，并增加真实交付文件与未完成请求的筛选。阅读位置只在该对话打开期间保留。新回复产生时不打断正在翻阅的用户。
- [目录指引](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/context/agent-instructions/README.zh.md)和 [Codex 项目说明](https://learn.chatgpt.com/docs/agent-configuration/agents-md)启发了分层的文件夹约定。灵元只从授权目录内由用户选择和核对的文件导入，附加到当前请求前检查版本与适用目录。
- [测试版的阅读调整](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1)启发了更紧凑的标题、段落和列表。代码保存采用解析后的内容，带入项目前先比对文件。普通回答里的每张表格都可以导出 Excel，也能合并为本机工作簿。

## 灵元 4.2 的执行和复核

本轮阅读 [DeepSeek Harness 测试版](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) 对应提交的实现说明。以下链接固定到同一提交。灵元的客户端、工具调用和本机数据格式独立运行。

- [智能体模式](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-agent-preset/README.zh.md)把模式、工具与配置放在一起。在灵元里，常用组合保存本账号的方案、技能、思考强度和模式。项目写入与窗口控制需要当前授权，切换组合不会带入权限。新用户不需要先创建组合。
- [任务列表](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/todo/tool-todo/README.zh.md)为多步工作保留可见进度。灵元将每次更新保留在当前回复的工具记录里，折叠显示最后一份有效清单。用户可将尚未完成的条目放回草稿，继续前核对已经发生的操作。
- [重复工具提醒](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/guard/repeat-tool-reminder/README.zh.md)处理重复调用。灵元还要求返回内容和成功状态一致，避免把随时间变化的查询当成无进展。提醒随工具结果发回，不另请模型做判断。
- [语言服务](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/lsp/tool-lsp/README.zh.md)用源文件位置组织定义、引用和诊断。灵元复用本机 JS 和 TS 编译器，给出可点开的保存版位置。名字明确时按标识符和声明绑定定位，同名歧义保留候选。点击后重新确认目录、版本和编辑器草稿。
- [子智能体设置](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-settings-subagent/README.zh.md)将不同任务交给分别配置的模型。灵元把短复核放在原回答下。先列明送审正文和调用次数，再把意见按原句排列，审核后手动回填。

## 灵元 4.3 的分支与操作范围

- [ChatGPT 项目中的对话分支](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)提供从已有讨论继续探索的思路。灵元允许从提问前或回答后分出新对话。关联记录只保留来源位置，切回原处时恢复各自的草稿。项目关联与磁盘隔离是两件事。
- [DeepSeek Harness 的会话引用](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/context/session-reference/README.zh.md)把其他会话整理为只读材料。灵元让用户在本机勾选具体问答和选段。不响应文字里仿写的会话地址，不把当前对话的操作权限授予引用内容。
- 对照[权限预设](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/interaction/permission-presets/README.zh.md)、[单次确认](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/interaction/user-approval/README.zh.md)和[自动审查](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/experimental/auto-review/README.zh.md)后，灵元新增仅限当前一轮的文件许可。它由本机用户在差异卡中点选，不单独调用评审模型。窗口操作、命令以及 Git 变更仍有各自的授权。
- 网页检查复用工作台现有的本机预览隔离与布局规则。固定程序只接收静态结构与受限样式，不运行用户脚本。先确认实际视口尺寸，再分别测量。只有能对应保存版本的结果才提供跳转。
- 安卓朗读依据系统 [Voice](https://developer.android.com/reference/android/speech/tts/Voice) 声明的联网要求与音色特性选择中文音色。支持 [onRangeStart](https://developer.android.com/reference/android/speech/tts/UtteranceProgressListener) 的引擎可从上次读到的字词附近继续，其他引擎从短句开头继续。

## 灵元 4.4 的项目交付和任务补充

- [现有文件交付](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/deliverables/tool-present/README.zh.md)让模型明确指出项目里已经存在的成品。灵元会在本机核对项目和文件版本，提供单份另存及整组 ZIP。核对和下载不会让模型取得办公文档正文。没有保存成功的文件不能冒充可用链接。
- [文件搜索](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/fs/tool-fs-search/README.zh.md)和[文本编辑](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/fs/tool-fs/README.zh.md)提供了改进方向。灵元复用自有项目索引、字面匹配器和文件变更审阅。内容检索可以按范围续查，长行按可用字符预算分页。保留列号、中文、换行与原文匹配条件，明确区分保存版和未保存的草稿。
- 参考[待发队列交互](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-conversation/src/client/queue/QueueDock.tsx)和[会话说明](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-conversation/README.zh.md)。灵元允许用户把合适的待发文字补入当前任务。它出现在最近的工具结果之后，沿用本轮模型请求，不单独开启一轮。错过本轮时保留文字并暂停。
- 用户需要知道长任务正在做什么。[进度说明](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/context/progress-updates/README.zh.md)和[任务时间线](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/experimental/timeline/README.zh.md)分别体现了过程反馈和状态记录。灵元在收到工具参数时只显示操作类别、接收长度和时间，已有回执与临时进度分开。

## 灵元 4.5 的分工与原文核对

- 对照 [DeepSeek Harness 的成员模型选择](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/subagent/tool-subagent/src/model-selection.ts)、[团队工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/team/tool-agent-team/README.zh.md)与[并行控制](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/subagent/tool-subagent-control/README.zh.md)，灵元将分工与已保存的模型方案、思考档位和站点用量相连。成员只看用户核对的共同问题与各自说明，各答一次，不能使用主任务的工具。临时选别的模型会清除该成员原来的思考档位。
- [侧栏预览](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-sidebar-documentpreview/README.zh.md)让查找和定位与手头任务留在同一界面。灵元复用项目文本视图，把临时多段摘录带到文件交付卡、附件和读取快照中。截取记录只在保留下来的范围内查找。
- [ChatGPT 项目](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)把相关材料和讨论收在一处。灵元在手机上把同名对话按项目和文件夹区分。阅读本机资料时，优先用 PDF 文字层和已保存的位置复核引文，找不到确定位置时留给使用者选择。

## 灵元 4.6 的任务恢复和交付检查

- [DeepSeek Harness 的目标轮次](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/goal/goal-round-driver/README.zh.md)与[目标工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/goal/tool-goal/README.zh.md)将目标状态与续行次数分开。灵元的交付目标由用户选择，本机对照实际文件、作品或写入结果进行核对。额外补做限制为一次，计入同一任务的请求上限。
- 参考[会话检查点](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/session/session-checkpoint-policy/README.zh.md)和[中断恢复](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/experimental/session-auto-resume/README.zh.md)，在操作进入执行和收到回执时尝试保存。存储失败时沿用现有提示。恢复时由用户决定是否继续，旧审批失效，待发队列暂停。
- [文档工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/document/tool-document/README.zh.md)把排版检查放进交付流程。灵元在内存中使用默认导出器生成真实 Office 文件，再读回结构和字段并与本机作品对照。对话工具只接受本轮的短编号，人工核查可以从当前编辑器发起。
- [终端侧栏](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-sidebar-terminal/README.md)方便在同一个项目内查看命令和输出。灵元由用户选中一段文字，在独立终端内核对后只传所选材料，终端历史不自动加入模型请求。

## 灵元 4.7 的材料整理与定位

- 参考 [DeepSeek Harness 交付面板](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-deliverables/README.zh.md)和[工作区变更记录](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/deliverables/workspace-changes/README.zh.md)，把助手当轮操作的记录和用户自己整理的副本分开。灵元允许从同一对话中选择多个早先的交付，按已有正文重组路径。静态 HTML 只用于发现路径差异，用户核准后才改副本。
- [代码导航](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/lsp/tool-lsp/README.zh.md)区分位置、引用与结果截断。灵元直接用内置解析器查询 Python 显式导入、函数、类和别名，保留路径、行列、版本和范围限制。动作沿用项目里的只读授权。运行时派发与动态加载没有可靠的静态关系时不猜测。
- [本机附件](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/attachment/attachment-local/README.zh.md)和 [ChatGPT 对话中的文件与截图](https://help.openai.com/en/articles/9295234-using-the-chat-bar-files-and-screenshots-in-chatgpt-classic-for-mac)都把图片当作当前任务的材料。灵元在原有草稿附件上增加临时裁切、遮挡和选段识字。替换时核对账号、草稿及附件身份，处理过程不会向模型提交图片。
- 借鉴[团队](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/team/agent-team/README.zh.md)的成员和任务分离方式。常用配置只保留成员、已保存模型方案的本地引用和思考选择，不纳入历史任务或聊天内容。
- 参考[文档工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/document/office-kit/README.zh.md)中的导出核对思路，灵元在现有 Word 编号方案上把正文引用、题注和正文附近的表格或插图放到一起核对。不会在打包时自动改写有歧义的文字。

## 灵元 4.8 的补答、定位与核对

- [DeepSeek Harness 的用户提问](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-user-questions/README.zh.md)和[工具协议](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/interaction/tool-ask-user/README.zh.md)把问题、选项和继续执行分开。灵元的补答卡一次支持至多三项，答复草稿只在当前设备上保留到问题结束或应用退出。没有超时自动选择。任务需要交付时，在原条件下继续文件工具，单独核对完成记录。
- [交付引用](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/deliverables/deliverable-file-references/README.zh.md)和[交付界面](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-deliverables/README.zh.md)展示了如何把回复里的文件名称对应到实际动作。灵元从本轮读取、查找或代码分析的成功记录取得行列信息，点击时复核工作目录、当前对话、授权和保存版，避免把模型写出的任意路径当作读取依据。
- [任务活动记录](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-trajectory/README.zh.md)按轮组织事件。灵元从已有的当前回复和工具记录计算时间分布，把准备与确认拆开显示，使用时间区间的并集避免重复计数。统计不附原文和路径，不新增遥测。
- 对照[消息凭据遮挡](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-secret-mask/README.zh.md)，把处理机会提前到粘贴时。只有识别到疑似凭据才提供预览，用户可以决定是否替换文本。原文发出后，显示层遮挡与真正删除是两种操作。
- [文档审阅](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-sidebar-documentpreview/README.zh.md)采用分格式的本地预览。灵元研究文稿的检查复用现有题录、原页和导出器，在生成的 Word 中独立核对引文文字及书目条目。无法确认的匹配要交由作者决定。

## 灵元 4.9 的技能选择、项目上下文与交付

- 参考 [DeepSeek Harness 技能工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/skill/tool-skill/README.zh.md)和[技能选择界面](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-skill/README.zh.md)。灵元在本机按当前要求匹配，只有用户选择自动匹配时才提供候选方法。主技能直接用于当前任务，模型可通过只读工具在有限列表中再选择一项。自动匹配只接受内置或签名目录里的公开技能，个人技能继续由用户手选。
- [会话列表工具](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/session-query/tool-session-list/README.zh.md)将发现会话与载入记录分开。[ChatGPT 项目](https://help.openai.com/en/articles/10169521-projects-in-chatgpt)也提供同一项目内的上下文延续。灵元仅在明确请求后提供项目查找工具。关键词和候选在本机核对，用户可以在旧问答里重新选段。只有明确提交的片段会返回给模型，操作历史保留本机回查位置。
- [文件侧栏](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-sidebar-files/README.zh.md)与[多标签布局](https://github.com/deepseek-ai/deepseek-harness/blob/c66d0951286d8351e85186dc50d660ae2703ba4c/packages/client/ui-dockkit/README.zh.md)把目录、活动文件和阅读状态组织在一起。灵元为打开的同一面板保留最多十二份文件的阅读位置及版本信息。切换时只核对要打开的文件，内容变化后不再沿用旧选区。
- 对照 [DeepSeek 官方接口与模型名](https://api-docs.deepseek.com/quick_start/pricing/)，使用灵元引擎的官方直连方案请求 `deepseek-flash`。在隔离的课堂出勤核算任务中，模型调用文件交付工具生成 HTML，导入个人工具箱后离线运行。中转站列出的渠道别名与官方直连分开处理。
- [New API 使用日志](https://docs.newapi.pro/zh/docs/guide/feature-guide/user/log)与[渠道管理](https://docs.newapi.pro/zh/docs/guide/feature-guide/admin/channel)可用于核对请求与实际服务。模型清单仅反映配置，遇到明确的专属分组拒绝时引导用户查看用量并自行选择方案，不自动重发。
