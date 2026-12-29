import { useId } from 'react'
import type { Shortcut } from './layout'

const colors: Record<string, [string, string, string]> = {
  indigo: ['#adb5ff', '#6755e4', '#3934a8'],
  blue: ['#8ccfff', '#3a81ed', '#2852b1'],
  teal: ['#73ded3', '#0aa597', '#036658'],
  amber: ['#ffd68f', '#fc9955', '#c95529'],
  green: ['#a7dea0', '#58ad59', '#126348'],
  rose: ['#ffa4ab', '#ef6384', '#aa3365'],
  violet: ['#ceb2ff', '#9660ed', '#5232ac'],
}
export function HomeGlyph({ tool }: { tool: Shortcut }) {
  const id = 'g' + useId().replace(/\W/g, '')
  const [light, mid, dark] = colors[tool.tone] || colors.indigo
  const front = 'url(#' + id + 'a)'
  const paper = 'url(#' + id + 'b)'
  const Icon = tool.icon
  const kind = tool.key
  return (
    <svg viewBox="0 0 78 58" fill="none" aria-hidden="true" className="ly-home-glyph">
      <defs>
        <linearGradient id={id + 'a'} x1="0.2" x2=".85" y1="0" y2="1">
          <stop stopColor={light} />
          <stop offset=".62" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={id + 'b'} x1=".4" y1=".15" x2=".4" y2="1">
          <stop stopColor="white" />
          <stop offset="1" stopColor={light} />
        </linearGradient>
      </defs>
      {kind === 'listen' ? (
        <>
          <rect x="9" y="12" rx="11" width="56" height="38" fill={dark} />
          <rect x="9" y="8" rx="11" width="56" height="39" fill={front} />
          <g stroke="white" strokeLinecap="round" strokeWidth="3.1">
            {[5, 11, 19, 12, 26, 16, 8, 12, 5].map((h, i) => (
              <path key={i} d={'M' + (17 + i * 5) + ' ' + (27 - h / 2) + 'v' + h} />
            ))}
          </g>
          <circle cx="59" cy="43" r="8" fill="white" />
          <circle cx="59" cy="43" r="5" fill="#ff785e" />
        </>
      ) : kind === 'study' ? (
        <>
          <rect x="10" y="10" width="46" height="35" rx="6" fill={dark} transform="rotate(-16 33 27)" />
          <rect x="18" y="7" width="48" height="36" rx="6" fill={front} />
          <g transform="rotate(8 41 33)">
            <rect x="19" y="14" width="48" height="36" rx="6" fill={paper} stroke={light} />
            <path d="M27 24h16M27 29h9" stroke={dark} strokeWidth="2.5" strokeLinecap="round" />
            <path d="M54 14v12l4-4 4 4V14" fill="#ff8964" />
            <path
              d="m35 39 4 4 9-9"
              fill="none"
              stroke={dark}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </>
      ) : kind === 'knowledge' ? (
        <>
          <path d="M11 14q0-5 5-5h13l5 6h21q5 0 5 5v24q0 6-6 6H17q-6 0-6-6Z" fill={dark} />
          <rect x="18" y="14" width="35" height="26" rx="3" fill={light} transform="rotate(-9 35 27)" />
          <rect x="19" y="16" width="36" height="27" rx="2" fill="#fff" transform="rotate(4 35 27)" />
          <path d="M8 26q-1-4 4-4h40q4 0 5 4l4 18q0 6-6 6H18q-5 0-6-5Z" fill={front} />
          <path d="m54 35 11 13" stroke={dark} strokeWidth="7" strokeLinecap="round" />
          <circle cx="47.5" cy="28.5" r="12" fill="#e7fcff" stroke="#fff" strokeWidth="4" />
          <circle cx="47.5" cy="28.5" r="9" fill={paper} />
          <path d="M43 24q-3 2-2 6" stroke="white" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : kind === 'papers' ? (
        <>
          <path fill={dark} d="M7 18l29 9 31-10v28l-30 9-30-9z" />
          <path fill={front} d="M7 15l29 9 31-10v27l-30 10L7 41Z" />
          <path fill={light} d="M12 11q14-2 24 7 12-11 26-9v28q-15-2-26 8-10-8-24-7z" />
          <path fill={paper} d="M14 8q11-2 22 6v27q-10-8-22-6z" />
          <path fill="#fff" d="M36 14Q47 4 60 5v27q-13-1-24 9z" />
          <g fill="none" stroke={mid} strokeWidth="1.6" strokeLinecap="round" opacity=".76">
            <path d="M19 16q7 .5 12 4M19 21q7 .5 12 4m10-5q6-5 14-6m-14 11q6-5 14-6m-14 11q3-3 8-4" />
          </g>
          <path fill="#43d5b5" d="M63 0q1.1 8 9 9-7.9.8-9 9-1-8-9-9 8-1 9-9" />
        </>
      ) : kind === 'studio' || kind === 'word' ? (
        <>
          <rect x="16" y="8" width="40" height="43" rx="7" fill={front} transform="rotate(-13 36 30)" />
          <rect
            x="27"
            y="7"
            width="36"
            height="45"
            rx="6"
            transform="rotate(8 45 29)"
            fill={paper}
            stroke={light}
          />
          <g transform="rotate(8 45 29)">
            <rect x="33" y="14" width="23" height="10" rx="2" fill={front} />
            <path stroke={mid} strokeWidth="2" strokeLinecap="round" d="M34 29h21M34 34h19M34 39h11" />
          </g>
          <g transform="rotate(42 59 34)">
            <path fill="#ffaf48" d="M55 20h7v25h-7z" />
            <path fill="#ffdc81" d="M55 20h3v25h-3z" />
            <path fill={dark} d="m55 45 3.5 7 3.5-7z" />
            <path fill="#fa825a" d="M55 20v-4a3.5 3.5 0 0 1 7 0v4z" />
          </g>
        </>
      ) : kind === 'link' ? (
        <>
          <rect x="6" y="10" width="52" height="35" rx="5" fill={dark} />
          <rect x="8" y="10" width="50" height="33" rx="5" fill={front} />
          <rect x="12" y="14" width="42" height="25" rx="2.5" fill={paper} />
          <path fill={front} d="m6 42-4 5q0 3 4 3h50l5-5z" />
          <rect x="45" y="21" width="23" height="34" rx="6" fill={dark} />
          <rect x="47" y="19" width="22" height="34" rx="5" fill={front} />
          <path stroke="#fff" strokeLinecap="round" strokeWidth="1.8" d="M54 49h8" />
          <path d="m20 25 26-7-8 19-9-8z" fill="#6566eb" />
          <path d="m20 25 26-7-16 10-3 5-1-6z" fill="#9c9cff" />
          <path d="M63 2q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8" fill="#20c3a2" />
        </>
      ) : kind === 'python' ? (
        <>
          <g transform="rotate(-6 39 30)">
            <rect x="10" y="10" width="55" height="41" rx="7" fill={dark} />
            <rect x="10" y="7" width="55" height="41" rx="7" fill={paper} stroke={light} />
            <rect x="18" y="30" width="8" height="12" rx="2" fill={front} />
            <rect x="29" y="24" width="8" height="18" rx="2" fill={front} />
            <rect x="40" y="27" width="8" height="15" rx="2" fill={front} />
            <rect x="51" y="18" width="8" height="24" rx="2" fill={front} />
            <path
              d="m20 24 12-7 12 3 12-9"
              stroke={dark}
              strokeWidth="2.3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle cx="56" cy="11" r="4.7" fill="#ffac4d" stroke="#fff" strokeWidth="1.8" />
          </g>
        </>
      ) : kind === 'code' ? (
        <>
          <g transform="rotate(-6 37 30)">
            <rect x="11" y="11" width="54" height="39" rx="7" fill={dark} />
            <rect x="11" y="8" width="54" height="39" rx="7" fill={front} />
            <path fill="#193853" d="M14 17h48v23q0 4-4 4H18q-4 0-4-4z" />
            <circle cx="18" cy="13" r="1.5" fill="white" />
            <circle cx="23" cy="13" r="1.5" fill="white" opacity=".7" />
            <path
              d="m29 25-7 5 7 5m14-10 7 5-7 5"
              stroke="white"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="m38 23-4 14" stroke={light} strokeWidth="2.5" strokeLinecap="round" />
          </g>
          <path d="M60 32q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10" fill="#6ae6cd" />
        </>
      ) : kind === 'creative' ? (
        <>
          <path fill={light} d="M13 18 37 5l24 12-24 14z" />
          <path fill={front} d="m13 18 24 13v24L13 42z" />
          <path fill={dark} d="M61 17 37 31v24l24-14z" />
          <path d="M37 5v26m24-14L37 31 13 18" stroke="#fff" strokeWidth="1.5" opacity=".6" />
          <path d="M60 1q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8" fill="#ffbd5e" />
        </>
      ) : (
        <>
          <rect
            x="14"
            y="8"
            width="44"
            height="41"
            rx="10"
            transform="rotate(-11 36 28)"
            fill={paper}
            stroke={light}
          />
          <g transform="rotate(6 42 30)">
            <rect x="20" y="10" width="44" height="42" rx="10" fill={dark} />
            <rect x="20" y="8" width="44" height="41" rx="10" fill={front} />
            <g transform="translate(30 16)" color="#fff">
              <Icon size={24} strokeWidth={1.9} />
            </g>
          </g>
        </>
      )}
    </svg>
  )
}
