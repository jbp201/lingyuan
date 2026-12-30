# 灵元设计参考

2026 年 12 月 29 日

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
