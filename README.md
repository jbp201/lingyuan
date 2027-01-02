<p align="center">
  <img src="./public/lingyuan.svg" width="82" alt="灵元" />
</p>
<h1 align="center">灵元 Lingyuan</h1>
<p align="center">电脑上发起任务，手机上接着做。两端都能独立使用。</p>
<p align="center">
  <a href="https://tonkenbyg.com/lingyuan/#download">下载工作台</a>　·　
  <a href="https://github.com/jbp201/lingyuan/releases">GitHub 版本</a>　·　
  <a href="./CHANGELOG.md">版本记录</a>　·
  <a href="https://tonkenbyg.com/lingyuan/quickstart.pdf">一页上手 PDF</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/guide.html">使用指南</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/workshop.html">体验三维工坊</a>　·　
  <a href="https://tonkenbyg.com/lingyuan/privacy.html">数据与隐私</a>
</p>

![灵元项目对话直接生成文件，在侧栏定位并引用脚本](./site/media/files-panel.png)

灵元是面向 Windows 和 Android 的个人智能工作台。两个客户端共用自研智能体、设备协议和作品编辑器。可使用灵元账号、个人 DeepSeek 或兼容的模型服务，无需另外安装 AI 桌面端或命令行客户端。

## 从一句话开始

1. [下载灵元](https://tonkenbyg.com/lingyuan/#download)。Windows 安装版或免安装版任选一种。Android 使用同一发行渠道的 APK。
2. 输入 [`/api`](docs/accounts.md)，或按 Ctrl + K 搜索「密钥」。点「读取模型」可多选。登录灵元后还可以用账号的分组和令牌。点模型名 →「管理模型」可改显示名称和请求上限。调用模型按服务商计费。
3. 直接写下要做的事。打开文件夹即可围绕同一个项目开多条对话。输入 `@` 选材料，输入 `/` 查操作或技能。第一次上手可在设置里打开六步引导。

| 要做的事 | 在哪里开始 |
| --- | --- |
| 做一份能保存的文件 | 在对话里写明成果和格式，或用 [`/goal`](docs/delivery-goal.md) 限定目标与请求次数 |
| 找合适的专业方法 | 在「技能」查看与草稿相关的选项，或用 [`/匹配`](docs/skills.md) 按任务挑选 |
| 沿用之前的讨论 | [选择上文范围](docs/conversation-context.md)或[查找项目旧对话](docs/project-recall.md)，勾选要提供的片段 |
| 临时换个话题 | 输入 [`/fresh`](docs/conversation-context.md) 再提问，前后问答自动跳过这轮 |
| 从其他平台迁移 | [在本机导入旧对话](docs/import-chats.md)，预览 DeepSeek 导出包或 ChatGPT 编号分片 |
| 阅读长文 | [按需查阅](docs/materials.md)所选副本，查找关键词、核对原句和位置 |
| 核对做好的网页 | [在原电脑隔离复核](docs/page-check.md)本轮网页的按钮和结果 |
| 修复后复测 | 在原电脑核对并运行[项目任务](docs/project-tasks.md)，查看退出码与统计，点诊断位置回到源码 |
| 核对函数 | 点「运行模块 · 用例」选择函数，提交[本机用例](docs/module-cases.md)。改完草稿，可从原记录再次核对 |
| 记住一项要求 | 在[对话上下文](docs/conversation-context.md)固定本对话要点，发送前核对带入范围 |
| 审阅两版材料 | 在科研办公打开现稿，从「灵元工具」[对照旧稿](docs/manuscript-diff.md)，或按编号[对照旧表](docs/sheet-diff.md)并导出变化清单 |
| 一次交几份文件 | 在[交付目标](docs/delivery-goal.md)勾选 Word、Excel、PPT 或 PDF。想保留修改痕迹时，从「对照旧稿」另存 Word 修订稿 |
| 写代码、改项目 | [查看项目结构](docs/code-map.md)，[侧栏编辑](docs/project-preview.md)，[定位源码](docs/reply-links.md)，[保存后自检](docs/coding.md)，用 [Git](docs/git.md) 审阅改动 |
| 只改指定文件 | 用 [交付目标](docs/delivery-goal.md) 限定可写文件，逐份核对回执。进入[对话上下文](docs/conversation-context.md)查看按需加载情况 |
| 看截图、对照设计稿 | [在本机检查项目图片](docs/project-images.md)，裁切或遮挡后仅提供选定副本 |
| 画可播放的矢量动画 | 在「智能」模式里写明 SVG 动画和想看到的动作，[预览、暂停或继续绘制](docs/svg-animation.md) |
| 在电脑里填写表单 | [选择可操作的窗口](docs/computer.md)，逐项核对位置和将写入的内容 |
| 写论文或做报告 | [核对引文和参考文献](docs/refproof.md)、[图表引用](docs/crossrefs.md)和[导出结果](docs/office-check.md) |
| 汇总几个部门或班级的表格 | [按表头合并记录](docs/stack-sheets.md)，保留来源与原行号 |
| 手机接着做电脑上的事 | [配对设备](docs/devices.md)，收到待办后直接回复或核对操作 |

在「版本与更新」核对发行清单。Windows 安装包暂未附发行者证书。离线手册、办公编辑、代码查看和本机小工具可单独使用。

<details>
<summary>对话、交付目标、团队分工与任务进度</summary>

**打开就能工作**　新对话只需要输入任务。电脑上点「项目文件夹」选目录，也可以[把文件夹拖到输入框](docs/folder-drop.md)。同一目录可以有多条对话，各自设置模型、思考强度和文件权限。项目文件写入后，点路径直接核对差异。助手还可以列出项目里的成品，供你直接另存或打包。参见[用一句话拿到文件](docs/chat-files.md)。

**一次补答**　可以把几项需要你决定的信息一起提交。有多次请求或工具的回复，点旁边的用时即可[按步骤回查](docs/task-time.md)。在输入框粘贴疑似凭据时，可以先遮挡再放进草稿。

**指定成果**　用 [`/goal`](docs/delivery-goal.md) 指定作品类型、文件或项目修改，设置模型请求上限。交付状态会核对实际结果。Windows 的交付卡在保存成功后可显示文件位置，修订和发送设备收在「更多」。

**保留草稿继续工作**　输入 `/` 选操作或技能，`Ctrl + /` 能在输入时搜索。用[常用组合](docs/accounts.md)一起切换模型方案、技能、思考强度和工作模式。选中一段回复可打开[侧聊](docs/side-chat.md)单独追问。长对话用 [`/compact`](docs/conversation-context.md) 在本机整理，展开用量可核对每次请求的上文范围。

**继续长任务**　重启后可核对[上次中断](docs/resume-tasks.md)的任务，查看未完成清单和需要核对的写入。按问题浏览[对话目录](docs/turn-outline.md)，找回文件和未完成步骤。新要求进入待发队列，可调序或取回。在合适的纯文字要求旁点「补充本轮」，让它随下一次模型请求一起发送。多步工作的[进度清单](docs/task-progress.md)可以将未完成的事项放回草稿。同一个项目的多条对话可以共用经核对的[文件夹约定](docs/folder-guides.md)。

**邀请团队**　用 `/team` 请两至四位成员分别回答，或在对话里让主模型提出[团队分工](docs/team-consult.md)并汇总。确认共同问题、模型方案和思考强度后再开始。在「常用」保存成员、模型与思考档位，套用时保留新问题。在回复里核对每个人的意见和用量。

**保留多个版本**　点问题旁的「从这里改写」，用新分支尝试不同方向。点顶栏标题切换，原问题和草稿都保留。需要引用其他讨论时，输入 @ 搜索[已有问答](docs/chat-quotes.md)，勾选具体段落后再提交。

**核对具体说法**　从回答菜单打开[交叉复核](docs/answer-review.md)，检查问答片段和调用次数。可以单独复算数字，也能再请另一名评审检查论证。勾选意见后回到原有草稿。

</details>

<details>
<summary>项目、权限与实用工具</summary>

**从项目对话定位源码**　可[点回复里的源码位置](docs/reply-links.md)直接进编程台，点「回到回复」看原消息。指定 .py 文件和函数名，可[查询保存版的定义与引用](docs/code-lookup.md)，跟随明确的导入和别名。JS 和 TS 项目也能在本机检查类型。

**项目权限和 Git**　随时点「只读」「先确认」或「直接改」。审批时还可点「本轮直接改」，只放行本次任务的项目文件写入。输入框旁显示当前分支，用 Ctrl+Shift+G 打开仓库。Windows 版[内置 Git](docs/git.md)，支持克隆、查看历史、管理分支、提交、获取、快进和推送。可以在对话里让助手代办，仓库变更需在原电脑核对。可以[按块暂存](docs/git-index.md)、[挑选历史差异](docs/git-review.md)交给助手，或用[独立工作树](docs/worktrees.md)处理任务，核对后把提交快进合回原分支。Windows 编程台内置[多标签本机终端](docs/terminal.md)。可选中一段报错，在终端里核对后加入原项目的助手草稿。

**在手机上随手记录**　首页可直达等待补答或确认的任务。安卓回复菜单支持[朗读](docs/android.md)，可暂停、调速和停止。拍照、选图、导入文件或录音。点「＋ → 离线口述」，把普通话直接转成可核对的草稿。一次可整理 20 张照片，逐张调整方向与顺序，在本机核对文字，再把需要的部分交给模型。可以[把问答做成分享图](docs/share-pictures.md)，先检查摘录与遮盖，再决定是否分享。跨设备时，从「任务」或「设备接力 → 查看任务」跟进另一台设备的工作。

**从材料直接做到成品**　回复里的表格可单独保存为 Excel，也能合并为多页工作簿。代码块可以直接审阅并写入当前项目。用「＋ → 本机处理 PDF」[排页和分卷](docs/pdf-plans.md)。在项目里输入 `@研究报告.pdf:2-4` 选取原页文字。支持联网查证的模型可在一次请求后制作带来源的文件，网页核对表可在本机单独生成。

**整理成品**　在文件卡点[「更多 → 整理文件」](docs/arrange-files.md)，可以从几轮回复选取需要的文件、改相对路径、核对网页静态引用，最后另存 ZIP 或审阅写入项目。

**把网页收进工具箱**　从「我的小工具」导入[活动分账](site/samples/split-tool.zip)和[答辩计时](site/samples/rehearse-tool.zip)。也可以点「更多 → 加入工具箱」保存对话里制作的离线网页、修订副本、切回早先版本。工具按设备与账号空间独立保存，详见[操作指南](docs/toolbox.md)。

**处理草稿图片**　点开[草稿里的图片](docs/materials.md)，可以先旋转、裁切、遮挡或本机识字，核对后只替换选中的这份附件。

工作簿里的[多表汇总](docs/stack-sheets.md)支持当前表格、其他作品和临时导入文件。Git 在本机可按[已审阅的暂存清单](docs/git-index.md)起草提交说明。

</details>

<details>
<summary>文献、论文和可编辑的 Office 成果</summary>

**核对原文**　点开交付文件可[按行跳转和跨页摘录](docs/text-reader.md)。从材料、研究矩阵或文稿引文回查 [PDF 原句](docs/pdf-evidence.md)，把选段和页码带回对话。

**引文和题录**　在文稿「自查」中[核对引文](docs/refproof.md)，对照每条来源的正文、脚注、原页和导出结果，自行选择需要更换来源的位置。

**论文图表**　打开[「自查 → 核对图表引用」](docs/crossrefs.md)，从正文对照同号图表，预览并逐处选择正确编号。

**检查导出**　可以让助手检查刚生成的 Office 作品，也可以在编辑器里点[「导出 → 检查导出」](docs/office-check.md)。检查在内存中生成默认导出文件并回读，遇到疑点可定位到相应文字、单元格或演示页。

**边看边改**　从演示、表格或 PDF 卡片进入「并排查看」。核对一页、引用几格，或从「只改本页」「只改选区」修改独立副本。新公式会检查直接和间接引用。参见[对话与作品](docs/chat-files.md)。

**把一组成果打包带走**　在「对话文件」选择多轮生成的文稿、表格、演示和网页，调整名称和顺序，核对 ZIP 内部目录。可选择保留讲者备注和附上摘要清单。下载[校园观察课堂资料](site/samples/campus-observation.zip)试用配套网页与 Excel，或查看[科研制图样例](site/samples/research-figures.zip)和[表格制图操作](docs/figures.md)。示例均使用模拟数据。

</details>

<details>
<summary>按需查看练习和可下载文件</summary>

**两份本机练习**　在编程工作台导入[每周阅读统计](site/samples/python-study.zip)，用内置 Python 执行相对导入，查看图表和 CSV 结果。也可以打开[活动制卡样张](site/samples/print-cards.zip)，用[名单制卡](docs/print-cards.md)制作自己的桌牌、胸牌和标签。

**直接打开示例**　[带公式的书市预算](site/samples/book-fair.xlsx)　·　[数字校对讲义](site/samples/lesson-notes.docx)　·　[静读时钟源码](site/samples/reading-clock.zip)。在对话里接着修改已有文件，逐页或逐项查看差异，单独保存修订副本。阅读[文稿版式](docs/word-delivery.md)、[演示设计](docs/presentation-designs.md)和[对话题录](docs/paper-cards.md)的操作说明。

**先用一份练习材料试试。** 在「练习材料」打开有导师批注的论文，核对建议，在「灵元工具」准备一份送审副本，或从表格生成答辩演示。也可以选择「服务站月报交付」，在一个可刷新的工作簿、[Word 简报](site/samples/service-brief.docx)和[五页演示](site/samples/service-review.pptx)之间核对同一组记录。从选材到导出都可以在本机完成。按 F1 或从设置打开离线手册。

可以先下载三份示例。打开[四页演示](site/samples/shared-notes.pptx)查看表格和讲者备注，在[读书会网页源码](site/samples/reading-club.zip)中编辑文字和样式，或用[服务站工作簿](site/samples/service-month.xlsx)练习复核数据。官网的[任务示例](https://tonkenbyg.com/lingyuan/#examples)可以复制相应的提问。

</details>

<details>
<summary>模板与项目的第一项任务</summary>

## 从一份任务单开始

在「技能市场 → 任务模板」里选一份模板，填入本次信息。也可以在自己的任务单上选中需要变化的文字，设成日期、数字、单选或文本框。要把常用文稿和任务固定在首页，在全局搜索里选中一条结果，按 Ctrl + D。

在[技能市场](docs/skills.md)找「名单核对专员」，点「填任务单」。加入两份练习名单，填好唯一编号和缺签处理要求，选 Word 文稿和 Excel 工作簿。点「核对计划」，先查看匹配结果，确认后再继续生成文件。每步的模型和分组可以不同。

在[项目空间](docs/projects.md)可以把已有对话、日程、常用资料和交付文件放到一起。从任务卡查看[计划、补答与进度](docs/task-plans.md)，完成后导出成果。登录灵元可用[分组与项目用量分析](docs/accounts.md)核对费用。

<table>
<tr><td width="50%"><img src="./site/media/projects.webp" alt="项目空间里的课题进展和里程碑"></td><td width="50%"><img src="./site/media/reading.webp" alt="多篇研读对照模拟论文，回查原文"></td></tr>
</table>

</details>

<details>
<summary>录音、文字稿和复习卡片</summary>

## 课堂录音与复习

在[录音整理](docs/listen.md)从本机音频开始，离线转写普通话、按时间回听，把会议待办带进日程。访谈稿、Word 纪要、Excel 行动表和字幕可以[按选段交付](docs/captions.md)。

[学习卡片](docs/study.md)支持选词填空、默写对照、四选一和中途继续。用 `/card-coach` 从材料制作可以自测的卡组，或在 20 份任务模板中选择「从课堂材料做复习卡」。

可[导入题库或制作课堂测验卷](docs/card-files.md)。给同学分享的卡组不带个人进度。自己换设备可以选[加密学习备份](docs/backup.md)，同时保留练习进度和同批文字稿的回查位置。

<table>
<tr><td width="50%"><img src="./site/media/voice.webp" alt="组会练习录音和人工校对后的文字稿"></td><td width="50%"><img src="./site/media/study.webp" alt="研究方法模拟小测的答案与复习间隔"></td></tr>
</table>

</details>

## 在两台设备之间继续工作

**同一个局域网**　电脑打开「设备接力」，点击「开始配对」。手机扫码，或手动填写地址、核对指纹并输入临时配对码。两端数字一致后在电脑确认。可以免账号使用。

**不同网络**　两端登录同一个灵元账号，分别开启账号连接，核对设备校验码并确认邀请。消息由客户端加密，通过独立的设备服务转发。

<details>
<summary>设备权限、手机材料、对话接力和返修</summary>

[跨设备返修](docs/return-review.md)允许只发送论文里的一节。手机可建立返修稿、编辑文字后交回原设备。电脑将发出时、本机现稿和对方回稿并列比较，按勾选内容合入。另存的返修单是明文，请妥善保管。

![对照返修稿，分别复核时间和人数的变动](./site/media/returnReview.webp)

<table>
<tr>
<td width="33%"><img src="./site/media/mobile-start.png" alt="灵元安卓工作台"></td>
<td width="33%"><img src="./site/media/mobileProgress.webp" alt="安卓端跟进电脑整理模拟观众反馈的进度"></td>
<td width="33%"><img src="./site/media/mobileTask.webp" alt="安卓端审核电脑准备创建的会议纪要"></td>
</tr>
</table>

**手机上的材料和演示**　Android 接收分享后可以追加到本机草稿。电脑放映时，可以临时邀请一台已在同一局域网配对的安卓手机[翻页和提词](docs/slide-remote.md)。

**任务同步**　手机能回复电脑任务，电脑也能接到手机对话。发文字和交办任务的输入分开保存，需要时可主动带入。可查看用量和进度、补充要求、取回排队中的消息、审核修改和停止任务。长对话可以分批取回历史。希望换设备执行时，选取要交接的片段，让对方新开独立任务。日程待办可以单独邀请另一台设备联动。

**设备权限**　新任务默认需接收方确认。按需取回最近对话、自动执行和代为审批需要分别授权。附件原件不会随对话自动转发。Android 可主动开启限时后台接力，通知栏可随时停止。原设备需保持运行，系统休眠、应用被关闭或网络中断都可能延迟收发。

**离开 Wi-Fi**　同一任务已通过两种连接同步时，手机可切到账号连接，带上未发送的文字。原通道里已经排队的要求仍按原路处理。解除配对后保留本机历史，失效的操作会从待审列表中移除。

**补充资料**　在远程任务的回复框点回形针，把表格、照片或文稿单独发回原设备。对方可以从原对话的「设备来件」打开、另存，或加到输入框，确认后再交给模型。

[配对与接力步骤](docs/devices.md) · [账号与费用](docs/accounts.md) · [准备对话材料](docs/materials.md) · [第一次使用](docs/getting-started.md)

</details>

## 科研、论文和日常办公

可以在[对话旁写文稿](docs/writing.md)，用 @ 选择[本机材料](docs/materials.md)，或先核算合计与完成率。汇报时用[透视报表](docs/pivot.md)回查明细，把文稿和表格编成[答辩证据页与讲稿](docs/defense.md)，或排成可输出单页 PDF 的[学术海报](docs/poster.md)。

<details>
<summary>论文及办公工作流与截图</summary>

![用模拟阅读空间记录排版学术展板](./site/media/poster.webp)

![论文、演示、工作簿和办公模板](./site/media/office.webp)

| 我想完成的工作 | 从这里开始 |
| --- | --- |
| 用数据做汇报 | 提供分类和单位，注明需要的[图表](docs/deck-finish.md)，再编辑结果中的数据表。 |
| 按名单套用 Word | 在[批量通知](docs/word-merge.md)选取模板，核对列、长编号和重复姓名，另存单份或多份可编辑文件。 |
| 修改研究路线图 | 把回答里的[流程图转为白板](docs/flowchart.md)，核对走向并导出 SVG、PNG。 |
| 核对两版公文 | [文字对照](docs/toolbox.md)检查日期、数量和否定词，逐处选择，导出核对清单。 |
| 汇总各班名单 | [多表汇总](docs/stack-sheets.md)按表头对齐不同列序，标明原始行号，不改原表。 |
| 核对报名与签到 | [双表核对](docs/match.md)按一个或多个字段匹配，先处理重号和冲突，再填入副本。 |
| 筛选文献 | [文献筛选](docs/screening.md)保留来源批次、题摘判断、全文排除理由和同伴复核。 |
| 分析问卷 | [本机问卷分析](docs/survey.md)支持反向题、排除行、题项分布、内部一致性与分类交叉表。 |
| 学位论文 | 从文稿排版读取校方 Word 样例，指定正文起点、前置页罗马数字、标题编号和三线表。提交前更新域、核对实际分页。 |
| 比对论文 | [多篇研读](docs/reading.md)将原文摘录和个人观点分开，按主题导出文稿或证据表。原文有变动时可重绑并重新确认。 |
| 纸表转录 | [随手扫描](docs/scan.md)在设备上识别表格，按格校正并转入工作簿。 |
| 开题与综述 | 在[知识库](docs/knowledge.md)筛选来源，核对题录和原始页码，建立综述矩阵。提问前选择摘录，从回答里的资料编号回查原文。 |
| 外文精读 | 在[双语精读](docs/bilingual.md)选择 PDF 页面或文稿段落，整理术语，人工校改，按需确认模型翻译批次。 |
| 论文送审 | 在[文稿](docs/studio.md)编辑公式、脚注、引文和导师批注，比较版本，导出 Word 与 LaTeX 源项目。[送审检查](docs/submission.md)可排查指定身份线索并另存 Word。 |
| 统计与复现 | [Python 实验室](docs/python.md)随包提供 Python、NumPy 和 pandas。选列后可在本机分析，查看排除记录和图表，保留复现资料。 |
| 表格与汇报 | 编辑工作簿、批量生成个性化通知、生成可编辑的 PPT 图表、写逐页讲稿并计时演练。 |
| 文件交付 | [扫描与遮挡](docs/scan.md)、[PDF 组卷](docs/pdf-assemble.md)、[可检索中文 PDF](docs/pdf-export.md)、[批量整理](docs/organize.md)和[资料加密备份](docs/backup.md)。 |

办公导入以可编辑内容为主。复杂分页、原始公式、宏和动画可能变化，请保留原件。论文匿名、引文、统计解释和图中信息需要人工复核。

<details>
<summary>查看论文排版和用量分析的工作界面</summary>

![按章节设置前置页、目录和正文](./site/media/thesisLayout.webp)

![演示数据中的分组和项目用量](./site/media/accountAnalysis.webp)

</details>

</details>

## 编程与创作

- [编程助手](docs/coding.md)支持项目沙盒和 Windows 本机目录。可以按路径筛选、翻页查找、读取长行，再把多文件选区、Git 差异和诊断位置加入草稿。可[查询 JS 和 TS 的定义、引用与类型诊断](docs/code-lookup.md)，点结果直接打开本机文件。[网页自检](docs/layout-check.md)可按手机和桌面宽度检查保存版 HTML 与 CSS。命令与仓库操作另行核对。内置 Python、JS 和 TS 隔离运行器，已有项目的完整构建仍可能需要其工具链。
- [三维工坊](docs/creative.md)支持曲线造型、阵列、网格检查、材质与部件动画。用 `.ly3d` 保留编辑工程，`.motion.glb` 交付动作，普通 GLB 和 OBJ 交付静态网格。[在线体验](https://tonkenbyg.com/lingyuan/workshop.html)或[下载四件原创作品和离线播放器](https://tonkenbyg.com/lingyuan/workshop/lingyuan-workshop.zip)。
- [技能市场](docs/skills.md)内置 52 项技能和 20 份任务模板，另有 156 项可选扩展、29 个专题包与 16 份带练习的扩展模板。可直接用 `/` 选择专业科研团队、专业办公文员、三维建模等角色。支持个人 `SKILL.md`、多步工作流和多模型协作。
- [灵元课堂](docs/classroom.md)支持断网作答，学生导出答题卡，教师最多一次汇总 30 份到 Excel。另附 8 页学生练习册、4 页教师核对要点和 16 份任务模板。[学生包](https://tonkenbyg.com/lingyuan/classroom/Lingyuan-Classroom-Student.zip) · [教师包](https://tonkenbyg.com/lingyuan/classroom/Lingyuan-Classroom-Teacher.zip)

<details>
<summary>阅读代码、调试网页、创建和拆解三维模型</summary>

[部件拆解与复装](docs/explode.md)可按步骤联动多个部件，从同一份编排导出 GLB、Excel 清单、编号图和逐步图解。[在浏览器试拆原创引航灯](https://tonkenbyg.com/lingyuan/workshop.html#explode)。

![霁火引航灯的分步拆解与编号](./site/media/parts.webp)

[响应式调试预览](docs/preview.md)支持手机、平板、桌面和自定视口。可从页面元素回到源码，核对布局与改动草稿，帮助排查横向溢出、字号和交互问题。

用 F12 跳到定义、Shift + F12 查引用、F2 预览跨文件改名。Ctrl + Alt + H 可以查看文件时间线并选择片段还原。Windows 可在项目名旁打开 Git，查看本地变更和远程状态。需要签名、钩子或自定义过滤器的操作，请遵守仓库原有流程。

<table>
<tr><td width="50%"><img src="./site/media/code.webp" alt="编程工作台实时预览内置网页示例"></td><td width="50%"><img src="./site/media/creative.webp" alt="原创雾航补给台和关键帧轨道"></td></tr>
</table>

</details>

## 灵元账号

在[方案复盘](docs/route-review.md)按项目找用过的方案，对照同型号和相近输入输出量的历史请求。可回看分组与账单。这里只统计能核实的最终答复，耗时包含网络和上游等待。

使用站点登录窗口或个人访问令牌。选择分组、模型、协议和 API 令牌后保存为方案。可以给项目或某条对话单独固定方案。使用记录支持分组比价、逐轮回执、站点明细、预算提醒与按项目核对。模型请求由对应服务计费，团队、翻译和工作流可能产生多次请求。

## 开发与部署

使用 Node.js 24.4 或更高的 24.x 版本和 npm。首次构建需要联网拉取锁定依赖与经过校验的资源。Windows 打包时会在系统临时目录新建工作副本，结束后自动释放。空间紧张时可给本次构建指定其他磁盘上的 `TEMP` 和 `TMP`。

```sh
npm ci
npm run types
npm run build
npm start
```

- Windows x64 安装依赖后直接运行 `npm run build:win` 生成安装程序、免安装 ZIP 和离线指南，或用 `npm run build:dir` 仅生成可运行目录。首次打包自动获取指定版本的 Electron，无需先启动工作台。安装版及免安装版尚未做 Windows 代码签名。
- [打包与离线校验](docs/releases.md)说明如何核对签名清单和整套发布文件。只想检查一个下载文件时，可以使用下载页或工作台内的文件校验。
- Android 构建和签名见 [Android 文档](docs/android.md)。签名配置、发布密钥和个人令牌保存在仓库外。
- [工具服务（MCP）](docs/mcp.md)可在对话里输入 `/mcp` 打开。选用公开手册、技能检索或自己的服务，调用前可核对接收方和参数。[部署公开查询服务](services/mcp/README.md)。
- [跨网接力服务](services/link/README.md)在 Docker 中运行，仅通过 New API 身份接口验证账号，不需要数据库口令或管理员令牌。
- [三维体验页](docs/workshop.md)部署前运行 `npm run workshop:build` 和 `npm run workshop:check`。下载校验脚本可用 `npm run build:checker` 重建。
- 使用 Git 标签复现指定版本。主分支可能包含后续改动。[产品调研](docs/research.md) · [视觉素材](docs/art.md) · [十份练习材料](https://tonkenbyg.com/lingyuan/samples.html)

灵元应用代码采用 [MIT 许可证](LICENSE)，依赖遵循各自的许可。截图与练习采用演示资料。提交[问题反馈](https://github.com/jbp201/lingyuan/issues)时请提供版本、平台和可复现步骤，并移除个人信息、凭据和文件路径。
