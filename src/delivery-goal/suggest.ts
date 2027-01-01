import { officeKinds, type OfficeKind } from './office'

// Only explicit format names in a creation request can preselect files.
// A "报告" or "表格" alone may just be content within another document.
const formats =
  /\b(?:word|docx?|excel|xlsx?|power[ -]?point|pptx?|pdf)\b|工作簿|电子表格|幻灯片|演示文稿/giu
const action =
  /交付|创建|制作|生成|输出[成为]?|新建|撰写|编制|编写|起草|做成|整理[成为]|写成|分别给我|给我|我要|我需要|帮我出|再来|再配|另配|另附|另做|附上|做|写|导出[为成]?|\b(?:create|make|generate|deliver|produce|export|prepare|write|draft)\b/giu
const ambiguous =
  /[?`]|如何|怎么|怎样|能否|是否|可否|教我|我想知道|可不可以|能不能|教程|解释|操作方法|说说|学习制作|介绍如何|举例|例如|比如|示例|譬如|对比|对照|比较|区别|差异|优缺点|转换|转存|转成|转为|转档|另存|改成|合并|任选|[二三四234]选[一二两三123]|选其一|其中一|等(?:我|待|您).{0,12}确认|确认后|同意后|批准后|或|还是|均不|都不|仅供|只读|只看|只要|只需|仅需|仅保留|写入(?:项目|目录)|(?:修改|更新|重构)(?:项目|源码|文件)|不(?:要|必|需要)?(?:实际|直接)?(?:生成|制作|创建|导出|保存)(?:任何)?文件|脚本|代码|程序|插件|接口|按钮|网页|\b(?:or|vs|versus|example|compare|convert|how to|instead of|do not|don't|not)\b/iu
const excluded =
  /不(?:要|用|必|能|需要|想|生成|制作|创建|导出|做|写|允许|可以)|无需|暂不|先不|勿|禁止|(?:^|请|先|千万)别|取消|可选|按需|可略|可有可无|选配|可以不|也行|也可以|有需要|酌情|看情况|视情况|如果|必要时|有空|方便的话|备选|\boptional\b/iu
const separator = /(?:[+、&]|以及|同时|和|及|并且|并|与|\band\b)/iu
const scope =
  /^(?:以下|如下)?(?:[一两二三四1-4]?(?:份|种|个))?(?:可编辑的?|可下载的?)?(?:办公)?(?:成果|文件|格式|文档|材料)?[: ]*$/u
const prefix =
  /^(?:各|再|[一1]?[份张个套]|[一二两三四五六七八九十百\d]+页|的|可编辑|可打印|可下载|可复算|(?:含|有|带)(?:计算|合计|求和)?(?:公式|图表)|独立|分别|新版?|正式|一并|答辩|汇报|[:.*#()\-]|an?|[0-9]+-slide)*$/iu
const ending =
  /^(?:[() :*.]|版|文件|格式|各[一1]份|[两二三四2-4]种|一份|[一二两三四五六七八九十百\d]+页)*$|(?:报告|文档|文稿|简报|周报|月报|总结|明细|汇报|统计|预算|名册|排班|打印件|表|表格|清单|台账|汇总|稿|名单|课件|演示|讲义|纪要|打印稿|附件|文件|打印版|电子版|版本|版|report|workbook|spreadsheet|presentation|file|document|summary|deck)$/iu

function kindOf(name: string): OfficeKind {
  if (/^(?:word|doc)/iu.test(name)) return 'document'
  if (/^(?:excel|xls|工作簿|电子表格)/iu.test(name)) return 'sheet'
  return /^pdf$/iu.test(name) ? 'pdf' : 'slides'
}

export function suggestOfficeGoals(input: string): OfficeKind[] {
  if (!input || input.length > 3000) return []
  const text = input
    .normalize('NFKC')
    .trim()
    .replace(/^\/goal(?:\s+|$)/iu, '')
    .replaceAll('**', '')
  // A limit on sheet/page count is not an instruction to drop a format.
  // Keep all exclusions intact when they refer to the file types themselves.
  const intent = text.replace(
    /(?:只要|只需(?:要)?|仅需(?:要)?)\s*(?=(?:[一二两三四五六七八九十\d]+(?:个(?:工作)?表|页|行|列)|(?:新建|生成|交付|制作)?这[二两三四234]份(?:作品|文件)))/gu,
    '',
  )
  if (ambiguous.test(intent)) return []

  const selected = new Set<OfficeKind>()
  const skipped = new Set<OfficeKind>()
  for (const sentence of intent.split(/[。!]/u)) {
    let list = false
    const phrases = sentence
      .split(/[,;\n]/u)
      .flatMap((phrase) => (excluded.test(phrase) ? [phrase] : phrase.split(separator)))
    for (const part of phrases) {
      const term = part.trim().replace(/[.。]$/u, '')
      if (!term) continue
      const verb = [...term.matchAll(action)].at(-1)
      // A trailing “不要 Excel 和 PPT” also excludes earlier mentions.
      if (excluded.test(term)) {
        const names = term.match(formats)
        if (!names) return []
        for (const name of names) skipped.add(kindOf(name))
        list = false
        continue
      }
      if (!verb && !list) continue
      // Earlier work can be a source, even if described with a creation verb.
      if (
        verb &&
        /(?:已(?:经)?|曾经?|上次|之前|原来|刚才|前面|先前)(?:为我|给我|帮我|替我)?$/u.test(
          term.slice(0, verb.index).trim(),
        )
      ) {
        list = false
        continue
      }
      if (!selected.size && (verb?.[0] === '附上' || verb?.[0] === '另附')) continue
      const body = (verb ? term.slice(verb.index! + verb[0].length) : term).trim()
      const hits = [...body.matchAll(formats)]
      list = !!verb && scope.test(body)
      if (!hits.length || (verb && /^(?:的|了|好|过|出来的)/u.test(body))) continue
      const first = hits[0]
      const kind = kindOf(first[0])
      if (hits.some((m) => kindOf(m[0]) !== kind)) return []
      const before = body
        .slice(0, first.index)
        .replace(/\s+/gu, '')
        .replace(
          /^(?:以下|如下)?(?:[一两二三四1-4]?(?:份|种|个))?(?:可编辑的?|可下载的?)?(?:办公)?(?:成果|文件|格式|文档|材料):?/u,
          '',
        )
      const last = hits[hits.length - 1]
      if (before.length > 72 || !prefix.test(before)) continue
      const tail = body.slice(last.index! + last[0].length).trim()
      if (/^(?:仅?作[为]?|是)(?:输入|来源|材料|参考)/u.test(tail)) continue
      if (
        /来源|参考|现有|原始|里面?|中的|所附|读取|阅读|提取|导入|链接|培训|操作|讲解|介绍|说明|使用|功能|资料|数据源|作为|比对/u.test(
          tail,
        )
      )
        return []
      const after = tail
        .replace(/\([^()]{1,36}\)$/u, '')
        .replace(/\s+(?:from|based on)\s+.+$/iu, '')
        .trim()
      if (
        selected.has(kind) &&
        !verb &&
        !before &&
        /^[一二两三四五六七八九十\d]+(?:个(?:工作)?表|页|行|列)$/u.test(after)
      ) {
        list = false
        continue
      }
      if (after.length > 24 || !ending.test(after) || selected.has(kind)) return []
      selected.add(kind)
      list = true
    }
  }
  const accepted = officeKinds.filter((kind) => selected.has(kind) && !skipped.has(kind))
  return accepted.length > 1 ? accepted : []
}
