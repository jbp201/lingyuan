# 项目结构与长文件定位

在编程台打开已有项目，进入文件栏，点「项目结构」。页面只在本机分析已保存的 JS、TS 和 Python 源码。不会执行代码、安装依赖、加载项目指令或请求模型。

## 从一个文件看关联

- 点「概览」按文件名与已识别的直接关联数量查看模块。排序只能帮助选择起点，不能证明某一份文件是实际运行入口。
- 输入相对路径、文件名或声明名，再按 Enter。同名时可选具体路径。点文件名打开源码，点右侧双箭头可把它设为新的中心。左箭头返回上一层。
- 「引入的模块」对应当前文件直接依赖的本地源码。点带下划线的行号查看引入语句。「引入当前文件」列出反向关系，点名称可核对引用行。
- 对符合测试命名的文件，程序会区分实际引入和仅按名称匹配的候选。两者都不代表执行过测试。
- 点「当前行」或输入 `路径:行号`，查看所在声明和附近的保存版代码。点击声明名跳到开头，点击附近代码的「定位」回到查询行。出现未保存稿或保存版变化时，先核对编程台文件，再刷新。

## 对话工具实测

以下是合成课程项目通过灵元真实只读工具产生的模型可见 JSON，展示时仅增加换行和缩进。没有向在线模型发送请求。项目工具调用时，返回的名称、位置和关系会随本轮对话交给当前模型。界面显示的附近源码不附在结构回执中。

### 长文件定位

查询一份 902 行的 TypeScript 文件中第 740 行所在的范围。

```json
{
  "action": "map",
  "path": "src/long.ts",
  "line": 740
}
```

工具返回 568 个 UTF-16 字符单元，包含查询行和从内到外的声明位置。

```json
{
  "action": "map",
  "source": "saved",
  "center": "src/long.ts",
  "scanned": 1,
  "available": 1,
  "found": 3,
  "notes": [
    "按从内到外排列。",
    "本次仅核对这份文件的保存版。",
    "range 是声明起止行，read 是建议的 read_file 参数。"
  ],
  "rows": [
    {
      "path": "src/long.ts",
      "role": "scope",
      "name": "calculate",
      "owner": "GradeBook",
      "kind": "方法",
      "line": 2,
      "column": 3,
      "length": 9,
      "range": [
        2,
        901
      ],
      "read": {
        "startLine": 728,
        "endLine": 752
      }
    },
    {
      "path": "src/long.ts",
      "role": "focus",
      "line": 740,
      "column": 1
    },
    {
      "path": "src/long.ts",
      "role": "scope",
      "name": "GradeBook",
      "kind": "类",
      "line": 1,
      "column": 14,
      "length": 9,
      "range": [
        1,
        902
      ],
      "read": {
        "startLine": 728,
        "endLine": 752
      }
    }
  ]
}
```

第一条结果是 `GradeBook.calculate`，方法覆盖第 2 至 901 行。若只需查看附近内容，下一步可将路径与 `read` 合并，调用 `read_file` 读取 25 行。

```json
{
  "path": "src/long.ts",
  "startLine": 728,
  "endLine": 752
}
```

### 模块关系

使用 `code_lookup` 查询 `src/grade.ts`。结果中 `imports` 表示引入的模块，`via` 是当前文件的引入行。反向引入的位置指向引入者。测试目录内有两个近似命名文件，其中只有一份实际引入此模块。

```json
{
  "action": "map",
  "path": "src/grade.ts"
}
```

```json
{
  "action": "map",
  "source": "saved",
  "center": "src/grade.ts",
  "scanned": 13,
  "available": 13,
  "partial": true,
  "found": 9,
  "notes": [
    "扫描范围或语法树不完整；未列出不表示不存在。",
    "仅按直接引入统计，未解析的别名、外部包和动态加载不计入。",
    "测试候选仅按文件名匹配。没有运行测试。"
  ],
  "nextOffset": 8,
  "rows": [
    {
      "path": "src/grade.ts",
      "role": "module",
      "line": 1,
      "column": 1,
      "lines": 9,
      "imports": 2,
      "importers": 3
    },
    {
      "path": "src/grade.ts",
      "role": "section",
      "name": "average",
      "kind": "函数",
      "line": 4,
      "column": 17,
      "length": 7,
      "range": [
        4,
        7
      ]
    },
    {
      "path": "src/filter.ts",
      "role": "imports",
      "line": 1,
      "column": 1,
      "kind": "import",
      "via": 1
    },
    {
      "path": "src/main.ts",
      "line": 1,
      "column": 25,
      "kind": "import",
      "role": "incoming"
    },
    {
      "path": "tests/grade.test.ts",
      "line": 1,
      "column": 25,
      "kind": "import",
      "role": "testImport"
    },
    {
      "path": "tests/grade.spec.ts",
      "role": "testCandidate",
      "line": 1,
      "column": 1
    },
    {
      "path": "src/grade.ts",
      "role": "section",
      "name": "round",
      "kind": "函数",
      "line": 9,
      "column": 14,
      "length": 5,
      "range": [
        9,
        9
      ]
    },
    {
      "path": "src/types.ts",
      "role": "imports",
      "line": 1,
      "column": 1,
      "kind": "type",
      "via": 2
    }
  ]
}
```

按原参数加入 `offset: 8`，继续查看另一份重新导出的文件。

```json
{
  "action": "map",
  "source": "saved",
  "center": "src/grade.ts",
  "scanned": 13,
  "available": 13,
  "partial": true,
  "found": 9,
  "notes": [
    "扫描范围或语法树不完整；未列出不表示不存在。",
    "仅按直接引入统计，未解析的别名、外部包和动态加载不计入。",
    "测试候选仅按文件名匹配。没有运行测试。"
  ],
  "offset": 8,
  "rows": [
    {
      "path": "src/reports.ts",
      "line": 1,
      "column": 25,
      "kind": "reexport",
      "role": "incoming"
    }
  ]
}
```

## 范围与限制

- 项目按明确选择的目录和同一账号的当前授权检查。模块图只处理相对路径的静态引入、简单重新导出、未发现同名绑定的字面量 require，以及可明确定位的 Python 顶层导入。外部包、运行时别名、动态路径、多个可能目标和部分复杂语法不推断。具体定义、引用和类型仍用[代码查询](code-lookup.md)。
- 仅返回可用保存版的相对路径、声明名、类型、位置与关系摘要。列号从 1 开始，按 UTF-16 计数。每页最多 12 个位置、6 个文件、2,400 个字符，模型预算较小时会缩短。续页保留原参数并使用 `nextOffset`，文件变动后应从第一页重查。
- 桌面单次最多检查 200 份、3.5 MiB，粗指针设备最多 84 份、2 MiB。指定文件最大 2 MiB，普通候选单份最大 512 KiB。超出范围会标记结果不完整。明确路径加行号时仅定位该文件。同一轮分页可复用文件版本未变的结构摘要，目录变化会使缓存失效。
- 项目结构查询不会替代 `read_file` 的写前核对。没有列出某项，不表示没有其他关联。工具不推断运行时调用次数或实际测试覆盖。
