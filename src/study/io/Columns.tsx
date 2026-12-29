import { ArrowLeftRight, ChevronDown } from 'lucide-react'
import { columnName } from '../../studio/sheets/delimited'
import { fields, fieldNames } from './cards'
import { suggest, type Grid, type Mapping, type SheetReader } from './tables'
import { Toggle } from './parts'

export type Assignment = { header: boolean; map: Mapping }
export type Choice = { index: number; delimiter: string }

export function Columns({
  reader,
  table,
  choice,
  change,
  assignment,
  assign,
}: {
  reader: SheetReader
  table?: Grid
  choice: Choice
  change: (value: Choice) => void
  assignment?: Assignment
  assign: (next: Assignment) => void
}) {
  const { index, delimiter } = choice
  const map = assignment?.map
  const header = !!assignment?.header
  const label = (i: number) => (i < 0 ? '未选' : columnName(i) + ' 列')
  return (
    <section className="lycard-section">
      <div className="lycard-bar">
        {reader.encoding ? (
          <label>
            分隔符
            <select
              aria-label="分隔符"
              value={delimiter}
              onChange={(e) => change({ index, delimiter: e.currentTarget.value })}
            >
              <option value="">自动识别</option>
              <option value=",">逗号</option>
              <option value={'\t'}>制表符</option>
              <option value=";">分号</option>
            </select>
          </label>
        ) : (
          <label>
            工作表
            <select
              aria-label="工作表"
              value={index}
              onChange={(e) => change({ index: Number(e.currentTarget.value), delimiter })}
            >
              {reader.names.map((name, i) => (
                <option value={i} key={i}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {table && map && (
          <Toggle value={header} onChange={(value) => assign(suggest(table, value))}>
            首行为列名
          </Toggle>
        )}
      </div>
      {table && map && (
        <>
          <details className="lycard-fold" key={index + '-' + delimiter}>
            <summary>
              正面 {label(map.front)} · 反面 {label(map.back)}
              <span>
                指定列 <ChevronDown size={15} />
              </span>
            </summary>
            <div>
              <div className="lycard-bar">
                <small>未指定的列不会导入。更改列会重新选择卡片。</small>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => assign({ header, map: { ...map, front: map.back, back: map.front } })}
                >
                  <ArrowLeftRight size={14} />
                  对调正反面
                </button>
              </div>
              <div className="lycard-columns">
                {fields.map((name) => (
                  <label key={name}>
                    {fieldNames[name]}
                    <select
                      aria-label={fieldNames[name] + '列'}
                      value={map[name]}
                      onChange={(e) =>
                        assign({ header, map: { ...map, [name]: Number(e.currentTarget.value) } })
                      }
                    >
                      <option value={-1}>
                        {name === 'front' || name === 'back' ? '请选择' : '不使用'}
                      </option>
                      {table.columns.map((i) => {
                        const value = header ? table.rows[0]?.values[i]?.trim() : ''
                        return (
                          <option key={i} value={i}>
                            {label(i)}
                            {value ? ' · ' + value.slice(0, 42) : ''}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                ))}
              </div>
              <small>来源和原句还需在下方单独勾选。标签可用逗号或分号分隔。</small>
            </div>
          </details>
          {!!table.notes.length && <small>{table.notes.join(' ')}</small>}
        </>
      )}
    </section>
  )
}
