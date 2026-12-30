import {
  BarChart3,
  BookOpen,
  ChartNoAxesCombined,
  ChartScatter,
  ClipboardList,
  Droplets,
  FilePlus2,
  FlaskConical,
  FolderOpen,
  GitCompareArrows,
  Plus,
  ScanLine,
  Table2,
  Trash2,
} from 'lucide-react'
import { IconButton } from '../ui/primitives'
import type { Dataset } from './data'
import { samples, type Recipe } from './recipes'

const glyphs = {
  summary: ScanLine,
  trend: ChartNoAxesCombined,
  relation: ChartScatter,
  compare: GitCompareArrows,
  distribution: BarChart3,
  clean: Droplets,
}
interface Props {
  tables: Dataset[]
  selected?: string
  disabled: boolean
  choose: (name: string) => void
  view: (data: Dataset) => void
  remove: (data: Dataset) => void
  guide: () => void
  attach: () => void
  recipe: (kind: Recipe) => void
  analyze?: () => void
  survey?: () => void
  newScript: () => void
  library: () => void
}
export function Sidebar(props: Props) {
  const { tables, selected } = props
  return (
    <aside className="lyp-sidebar" aria-label="数据与模板">
      <div className="lyp-strip">
        <button className="lyp-open" onClick={props.library}>
          <FolderOpen size={16} />
          本机脚本
        </button>
        <IconButton icon={FilePlus2} label="新建脚本" onClick={props.newScript} size={16} />
      </div>
      <div className="lyp-sources">
        <div className="lyp-side-head">
          <strong>数据表</strong>
          <span>{tables.length}</span>
          <IconButton
            icon={Plus}
            label="添加数据表"
            disabled={props.disabled}
            onClick={props.attach}
            size={16}
          />
        </div>
        {tables.map((data) => (
          <div key={data.name} className="lyp-dataset" data-primary={data.name === selected}>
            <button
              data-python-table={data.name}
              onClick={() => props.choose(data.name)}
              title={data.name + ' · 设为主表'}
            >
              <Table2 size={15} />
              <div>
                <strong>{data.name}</strong>
                <small>
                  {data.rows.toLocaleString()} 行 · {data.columns.length} 列{' '}
                  {data.name === selected && ' · df'}
                </small>
              </div>
            </button>
            <IconButton
              icon={Trash2}
              label={'移除 ' + data.name}
              onClick={() => props.remove(data)}
              size={14}
            />
          </div>
        ))}
        {tables.length > 0 && (
          <button
            className="text-btn lyp-view-table"
            onClick={() => props.view(tables.find((data) => data.name === selected) ?? tables[0])}
          >
            查看主表
          </button>
        )}
        <button className="lyp-file-add" onClick={props.attach} disabled={props.disabled}>
          <Plus size={16} />
          导入 CSV 或 Excel
        </button>
        <div className="lyp-side-head">
          <strong>分析模板</strong>
        </div>
        <button
          className="lyp-example lyp-science-side"
          disabled={props.disabled || !props.analyze}
          onClick={props.analyze}
        >
          <FlaskConical size={16} />
          科研分析
        </button>
        <button
          className="lyp-example lyp-science-side"
          data-open-survey=""
          disabled={props.disabled || !props.survey}
          onClick={props.survey}
        >
          <ClipboardList size={16} />
          问卷分析
        </button>
        {tables.length > 0 &&
          (Object.keys(samples) as Recipe[]).map((kind) => {
            const Icon = glyphs[kind]
            return (
              <button
                key={kind}
                className="lyp-example"
                data-python-recipe={kind}
                onClick={() => props.recipe(kind)}
                title={samples[kind].note}
                disabled={props.disabled}
              >
                <Icon size={16} />
                {samples[kind].name}
              </button>
            )
          })}
        {!tables.length && <p className="footnote">导入表格后，还可生成数据体检、趋势和清洗脚本。</p>}
      </div>
      <button className="lyp-side-help" onClick={props.guide}>
        <BookOpen size={15} />
        离线运行指南
      </button>
    </aside>
  )
}
