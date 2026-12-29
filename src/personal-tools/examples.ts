import type { FileSet } from '../delivery/files'

function page(title: string, body: string, css: string, script: string) {
  return (
    '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' +
    title +
    '</title>\n<style>\n' +
    base +
    css +
    '\n</style>\n</head>\n<body>\n<main>' +
    body +
    '</main>\n<script>\n' +
    script +
    '\n</script>\n</body>\n</html>\n'
  )
}
const base = `:root{color-scheme:light dark;--bg:#f7f6f1;--text:#162d29;--muted:#62716c;--sub:#dde1d9;--accent:#006555;--white:#fff;--fill:#ffffff}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,'Microsoft YaHei',sans-serif;color:var(--text);background:var(--bg);font-variant-numeric:tabular-nums}
main{max-width:640px;margin:auto;padding:clamp(18px,5vh,50px) clamp(16px,5vw,44px)}
h1{font-size:clamp(20px,4vw,28px);font-weight:650;margin:0;line-height:1.4}
header,footer,.between{display:flex;align-items:center;justify-content:space-between;gap:10px}
header{border-bottom:1px solid var(--sub);padding-bottom:15px}
small,p,label{font-size:14px;color:var(--muted);line-height:1.65}
button,input{font:inherit;color:inherit}
button{border:1px solid var(--sub);border-radius:14px;min-height:46px;padding:0 18px;cursor:pointer;background:var(--fill)}
button.primary{background:var(--accent);color:var(--white);border-color:transparent}
button:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button:active{transform:scale(.98)}
footer{gap:12px;margin-top:22px}
footer button{flex:1}
@media(prefers-color-scheme:dark){:root{--bg:#121e1a;--text:#eef5ed;--muted:#b5c2bb;--sub:#364840;--accent:#89e2c1;--white:#122a20;--fill:#20312b}}
`
const bill = page(
  '活动分账',
  `
<header><h1>活动分账</h1><small>元 / 人</small></header>
<section class="fields">
  <label>总支出（元）<input id="sum" type="text" inputmode="decimal" value="232.00"></label>
  <label>参与人数<input id="people" type="text" inputmode="numeric" value="6"></label>
  <label>公共经费抵扣（元）<input id="discount" type="text" inputmode="decimal" value="0"></label>
</section>
<section aria-live="polite" aria-atomic="true">
  <small>实际平摊</small><strong id="total"></strong>
  <div id="result"></div><p id="hint"></p>
</section>
<footer><button id="example">填入示例</button><button id="reset" class="primary">清空重算</button></footer>`,
  `.fields{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:24px 0}
label{display:grid;gap:5px;min-width:0}
.fields label:last-child{grid-column:1/-1}
input{border:1px solid var(--sub);color:var(--text);background:var(--fill);font-size:19px;min-height:50px;padding:8px 12px;border-radius:12px;width:100%}
strong{display:block;font-weight:620;font-size:clamp(32px,9vw,52px);letter-spacing:-.03em;overflow-wrap:anywhere}
#result{margin-top:18px}
.between{padding:13px 0;border-top:1px solid var(--sub);font-size:15px}
.between b{font-size:18px;color:var(--accent)}
#hint{margin:5px 0}
@media(max-height:620px){
  main{padding-block:14px}
  header{padding-bottom:9px}
  .fields{gap:8px;margin:13px 0}
  input{min-height:42px}
  strong{font-size:31px}
  #result,footer{margin-top:10px}
  .between{padding:8px 0}
}
`,
  `const byId=id=>document.getElementById(id)
const fields=['sum','people','discount'].map(byId)
const value=n=>(n/100).toFixed(2)
function cents(raw){
  if(!/^\\d{1,8}(?:\\.\\d{1,2})?$/.test(raw))return NaN
  const parts=raw.split('.')
  return Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'))
}
function line(n,each){
  if(!n)return
  const row=document.createElement('div')
  row.className='between'
  const label=document.createElement('span'), amount=document.createElement('b')
  label.textContent=n.toLocaleString()+' 人，每人'
  amount.textContent=value(each)+' 元'
  row.append(label,amount)
  byId('result').append(row)
}
function recalc(){
  const [raw,p,cut]=fields.map(el=>el.value.normalize('NFKC').trim())
  const n=/^\\d{1,5}$/.test(p)?Number(p):0, discount=cents(cut||'0'),sum=cents(raw)
  byId('result').replaceChildren()
  const reason=!Number.isFinite(sum)||!Number.isFinite(discount)?'请填写非负金额，最多两位小数。':!n?'请填写 1 到 99999 之间的整数人数。':sum<discount?'公共经费抵扣不能超过总支出。':''
  if(reason){
    byId('total').textContent='—'
    byId('hint').textContent=reason
    return
  }
  const total=sum-discount,flat=Math.floor(total/n),remainder=total%n
  byId('total').textContent=value(total)+' 元'
  line(n-remainder,flat)
  line(remainder,flat+1)
  byId('hint').textContent=remainder?'尾差已均摊到分，两种金额合计等于实际平摊额。':'所有人支付相同金额。'
}
function setAll(values){ fields.forEach((el,i)=>el.value=values[i]);recalc() }
fields.forEach(el=>el.addEventListener('input',recalc))
byId('example').onclick=()=>setAll(['232.00','6','0'])
byId('reset').onclick=()=>{setAll(['','','']);fields[0].focus()}
recalc()`,
)
const clock = page(
  '答辩计时',
  `
<header><h1>答辩计时</h1><small>演练用</small></header>
<div id="clock">
  <svg aria-hidden="true" viewBox="0 0 220 220">
    <circle class="track" r="104" cx="110" cy="110"/>
    <circle id="ring" pathLength="100" r="104" cx="110" cy="110"/>
  </svg>
  <div><span id="time">05:00</span><p role="status" id="state">准备开始</p></div>
</div>
<div id="duration" aria-label="演讲时长" role="group">
  <button data-min="3">3 分钟</button><button data-min="5" aria-pressed="true">5 分钟</button><button data-min="8">8 分钟</button><button data-min="10">10 分钟</button>
</div>
<footer><button id="reset">重置</button><button class="primary" id="start">开始</button></footer>
<p class="note">剩余 30 秒时变色提醒。结束后显示超时，关闭页面即停止。</p>`,
  `#clock{display:grid;place-items:center;position:relative;width:clamp(186px,min(73vw,48vh),330px);max-width:100%;aspect-ratio:1;margin:18px auto;text-align:center}
#clock svg{width:100%;height:100%;position:absolute;inset:0;transform:rotate(-90deg);fill:none;stroke:var(--accent);stroke-width:5}
#clock .track{stroke:var(--sub)}
#clock #ring{stroke-dasharray:100;stroke-linecap:round}
#clock.ending #ring{stroke:#d07722}
#clock.ending #state{color:#c2752b}
#time{font-size:clamp(40px,min(14vw,10vh),66px);font-weight:590;letter-spacing:-.04em}
#state{margin:4px 0 0}
#duration{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
#duration button{font-size:14px;padding:0 3px;letter-spacing:-.02em;border-radius:11px}
#duration button[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
#duration button:disabled{cursor:default;opacity:.55}
.note{text-align:center;font-size:13px}
@media(max-width:549px) and (max-height:580px){
  main{padding-block:12px}
  #clock{margin:9px auto;width:min(69vw,42vh)}
  footer{margin-top:12px}
  header{padding-bottom:9px}
  .note{margin:5px 0}
}
@media(max-height:480px) and (min-width:550px){
 main{display:grid;grid-template-columns:.9fr 1.1fr;gap:12px;align-items:center}
 header,.note{grid-column:1/-1}
 #clock{grid-row:2/4;grid-column:1;margin:0}
 #duration{grid-template-columns:1fr 1fr}
 footer{margin:0}
}
`,
  `const q=id=>document.getElementById(id)
const choices=Array.from(document.querySelectorAll('[data-min]'))
let minutes=5,accumulated=0,since=0,timer=null
const used=()=>accumulated+(timer!==null?performance.now()-since:0)
const pad=n=>String(n).padStart(2,'0')
function paint(){
  const remaining=minutes*60000-used()
  const seconds=Math.ceil(Math.abs(remaining)/1000)
  const state=remaining<=0?'已超时':timer===null?(accumulated?'已暂停':'准备开始'):remaining<=30000?'最后 30 秒':'演讲中'
  q('time').textContent=pad(Math.floor(seconds/60))+':'+pad(seconds%60)
  if(q('state').textContent!==state)q('state').textContent=state
  q('clock').classList.toggle('ending',remaining<=30000)
  q('ring').style.strokeDashoffset=String(remaining>0?100*(1-remaining/(minutes*60000)):0)
  q('start').textContent=timer===null?(accumulated?'继续':'开始'):'暂停'
  choices.forEach(button=>{
    button.disabled=timer!==null
    button.setAttribute('aria-pressed',String(Number(button.dataset.min)===minutes))
  })
}
function reset(){clearInterval(timer);timer=null;accumulated=0;paint()}
q('start').onclick=()=>{
  if(timer===null){since=performance.now();timer=setInterval(paint,200)}
  else{accumulated=used();clearInterval(timer);timer=null}
  paint()
}
q('reset').onclick=reset
choices.forEach(button=>button.onclick=()=>{minutes=Number(button.dataset.min);reset()})
paint()`,
)

export const examples: FileSet[] = [
  { id: 'split', title: '活动分账', files: [{ path: 'index.html', text: bill }] },
  { id: 'rehearse', title: '答辩计时', files: [{ path: 'index.html', text: clock }] },
]
