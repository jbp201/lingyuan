export interface Template {
  id: 'focus' | 'report' | 'symbols' | 'blank'
  name: string
  description: string
  files: Record<string, string>
  main: string
}

export const templates: Template[] = [
  {
    id: 'focus',
    name: '专注时钟',
    description: 'HTML · CSS · JavaScript',
    main: 'index.html',
    files: {
      'index.html': `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8">
    <title>专注时钟</title>
    <link rel="stylesheet" href="./style.css">
  </head>
  <body>
    <main>
      <p>FOCUS / 专注时钟</p>
      <div class="dial"><time>25:00</time></div>
      <label>本轮目标<input placeholder="打算完成什么？"></label>
      <section>
        <button id="run">开始专注</button>
        <button id="reset">重置</button>
      </section>
    </main>
    <script src="timer.js"></script>
  </body>
</html>
`,
      'style.css': `* { box-sizing: border-box }
body {
  --ink: #242042;
  --primary: #6952d9;
  font-family: system-ui, sans-serif;
  background: #f3f1ff;
  color: var(--ink);
  min-height: 100vh;
  display: grid;
  place-items: center;
  margin: 0;
}
main { text-align: center; padding: 24px; width: min(100%, 410px) }
p { font-size: 12px; letter-spacing: .16em; font-weight: 700 }
.dial {
  --done: 0%;
  width: min(62vw, 220px);
  aspect-ratio: 1;
  border-radius: 50%;
  padding: 8px;
  margin: 28px auto;
  background: conic-gradient(var(--primary) var(--done), #dfd8fc 0);
}
time {
  background: #faf9ff;
  width: 100%;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  border-radius: inherit;
  font: 600 clamp(24px, 11vw, 50px) ui-monospace, monospace;
}
label { display: grid; gap: 10px; font-size: 13px; text-align: left }
input, button { border: 0; border-radius: 12px; font: inherit; padding: 12px }
input { background: white; outline-color: var(--primary); width: 100% }
section { display: flex; gap: 10px; margin-top: 18px }
button { cursor: pointer; background: #e5e1ff; color: var(--ink); padding-inline: 20px }
#run { flex: 1; background: var(--primary); color: white }
`,
      'timer.js': `const total = 25 * 60
const run = document.querySelector('#run')
const dial = document.querySelector('.dial')
const time = document.querySelector('time')
let remaining = total
let deadline = 0

function paint() {
  if (deadline) remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  if (remaining === 0) deadline = 0
  time.textContent = [Math.floor(remaining / 60), remaining % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
  run.textContent = deadline ? '暂停' : remaining === 0 ? '再来一轮' : '开始专注'
  dial.style.setProperty('--done', ((total - remaining) / total * 100) + '%')
}
run.addEventListener('click', () => {
  if (!remaining) remaining = total
  deadline = deadline ? 0 : Date.now() + remaining * 1000
  paint()
})
document.querySelector('#reset').addEventListener('click', () => {
  remaining = total
  deadline = 0
  paint()
})
setInterval(paint, 250)
`,
    },
  },
  {
    id: 'report',
    name: '数据小实验',
    description: 'JavaScript · 内置运行',
    main: 'summary.js',
    files: {
      'summary.js': `// 替换为自己的测量结果，再点“运行”。
const samples = [14.2, 13.9, 15.0, 14.3, 14.4, 14.1, 14.5]
const sorted = [...samples].sort((a, b) => a - b)
const mean = samples.reduce((s, value) => s + value, 0) / samples.length
const middle = Math.floor(sorted.length / 2)
const median = sorted.length % 2
  ? sorted[middle]
  : (sorted[middle - 1] + sorted[middle]) / 2

console.log('样本数', samples.length)
console.log('均值', mean.toFixed(3))
console.log('中位数', median)
console.log('极差', (sorted.at(-1) - sorted[0]).toFixed(3))
console.log('高于均值', samples.filter(value => value > mean))
`,
    },
  },
  {
    id: 'symbols',
    name: '积分看板',
    description: 'TypeScript · 跨文件重构',
    main: 'src/score.ts',
    files: {
      'src/score.ts': `// 选中下面的 award，点「符号 → 引用」查看调用。
export function award(minutes: number) {
  return Math.floor(Math.max(0, minutes) / 5)
}

export class Board {
  score = 0

  add(minutes: number) {
    this.score += award(minutes)
  }
}

const demo = new Board()
demo.add(25)
demo.add(10)
console.log('本轮积分', demo.score)
`,
      'src/public.ts': `export { award, Board } from './score'
`,
      'app.ts': `import { award, Board } from '@/public'

// 重命名 award 时，观察简写属性如何保留原来的键。
export const actions = { award }
export const board = new Board()
export const nextGoal = award(50)
console.log('下一个目标', nextGoal)
`,
      'summary.js': `import { award as points } from './src/score.js'

export const weekly = [25, 40, 15].map(points)

// 同名参数有自己的作用域。
export function label(award = 0) {
  return award + ' 分'
}
`,
      'tsconfig.json': `{
  "compilerOptions": {
    "strict": true,
    "allowJs": true,
    "noEmit": true,
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src", "app.ts", "summary.js"]
}
`,
    },
  },
  {
    id: 'blank',
    name: '空白项目',
    description: '按需添加源码文件',
    main: 'main.js',
    files: { 'main.js': '' },
  },
]
