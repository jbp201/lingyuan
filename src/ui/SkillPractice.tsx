import { lazy, Suspense, useState } from 'react'
import { ArrowUpRight, BookOpenCheck, Braces, Check, PenLine } from 'lucide-react'
import type { Practice } from '../catalog/practice'
import type { Skill } from '../core/types'
import { products } from '../plans/state'
import { Spinner } from './primitives'
import '../guides/forms/forms.css'
import './SkillPractice.css'

const Fill = lazy(() => import('../guides/forms/Fill'))
const Designer = lazy(() => import('../guides/forms/Designer'))

export type PracticeAction = 'sample' | 'fill' | 'save'
export type PracticeForm = {
  action: Exclude<PracticeAction, 'sample'>
  role: Skill
  exercise: Practice
}

export function PracticeEditor({
  task,
  close,
  edit,
}: {
  task: PracticeForm
  close: () => void
  edit: () => void
}) {
  return (
    <Suspense fallback={<Spinner />}>
      {task.action === 'save' ? (
        <Designer original={task.exercise.template} close={close} />
      ) : (
        <Fill item={task.exercise.template} role={task.role} close={close} edit={edit} />
      )}
    </Suspense>
  )
}

function QuickCheck({ quiz }: { quiz: NonNullable<Practice['quiz']> }) {
  const [picked, setPicked] = useState<number>()
  const solved = picked === quiz.correct
  return (
    <details className="ly-practice-quiz">
      <summary>本机自测 · 单选题</summary>
      <fieldset>
        <legend>{quiz.prompt}</legend>
        {quiz.choices.map((choice, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={picked === i}
            data-outcome={picked !== i ? undefined : solved ? 'correct' : 'retry'}
            onClick={() => setPicked(i)}
          >
            <b>{'ABC'[i]}</b>
            <span>{choice}</span>
          </button>
        ))}
      </fieldset>
      <div role="status" className="ly-practice-result">
        {picked === undefined
          ? '选择后在本机判分，不调用模型。'
          : solved
            ? '答对了。可展开下方核对要点查看依据。'
            : '再看一遍材料，试试其他选项。'}
      </div>
    </details>
  )
}

export function PracticePanel({
  exercise,
  before,
  act,
}: {
  exercise: Practice
  before: string
  act: (action: PracticeAction) => void
}) {
  const { title, sample, template, checks } = exercise
  return (
    <section className="ly-practice" aria-label="练习与专属模板">
      <div className="ly-practice-kicker">
        <BookOpenCheck size={16} /> 示例练习
      </div>
      <h3>{title}</h3>
      <p className="ly-practice-material">{sample}</p>
      {exercise.quiz && <QuickCheck quiz={exercise.quiz} />}
      <details>
        <summary>查看核对要点</summary>
        <ul>
          {checks.map((note, i) => (
            <li key={i}>
              <Check size={15} strokeWidth={2.4} />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      </details>
      <div className="ly-practice-run">
        <button className="btn primary sm" onClick={() => act('sample')}>
          {before}
          {before ? '练习' : '用示例练习'}
          <ArrowUpRight size={15} />
        </button>
        <small>使用合成材料，仅放入对话草稿。</small>
      </div>
      <section className="ly-practice-template" aria-label="专属任务模板">
        <div className="ly-practice-kicker">
          <Braces size={16} /> 专属任务模板
        </div>
        <p>
          {template.form.topic
            .split(/(\{\{[^{}]+\}\})/u)
            .map((text, i) => (i % 2 ? <mark key={i}>{text.slice(2, -2)}</mark> : text))}
        </p>
        <small>
          {template.fields.length} 项填空 · {template.form.spec.map((v) => products[v]).join('、')}
          {template.form.check && ' · 先核对材料'}
        </small>
        <div className="ly-practice-actions">
          <button className="btn sm" onClick={() => act('fill')}>
            <PenLine size={14} /> {before}填模板
          </button>
          {!before && (
            <button className="text-btn" onClick={() => act('save')}>
              另存为我的模板
            </button>
          )}
        </div>
      </section>
    </section>
  )
}
