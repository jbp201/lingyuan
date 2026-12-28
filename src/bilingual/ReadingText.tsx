import { Fragment, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { render } from 'katex'
import 'katex/dist/katex.min.css'
import type { Equation } from '../studio/documents/typesetting'
import { formulaFragments } from '../studio/slides/math-text'
import type { Direction } from './model'
import { pair, type Matcher } from './terms'

function Formula({ raw, display, source }: Equation) {
  const host = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = host.current!
    try {
      render(source, node, {
        displayMode: display,
        throwOnError: true,
        trust: false,
        strict: false,
        maxExpand: 300,
        maxSize: 16,
      })
    } catch {
      node.textContent = raw
    }
  }, [source, display, raw])
  return <span ref={host} className="lybi-formula" data-display={display} title={raw} />
}

type Props = { value: string; match?: Matcher; direction: Direction }
export function Marked({ value, match, direction }: Props) {
  if (!match) return <>{value}</>
  const nodes: ReactNode[] = []
  let at = 0
  for (const hit of match(value)) {
    nodes.push(value.slice(at, hit.index))
    nodes.push(
      <mark key={hit.index} title={pair(hit.term, direction)[1]}>
        {hit.text}
      </mark>,
    )
    at = hit.index + hit.text.length
  }
  nodes.push(value.slice(at))
  return <>{nodes}</>
}

/** Preview recognized math only. Editors and exports continue to use the literal source. */
export function ReadingText(props: Props) {
  const atoms = useMemo(() => {
    try {
      return formulaFragments(props.value)
    } catch {
      return [props.value]
    }
  }, [props.value])
  if (atoms.length > 64) return <Marked {...props} />
  return (
    <>
      {atoms.map((atom, i) => (
        <Fragment key={i}>
          {typeof atom === 'string' ? (
            <Marked {...props} value={atom} />
          ) : atom.problem || atom.source.length > 1200 ? (
            atom.raw
          ) : (
            <Formula {...atom} />
          )}
        </Fragment>
      ))}
    </>
  )
}
