// Fixed, CSP-pinned bootstrap. Neither the preview document nor user scripts are interpolated here.
export const FRAME_SCRIPT = String.raw`
(() => {
  const listen = event => {
    if (event.source !== parent || event.data !== 'lingyuan:project' || !event.ports[0]) return
    removeEventListener('message', listen)
    const port = event.ports[0]
    let remaining = 64000
    const send = (kind, data) => {
      const text = String(data || '').slice(0, Math.max(0, remaining))
      if (!text && kind !== 'end') return
      remaining -= text.length + 1
      port.postMessage({kind, text})
    }
    const url = code => URL.createObjectURL(new Blob([code], {type: 'text/javascript'}))
    const render = async ({html, files}) => {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      for (const node of doc.querySelectorAll('meta[http-equiv],base,iframe,object,embed,frame,form[target],link[rel]:not([rel="stylesheet"])')) node.remove()
      for (const css of doc.querySelectorAll('link[rel="stylesheet"]')) {
        const src = css.getAttribute('href')
        const style = doc.createElement('style')
        style.textContent = files.get(src) || ''
        css.replaceWith(style)
      }
      const scripts = []
      for (const script of doc.querySelectorAll('script')) {
        const type = script.getAttribute('type') || 'text/javascript'
        if (!['module','text/javascript','application/javascript'].includes(type)) continue
        const src = script.getAttribute('src')
        const body = src ? files.get(src) : script.textContent
        if (body) scripts.push({body,type})
        script.remove()
      }
      for (const node of doc.querySelectorAll('a,area')) {
        if (!(node.getAttribute('href') || '').startsWith('#')) node.removeAttribute('href')
        node.removeAttribute('target')
      }
      for(const node of [...doc.head.children]) document.head.append(document.importNode(node,true))
      document.documentElement.lang = doc.documentElement.lang
      document.documentElement.className = doc.documentElement.className
      document.body.replaceWith(document.importNode(doc.body,true))
      addEventListener('error', e => send('error',e.message))
      addEventListener('unhandledrejection', e => send('error', e.reason))
      for(const key of ['log','info','warn','error']) console[key]=(...args)=>send(key,args.join(' '))
      for(const entry of scripts) {
        await new Promise(resolve=>{
          const script=document.createElement('script')
          script.type=entry.type
          script.src=url(entry.body)
          script.onload=script.onerror=()=>{URL.revokeObjectURL(script.src);resolve()}
          document.body.append(script)
        })
      }
      document.dispatchEvent(new Event('DOMContentLoaded'))
      dispatchEvent(new Event('load'))
      send('end','')
    }
    function run(source) {
      const prelude = [
        'const write=(kind,args)=>postMessage({kind,text:args.map(value=>{try{return typeof value==="object"?JSON.stringify(value):String(value)}catch{return String(value)}}).join(" ").slice(0,12000)})',
        'for (const key of ["log","info","warn","error","table"]) console[key]=(...args)=>write(key,args)',
        'addEventListener("unhandledrejection", event=>write("error",[event.reason]))',
        '(async()=>{',
      ].join(';\n')
      const resource=url(prelude+'\n'+source+'\n})().then(()=>setTimeout(()=>postMessage({kind:"end"}),100)).catch(e=>{write("error",[e]);postMessage({kind:"end"})})')
      const worker=new Worker(resource)
      URL.revokeObjectURL(resource)
      const finish=()=>{clearTimeout(timer);worker.terminate();send('end','')}
      const timer=setTimeout(()=>{send('error','\u8fd0\u884c\u8d85\u8fc7 8 \u79d2\uff0c\u5df2\u505c\u6b62\u3002');finish()},8000)
      worker.onerror=e=>{send('error',e.message);finish()}
      worker.onmessage=e=>{
        if(e.data?.kind==='end'){finish();return}
        if(typeof e.data?.text==='string') send(e.data.kind,e.data.text)
        if(remaining<=0) finish()
      }
    }
    port.onmessage=async ({data})=>{
      port.onmessage=null
      try {
        if(data.mode==='run') run(data.source)
        else await render(data)
      } catch(error) { send('error',error);send('end','') }
    }
    port.postMessage({kind:'ready'})
  }
  addEventListener('message', listen)
})()
`.trim()
export const FRAME_HASH = 'sha256-Ggf70s+G74c7/hjuxJ5ubiB/YIrqtqGNM7zZ0PY6yw0='
