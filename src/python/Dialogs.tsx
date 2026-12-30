import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FileUp,
  FolderOpen,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react'
import { Confirm, IconButton, Modal } from '../ui/primitives'
import type { PythonStudioProps } from './contracts'
import { blank, parseParams, projectBytes, type Card, type Project, type ScriptLibrary } from './projects'
import { baseName, errorText, readRows, tableFile, type Dataset } from './data'
import { defaults, parameters, samples, script, type Recipe } from './recipes'
import { Grid, type ResultProps } from './Output'

type Close = { close: () => void }
type Props = Close & { project: Project; library: ScriptLibrary }
export function Parameters({ project, library, close }: Props) {
  const [params, edit] = useState(project.params)
  const [stdin, input] = useState(project.stdin)
  const [timeout, limit] = useState(project.timeout)
  const [standardOnly, light] = useState(!!project.standardOnly && !project.tables.length)
  const [error, warn] = useState('')
  function accept() {
    try {
      const typed = parseParams(params)
      library.patch({ params: JSON.stringify(typed, null, 2), stdin, timeout, standardOnly })
      close()
    } catch (reason) {
      warn(errorText(reason))
    }
  }
  return (
    <Modal
      title="运行参数"
      hint="只应用于当前本机脚本。每次运行都从新的环境开始。"
      extra="lyp-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" onClick={accept}>
            应用参数
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>参数字典 params</span>
          <textarea
            rows={5}
            spellCheck={false}
            maxLength={8000}
            value={params}
            onChange={(event) => edit(event.target.value)}
          />
          <small>
            输入 JSON 对象，如 <code>{'{"seed": 42}'}</code>。脚本中可用 <code>params["seed"]</code> 读取。
          </small>
        </label>
        <label className="field">
          <span>标准输入</span>
          <textarea
            value={stdin}
            rows={3}
            maxLength={64000}
            onChange={(event) => input(event.target.value)}
            placeholder="每行对应一次 input() 调用"
          />
        </label>
        <label className="field">
          <span>运行时间上限</span>
          <select value={timeout} onChange={(event) => limit(Number(event.target.value))}>
            {[15, 45, 90, 180].map((t) => (
              <option key={t} value={t}>
                {t} 秒
              </option>
            ))}
          </select>
        </label>
        {!project.tables.length && (
          <div>
            <label className="row">
              <input type="checkbox" checked={standardOnly} onChange={(e) => light(e.target.checked)} />
              轻量运行
            </label>
            <p className="footnote">
              适合基础脚本。仅加载内置标准库，暂时停用 NumPy、pandas、display 和
              plot。添加表格后自动恢复完整环境。
            </p>
          </div>
        )}
        {error && (
          <p className="alert-panel" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
export function RecipeDialog({
  data,
  project,
  library,
  kind,
  close,
}: Props & { data: Dataset; kind: Recipe }) {
  const initial = defaults(data)
  const [x, setX] = useState(initial.x)
  const [y, setY] = useState(initial.y)
  const [group, setGroup] = useState(initial.group)
  const match = kind === 'compare',
    line = kind === 'trend',
    pair = kind === 'relation'
  const needsY = pair || match || line || kind === 'distribution'
  const needsX = line || pair
  const invalid =
    (needsY && !data.numeric.includes(y)) ||
    (needsX && (x === y || (pair && !data.numeric.includes(x)))) ||
    (match && !group) ||
    ((match || line) && !!group && (group === y || (line && group === x)))
  const code = script(kind, x, y, group)
  function create() {
    const next = blank(samples[kind].name + ' · ' + data.name.slice(0, -4), code, project.tables)
    next.primary = project.primary
    next.params = parameters(kind)
    close()
    void library.create(next)
  }
  function column(
    title: string,
    value: string,
    change: (value: string) => void,
    options: string[],
    optional = false,
  ) {
    return (
      <label className="field">
        <span>{title}</span>
        <select value={value} onChange={(event) => change(event.target.value)}>
          {optional && <option value="">不分组</option>}
          {!optional && !options.includes(value) && <option value="">选择列</option>}
          {options.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <Modal
      title={samples[kind].name}
      hint={samples[kind].note + ' · 使用 ' + data.name}
      extra="lyp-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button className="btn primary" disabled={invalid} onClick={create}>
            <FilePlus2 size={15} />
            新建分析脚本
          </button>
        </>
      }
    >
      <div className="form-stack">
        {needsY && (
          <div className="lyp-map-fields">
            {needsX && column('横轴', x, setX, pair ? data.numeric : data.columns)}
            {(match || line) && column('分组', group, setGroup, data.columns, line)}
            {column('数值列', y, setY, data.numeric)}
          </div>
        )}
        {invalid && (
          <p className="alert-panel">
            {data.numeric.length ? '请选择不同的有效字段。' : '尚未识别出数值列，请检查输入数据。'}
          </p>
        )}
        {kind === 'compare' && (
          <p className="footnote">
            需要两个独立组。配对样本、重复测量或存在分层的实验请另选适合其设计的分析方法。
          </p>
        )}
        <pre className="lyp-code-sample">{code}</pre>
        <p className="footnote">将保留原脚本，新项目包含相同的数据表。检查代码后可自行运行。</p>
      </div>
    </Modal>
  )
}

export function PreviewDialog({
  data,
  close,
  openTable,
  saveFile,
  warn,
}: ResultProps & Close & { data: Dataset }) {
  const [filter, search] = useState('')
  const [page, move] = useState(0)
  const needle = filter.toLowerCase().trim()
  const rows = useMemo(() => readRows(data), [data])
  const found = useMemo(
    () => (needle ? rows.filter((row) => row.some((value) => value.toLowerCase().includes(needle))) : rows),
    [rows, needle],
  )
  const size = 35
  const pages = Math.max(1, Math.ceil(found.length / size))
  const file = () => tableFile(data.name, [data.columns, ...rows])
  async function send(open = false) {
    try {
      const value = file()
      if (open && openTable) await openTable(value)
      else await saveFile(value.name, 'text/csv;charset=utf-8', value.bytes)
    } catch (error) {
      warn(error)
    }
  }
  return (
    <Modal
      title={data.name}
      hint={data.rows + ' 行 · ' + data.columns.length + ' 列 · ' + data.missing + ' 个空单元格'}
      wide
      extra="lyp-modal"
      close={close}
      foot={
        <>
          {openTable && (
            <button className="btn" onClick={() => void send(true)}>
              <Table2 size={15} />
              转到表格
            </button>
          )}
          <button className="btn primary" onClick={() => void send()}>
            <Download size={15} />
            保存 CSV
          </button>
        </>
      }
    >
      <div className="lyp-page-nav">
        <div className="search-box">
          <Search size={14} />
          <input
            type="search"
            placeholder="在数据表中查找"
            value={filter}
            onChange={(event) => {
              search(event.target.value)
              move(0)
            }}
          />
        </div>
        <IconButton
          icon={ChevronLeft}
          label="上一页"
          disabled={page === 0}
          onClick={() => move(page - 1)}
        />
        <span>
          {page + 1} / {pages}
        </span>
        <IconButton
          icon={ChevronRight}
          label="下一页"
          disabled={page + 1 >= pages}
          onClick={() => move(page + 1)}
        />
      </div>
      <Grid columns={data.columns} values={found.slice(page * size, (page + 1) * size)} />
      <p className="footnote">共匹配 {found.length} 行。导出和转到表格包含整张原表。</p>
    </Modal>
  )
}

export function Scripts({ library, project, close, choose }: Props & { choose: () => void }) {
  const [cards, list] = useState<Card[]>([])
  const [removing, remove] = useState<Card>()
  useEffect(() => {
    let active = true
    void library
      .list()
      .then((value) => {
        if (active) list(value)
      })
      .catch(library.warn)
    return () => {
      active = false
    }
  }, [library])
  return (
    <Modal
      title="本机脚本"
      hint="按账号保存脚本、运行参数和导入的数据。分析结果请单独导出。"
      extra="lyp-modal"
      close={close}
    >
      <div className="row wrap">
        <button
          className="btn sm primary"
          onClick={() => {
            close()
            void library.create(blank())
          }}
        >
          <FilePlus2 size={15} />
          新建
        </button>
        <button
          className="btn sm"
          onClick={() => {
            close()
            choose()
          }}
        >
          <FileUp size={15} />
          导入脚本
        </button>
        <button
          className="btn sm"
          onClick={() => {
            close()
            void library.create({ ...project, title: project.title + ' 副本', id: crypto.randomUUID() })
          }}
        >
          <Copy size={15} />
          另存为副本
        </button>
      </div>
      <div className="lyp-scripts">
        {cards.map((item) => (
          <div key={item.id} data-current={item.id === project.id}>
            <button
              onClick={() => {
                close()
                if (item.id !== project.id) void library.open(item.id)
              }}
            >
              <FolderOpen size={17} />
              <div className="row-data">
                <strong>
                  {item.title || '未命名脚本'}
                  {item.id === project.id ? ' · 当前' : ''}
                </strong>
                <small>
                  {item.tables} 张表 · {item.size.toLocaleString()} 字符 ·{' '}
                  {new Date(item.updated).toLocaleDateString('zh-CN')}
                </small>
              </div>
            </button>
            <IconButton
              label={'移除 ' + item.title}
              icon={Trash2}
              size={15}
              disabled={item.id === project.id}
              onClick={() => remove(item)}
            />
          </div>
        ))}
      </div>
      <p className="footnote">可打开 .py、.ipynb、.lypy 及旧的 .lypy.json。笔记本仅导入代码和注释。</p>
      {removing && (
        <Confirm
          title="移除脚本"
          action="移除"
          danger
          close={() => remove(undefined)}
          confirm={async () => {
            await library.remove(removing.id)
            list((rows) => rows.filter((item) => item.id !== removing.id))
          }}
        >
          将从本机移除《{removing.title}》和该脚本的数据副本。操作不可撤销。
        </Confirm>
      )}
    </Modal>
  )
}

export function ExportDialog({
  project,
  close,
  saveFile,
}: Close & Pick<PythonStudioProps, 'saveFile'> & { project: Project }) {
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  async function save(bundle: boolean) {
    setBusy(true)
    try {
      const bytes = bundle ? projectBytes(project) : new TextEncoder().encode(project.code)
      await saveFile(
        baseName(project.title) + (bundle ? '.lypy' : '.py'),
        bundle ? 'application/json' : 'text/x-python;charset=utf-8',
        bytes,
      )
      close()
    } catch (reason) {
      warn(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="导出脚本"
      hint="导出文件以明文保存，请选择可信位置。"
      extra="lyp-modal"
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="stack">
        <button className="lyp-choice" disabled={busy} onClick={() => void save(false)}>
          <Download size={18} />
          <div>
            <strong>Python 源码 .py</strong>
            <small>仅包含编辑器中的代码。外部环境需自行提供 df、plot 等变量和函数。</small>
          </div>
        </button>
        <button className="lyp-choice" disabled={busy} onClick={() => void save(true)}>
          <FolderOpen size={18} />
          <div>
            <strong>灵元分析项目 .lypy</strong>
            <small>
              包含脚本、参数、标准输入及 {project.tables.length} 张原始数据表。可在另一台设备继续编辑。
            </small>
          </div>
        </button>
        {error && <p className="alert-panel">{error}</p>}
      </div>
    </Modal>
  )
}

export function AskDialog({
  project,
  data,
  close,
  ask,
}: Pick<PythonStudioProps, 'ask'> & Close & { project: Project; data?: Dataset }) {
  const [prompt, write] = useState('')
  const [columns, includeColumns] = useState(false)
  const [code, includeCode] = useState(false)
  const message = [
    '请为灵元 Python 工作室编写可离线执行的 Python 3.14 脚本，用代码块返回。只使用标准库、NumPy 和 pandas，不联网、不安装额外依赖。',
    '已预载 np、pd。主数据表是 df，其他表通过 pd.read_csv(files[i]) 读取，params 是参数字典。display(data, title="结果") 展示表格，plot(data, x="横轴", y="数值列", kind="line", title="趋势") 可用 line、scatter、bar、histogram。将文件写入 output/。',
    columns && data ? '主表字段 ' + JSON.stringify(data.columns) : '',
    code ? '要修改的代码\n' + project.code : '',
    '我的需求\n' + prompt.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return (
    <Modal
      title="让灵元写 Python"
      hint="只带入下方选中的内容。数据表的行和运行输出不会自动发送。"
      extra="lyp-modal"
      close={close}
      foot={
        <>
          <button className="btn" onClick={close}>
            取消
          </button>
          <button
            className="btn primary"
            disabled={!prompt.trim()}
            onClick={() => {
              close()
              ask(message)
            }}
          >
            <Sparkles size={15} />
            带到对话
          </button>
        </>
      }
    >
      <div className="form-stack">
        <label className="field">
          <span>分析需求</span>
          <textarea
            rows={4}
            value={prompt}
            placeholder="例如，比较两组均值并展示分组统计和误差范围"
            onChange={(event) => write(event.target.value)}
          />
        </label>
        {data && (
          <label className="row">
            <input
              type="checkbox"
              checked={columns}
              onChange={(event) => includeColumns(event.target.checked)}
            />
            附上主表列名
          </label>
        )}
        <label className="row">
          <input type="checkbox" checked={code} onChange={(event) => includeCode(event.target.checked)} />
          附上当前脚本
        </label>
        <details>
          <summary>查看将带入对话的完整内容</summary>
          <pre className="lyp-code-sample">{message}</pre>
        </details>
      </div>
    </Modal>
  )
}

export function HelpDialog({ close, practice }: Close & { practice?: () => void }) {
  return (
    <Modal
      title="离线运行指南"
      hint="Python 3.14.2 · NumPy 2.4.6 · pandas 3.0.2"
      extra="lyp-modal"
      close={close}
    >
      <div className="lyp-help">
        <details>
          <summary>练习模板 · 比较两组观测趋势</summary>
          <p>使用 24 条合成记录练习分组汇总、绘图和导出。将新建一个独立脚本，点「运行」才会执行。</p>
          <button className="btn" disabled={!practice} onClick={practice}>
            <FilePlus2 size={15} />
            新建练习副本
          </button>
        </details>
        <h3>执行范围</h3>
        <p>
          按 Ctrl + Enter 运行选中片段或全部代码。Shift + Enter 运行当前 <code># %%</code>{' '}
          单元。每次运行从全新的隔离环境开始，片段无法使用上次运行的变量。未导入表格时可在参数里开启轻量运行。
        </p>
        <h3>表格与参数</h3>
        <p>
          第一行作为表头，CSV、TSV 和 XLSX 可见工作表会转成 UTF-8 CSV。主表用 pandas 默认类型推断读入为{' '}
          <code>df</code>。编号含前导零时可以按文本重新读取。
        </p>
        <pre className="lyp-code-sample">{`# files[0] 是主表，依次为其他表
df = pd.read_csv(files[0], dtype=str)
display(df.head(), title="前五行")
print(params.get("seed", 42))`}</pre>
        <h3>问卷分析</h3>
        <p>
          从数据页或科研分析打开问卷分析。用量表与信度核对反向题、逐人得分和 Cronbach
          α，或用分类交叉表查看频数与关联。
          在阅读空间合成示例上可先练习。正式分析请核对表头、缺失标记及一人一行的前提。
        </p>
        <h3>绘图与保存</h3>
        <pre className="lyp-code-sample">{`data = pd.DataFrame({"月": [1, 2, 3], "值": [5, 8, 6]})
plot(data, x="月", y="值", kind="bar", title="变化")
data.to_csv("output/数据.csv", index=False)`}</pre>
        <p>
          <code>plot</code> 支持 line、bar、scatter、histogram。每次最多展示 12 张图表。<code>output/</code>{' '}
          可带回 12 个文件，总计不超过 8 MiB。下一次运行会清空旧结果。
        </p>
        <h3>本机与隐私</h3>
        <p>
          仅向脚本提供此项目的数据、参数和标准输入。脚本不能联网、安装新包或打开本机目录。大型库、系统命令及部分依赖原生接口的标准库不可用。
        </p>
        <p>
          最多导入 12 张表和 8 MiB 数据。每表含表头最多 10,000 行、200 列，同一工作簿不超过 250,000
          格。工作簿公式仅使用已保存的计算结果。
        </p>
      </div>
    </Modal>
  )
}
