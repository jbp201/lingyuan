const repo='https://github.com/jbp201/lingyuan'
const $=(q)=>document.querySelector(q)
const reference=(title,url,style)=>{
  const a=document.createElement('a')
  a.href=url;a.textContent=title;a.rel='noreferrer'
  if(style)a.className=style
  return a
}
const examples={
  deepOutput:{"title":"给长代码和思考\n留出空间。","text":"DeepSeek 执行任务默认用 128K。打开「管理模型 → 模型设置」，可以为这套方案单独调整上限。","type":"DeepSeek　输出上限　思考","alt":"在 DeepSeek 模型设置中选择每次输出上限 384K","article":"accounts","asset":"deepseek-output.png"},
  toolService:{"title":"这条消息，\n用哪些工具？","text":"输入 /mcp 选择服务，勾选需要的工具。下一条任务结束后，工具自动取消选用。","type":"MCP　手册　技能","alt":"灵元工具服务里选中查询灵元手册，保留查找技能为未选","article":"mcp","asset":"service-choice.png"},
  checkTool:{"title":"调用前，\n先看发给谁。","text":"核对这次请求的工具、地址和参数。点「允许本次操作」才会发出查询。","type":"MCP　确认　调用","alt":"手册查询的确认卡显示工具名、接收地址和查询关键词","article":"mcp","asset":"service-review.png"},
  perMember:{"title":"一个共同问题，\n按成员分配任务。","text":"每个人都能看到共同问题，各自只收到自己的任务。发送前可查看每人用的模型和内容。","type":"团队　协作　分工","alt":"在对话里为起草与复核分配两项工作","article":"team-consult","asset":"assign-tasks.png"},
  sendNext:{"title":"暂停之后，\n可以只发下一条。","text":"输入框为空时点播放图标，第一条发出后其他消息继续等待。点「继续全部」会按顺序发送。","type":"队列　暂停　继续","alt":"停止正在执行的任务后保留两条消息，点下一条单独发送","article":"chat-files","asset":"send-next-only.png"},
  fileGroup:{"title":"四份文件，\n一次核对。","text":"模型在同一步请求多份文件时，灵元能同时读取。展开操作记录可查看文件名。","type":"并行　文件　工具调用","alt":"打开项目文件夹，同时读取四份周报数据","article":"coding","asset":"read-project-group.png"},
  keepRecent:{"title":"整理旧消息，\n保留最近的问答。","text":"在本机核对摘录和保留的原文。最近几轮与摘录分开，旧附件不自动带入。","type":"摘录　上下文　原文","alt":"整理较早消息，保留最后两轮问答","article":"conversation-context","asset":"recent-context.png"},
  modelBudget:{"title":"为常用模型\n单独设置上限。","text":"修改显示名称、上下文预算和每次生成的上限。留空由灵元自动分配。","type":"模型　输出上限　设置","alt":"调整 DeepSeek Flash 的显示名称和上限","article":"accounts","asset":"saved-model-settings.png"},
  findSteps:{"title":"查找对话中的\n工具调用","text":"在「对话」里选「工具调用」。点搜索结果，回到当时的操作。","type":"查找　模型　技能","alt":"按操作摘要和工具名称查找原对话","article":"getting-started","asset":"find-model-step.png"},
  mergeDrafts:{"title":"同一处改了两次，\n自己选保留哪版。","text":"文件在别处改过时，可对照草稿和磁盘上的内容。更新草稿后，保存才会改写文件。","type":"文件　合并　冲突","alt":"项目侧栏比较两份对同一行代码的修改","article":"project-preview","asset":"merge-project-draft.png"},
  resumeMobile:{"title":"手机上的草稿，\n点一下继续写。","text":"未发的消息和附件可从首页恢复。要找更早的内容，点右侧的「草稿」。","type":"手机　草稿　附件","alt":"手机首页的继续编辑和草稿箱入口","article":"getting-started","asset":"resume-mobile-draft.png"},
  apiFlash:{"title":"粘贴密钥，\n连接 DeepSeek。","text":"从输入框打开「添加 API」，默认使用 deepseek-flash。已有模型时，点模型名即可添加。","type":"API　密钥　模型","alt":"新对话的 DeepSeek API 设置，默认 deepseek-flash","article":"accounts","asset":"direct-deepseek-api.png"},
  customProvider:{"title":"填好地址，\n选择模型。","text":"选择服务商使用的协议，读取可用模型。没有返回列表时，也可以直接填写模型 ID。","type":"自定义　协议　接口","alt":"手机深色模式下的自定义 API 表单","article":"accounts","asset":"custom-api-select.png"},
  coastRide:{"title":"从一句话，\n画到会动的作品。","text":"这是用 Astra 实测生成的 SVG 画面。打开文件预览可以暂停、定位和查看源码。确认后再决定是否写入当前项目。","type":"SVG　动画　鹈鹕","alt":"白鹈鹕系着红围巾骑车经过海岸，截自灵元生成的 SVG 动画","article":"svg-animation","asset":"coast-ride.png"},
  compactTalk:{"title":"常用的操作，\n就在手边。","text":"置顶、未读、归档在顶部。选择设备与隐私可交接任务，展开导出与副本可保留记录。","type":"菜单　接力　归档","alt":"手机浅色主题下的对话菜单，置顶、标为未读、归档三项并列","article":"turn-outline","asset":"compact-conversation.png"},
  freshTurn:{"title":"临时问一句，\n接着原话题。","text":"输入 /fresh 再写问题。自动上文跳过这轮，下一次恢复原范围。记录保留，设备同步设置不变。","type":"问答　上文　上下文","alt":"手机对话输入框显示本轮不带上文，可以直接取消","article":"conversation-context","asset":"fresh-question.png"},
  focusParagraph:{"title":"核对完变化，\n回到那一行。","text":"从对照页定位现稿，手机先显示行号。需要改动时点编辑，键盘再弹出。","type":"文稿　行号　定位","alt":"触屏文稿编辑器底部显示已定位到第 3 行","article":"manuscript-diff","asset":"paper-arrival.png"},
  chooseTarget:{"title":"说出要办的事，\n再选操作窗口。","text":"需要在电脑上查看或填表时，可以从草稿选择窗口。先在本机核对目标和范围，准备好再发送。","type":"Windows　选窗　填表","alt":"在灵元 Windows 版选择独立的阅读活动登记窗口","article":"computer","asset":"select-window-local.png"},
  goalZip:{"title":"这次生成的文件，\n一起另存。","text":"勾选本轮需要的文件，打成一个 ZIP。原附件、对话和之前的作品留在原位。","type":"压缩　另存　ZIP","alt":"在手机深色模式里核对本轮四份文件","article":"delivery-goal","asset":"goal-package.png"},
  importVersion:{"title":"手里的旧稿，\n直接拿来对照。","text":"在科研办公打开现稿，点「灵元工具 → 对照旧稿」。选已有作品或导入文件，保留原件。","type":"Word　正文　版本","alt":"在科研办公直接选择 DOCX、TXT 或 Markdown 作为旧稿","article":"manuscript-diff","asset":"revision-import.png"},
  compareBefore:{"title":"哪个数变了，\n点回原表查看。","text":"沿用自己的编号，核对每组新增、缺少和变化。点旧表或现表的数值可直接定位，结果也能另存 XLSX。","type":"编号　表格　变化","alt":"手机上按编号对照两份班级人数表 B2 单元格","article":"sheet-diff","asset":"local-sheet-compare.png"},
  offerBundle:{"title":"一份要求，\n几种交付格式。","text":"在对话里写清要做的几份材料，点「按清单交付」核对格式和请求上限。也可以照常发送。","type":"Word　Excel　PPT","alt":"输入框里出现三份文件的清单入口","article":"delivery-goal","asset":"office-bundle-entry.png"},
  bundleOptions:{"title":"先选要交的，\n再逐项核对。","text":"可以选择两到四种格式。不想再提醒模型补做时，关掉「补齐缺少的文件」。","type":"文件　文档　清单","alt":"手机的交付目标勾选 Word、Excel 和 PPT","article":"delivery-goal","asset":"office-bundle-choose.png"},
  trackedWord:{"title":"两版文稿，\n一份修订副本。","text":"对照旧稿后，导出可在 Word 中逐条接受或拒绝的文字修订。副本保留删文，分享前请核对。","type":"文档　修改　审阅","alt":"文稿副本列出两个版本，显示核对结果和删文提醒","article":"manuscript-diff","asset":"tracked-word.png"},
  markLater:{"title":"稍后再看，\n留个提醒。","text":"在对话选项中标为未读。切回应用或翻看旧消息时，手动标记会保留到下次进入并看到新回复。","type":"消息　任务　未读","alt":"对话选项中可以直接标为未读","article":"turn-outline","asset":"read-later-mark.png"},
  effortOnce:{"title":"只给下一条，\n换个思考档位。","text":"在对话或项目助手里选「仅下一条」和所需档位。发送或排队后恢复原来的设置。","type":"单次　模型　队列","alt":"思考强度面板提示本次发送或排队后恢复深入档位","article":"accounts","asset":"effort-once.png"},
  moduleCheck:{"title":"给函数几组输入，\n逐例核对结果。","text":"选择 JavaScript 或 TypeScript 的命名导出，检查参数数组和预期值。可先核对草稿，无需改动项目原文件。","type":"编程　函数　用例","alt":"阅读积分函数的三组参数与预期值","article":"module-cases","asset":"module-check.png"},
  checkReplay:{"title":"改好后，\n用原来的条件再试。","text":"在运行记录里选择「核对后复测」。展开结果可以看本机收到的值。原来的记录单独保留。","type":"草稿　复测　结果","alt":"窄屏下本机用例新草稿三例通过，原有两例通过","article":"module-cases","asset":"module-replay.png"},
  migrateChats:{"title":"带上想继续的，\n保留原来的。","text":"选择 DeepSeek 或 ChatGPT 导出文件。在本机按标题或正文搜索、勾选，新的记录以独立副本保存。","type":"历史　迁移　预览","alt":"ChatGPT 的对话导出分片在灵元里合并为三条可选记录","article":"import-chats","asset":"import-conversations.png"},
  mobileArchive:{"title":"翻到那次讨论，\n再决定要不要带走。","text":"导入之前点标题阅读当前分支的问答。默认不带上文，可以在继续提问前自己切换范围。","type":"手机　迁移　旧问答","alt":"手机在导入前预览阅读课活动安排的四条合成问答","article":"import-chats","asset":"read-transcript.png"},
  marketMotion:{"title":"选好动画师，\n描述你想看的动作。","text":"在技能市场按名称或类别选择。输入框输入 /svg-animator 也能直接带入，确认发送后才开始生成。","type":"动画　绘制　技能","alt":"手机上搜索 SVG 动画师，显示对应专题和直接安装入口","article":"skills","asset":"find-svg-artist.png"},
  editableGrid:{"title":"做成一页演示，\n数字还能改。","text":"按表格结构保留列名与数据。原始文字含竖线时可检查旧版式，确认后再修订。","type":"简报　演示　表格","alt":"在旧书新读演示中编辑第 2 页的本周数据表","article":"slide-composition","asset":"editable-slide-table.png"},
  selectFields:{"title":"同一页的几项，\n看清再填。","text":"电脑上核对目标窗口和每一个新值。取消勾选不改的栏位，一次只批准当前所选内容。","type":"窗口　填表　核对","alt":"同页表单确认卡四个字段中勾选三个，保留原地点","article":"computer","asset":"review-form-fields.png"},
  fixedBrief:{"title":"这条对话，\n记住这几件事。","text":"在对话上下文中写下目标和用词，发送时作为背景。可在本机查看、编辑和清除。","type":"上文　要点　范围","alt":"对话要点编辑器里保存北馆代号与清单要求","article":"conversation-context","asset":"thread-brief.png"},
  taskCodeSpot:{"title":"从失败记录，\n回到报错那一行。","text":"打开项目测试报告的位置，核对当前保存版。进入编程台后点「回到回复」继续处理。","type":"测试　位置　版本","alt":"测试记录中的 TypeScript 诊断定位到 weekly.ts 第五行","article":"project-tasks","asset":"check-location.png"},
  devicePick:{"title":"只把勾选的，\n送到另一端。","text":"用关键词找到对话，点「已选」核对名单与接收设备。取消勾选不会删除原对话。","type":"设备　接力　同步","alt":"手机上核对准备同步到实验室电脑的两条任务","article":"devices","asset":"check-selected.png"},
  runChecks:{"title":"改完之后，\n跑项目自己的测试。","text":"在 Windows 的编程台选测试、构建和类型检查。核对脚本后再执行，退出码和测试统计直接显示在输出里。","type":"项目　测试　退出码","alt":"阅读周报的编程台执行 npm 测试，显示三项通过、零项失败","article":"project-tasks","asset":"project-check-result.png"},
  paperCompare:{"title":"同一幅插图，\n数据改过吗？","text":"在现稿中选择本机另一份文稿。并排核对原图、题录和文字变化，定位到需要修改的那一处。","type":"文稿　旧稿　图表","alt":"两版课题报告并排显示南区数据从四十二变为四十六","article":"manuscript-diff","asset":"manuscript-pictures.png"},
  sheetVersions:{"title":"清单换了列，\n也能按编号比。","text":"选择工作表和编号，列顺序有变化时先核对字段。查看公式原文、内容和类型变化，另存清单。","type":"表格　版本　公式","alt":"两版课程清单按编号配对后比较原公式和保存位置","article":"sheet-diff","asset":"saved-sheet-compare.png"},
  photoPages:{"title":"多拍了几张，\n先翻看再选。","text":"在大图上左右滑动检查每一页。调好方向和顺序，按勾选加入草稿，确认后再发送。","type":"手机　照片　选择","alt":"手机照片面板翻到阅览记录的第二张，画面和选取按钮分开显示","article":"materials","asset":"swipe-photos.png"},
  sourcePassage:{"title":"引用一句话，\n回到它的上下文。","text":"给长文件开启按需查阅，模型先读开头，再查找关键词。在回复里打开实际返回的片段，核对行列和对应原句。","type":"附件　引文　定位","alt":"阅读器在校园阅览区观察记录的文字副本里标出数据处理段落","article":"materials","asset":"study-location.png"},
  testPage:{"title":"刚做好的网页，\n按钮能用吗？","text":"在电脑上核对本轮网页副本和测试步骤。确认后在隔离页面填入数字、点击按钮、检查结果。本机可复验。","type":"网页　运行　核对","alt":"阅读时长网页经过本机复核，输入三十，点击计算，结果为二百一十分钟","article":"page-check","asset":"checked-web.png"},
  citationChanges:{"title":"段落变简洁了，\n脚注还在吗？","text":"修订文稿前，对比引文、脚注和插图标记。涉及变动时由本人在原设备逐项看清，再决定是否创建副本。","type":"论文　引文　脚注","alt":"文稿修订前显示三项标记变化，原文和修改后文字并排","article":"office-check","asset":"review-citations.png"},
  formulaImpact:{"title":"改一个数字，\n先看会影响哪些公式。","text":"修订表格时，提前查看原来正常的公式是否会出错。超出本机检查范围时会提示，保存后仍可回查。","type":"工作簿　公式　引用","alt":"将 C2 改为零之前，提示两张表里的公式会除以零","article":"office-check","asset":"formula-impact.png"},
  reflowDeck:{"title":"表格太长，\n按完整的行续到下一页。","text":"修订整份演示时，长内容可按原段或表格行拆开。预览会列出续排页数，你可以对照原件再决定。","type":"PPT　表格　排版","alt":"演示修订预览中对照原来第四页与修订后第十页的表格","article":"office-check","asset":"slide-reflow.png"},
  folderSwitch:{"title":"同一个项目，\n接着上次做。","text":"侧栏收起时点击文件夹，继续已有对话或在同一目录开始新任务。按 Ctrl+B 展开完整侧栏。","type":"项目　文件夹　切换","alt":"紧凑侧栏中弹出课程资料整理目录及多条对话，右侧保留原草稿","article":"coding","asset":"folder-switch.png"},
  inReach:{"title":"拍一张图，\n接着提问。","text":"在安卓首页，从输入框上方选择拍照、相册、文件或录音。核对材料再发送。最近的工作仍然可以直接打开。","type":"安卓　拍照　录音","alt":"手机的四个采集入口紧贴输入框，顶部保留三条已有对话","article":"getting-started","asset":"phone-reach.png"},
  stepAnimation:{"title":"动画的这一秒，\n能停下来细看。","text":"在 SVG 预览里打开检查。选一段循环播放，也可以点四个时点或逐帧核对。发现问题后回到原对话准备修订。","type":"SVG　逐帧　修订","alt":"动画预览暂停在海边骑车的鹈鹕，下方对照四个取样时点","article":"svg-animation","asset":"step-animated-svg.png"},
  windowSignal:{"title":"点了保存，\n有没有新提示？","text":"在操作前核对按钮和要观察的状态栏。操作后可查提示是否变化。文件是否写入成功，仍需回到目标应用确认。","type":"电脑操作　核对　提示","alt":"核对保存版式的按钮和状态栏位置，为本次查看与操作决定是否批准","article":"computer","asset":"action-signal.png"},
  inSource:{"title":"从一行代码，\n找到所属方法。","text":"在编程台查看哪些文件直接引用了当前模块。输入行号定位附近的声明，再按范围读取需要的代码。","type":"编程　结构　引用","alt":"在项目结构里查看 TypeScript 函数所在行和建议读取范围","article":"code-map","asset":"function-scope.png"},
  imageScope:{"title":"只给模型看，\n你选中的那一块。","text":"在本机检查文件和接收模型，裁切或遮住敏感内容。确认的图片副本只随下一次模型请求发送。","type":"项目　图片　遮挡","alt":"电脑端查看路线图，遮住中间的标注，等待确认是否提供这份副本","article":"project-images","asset":"review-project-pic.png"},
  afterEdit:{"title":"保存之后，\n直接跳到出错处。","text":"项目助手写入后，会在本机检查小份源码和配置。查看变更时点行列号就能定位。语法问题和写入结果分别记录。","type":"代码　语法　定位","alt":"三份文件已写入，TypeScript 的第一行第二十列有语法提示","article":"coding","asset":"edit-syntax.png"},
  retryPhone:{"title":"带了哪些附件，\n点重发前一眼看清。","text":"安卓会列出原要求、文件名、联网情况和当前方案。可选择重新编辑，或取消并返回原来的位置。","type":"手机　重试　附件","alt":"安卓用户准备重发读书会问题，可以看到两份附件与联网提示","article":"chat-files","asset":"phone-retry-check.png"},
  motionLayers:{"title":"看到画面，再接着画。","text":"独立 SVG 动画可以分层生成。预览时暂停、拖动时间或放大检查。遇到中断，可把已保留的画面放回输入框继续绘制。","type":"SVG　动画　续绘","alt":"在预览中暂停鹈鹕骑自行车的 SVG 动画，检查踏板和车轮的位置","article":"svg-animation","asset":"motion-layers.png"},
  editBeside:{"title":"在对话旁边，\n直接改这一行。","text":"打开项目文件就能编辑。侧栏与编程台共用草稿，保存前可查看差异。磁盘版本变化时，先核对再保存。","type":"代码　草稿　保存","alt":"项目侧栏编辑计分脚本，未保存状态与文件名同时可见","article":"project-preview","asset":"edit-beside-chat.png"},
  formNext:{"title":"把内容填进正确的字段。","text":"Windows 版在操作前显示目标位置和拟填写内容。同页多个字段可以共用刚核对过的控件位置，每次写入都能单独决定。","type":"窗口　位置　确认","alt":"电脑操作确认卡标出课程活动地点的输入框位置和准备填写的文字","article":"computer","asset":"confirm-field.png"},
  longContext:{"title":"前面的要求，\n这一轮带上了吗？","text":"在「请求回查」里看每次调用实际带了哪些资料。长任务可以只带已完成的交付回执，为补充要求和新资料留出空间。","type":"补充　回执　上下文","alt":"本机测试中第四次请求保留一次补充，文件交付只带回执","article":"conversation-context","asset":"keep-confirmed.png"},
  arrangeInput:{"title":"发出去之前，\n先把文件排好。","text":"在 Android 点附件数量，查看名称、大小和顺序。点序号换位置，取消勾选就能一起移除多份。","type":"图片　排序　分享","alt":"安卓深色界面的整理附件清单，六份材料勾选保留五份","article":"materials","asset":"phone-attachments-order.png"},
  checkAngles:{"title":"角度与投影，\n算完还能继续改。","text":"本机核算支持角度、弧度、三角函数、指数和对数。把结果转入工作簿，在 Excel 里保留可编辑的公式。","type":"科学计算　公式　Excel","alt":"使用本机核算得到连杆方向角、横向投影和纵向投影","article":"materials","asset":"scientific-math.png"},
  suggestSkills:{"title":"写下要做的事，\n再挑一个合适的技能。","text":"灵元从当前文字里找相关技能。可以自己选，也能用 /匹配 自动选用公开方法。点回复上的技能名核对本次做法。","type":"技能　草稿　任务","alt":"差旅报销任务匹配报销材料整理员、Excel 表格专家和公式稽核员","article":"skills","asset":"choose-by-draft.png"},
  stackTables:{"title":"各部门交来的表，\n对齐后再合并。","text":"按表头合并明细，列的顺序可以不同。核对来源、原始行号和重复项，确认后另建工作簿。","type":"表头　查重　来源","alt":"把三个部门上报的打印、复印、会议和设备支出合到月报明细中","article":"stack-sheets","asset":"consolidate-sheets.png"},
  recallProject:{"title":"上次定的尺寸，\n只引用那一句。","text":"明确请助手参考项目以前的对话。先在本机筛选，调整范围后只发送勾选的片段。","type":"对话　片段　回查","alt":"选取海报印刷的尺寸，其他打样信息未选","article":"project-recall","asset":"recall-project.png"},
  recentFiles:{"title":"看完数据，\n切回刚才那行代码。","text":"在同一侧栏的文件间来回切换，记住选区、搜索结果和阅读位置。文件更新后重新核对版本。","type":"文件　定位　切换","alt":"从研究说明和回收记录返回 Python 的个人均分函数","article":"project-preview","asset":"read-project-tabs.png"},
  stageNote:{"title":"核对完暂存区，\n顺手写好提交说明。","text":"根据本机暂存文件的路径和变更类型起草标题与正文。保留已经手写的内容，提交仍须单独确认。","type":"Git　暂存　说明","alt":"Windows 仓库提交界面按三项暂存变更填入可修改的说明","article":"git-index","asset":"staged-note.png"},
  scaleTools:{"title":"在对话里做好，\n带到工具箱反复用。","text":"将制作好的离线网页加入「我的小工具」。调节显示比例或展开使用，方便看全输入框和计算结果。","type":"小工具　缩放　离线","alt":"课堂出勤核算小工具以 80% 展开，40 人实到 27 人，缺席 13 人","article":"toolbox","asset":"expand-pocket-tool.png"},
  answerSet:{"title":"对象、内容和地点，\n一次说清。","text":"需要你决定的相关信息可以放进同一张卡。先选或写下一部分，回来再补充。点击回答后任务才会继续。","type":"单选　多选　补充","alt":"一次补充读书会通知对象、通知内容和集合地点","article":"getting-started","asset":"questions-in-one.png"},
  openAtLine:{"title":"从回答点进源码，\n看完回到原处。","text":"点击核对过的路径就能看到对应行。项目或版本变化时会停下来，未保存的草稿留在原处。","type":"源码　定位　返回","alt":"打开平均数函数的定义，右侧保留项目助手和同一次回答","article":"reply-links","asset":"reply-go-to-line.png"},
  checkRefs:{"title":"这句话的来源，\n和文后书目对得上吗？","text":"从正文、表格或脚注追到对应的题录，按需核对 PDF 原页。检查 Word 中的标记与书目顺序。图中使用合成题录。","type":"题录　正文　导出","alt":"检查模拟论文中的三条参考文献，逐处核实正文和脚注","article":"refproof","asset":"cited-sources.png"},
  timeDetail:{"title":"时间花在了哪一步，\n点开就知道。","text":"点回复旁的用时，分开查看模型请求、准备与确认、实际操作。展开一条工具记录，还能回到任务原处。","type":"时间　回执　用量","alt":"合成测试中，读书会清单有三次模型请求和三次工具调用，最长的是第二次请求","article":"task-time","asset":"reply-activity.png"},
  pasteCheck:{"title":"粘贴前，\n先遮住敏感值。","text":"识别到部分常见的密钥格式时，可以只粘贴遮挡后的文字。检查在本机完成，剪贴板仍保留原内容。","type":"剪贴板　凭据　核对","alt":"在输入框核对一段含有模拟令牌的配置信息，令牌已被遮挡","article":"accounts","asset":"review-paste.png"},
  assembleFiles:{"title":"几轮对话的文件，\n合成一份能用的网页。","text":"从同一段对话选入口、脚本和样式。核对静态路径提示，选定要保留的版本，再下载 ZIP 或审阅写入项目。","type":"文件整理　网页引用","alt":"开放日网页整理副本中的样式文件路径与网页引用不一致，可手动改名","article":"arrange-files","asset":"combine-deliveries.png"},
  sourcePicture:{"title":"图片先遮好，\n再发给模型。","text":"点草稿里的图片，裁切、旋转、遮挡或识字。确认图片或文字后，只替换当前附件，原图还在。","type":"裁切　遮挡　识字","alt":"在对话草稿中遮住读书会物资登记表的内部编号","article":"materials","asset":"draft-picture-check.png"},
  reviewCaption:{"title":"两张表都叫表 1，\n先看内容再改。","text":"从正文原句展开候选，在这里查看图片或表格。多处引用可以一起核对、预览再修改，也能一次撤销。","type":"论文　题注　引用","alt":"两条表题均为表 1，展开第二组照度表核对正文所指","article":"crossrefs","asset":"caption-proof.png"},
  reuseTeam:{"title":"熟悉的分工，\n换个问题继续用。","text":"保存常用成员、模型和思考档位，套用时保留手头的新问题。确认前可分别调整本次分工。","type":"团队　模型　思考","alt":"选择已保存的开题双人复核组合，保留本次问卷问题","article":"team-consult","asset":"saved-teams.png"},
  setOutput:{"title":"先定要交的成果，\n再看实际回执。","text":"用 /goal 选择作品、可下载文件或项目改动。可指定文件名和模型请求上限。勾选补做时，如果只收到文字且条件允许，灵元会再尝试一次。","type":"选择格式　请求上限","alt":"在输入框选择可下载文件，指定名称为安排.md","article":"delivery-goal","asset":"delivery-target.png"},
  auditExport:{"title":"合计漏了一行，\n从提醒回到原格。","text":"本机读取实际导出结果，核对公式和缓存。点击提醒旁的「定位」回到相应位置。Word 和演示也能核对导出内容。","type":"图表　公式　排版","alt":"读书会工作簿导出检查里提醒第 1 表 D5 的合计范围可能漏掉一行","article":"office-check","asset":"office-results.png"},
  resumeWork:{"title":"回到中断处，\n先看做到了哪一步。","text":"重新打开灵元，在一处找回上次中断的工作。核对完成记录、失效审批和待发消息，再决定从哪一步继续。","type":"本机记录　接续任务","alt":"两条中断任务各自显示原来的进度和待确认事项","article":"resume-tasks","asset":"recover-thread.png"},
  savedLocal:{"title":"文件保存好了，\n直接找到那一份。","text":"在 Windows 里点「显示位置」，选中刚保存的文件。修订、发给设备和编程台打开副本等操作收在「更多」。","type":"保存　查看　定位","alt":"课程材料打包保存后在交付卡片中显示位置","article":"chat-files","asset":"open-save-folder.png"},
  teamReview:{"title":"同一个问题，\n请几位成员独立看。","text":"输入 /team 直接邀请成员，或在对话里让主模型先拟分工。可以改共同问题、选角色，给每位成员单独选分组、模型方案和思考强度。","type":"选择成员　核对费用","alt":"分别为证据审阅与方法审查选择模型和思考档位","article":"team-consult","asset":"consult-members.png"},
  teamResults:{"title":"看到结论，\n也能核对不同意见。","text":"在原对话点成员名字切换回答。需要其中一份就引用到草稿，需要逐位追问或综合成稿就点「继续协作」。","type":"成员意见　回执","alt":"在同一条研究讨论中对照证据、方法和汇总结论","article":"team-consult","asset":"consult-opinions.png"},
  readSegments:{"title":"从长文里，\n挑出要用的几段。","text":"按关键词或行号找到需要的文字。把分散的段落合到一起，选择是否附出处，复制或放进下一次提问。","type":"查找　摘录　引用","alt":"在会场交接文档中选择设备准备与散场交接两个段落","article":"text-reader","asset":"pick-paragraphs.png"},
  pdfQuote:{"title":"从研究笔记，\n翻回原文那一句。","text":"从材料、研究矩阵或引文点开出处，在 PDF 原页看上下文。同一句出现多次又缺少确切位置时，先核对候选。","type":"原文　核对　引用","alt":"回到模拟课堂签到记录原页，核对重复签到的统计口径","article":"pdf-evidence","asset":"verify-page-quote.png"},
  readyFiles:{"title":"成果就在回复里，\n一份或整组带走。","text":"助手可列出项目中已经保存的文件。单独另存，或者按目录结构打包为 ZIP。文件内容不随交付回执发给模型。","type":"版本核对　另存　打包","alt":"从只读项目中另存课程文稿、签到 CSV 和说明文件","article":"coding","asset":"verified-outputs.png"},
  joinTurn:{"title":"补充一句，\n接着当前任务做。","text":"点「补充本轮」，在下一次模型请求前带入文字。若这一轮已经结束，队列会保留内容并暂停。","type":"任务队列　插话","alt":"在生成课堂记录时补充保留原表的要求","article":"chat-files","asset":"turn-supplement.png"},
  traceSearch:{"title":"哪个文件，哪一行，\n点开就能定位。","text":"限定搜索范围，继续查看下一页。回复里的位置按文件分组，已保存的内容有变化时提醒你重新查找。","type":"精确匹配　版本核对","alt":"到场率在两份 TypeScript 文件中的四处引用","article":"coding","asset":"source-matches.png"},
  deckCharts:{"title":"从一组数据，\n得到能修改的图。","text":"生成演示时写明图表类型。核对分类、单位和数值，打开数据表继续修改。数据无法直接比较时保留表格。","type":"折线　横条　演示文稿","alt":"四个月的自习室到场率折线图与可编辑源数据","article":"deck-finish","asset":"native-charts.png"},
  branchFork:{"title":"换个问法，\n也能回到原来的回答。","text":"从某一轮改写提问，或接着那一轮的回答继续。点对话标题切换分支，点定位按钮回到起点。","type":"本机分支　独立草稿","alt":"年度预算对话的两个版本，以及定位回原问题的入口","article":"chat-files","asset":"chat-branches.png"},
  priorQuote:{"title":"旧对话里，\n只挑想引用的几句。","text":"在输入框键入 @，搜索旧问题和回答。跨轮选择正文，检查摘录后再带入当前草稿。","type":"选段　跨轮引用","alt":"从文献初筛对话中选出两段回答，保留问答来源","article":"chat-quotes","asset":"chat-quotes.png"},
  editTurn:{"title":"这次任务，\n只确认一次文件修改。","text":"在本机核对文件差异后，选择本轮直接改。许可随这次任务结束，也可以随时撤回。运行命令和 Git 变更仍单独确认。","type":"权限范围　差异预览","alt":"在项目文件修改前选择只允许一次、本轮或本对话直接改","article":"coding","asset":"reply-write.png"},
  flowDiagram:{"title":"把筛选步骤，\n做成能改的流程图。","text":"从回答里的 Mermaid 流程图创建白板。检查分支和箭头，直接改节点，或导出图片插入文稿。","type":"可编辑白板　SVG　PNG","alt":"导入、去重、双人复核到获取全文的文献筛选流程","article":"flowchart","asset":"flow-to-board.png"},
  layoutScan:{"title":"手机页面太宽，\n从哪里改起？","text":"在对话中对照手机和电脑的静态测量结果。定位 HTML 标签和对应样式，保存修改后直接在本机复查。","type":"HTML　CSS　双宽度","alt":"定位报名页手机宽度下的横向溢出与相关 CSS 声明","article":"layout-check","asset":"check-layout.png"},
  reviewQuote:{"title":"签到率算对了吗？\n对照原句核算。","text":"选取要复核的问答片段，再选模型检查统计口径、推理或措辞。把需要的修改意见加进草稿，保留原回答。","type":"原文定位　复核意见","alt":"读书会有 40 人报名、27 人签到，复核意见建议将签到率改为 67.5%","article":"answer-review","asset":"answer-review.png"},
  namedSet:{"title":"存好一组设置，\n下次用名字切换。","text":"模型方案、技能、思考强度和工作模式一起保存。输入斜杠和组合名就能切换。原有草稿和文件权限保持不变。","type":"方案　技能　思考强度","alt":"科研团队常用组合，使用研究分组的模型和深入思考","article":"accounts","asset":"saved-sets.png"},
  taskSteps:{"title":"还有几件事，\n下次接着做。","text":"多步任务可以分项显示进度。需要补资料时，把没做完的部分放回草稿，补齐信息后再继续。","type":"进度　接续","alt":"核对两次读书会签到记录并查看缺席名单的进度和受阻项","article":"task-progress","asset":"progress-list.png"},
  codeJump:{"title":"找出问题，\n点到具体那一行。","text":"从项目对话查定义、引用和类型错误。点击结果打开本机编辑器，文件变更后先重查，保留未保存的草稿。","type":"JavaScript　TypeScript","alt":"从报价脚本跳转到折后价定义、引用和类型诊断","article":"code-lookup","asset":"lookup-code.png"},
  taskReturn:{"title":"任务分支做完了，\n把提交带回项目。","text":"先看任务分支带来的提交和文件差异。能快进时，在原项目核对后合入。任务分支保留，后续仍可继续使用。","type":"Git　工作树　快进","alt":"合入课表整理分支前核对提交范围和新增文件","article":"worktrees","asset":"merge-task.png"},
  tableExport:{"title":"两张表，\n一个工作簿。","text":"复制一张表，直接存成 Excel，或把同一回复中的多张表放入一个工作簿。另存的原表和后续编辑相互独立。","type":"Excel　复制　合并","alt":"读书会出勤和补录清单，每张表都可以单独保存或编辑","article":"chat-files","asset":"reply-tables.png"},
  directory:{"title":"回到第几轮，\n由你决定。","text":"从开题讨论跳到文献检索，再回到刚才读到的段落。可以按问题、交付和未完成任务筛选。","type":"问答定位　阅读位置","alt":"开题报告长对话的目录和当前阅读位置","article":"turn-outline","asset":"chat-directory.png"},
  queue:{"title":"补充了几件事，\n先后顺序可以改。","text":"一条任务进行中时，可以把后面的要求放进队列。写错了就编辑，想提前就上移，也可以暂停或取回。","type":"调整顺序　暂停　取回","alt":"按顺序查看待发送的课程周报和邮件要求","article":"chat-files","asset":"prompt-queue.png"},
  folderGuide:{"title":"同一个项目，\n共用一份约定。","text":"把常用格式和工作习惯保存在本机，或选择项目里的 AGENTS.md。启用前检查内容，来源改变后会提醒复核。","type":"本机资料　适用目录","alt":"当前文件夹里的一条手写约定和一份项目约定文件","article":"folder-guides","asset":"folder-guides.png"},
  codeChange:{"title":"从回答到代码，\n点开差异再写入。","text":"在回复的代码块选择写入项目，填写路径，确认整个文件会改成什么样。原文件已被其他程序修改时，需重新核对。","type":"Python　项目文件夹","alt":"按差异核对读书活动到场人次汇总脚本，再写入项目","article":"chat-files","asset":"write-snippet.png"},
  projectRead:{"title":"打开刚改好的文件，\n接着问这几行。","text":"从回复进入实际项目文件，定位行号或搜索一段文字。选中的内容可以附在草稿里，发出前还能核对。","type":"文件预览　选行引用","alt":"阅读计划项目旁打开汇总脚本，选中第 16 至 17 行的计算式","article":"project-preview","asset":"files-panel.png"},
  askSide:{"title":"一个细节，\n单独问清。","text":"选中回复里的一段话，点「侧聊」继续追问。主草稿保持原样，想用哪句结论再引用回来。","type":"临时话题　自选范围","alt":"在骑行周报旁追问行程时间的中位数怎么算","article":"side-chat","asset":"side-question.png"},
  modelChoice:{"title":"一条对话，\n一个合适的模型。","text":"从输入框直接选灵元分组、令牌和模型，按任务调整思考强度。切换不丢草稿，也不改其他对话的默认值。","type":"模型分组　思考强度","alt":"在输入框旁切换当前分组中的模型和思考强度","article":"accounts","asset":"chat-models.png"},
  contextNote:{"title":"缩短上文，\n保留原对话。","text":"在本机选出值得保留的问答，校正摘录后再继续。可逐次核对实际带入的历史消息，随时恢复原来的范围。","type":"对话上下文　本机整理","alt":"在图书馆调研项目中，把两轮问答整理成一段可编辑的统计口径","article":"conversation-context","asset":"conversation-note.png"},
  gitBlocks:{"title":"三处改动，\n这次先交一处。","text":"对照暂存区和磁盘文件，勾选要纳入下次提交的部分。也可以只撤下某一处，保留其他暂存内容。","type":"Windows　Git","alt":"活动说明中只选报到时间这一处变更加入暂存区","article":"git-index","asset":"git-hunks.png"},
  projectFiles:{title:'改了哪些文件，\n一眼看清。',text:'给同一项目开多条对话，分别选择只读、先确认或直接改。任务结束后点文件名，直接看这次修改的内容。',type:'项目文件夹　文件权限',alt:'灵元项目对话中三份已写入的文件以及可切换的文件权限',asset:'changes.png',article:'coding'},
  repository:{title:'查看差异，\n再决定提交什么。',text:'Windows 客户端内置 Git，可克隆项目、管理分支、审阅变更和查看历史。让助手申请提交或推送时，先在原电脑核对要操作的内容。',type:'Windows　Git',alt:'在资料整理分支中查看一项提交和两份改动文件',asset:'git-history.png',article:'git'},
  replyCost:{title:'这次回复，\n花了多少？',text:'展开回复下方的 Token 数，单独核对这次任务的请求。已匹配的站点消费、本机估算和模型报告用量各自显示。',type:'灵元账号　使用记录',alt:'单条回复中的两次模型请求与站点记录匹配',asset:'reply-cost.png',article:'accounts'},
  screening:{title:"查重后，\n两位读者分别筛选。",text:'从多份题录开始，分别记录初筛和全文判断。核对复核分歧、排除理由和每一步的数量，导出流程图与记录表。',type:'题录　筛选　复核',alt:'灵元校园空间观察演练的筛选流程、标准和计数',article:'screening'},
  voice:{title:"回到原句，\n核实时间和人名。",text:'在本机把普通话转成文字，回听不确定的片段。校对后导出字幕、访谈稿和纪要，也能把待办带进日程。',type:'离线转写　字幕　纪要',alt:'模拟组会录音的六段文字稿，已手工校对两段，时间轴标出当前发言',article:'listen'},
  study:{title:"先想一次，\n再翻过来看答案。",text:'从笔记、论文或课堂文字稿做填空和问答题。默写或选择后自己评分，按复习安排再练，换机可以带走进度。',type:'回忆　测验卷　复习',alt:'灵元研究方法小测的翻面回忆和四个自评选项',article:'study'},
  match:{title:"一份名单，\n逐行查清差别。",text:'指定匹配列和比较字段。把重复项、缺失记录和不一致的值分开，确认要带入的内容，再生成工作簿副本。',type:'Excel　匹配　回填',alt:'模拟名单的双表核对结果和回填方向选择',article:'match'},
  survey:{title:"每个数字，\n可以回到原始计数。",text:'把反向题、缺失值和越界记录列清楚，再看量表的内部一致性。用交叉表对照每个类别的实际与预期频数。',type:'量表　交叉表　复现',alt:'本机 Python 环境分析模拟阅读空间问卷的交叉表和逐行分布',article:'survey'},
  changes:{title:"合并前，\n先看哪一句变了。",text:'一次打开两稿，检查日期、数值和否定词。逐处选择保留或采用，另存新稿，导出带处理状态的 Excel 核对表。',type:'逐处核对　另存　交接',alt:'两版模拟观察说明的文字、时间和人数变动对照',article:'toolbox'},
  parts:{title:"让装配顺序\n一步一步动起来。",text:'从原创引航灯开始，选中要联动的部件。核对拆解方向和复装步骤，交付 GLB 动画、编号图、清单和逐步图解。',type:'GLB　Excel　PDF',alt:'霁火引航灯展开后的五个编号组件和可调整的四步动画时间轴',article:'explode'},
  routeReview:{title:"同一模型，\n按分组看历史表现。",text:'把输入输出量、缓存情况、任务类型接近的请求放在一起看。比较最后一轮耗时，按请求编号核对实际账单。',type:'分组　历史回执　实扣',alt:'两个演示分组使用同一模型时的请求耗时，仅含合成记录',article:'route-review'},
  toolbox:{title:"从文件和任务\n找到合适的工具。",text:'用“录音”“对账”或“PDF”查找入口。把常用工具放到首页，为电脑侧栏和安卓底栏分别选择顺手的布局。',type:'分类　搜索　首页星标',alt:'灵元桌面版工具箱中的用途分类、文档办公和科研学习入口',article:'toolbox'},
  writing:{title:'拿着原文，\n逐处核对建议。',text:'在对话旁打开文稿，只提交选段。检查原句、数字和引用，逐处采用建议，也可以在原稿之外另存一份。',type:'改写　比较　Word',alt:'灵元对话和文稿并排显示，两处精简建议可独立勾选',article:'writing'},
  returnReview:{title:'手机改一章，\n电脑接着写。',text:'返修时只发送要讨论的选段。回稿同时列出发出时、本机和对方的文字。先合入没分歧的修改，重叠处自己决定。',type:'选段　回稿　合并',alt:'回稿里两端修改了不同的时间，另一个人数修正已选中',article:'return-review'},
  pivot:{title:'从完成率，\n一路查到明细。',text:'按单位和月份交叉汇总。追加数据后预览刷新结果。分享给同事时，可以单独导出不带原始明细的工作表。',type:'多指标　可刷新　Excel',alt:'服务站月报的行列设置与跨月目标量、实绩量和完成率',article:'pivot'},
  poster:{title:'把研究结果，\n带到展板上。',text:'从论文选章节，配上工作簿图表。在 A0 或 A1 版面检查文字溢出、图像和留白，导出单页 PDF 或可编辑 PPTX。',type:'论文　图表　印刷校样',alt:'学术海报编辑器中的 A1 阅读空间模拟研究展板',article:'poster'},
  projects:{title:'开题到交稿，\n用同一份计划。',text:'按答辩日倒排里程碑，勾选本次需要的材料。回到项目里，就能看进度、找成果并生成工作简报。',type:'任务　日程　成果',alt:'灵元项目空间的课题目标、日程、近期对话与成果',article:'projects'},
  reading:{title:'两篇放在一起，\n看清证据差别。',text:'并排打开 PDF，摘录原句，另写个人观点。点击回查原页，再导出带来源的 Word 或 Excel。交付时可不附个人观点。',type:'原句　页码　证据表',alt:'在灵元中对照两份模拟研究原文，分别定位观察时间的描述',article:'reading'},
  skillsBrief:{title:'把常做的事，\n留成一张任务单。',text:'填一次课题组、日期和会议重点，就能准备文稿和行动表。也可选中自己的常用要求设置填空，固定在工作台上。',type:'填空　技能　交付物',alt:'组会纪要与行动表的模板，左边填写本次信息，右边即时核对任务要求',article:'skills'},
  accountAnalysis:{title:'哪项工作，\n用了多少额度？',text:'按分组、模型、令牌或项目查看站点消费。只有能用请求编号唯一核对的费用才关联到本机任务。可导出带筛选条件的 Excel 汇总。',type:'分组　回执　项目',alt:'灵元使用分析的模拟账单、项目匹配和每日消费图',article:'accounts'},
  bilingual:{title:'左边核对原文，\n右边修订译稿。',text:'从 PDF 选页，按段对照中英文，集中整理课题组常用术语。需要模型翻译时，先确认本次发送的段落与批次。',type:'对照阅读　术语表　校改',alt:'在双语精读中对照采样间隔练习的中英文段落'},
  notes:{title:'留住原话，\n也记下下一步。',text:'用 Markdown 写下会议重点和研究记录。回看前一版，或把一条笔记转成日程、文稿和可检索的资料。',type:'笔记　版本　待办',alt:'桌面端编辑和预览虚构课题的组会备忘'},
  python:{title:'带着数据，\n离线跑一次分析。',text:'Python 环境、NumPy 和 pandas 都在安装包里。从附带的样本开始，或选择本机数据。查看趋势与结果，保存为 Excel 文件。',type:'PYTHON　CSV　XLSX',alt:'在灵元 Python 实验室运行两组观测值趋势分析'},
  office:{title:'同一份课题，\n从开题写到答辩。',text:'从学院 Word 样稿提取可复用的版式。分开设置摘要与正文页码，整理题注和三线表。导出后更新域，核对最终分页。',type:'DOCX　XLSX　PPTX',alt:'灵元办公模板和作品库'},
  sideReview:{title:'改两格公式，\n旁边就是原表。',text:'从对话打开工作簿，选中需要的几格。核对原文后告诉灵元怎么改。看过差异和计算结果，再保存单独的修订稿。',type:'对话　工作簿　局部修订',alt:'左侧核对两格合计公式的写法，右侧原表保留表头和六格选区',article:'chat-files',asset:'side-review.png'},
  pyFiles:{title:'一份数据，\n三个 Python 文件。',text:'打开入口脚本，选择要用的 CSV 和代码模块。核对运行快照，再交给内置 Python 执行。图表和导出文件都留在本机。',type:'本机运行　Python 项目',alt:'内置编程工作台里核对课堂阅读记录的 Python 入口、模块和所选数据',article:'python',asset:'python-snapshot.png'},
  figures:{title:'点一下曲线，\n查到原始读数。',text:'从工作簿的选区制作折线、柱状和数值散点图。核对原格、空值、百分比和误差范围，设置物理尺寸，导出 SVG 或高分辨率 PNG。',type:'SVG　PNG　300 / 600 dpi',alt:'两组模拟气温记录，林荫点 11 时保留缺测断点和手选的误差线',article:'figures',asset:'figure-check.png'},
  deliverPack:{title:'几轮对话的定稿，\n一次打包。',text:'勾选文稿、工作簿、演示和网页。核对交付名称、文件路径与备注范围，再生成 ZIP。需要时附上文件清单。',type:'ZIP　文件清单',alt:'校园观察活动的七个文件和一份本机交付清单',article:'chat-files',asset:'deliver-pack.png'},
  selectedFields:{title:'选中需要的几列，\n核对后再问。',text:'在项目对话用 @ 选取工作簿，再选择工作表、行和列。核对表头和实际文字，姓名、电话等不需要的列可以留在原件里。',type:'工作簿　选择范围',alt:'八列模拟出勤表中只选择班级、到场日期和实到人数',article:'coding',asset:'selected-fields.png'},
  pageEdit:{title:'指一下按钮，\n说清要改哪一处。',text:'在原对话中点选网页元素，核对 HTML 标签和对应样式。把位置与选定文件加入草稿，说明怎么改。查看差异后保存新副本。',type:'网页预览　HTML　CSS',alt:'在校园阅读网页里选中第一个预约按钮，核对来源位置',article:'chat-files',asset:'page-edit.png'},
  pagePlans:{title:'两份 PDF，\n按你说的顺序排。',text:'在对话里选好原件，写下“各取首页，合并成一份”。本机先排出缩略图，核对页序，再导出新文件。也可以分别拆卷。',type:'PDF　合并　拆分　转向',alt:'核对两份合成活动资料的原页码、组合顺序和缩略图',article:'pdf-plans',asset:'page-plans.png'},
  sourceCheck:{title:'这句话的依据，\n回到网页核对。',text:'联网查证后，区分回答引用的网页和只出现在检索记录里的条目。勾选所需材料，生成一张带网址、日期和核对栏的 Excel。',type:'网页出处　XLSX',alt:'两条模拟来源记录和回答片段，支持按站点筛选',article:'chat-files',asset:'source-check.png'},
  localTool:{title:'常用的小工具，\n不用每次重做。',text:'保存对话生成的离线网页，按名字找到它。做一份修订副本，确认后另存新版本，原来的版本也可以随时切回。',type:'HTML　CSS　JS　ZIP',alt:'灵元工具箱内的活动分账器，232 元由八人分摊',article:'toolbox',asset:'local-tool.png'},
  slideThemes:{title:'先看自己的内容，\n再决定演示风格。',text:'直接在对话里翻页，对比四种新版式。看一眼你的长标题、表格和图表，再选喜欢的一版另存。',type:'演示预览　PPTX',alt:'用演示稿的实际页面对比四种排版风格',article:'presentation-designs',asset:'slide-themes.png'},
  wordLayout:{title:'带上学院样稿，\n整理自己的文稿。',text:'在对话里核对 Word，选择现成版式或从本机样稿读取格式。逐项检查标题、段落和表格，保留原件，再导出一份新文档。',type:'版式读取　DOCX　DOTX',alt:'用课程讲义核对文稿版式和导出选项',article:'word-delivery',asset:'word-layout.png'},
  revisionCompare:{title:'第几页改了哪里，\n并排看清楚。',text:'继续在对话中调整一份演示稿。逐页核对内容与顺序，按需展开文字差异。满意后保存副本，原稿仍然可用。',type:'演示修订　内容对照',alt:'演示修订中逐页查看原件和修改后的结果',article:'chat-files',asset:'revision-compare.png'},
  modules:{title:'写完一个模块，\n连同依赖一起跑。',text:'在项目中拆分函数，引用本地模块和 JSON。确认实际参与运行的文件，离线查看输出。支持相对路径和项目根目录的路径映射。',type:'JavaScript　TypeScript　JSON',alt:'项目内多个源文件参与本机隔离运行',article:'coding',asset:'offline-modules.png'},
  evidence:{title:'每段摘录，\n都能回到原文。',text:'在本机查找笔记、论文和表格。按课题筛选来源，选中相关片段后再提问。点击引文核对原始页码和上下文。',type:'PDF　DOI　BibTeX',alt:'使用模拟参考资料在知识库检索证据'},
  code:{title:'在预览里点一下，\n找到对应源码。',text:'横竖屏切换、选择元素、查看尺寸和匹配样式。核对来源行，再把需要调整的内容放入项目助手。Windows 还可审阅本地 Git 提交。',type:'HTML　CSS　JS　TS',alt:'专注时钟在手机宽度下的预览，选中按钮后显示 HTML 与 CSS 来源',article:'preview'},
  creative:{title:'从搭建场景，\n到编排动作。',text:'编辑原创道具的部件、材质和灯光。在时间轴修改箱盖和拉扣的关键帧，导出动画 GLB 或保留可编辑项目。',type:'GLB　OBJ　PNG',alt:'灵元创作工坊中的雾航补给台与动画时间轴'}
}
function select(key){
  const item=examples[key]
  if(!item)return
  $('#screen').src='./media/'+(item.asset||key+'.webp')
  $('#screen').alt=item.alt
  const [first,second]=item.title.split('\n')
  $('#heading').replaceChildren(first,document.createElement('br'),second)
  $('#type').textContent=item.type
  $('#description').textContent=item.text
  $('#guide').href=item.article?'./manual.html#chapter-'+item.article:'./guide.html#'+key
  const demo=$('#try-workshop')
  if(demo){
    demo.hidden=key!=='creative'&&key!=='parts'
    demo.href=key==='parts'?'./workshop.html#explode':'./workshop.html'
    demo.textContent=key==='parts'?'试拆引航灯 ↗':'试转模型与下载动作 ↗'
  }
  $('#scene-link').href='#view-'+key
  document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.mode===key?'true':'false'))
  const target=views.find(b=>b.dataset.mode===key)
  if(target){
    const strip=target.parentElement
    const bounds=strip.getBoundingClientRect(),rect=target.getBoundingClientRect()
    const rel=rect.left-bounds.left+rect.width/2-strip.clientWidth/2
    if(rect.left<bounds.left||rect.right>bounds.right)strip.scrollBy({left:rel,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
    if(featureCounter)featureCounter.textContent=String(views.indexOf(target)+1).padStart(2,'0')+' / '+views.length
  }
  $('.feature').classList.remove('changing')
  requestAnimationFrame(()=>requestAnimationFrame(()=>$('.feature').classList.add('changing')))
}
const allViews=[...document.querySelectorAll('[data-mode]')]
let views=allViews
const highlights=new Set(['deepOutput','fileGroup','apiFlash','perMember','toolService','coastRide','resumeMobile'])
const picker=$('#scene-picker')
const query=picker.querySelector('input')
const options=$('#scene-options')
function searchScenes(){
  const tokens=query.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const rows=allViews.filter(b=>{
    const scene=examples[b.dataset.mode]
    if(!scene)return false
    const search=[b.textContent,scene.type,scene.title,scene.text,scene.alt,scene.article].join(' ').toLocaleLowerCase()
    return tokens.every(token=>search.includes(token))
  })
  $('#scene-count').textContent=rows.length?(tokens.length?'找到 '+rows.length+' 项':'全部 '+rows.length+' 项'):'换个关键词试试'
  const content=document.createDocumentFragment()
  for(const row of rows){
    const item=document.createElement('button')
    item.type='button'
    const label=document.createElement('strong')
    const kind=document.createElement('small')
    label.textContent=row.textContent
    kind.textContent=examples[row.dataset.mode].type
    item.append(label,kind)
    item.addEventListener('click',()=>{
      picker.close()
      area(row.dataset.series,row.dataset.mode)
      row.focus({preventScroll:true})
      $('.showcase .switches').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
    })
    content.append(item)
  }
  options.replaceChildren(content)
  options.scrollTop=0
}
$('.scene-find').addEventListener('click',()=>{
  query.value=''
  searchScenes()
  picker.showModal()
  query.focus({preventScroll:true})
})
query.addEventListener('input',searchScenes)
picker.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return
  if(e.key==='Enter'&& e.target===query){
    e.preventDefault()
    options.querySelector('button')?.click()
  }
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  const buttons=[query,...options.querySelectorAll('button')]
  const current=buttons.indexOf(e.target)
  buttons[(current+buttons.length+(e.key==='ArrowDown'?1:-1))%buttons.length].focus()
})
picker.addEventListener('click',e=>{if(e.target===picker)picker.close()})
const areas=[...document.querySelectorAll('[data-area]')]
const featureCounter=$('#feature-number')
if(featureCounter)featureCounter.textContent='01 / '+views.length
function shiftView(n){
  const current=views.findIndex(b=>b.getAttribute('aria-pressed')==='true')
  const next=views[(current+n+views.length)%views.length]
  select(next.dataset.mode)
  return next
}
for(const b of allViews){
  b.addEventListener('click',()=>select(b.dataset.mode))
  b.addEventListener('keydown',e=>{
    if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return
    e.preventDefault()
    shiftView(e.key==='ArrowRight'?1:-1).focus({preventScroll:true})
  })
}
for(const b of document.querySelectorAll('[data-shift]'))b.addEventListener('click',()=>shiftView(Number(b.dataset.shift)))
function area(key,requested){
  views=allViews.filter(b=>key==='featured'?highlights.has(b.dataset.mode):key==='all'||b.dataset.series===key)
  if(!views.length)return
  for(const button of areas)button.setAttribute('aria-pressed',String(button.dataset.area===key))
  for(const button of allViews)button.hidden=!views.includes(button)
  const fromHash=views.find(b=>b.dataset.mode===requested)
  select((fromHash||views[0]).dataset.mode)
}
for(const button of areas)button.addEventListener('click',()=>area(button.dataset.area))
function routeExample(){
  if(['#examples','#local-tools','#coursework','#practice'].includes(location.hash)){
    $('#examples').open=true
    document.getElementById(location.hash.slice(1))?.scrollIntoView({block:'start'})
    return
  }
  const id=location.hash.startsWith('#view-')?location.hash.slice(6):''
  const button=allViews.find(b=>b.dataset.mode===id)
  if(!button)return
  area(button.dataset.series,id)
  $('#showcase').scrollIntoView({block:'start'})
}
if(navigator.clipboard?.writeText)$('#scene-link').textContent='复制此功能链接'
$('#scene-link').addEventListener('click',async event=>{
  if(!navigator.clipboard?.writeText)return
  event.preventDefault()
  const link=event.currentTarget
  try{
    await navigator.clipboard.writeText(link.href)
    link.textContent='已复制直达链接'
    setTimeout(()=>{link.textContent='复制此功能链接'},1800)
  }catch{location.hash=link.hash}
})
addEventListener('hashchange',routeExample)
area('featured')
routeExample()
const workSamples={
  word:{
    prompt:'用模拟数据制作《数字校对入门》Word 讲义。甲组应到 10 人实到 8 人，乙组应到 30 人实到 9 人。保留数据表、用 Python 核对总到课率的示例和一道练习。',
    name:'数字校对入门',format:'DOCX　·　课程讲义　·　下载示例',file:'lesson-notes.docx',
    note:'课堂演示使用虚构数据。修改表格后，记得核对示例代码中的人数。'
  },
  budget:{
    prompt:'做一份书市预算 Excel。海报 4 张，每张 12.5 元，书签 80 张，每张 0.85 元，展牌 3 块，每块 38 元。编号从 001 开始，保留前导零。小计和合计用公式。',
    name:'校园书市预算',format:'XLSX　·　4 个公式　·　下载示例',file:'book-fair.xlsx',
    note:'示例合计 232 元。试着把海报数量从 4 改为 6，重算后应为 257 元。'
  },
  timer:{
    prompt:'给高校读书会写一个 25 分钟静读计时器。支持开始、暂停和重置，适配手机和电脑，把 HTML、CSS 和 JavaScript 分成三个文件，打包成可以离线使用的 ZIP。',
    name:'静读时钟',format:'ZIP　·　3 个源文件　·　下载示例',file:'reading-clock.zip',
    note:'解压后打开 index.html。点开始、暂停或重置。也可以在灵元中导入 ZIP，继续修改样式和交互。'
  },
  slides:{
    prompt:$('#say-this').textContent,
    name:'从纸笔到共享笔记', format:'PPTX　·　4 页　·　下载示例',file:'shared-notes.pptx',
    note:$('#example-note').textContent
  },
  code:{
    prompt:'为校园读书社做一个「周末交换书单」活动网页。写清时间、地点和参加方式，兼顾电脑和手机。只用本地 HTML 和 CSS，打包成 ZIP。',
    name:'周末交换书单',format:'ZIP　·　2 个源文件　·　下载示例',file:'reading-club.zip',
    note:'示例为虚构活动。解压后打开 index.html 查看，修改 style.css 调整样式。'
  },
  sheet:{
    prompt:'把服务站三个月的模拟记录整理成 Excel 月报。按月对比任务量和完成率，保留可以回查的明细。',
    name:'服务站月报',format:'XLSX　·　含练习明细　·　下载示例',file:'service-month.xlsx',
    note:'示例取自灵元的练习项目。要复算自己的月报，请在灵元中附上有权使用的原始表格。'
  },
}
const copyPrompt=$('#copy-prompt')
let resetStatus
for(const item of document.querySelectorAll('[data-result]'))item.addEventListener('click',()=>{
  const example=workSamples[item.dataset.result]
  if(!example)return
  for(const peer of document.querySelectorAll('[data-result]'))peer.setAttribute('aria-pressed',String(item===peer))
  $('#say-this').textContent=example.prompt
  $('#example-name').textContent=example.name
  $('#example-format').textContent=example.format
  $('#example-download').href='./samples/'+example.file
  $('#example-note').textContent=example.note
  copyPrompt.textContent='复制这句话'
})
copyPrompt.addEventListener('click',async()=>{
  const text=$('#say-this').textContent
  clearTimeout(resetStatus)
  try{
    await navigator.clipboard.writeText(text)
    if(text!==$('#say-this').textContent)return
    copyPrompt.textContent='已复制'
  }catch{
    if(text!==$('#say-this').textContent)return
    const selection=window.getSelection()
    const range=document.createRange()
    range.selectNodeContents($('#say-this'))
    selection?.removeAllRanges()
    selection?.addRange(range)
    copyPrompt.textContent='请复制选中文本'
  }
  resetStatus=setTimeout(()=>{copyPrompt.textContent='复制这句话'},2200)
})

const phoneCaptions={
  mobileWaiting:'手机首页直达办公电脑正在等待回答的任务',
  mobileAnswer:'读书会的一张补答卡，同时核对对象、书目和集合地点',
  mobileCrop:'裁切练习图，用不透明遮挡去掉不需要的部分，选择一张准备提问',
  mobilePack:'核对准备交付的实际文件名、文件大小和网页目录',
  mobilePdf:'手机核对两份活动 PDF 材料的原始页码与新顺序',
  mobileQuote:'在手机上把回复排成分享图，核对被遮盖的内容',
  mobileOcr:'灵元多页识字，重排照片，逐页核对提取的文字',
  mobileDay:'灵元手机端可直接拍照、选图、导入文件或录音',
  mobileAdd:'对话里添加照片和文档、选技能或查找知识库证据',
  mobileTable:'安卓端离线识表，核对模拟表格中的汉字、负金额与空白单元格',
  mobileDevices:'手机上查看本机连接、权限和待确认的任务',
  mobilePeer:'已配对的办公室电脑有四条共享任务，其中一项等待确认',
  mobileList:'在安卓任务中心查看电脑发来的对话和任务进度',
  mobileHandoff:'将读书会对话中的两条消息交给工作室电脑继续',
  mobileTask:'在安卓端核对电脑准备创建的文稿',
  mobileProgress:'配对的工作室电脑正在整理模拟展览反馈',
  mobileRelay:'在安卓端选择 15、30、60 或 120 分钟的限时后台接力'
}
for(const b of document.querySelectorAll('[data-phone]'))b.addEventListener('click',()=>{
  const mode=b.dataset.phone
  if(!Object.hasOwn(phoneCaptions,mode))return
  const image=$('#relay-screen')
  const photos={mobileWaiting:'phone-waiting.png',mobileAnswer:'phone-questions.png',mobileList:'phone-tasks.png',mobilePeer:'phone-inbox.png',mobileDevices:'phone-connections.png',mobileOcr:'multi-page-ocr.png',mobilePdf:'phone-pdf.png',mobileQuote:'phone-quote.png',mobilePack:'pack-phone.png',mobileCrop:'crop-phone.png',mobileDay:'mobileDay.png',mobileAdd:'mobileAdd.png'}
  image.src='./media/'+(photos[mode]||mode+'.webp')
  image.alt=phoneCaptions[mode]
  document.querySelectorAll('[data-phone]').forEach(item=>item.setAttribute('aria-pressed',String(item===b)))
  if(matchMedia('(max-width:730px)').matches)image.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
})
for(const zoom of document.querySelectorAll('.zoom,.relay-phone button,.dual button'))zoom.addEventListener('click',()=>{
  const screenshot=zoom.querySelector('img')
  $('#zoom img').src=screenshot.src
  $('#zoom img').alt=screenshot.alt
  $('#zoom').showModal()
})
$('#zoom button').onclick=()=>$('#zoom').close()
$('#zoom').onclick=e=>{if(e.target===$('#zoom'))$('#zoom').close()}
const binary=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
async function verified(path){
  const r=await fetch(path,{credentials:'omit',cache:'no-store',redirect:'error'})
  if(!r.ok)throw Error('unavailable')
  const envelope=await r.json()
  const keys=await fetch('./signers.json',{credentials:'omit'}).then(x=>x.json())
  const key=await crypto.subtle.importKey('spki',binary(keys[envelope.signer]),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,binary(envelope.signature),new TextEncoder().encode(envelope.payload)))throw Error('invalid')
  return JSON.parse(envelope.payload)
}
function saveSkill(s){
  const payload=['---','name: '+s.id,'description: '+JSON.stringify(s.description),'metadata:',
    '  lingyuan-title: '+JSON.stringify(s.name),'  lingyuan-group: '+JSON.stringify(s.group),
    '  lingyuan-prompts: '+JSON.stringify(s.examples),'---','','# '+s.name,'',s.system,''].join('\n')
  const url=URL.createObjectURL(new Blob([payload],{type:'text/markdown;charset=utf-8'}))
  const a=reference('',url);a.download=s.id+'-SKILL.md';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}
// Load the catalogue UI independently of release verification and the showcase.
let marketIntent
$('#show-skills').onclick=()=>{marketIntent='all'}
$('#show-practice').onclick=()=>{marketIntent='practice'}
import('./market.js').then(({setupMarket})=>setupMarket(verified,saveSkill,marketIntent)).catch(()=>{
  const unavailable=()=>{
    $('#catalog').hidden=false
    $('#catalog-state').textContent='技能浏览组件未能加载，请刷新页面。你仍可使用客户端内的技能。'
    $('#catalog').scrollIntoView({block:'start'})
  }
  $('#show-skills').onclick=$('#show-practice').onclick=unavailable
  $('#market-close').onclick=()=>{$('#catalog').hidden=true}
  if(marketIntent||location.hash.startsWith('#skill-'))unavailable()
})
function packageItem(r,f){
  const github=repo+'/releases/download/v'+r.version+'/'+f.name
  const url=f.local?'./downloads/'+f.name:github
  const title=f.type==='apk'?'下载 Android APK':f.type==='exe'?'下载安装版':'下载免安装版'
  const link=reference(title+'　↓',url,f.type==='zip'?'':'cta')
  link.download=f.name
  const meta=document.createElement('div')
  meta.className='package-info'
  const detail=document.createElement('details'), label=document.createElement('summary'),code=document.createElement('code')
  label.textContent=(f.bytes/1048576).toFixed(1)+' MB · 查看 SHA-256'
  code.textContent=f.sha256;detail.append(label,code)
  meta.append(link)
  if(f.local)meta.append(reference('GitHub 备用下载 ↗',github))
  meta.append(detail)
  return meta
}
function enableLocalCheck(files,version){
  const panel=$('#verify-download')
  if(!panel||!window.Worker)return
  const picker=$('#check-file'),button=$('#check-local'),result=$('#check-result')
  panel.hidden=false
  let worker
  function finish(label,state=''){
    worker?.terminate()
    worker=undefined
    button.textContent='选择本机文件'
    result.textContent=label
    result.dataset.state=state
  }
  button.onclick=()=>worker?finish('已停止校验。'):picker.click()
  picker.onchange=()=>{
    const file=picker.files[0]
    picker.value=''
    if(!file)return
    const eligible=files.filter(item=>item.bytes===file.size)
    if(!eligible.length)return finish('文件大小与 '+version+' 不匹配。请确认版本与文件是否完整。','error')
    try{
      worker=new Worker(new URL('./release-worker.js', import.meta.url))
      button.textContent='停止校验'
      result.dataset.state=''
      result.textContent='正在本机读取…'
      worker.onmessage=({data})=>{
        if(data.error)return finish(data.error,'error')
        if(!data.digest){result.textContent='正在校验 · '+data.progress+'%';return}
        const item=eligible.find(f=>f.sha256===data.digest)
        if(item)finish('大小和 SHA-256 与清单一致 · '+item.name,'ok')
        else finish('SHA-256 不一致，请勿运行。请重新下载对应版本的完整文件。','error')
      }
      worker.onerror=()=>finish('未能完成校验，可以手动比对上方 SHA-256。','error')
      worker.postMessage(file)
    }catch{finish('当前设备暂时无法执行本机校验。','error')}
  }
  window.addEventListener('pagehide',()=>{if(worker)finish('已停止校验。')})
}
try{
  const r=await verified('./release.json')
  if(r.app!=='lingyuan'||!/^\d+\.\d+\.\d+(?:-(?:beta|preview|rc)\.\d+)?$/.test(r.version))throw Error('version')
  const files=r.files.filter(f=>['exe','apk','zip'].includes(f.type)&&/^[A-Za-z0-9_.-]+$/.test(f.name)&&/^[a-f0-9]{64}$/.test(f.sha256))
  if(!files.some(f=>f.type==='exe')||!files.some(f=>f.type==='apk'))throw Error('files')
  $('#version').textContent='灵元 '+r.version+'　'+r.date
  $('#release-note').textContent=r.notes.join(' ')
  $('#windows').replaceChildren(...files.filter(f=>f.type!=='apk').map(f=>packageItem(r,f)))
  $('#android').replaceChildren(...files.filter(f=>f.type==='apk').map(f=>packageItem(r,f)))
  enableLocalCheck(files,r.version)
}catch{
  $('#version').textContent='请在 GitHub 发布页查看当前可下载的版本'
}
