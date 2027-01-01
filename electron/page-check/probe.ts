// Fixed, trusted code in a non-page world. No model strings are
// interpolated in executable code. Consume the inert payload before the
// ordinary preview bootstrap starts evaluating this copy of the page.
export const probe = String.raw`
(async () => {
  const seed = document.querySelector('template')
  const job = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(seed.content.textContent), c=>c.charCodeAt(0))))
  seed.remove()
  const {port1,port2} = new MessageChannel()
  const delay = n => new Promise(ok=>setTimeout(ok,n))
  let errors=0, logs=0, bytes=0, limit=false, blocked=false, done=0
  const report = code => ({code,done,errors})
  const fault = () => blocked ? 'blocked' : errors ? 'runtime' : limit ? 'limit' : ''
  addEventListener('securitypolicyviolation', ()=>{blocked=true})
  await new Promise(resolve => {
    let sent=false
    port1.onmessage = ({data}) => {
      if (!sent && data.kind === 'ready') {
        sent=true
        port1.postMessage({mode:'page',html:job.html,files:new Map(job.dependencies)})
      } else if (sent && data.kind === 'end') resolve()
      else {
        bytes += String(data.text || '').length + 1
        if (data.kind === 'error') errors=Math.min(errors+1,99)
        if (++logs>500 || bytes>=63980) limit=true
      }
    }
    postMessage('lingyuan:project','*',[port2])
  })
  await delay(100)
  const caution=/password|credential|passcode|otp|auth|token|captcha|pin[-_ ]?code|private|secret|api[-_ ]?key|credit[-_ ]?card|phone|e[-_ ]?mail|login|sign[-_ ]?in|pay(?:ment)?|purchase|delete|transfer|upload|download|密码|验证码|密钥|银行卡|账号|手机|电话|邮箱|授权|登录|付款|支付|删除|转账|上传|下载/i
  const find = step => {
    const items=document.querySelectorAll('#'+CSS.escape(step.id))
    if (!items.length) return 'missing'
    if (items.length !== 1) return 'duplicate'
    const el=items[0]
    if (!(el instanceof HTMLElement) || el.matches('script,style,template,html,body,link,meta,iframe,object,embed') ||
        el.closest('a,area,label[for],form[target],form[action], [contenteditable], [inert]')) return 'unsupported'
    if(el instanceof HTMLInputElement && !['text','number','search','checkbox','button'].includes(el.type))return 'unsupported'
    if(el.matches('input,textarea,button,select')&&!permitted(el))return 'unsupported'
    return el
  }
  const visible = el => {
    const r=el.getBoundingClientRect()
    return r.width>0 && r.height>0 && !el.closest('[hidden],[aria-hidden="true"]') &&
      el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
  }
  function permitted(el){
    const description=[el.id, el.getAttribute('name'),el.title,el.getAttribute('placeholder'),el.getAttribute('aria-label'),
        el.innerText, ...Array.from(el.labels||[], item=>item.innerText)].join(' ')
    return description.length<=500 && !caution.test(description) &&
      (!el.hasAttribute('autocomplete') || el.getAttribute('autocomplete')==='off') &&
      !el.matches('[formaction],[formtarget],[popovertarget],[commandfor],[form],[autofocus][readonly]')
  }
  const eligible = el => el instanceof HTMLButtonElement && (el.type==='button'||!el.form && el.type==='submit') ||
     el instanceof HTMLInputElement && ['button','checkbox'].includes(el.type)
  const normalize = value => value.replace(/\s+/g,' ').trim()
  function exposed(el) {
    const r=el.getBoundingClientRect()
    const left=Math.max(0,r.left), right=Math.min(innerWidth,r.right)
    const top=Math.max(0,r.top), bottom=Math.min(innerHeight,r.bottom)
    if(right<=left||bottom<=top)return false
    return el.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2))
  }
  function test(step, act, initial=false) {
    const el=find(step)
    if(typeof el==='string')return el
    const op = step.op
    if(op==='hidden') return !visible(el)?'':'mismatch'
    if(!visible(el))return 'invisible'
    if(!initial){
      if(!exposed(el))el.scrollIntoView({block:'center',inline:'center',behavior:'instant'})
      if(!exposed(el))return 'invisible'
    }
    if(op==='visible')return ''
    if(op==='text'){
      if(el.matches('input,textarea,select,option,form')||el.querySelector('input,textarea,select'))return 'unsupported'
      return normalize(el.innerText)===normalize(step.value)?'':'mismatch'
    }
    if(op==='enabled'||op==='disabled'){
      if(!eligible(el))return 'unsupported'
      const disabled=el.matches(':disabled,[aria-disabled="true"]')
      return disabled===(op==='disabled')?'':'mismatch'
    }
    if(op==='checked'||op==='unchecked'){
      if(!(el instanceof HTMLInputElement)||el.type!=='checkbox')return 'unsupported'
      return el.checked===(op==='checked')?'':'mismatch'
    }
    if(!act||el.matches(':disabled,[aria-disabled="true"]'))return 'unsupported'
    if(op==='fill'){
      if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement && ['text','number','search'].includes(el.type)) ||
        el.readOnly || el.matches('[list]') ||
        el.value && !(el.type==='number' && /^-?\d{1,4}(?:\.\d{1,3})?$/.test(el.value))) return 'unsupported'
    } else if(op!=='click'||!eligible(el))return 'unsupported'
    if(op==='click')el.click()
    else {
      el.value=step.value
      if(el.value!==step.value)return 'unsupported'
      el.dispatchEvent(new Event('input',{bubbles:true}))
      el.dispatchEvent(new Event('change',{bubbles:true}))
    }
    return ''
  }
  const action=step=>step.op==='click'||step.op==='fill'
  const prior = new Map()
  for(const step of job.steps) {
    if(fault())return report(fault())
    if(action(step)) {
      for(const next of job.steps.slice(done+1)) {
        if(action(next))break
        prior.set(next,test(next,false,true)==='')
      }
    }
    let issue=test(step,true)
    if(!action(step)){
      const stop=performance.now()+850
      while(!fault()&&['missing','invisible','mismatch'].includes(issue)&&performance.now()<stop) {
        await delay(50)
        issue=test(step,false)
      }
      if(!issue&&prior.get(step))issue='unchanged'
    }
    await delay(action(step)?65:25)
    if(fault()||issue)return report(fault()||issue)
    done++
  }
  await delay(150)
  port1.close()
  return report(fault()||'ok')
})()
`
