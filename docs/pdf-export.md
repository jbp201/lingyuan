# 灵元离线 PDF 导出

文稿、工作表、演示和对话回复共用设备内的排版引擎。Windows 和 Android 都从应用包读取字体和公式资源，导出过程不调用模型，不访问外部链接，也不需要安装 Office 或打印驱动。用户选择分享或传送后，交付环节才会接手生成的文件。

## 使用与复核

- **文稿与论文**采用 A4 版面，读取字号、行距、装订边距、封面、目录和页码选项。独立一行的 `<!-- page -->` 可指定下一页的起点。代码块里的分页标记按代码保留。目录收录前四级标题，在支持内部链接的阅读器中点按可跳到正文。书签还会显示更深层标题。
- **引文和注释**沿用文稿的参考文献样式。脚注在正文以小号上标“〔注1〕”标记，定义按首次出现顺序统一列在文末“注释”节。导出不包含审阅批注、历史版本。请在提交论文前确认学校是否要求页下注、指定字体或特殊页码。
- **表格**会尽量将小表连同前一行以“表 1”“表一”等开头的短表题保留在同页。跨页大表按行排列并重复首行，特别高的单元格可续到下一页。宽表会按列分组，并在后续分组重复首列以便对照。
- **工作簿**可选当前表、指定表或全部工作表，可填写 `A1:F60` 等连续矩形范围。选择“全部”会把相同范围分别应用到各表。默认重复所选区域的首行，无表头时请关掉此选项。公式使用本机表格引擎的当前计算结果。单元格样式、图表和筛选视图不随表格数据排版。
- **演示**按 16∶9 每张生成一页，标题加入书签。图表以绘图指令和可搜索的标签生成。演讲者备注不写入 PDF。若单页容纳不了全部内容，先拆分过长的段落或表格再导出。
- **对话回复**支持标题、段落、加粗、列表、引用、代码块、常规管道表、脚注、公式与本机插图。网页链接作为文字显示。远程插图只保留说明，避免导出时向外部服务器发送请求。本文稿排版器不执行 HTML 或脚本。

普通中文和拉丁字符使用内嵌的 Noto Serif SC 常规字重，粗体使用描边加强。可搜索范围以 PDF 文本层为准。公式由 [KaTeX](https://katex.org/docs/api) 在本机绘制并保留可检索的 TeX 表达式，无法渲染时显示公式源码。原始图片里的文字没有 OCR。极少数字形超出字体覆盖时会尝试用系统字形单独转图，设备缺字时仍可能显示方框。生成后请检查提示中的字符、表格跨页、页码和公式再保存。

## 接入

在有 DOM 的渲染层按需加载 `src/pdf-export`。调用者负责取消、预览、保存与分享，导出函数不持久化源材料。

```ts
const { exportPdf, inputForStudio } = await import('../pdf-export')
const controller = new AbortController()
const input = inputForStudio(work, { sheet: 'all', range: 'A1:F60', repeatHeader: true })
const { bytes, pages, warnings } = await exportPdf(input, {
  signal: controller.signal,
  onProgress: ({ phase, done, total }) => reportProgress(phase, done, total),
})
```

`work` 使用 `src/studio/model` 的 `Work`。`inputForStudio` 同步转换文稿、工作表、演示和研究题录。已有 PDF 可直接使用原件。工作表索引从 0 开始，未指定时使用活动表，未选择方向时超过五列默认横向。对话可直接传 `{ kind: 'markdown', title, text }`。也可传 `{ kind: 'document', title, blocks, format }` 做结构化排版，具体类型见 `contracts.ts`。取消时调用 `controller.abort()`，任务会在资源加载或下一次排版检查时停止，交付前仍应核对取消信号。

单次限制为 400 页、300 张幻灯片或 60,000 个选定单元格。文字排版预算为约 90 万字符，包含标题、脚注和自动生成的文字。PNG 在解码前限制到 600 万像素。大项目请按章节或选区分别导出，手机上尤其建议先缩小插图和选择必要的列。

## 构建与授权

`npm run build` 和 `npm run predev` 运行 `node scripts/pdf-assets.mjs`，也可单独执行此脚本。依赖安装后脚本只读取本机文件。生成的 `public/pdf-fonts/` 由打包流程带入应用，资源和声明应一起分发。

- [Fontsource Noto Serif SC](https://fontsource.org/fonts/noto-serif-sc) 提供静态 400 字重分片。版权与 [SIL Open Font License 1.1](https://openfontlicense.org/ofl-faq/) 全文随附于 `OFL.txt`。构建时仅解码 WOFF2 并以 gzip 封装原有 TrueType 轮廓。清单记录每片的字形范围与 SHA-256，导出时只加载当前内容所需的分片并把使用到的字形子集嵌入 PDF。
- [pdf-lib](https://pdf-lib.js.org/docs/api/classes/pdfdocument) 和 [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) 负责写入 PDF 和字体子集。对应授权见 `pdf-lib-LICENSE.txt`、`fontkit-NOTICE.txt`。
- 本机公式样式与字形来自 KaTeX，授权见 `KaTeX-LICENSE.txt`。构建阶段的 [wawoff2](https://github.com/fontello/wawoff2) 解码器保留 `wawoff2-LICENSE.txt`。`SOURCES.txt` 记录来源与处理方式。

当前包的 102 个字体分片连同公式资源约 8.9 MiB。导出后的文件只携带实际使用的字形和内嵌插图。预览时可用独立阅读器搜索正文、检查目录目的页，再复核图表、页边和文字是否完整。
