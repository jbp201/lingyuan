import {createServer} from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {ServiceError,openLedger,isId,check} from './data.mjs'

const prefix='/lingyuan/api/v1/'
const digest=(token)=>createHash('sha256').update(token).digest('hex')
const send=(res,status,payload)=>{
  const body=JSON.stringify(payload)
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
  res.end(body)
}

async function principal(headers) {
  const auth=headers.authorization
  const userId=Number(headers['new-api-user'])
  const sid=headers['x-auth-session']
  check(Number.isSafeInteger(userId)&&userId>0&&typeof auth==='string'&&/^Bearer [^\s,]{8,8192}$/.test(auth),
    401,'请使用灵元账号登录')
  const h={Authorization:auth,'New-Api-User':String(userId),Accept:'application/json',
    Origin:'https://tonkenbyg.com','X-Forwarded-Proto':'https'}
  if(sid&&typeof sid==='string'&&sid.length<=512)h['X-Auth-Session']=sid
  let response
  try{
    response=await fetch('http://new-api:3000/api/user/self',{headers:h,redirect:'error',signal:AbortSignal.timeout(7000)})
  }catch{throw new ServiceError(503,'灵元账号验证暂时不可用')}
  if(response.status===429)throw new ServiceError(429,'请求频繁，请稍后重试')
  if(response.status>=500)throw new ServiceError(503,'账号服务暂时不可用')
  const data=await response.json().catch(()=>null)
  check(response.ok&&data?.success===true&&data?.data?.id===userId&&
    (data.data.status===undefined||data.data.status===1),401,'请重新登录灵元账号')
  return userId
}
async function json(req,limit){
  check(req.headers['content-type']?.toLowerCase().startsWith('application/json'),415,'请求格式不正确')
  check(!(Number(req.headers['content-length'])>limit),413,'内容过大')
  let len=0
  const chunks=[]
  for await (const data of req){
    len+=data.length
    check(len<=limit,413,'内容过大')
    chunks.push(data)
  }
  let result
  try{result=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}catch{throw new ServiceError(400,'请发送 JSON 格式')}
  check(result&&typeof result==='object'&&!Array.isArray(result),400,'需要对象')
  return result
}

export function createRelay({file,verifyAccount=principal,clock=()=>Math.floor(Date.now()/1000)}){
  const ledger=openLedger(file)
  const tokens=new Map()
  const watches=new Map()
  function clearWatch(device) {
    for(const [key,entry] of watches) if(entry.id===device)watches.delete(key)
  }
  const counters=new Map()
  let nextCleanup=0
  function limit(key,now,n){
    const record=counters.get(key)
    if(!record||record.until<=now){counters.set(key,{count:1,until:now+60});return}
    check(++record.count<=n,429,'连接频繁，请稍后再试')
  }
  function maintain(now){
    if(now<nextCleanup)return
    for(const [key,session] of tokens)if(session.expires<=now)tokens.delete(key)
    for(const [key,watch] of watches)if(watch.expires<=now)watches.delete(key)
    for(const [key,c] of counters)if(c.until<=now)counters.delete(key)
    ledger.cleanup(now)
    nextCleanup=now+300
  }
  async function route(req){
    const url=new URL(req.url,'http://link')
    check(url.pathname.startsWith(prefix),404,'服务地址有误')
    const op=req.method+' '+url.pathname.slice(prefix.length)
    if(op==='GET health')return {version:1,service:'lingyuan-link',features:['message-cursor']}
    const now=clock()
    maintain(now)
    const ip=req.headers['x-real-ip']||req.socket.remoteAddress||'none'
    if(op==='POST session'){
      limit('login:'+ip,now,40)
      await json(req,4096)
      const userId=await verifyAccount(req.headers)
      check(Number.isSafeInteger(userId)&&userId>0,401,'请重新登录灵元')
      const token=randomBytes(32).toString('base64url'),expires=now+1200
      tokens.set(digest(token),{userId,expires})
      return {userId,token,expires}
    }
    if(op==='GET relay/status'||op==='DELETE relay/status'){
      const bearer=/^Relay ([0-9a-zA-Z_-]{43})$/.exec(req.headers.authorization||'')
      const key=bearer&&digest(bearer[1])
      const watch=key&&watches.get(key)
      check(watch&&watch.expires>now,401,'提醒已结束')
      if(op==='DELETE relay/status'){
        watches.delete(key)
        return {ok:true}
      }
      limit('watch:'+watch.id,now,30)
      const state=ledger.observation(watch.userId,watch.id)
      check(state.membership===watch.membership,403,'配对关系已更新')
      return {cursor:state.cursor}
    }
    const match=/^Bearer ([0-9a-zA-Z_-]{43})$/.exec(req.headers.authorization||'')
    const auth=match?tokens.get(digest(match[1])):null
    check(auth&&auth.expires>now,401,'设备连接已到期，请刷新')
    const {userId}=auth
    const id=req.headers['x-lingyuan-device']
    const key=req.headers['x-lingyuan-key']
    check(isId(id)&&typeof key==='string'&&/^[0-9a-zA-Z_-]{43}$/.test(key),400,'请检查设备身份')
    limit('device:'+userId+':'+id,now,360)
    const me={id,key,userId,now}
    if(op==='POST devices')return ledger.upsert(me,await json(req,4096))
    ledger.verify(me)
    if(op==='GET sync')return ledger.sync(me,Number(url.searchParams.get('after')||0))
    if(op==='DELETE devices'){
      clearWatch(id)
      return ledger.remove(me)
    }
    const data=await json(req,op==='POST send'?1050000:4096)
    // A paired device may have been removed while a large body was being read.
    ledger.verify(me)
    if(op==='POST relay/watch'){
      check([15,30,60,120].includes(data.minutes),400,'请选择接力时长')
      const {membership,cursor}=ledger.observation(userId,id)
      const ticket=randomBytes(32).toString('base64url')
      const expires=now+data.minutes*60
      clearWatch(id)
      watches.set(digest(ticket),{id,userId,expires,membership})
      return {ticket,expires:expires*1000,cursor}
    }
    if(op==='POST send')return ledger.send(me,data)
    if(op==='POST pair')return ledger.invite(me,data.to)
    if(op==='POST answer')return ledger.answer(me,data.id,data.allow)
    if(op==='POST forget')return ledger.forget(me,data.id)
    throw new ServiceError(404,'请求的设备功能不存在')
  }
  const server=createServer({maxHeaderSize:16384,requestTimeout:30000,headersTimeout:12000},(req,res)=>{
    void route(req).then(data=>send(res,200,{success:true,data})).catch(error=>{
      if(res.destroyed||res.headersSent)return
      const expected=error instanceof ServiceError
      if(!expected)console.error('Link operation failed',error?.code||error?.name||'unknown')
      send(res,expected?error.status:500,{success:false,message:expected?error.message:'暂时无法同步，请稍后重试'})
    })
  })
  server.on('close',()=>ledger.close())
  return server
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const server=createRelay({file:'/data/link.sqlite'})
  server.listen(8732,'0.0.0.0',()=>console.log('Lingyuan Link ready'))
  for(const event of ['SIGTERM','SIGINT'])process.once(event,()=>server.close())
}
