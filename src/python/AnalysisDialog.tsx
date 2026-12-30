import { useRef, useState } from 'react'
import { ChevronRight, ClipboardList, FileSpreadsheet } from 'lucide-react'
import { Modal, Spinner } from '../ui/primitives'
import { accept, errorText, filesFrom, readTables, type Dataset } from './data'
import { blank, type Project } from './projects'
import { classroom, isMeasurementExample } from './research/analysis'
import { Builder, type Launch } from './research/Builder'
import { schoolSurvey } from './survey/model'
import { SurveyBuilder } from './survey/SurveyBuilder'

type Mode = 'analysis' | 'survey'
type Props = { mode: Mode; project: Project; close: () => void; start: Launch }

function session(mode: Mode, project: Project, selected?: Dataset) {
  const table =
    selected ?? project.tables.find((item) => item.name === project.primary) ?? project.tables[0]
  // Entering the survey from a classroom exercise must not silently substitute a different sample.
  const unrelated = mode === 'survey' && table && isMeasurementExample(table)
  return { mode, project, source: unrelated ? undefined : table }
}

export function AnalysisDialog({ mode, project, close, start }: Props) {
  const [current, select] = useState(() => session(mode, project))
  const input = useRef<HTMLInputElement>(null)
  const [reading, wait] = useState(false)
  const [issue, warn] = useState('')
  const survey = current.mode === 'survey'
  const openSurvey = (source?: Dataset) => {
    warn('')
    select(session('survey', current.project, source))
  }

  if (current.source) {
    const props = { project: current.project, close, start }
    return survey ? (
      <SurveyBuilder {...props} source={current.source} />
    ) : (
      <Builder {...props} survey={openSurvey} />
    )
  }

  function openTables(tables: Dataset[]) {
    // These files stay local to the dialog until the user creates or runs a script.
    const copy = blank('待分析数据', '', tables)
    select({ mode: current.mode, project: copy, source: tables[0] })
  }
  async function load(picked: File[]) {
    if (!picked.length || reading) return
    wait(true)
    warn('')
    try {
      openTables(await readTables(await filesFrom(picked)))
    } catch (error) {
      warn(errorText(error))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      key={current.mode}
      title={survey ? '问卷分析' : '科研分析'}
      hint={survey ? '每行一份答卷，第一行填写题目或字段名。' : '第一行填写字段名，每行一条记录。'}
      extra="lyp-modal"
      small
      close={close}
    >
      <div className="lyp-intake">
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={accept}
          data-python-import="analysis"
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            e.currentTarget.value = ''
            void load(files)
          }}
        />
        <button className="btn primary" disabled={reading} onClick={() => input.current?.click()}>
          {reading ? <Spinner /> : <FileSpreadsheet size={17} />}
          {reading ? '正在读取表格…' : '选择 CSV、TSV 或 Excel'}
        </button>
        {issue && (
          <p className="alert-panel" role="alert">
            {issue}
          </p>
        )}
        <p>只在本机读取。核对字段后再创建脚本，当前项目保持不变。</p>
        {current.project.tables
          .filter((table) => !isMeasurementExample(table))
          .map((table) => (
            <button key={table.name} className="btn" disabled={reading} onClick={() => openSurvey(table)}>
              使用当前表格 · {table.name}
            </button>
          ))}
        {!survey && (
          <button
            type="button"
            className="lyq-research-entry"
            disabled={reading}
            onClick={() => openSurvey()}
          >
            <ClipboardList size={16} />
            问卷分析
            <small>量表计分、信度与交叉表</small>
            <ChevronRight size={15} />
          </button>
        )}
        <details>
          <summary>用练习数据熟悉操作</summary>
          <p>{survey ? '校园阅读空间满意度，46 份合成答卷。' : '模拟阅读训练，14 行合成课堂记录。'}</p>
          <button
            type="button"
            className="btn"
            disabled={reading}
            onClick={() => openTables([survey ? schoolSurvey() : classroom()])}
          >
            {survey ? '试用合成问卷' : '使用课堂示例'}
          </button>
        </details>
      </div>
    </Modal>
  )
}
