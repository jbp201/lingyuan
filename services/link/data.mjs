import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto'

export class ServiceError extends Error {
  constructor(status,message){
    super(message)
    this.status=status
  }
}
export function check(ok,status,message){ if(!ok)throw new ServiceError(status,message) }
export const isId = (s) => typeof s==='string' && /^[a-zA-Z0-9_-]{8,96}$/.test(s)
const digest = (s)=>createHash('sha256').update(s).digest()
const canonical=(a,b)=>a<b?[a,b]:[b,a]
const keyPattern=/^[A-Za-z0-9+/]{43}=$/
const b64=/^[A-Za-z0-9+/]+={0,2}$/
const maxBytes=96*1024*1024

export function openLedger(filename){
  const db=new DatabaseSync(filename,{timeout:4000})
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=FAST;
    CREATE TABLE IF NOT EXISTS peers(
      id TEXT PRIMARY KEY, account INTEGER NOT NULL, label TEXT NOT NULL, platform TEXT NOT NULL,
      public_key TEXT NOT NULL, proof BLOB NOT NULL, last_seen INTEGER NOT NULL, ack INTEGER DEFAULT 0,
      UNIQUE(account,public_key)
    );
    CREATE INDEX IF NOT EXISTS account_peers ON peers(account,last_seen);
    CREATE TABLE IF NOT EXISTS invites(
      id TEXT PRIMARY KEY, owner INTEGER NOT NULL, source TEXT NOT NULL REFERENCES peers(id) ON DELETE CASCADE,
      target TEXT NOT NULL REFERENCES peers(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS invites_by_account ON invites(owner,expires);
    CREATE TABLE IF NOT EXISTS links(
      id TEXT PRIMARY KEY, owner INTEGER NOT NULL, a TEXT NOT NULL REFERENCES peers(id) ON DELETE CASCADE,
      b TEXT NOT NULL REFERENCES peers(id) ON DELETE CASCADE, UNIQUE(a,b)
    );
    CREATE TABLE IF NOT EXISTS mail(
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, source TEXT NOT NULL, target TEXT NOT NULL,
      link_id TEXT NOT NULL REFERENCES links(id) ON DELETE CASCADE, at INTEGER NOT NULL,
      payload TEXT NOT NULL, bytes INTEGER NOT NULL, UNIQUE(source,target,id)
    );
    CREATE INDEX IF NOT EXISTS inbox ON mail(target,seq);
    CREATE INDEX IF NOT EXISTS mail_age ON mail(at);
  `)
  const get=(sql,...args)=>db.prepare(sql).get(...args)
  const list=(sql,...args)=>db.prepare(sql).all(...args)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  function atomic(operation){
    db.exec('BEGIN IMMEDIATE')
    try{
      const result=operation()
      db.exec('COMMIT')
      return result
    }catch(error){db.exec('ROLLBACK');throw error}
  }
  function verify(me){
    const peer=get('SELECT account,proof FROM peers WHERE id=?',me.id)
    check(peer&&peer.account===me.userId&&timingSafeEqual(peer.proof,digest(me.key)),403,'此设备的身份已失效，请在设备管理中重新连接。')
    run('UPDATE peers SET last_seen=? WHERE id=? AND last_seen<?',me.now,me.id,me.now-9)
  }
  function upsert(me,data){
    check(data.platform==='android'||data.platform==='desktop',400,'请选择设备类型')
    check(typeof data.publicKey==='string'&&keyPattern.test(data.publicKey)&&
      Buffer.from(data.publicKey,'base64').toString('base64')===data.publicKey,400,'设备公钥格式不正确')
    const name=String(data.name||'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,60)
    check(name,400,'填写一个设备名称')
    const peer=get('SELECT public_key,platform FROM peers WHERE id=?',me.id)
    if(peer){
      verify(me)
      check(peer.public_key===data.publicKey&&peer.platform===data.platform,409,'设备身份已变化，请先解除原设备。')
      run('UPDATE peers SET label=?,last_seen=? WHERE id=?',name,me.now,me.id)
    }else{
      check(get('SELECT COUNT(*) AS n FROM peers WHERE account=?',me.userId).n<16,409,'该账号已添加 16 台设备，请先移除旧设备。')
      check(!get('SELECT id FROM peers WHERE account=? AND public_key=?',me.userId,data.publicKey),409,'这台设备已经存在')
      run('INSERT INTO peers(id,account,label,platform,public_key,proof,last_seen) VALUES(?,?,?,?,?,?,?)',
        me.id,me.userId,name,data.platform,data.publicKey,digest(me.key),me.now)
    }
    return sync(me,0,false)
  }
  // Read-only native notification fallback. This query does not acknowledge
  // a message, read its payload, or make a suspended device appear online.
  function observation(userId,id) {
    const device=get("SELECT COALESCE(ack,0) AS ack FROM peers WHERE account=? AND id=? AND platform='android'",userId,id)
    check(device,403,'原设备已断开')
    const links=list('SELECT id FROM links WHERE owner=? AND (a=? OR b=?) ORDER BY id',userId,id,id)
    check(links.length,403,'请先配对设备')
    const latest=get('SELECT seq FROM mail WHERE target=? ORDER BY seq DESC LIMIT 1',id)
    return {membership:JSON.stringify(links.map(r=>r.id)),cursor:String(Math.max(device.ack,latest?.seq??0))}
  }
  function sync(me,after=0,include=true){
    check(Number.isSafeInteger(after)&&after>=0,400,'同步位置无效')
    if(include&&after>0)run('UPDATE peers SET ack=MAX(ack,?) WHERE id=?',after,me.id)
    const devices=list(`SELECT p.id,p.label AS name,p.platform,p.public_key AS publicKey,p.last_seen AS lastSeen,l.id AS linkId
       FROM peers p LEFT JOIN links l ON (l.a=? AND l.b=p.id) OR (l.b=? AND l.a=p.id)
       WHERE p.account=? ORDER BY p.last_seen DESC`,me.id,me.id,me.userId)
       .map(p=>({...p,linked:!!p.linkId,linkId:p.linkId??undefined}))
    const invites=list('SELECT id,source AS "from",target AS "to",expires FROM invites WHERE owner=? AND expires>? AND (source=? OR target=?)',
      me.userId,me.now,me.id,me.id)
    let bytes=0, cursor=after, more=false
    const messages=[]
    if(include){
      for(const row of db.prepare('SELECT seq,id,source AS "from",link_id AS linkId,payload AS cipher,at FROM mail WHERE target=? AND seq>? ORDER BY seq LIMIT 51').iterate(me.id,after)){
        if(messages.length>=50||bytes+row.cipher.length>2_100_000){more=true;break}
        bytes+=row.cipher.length
        messages.push(row);cursor=row.seq
      }
    }
    return {selfId:me.id,devices,invites,messages,cursor,more}
  }
  function invite(me,to){
    check(isId(to)&&to!==me.id&&get('SELECT id FROM peers WHERE id=? AND account=?',to,me.userId),404,'请在另一台设备上登录相同的灵元账号')
    check(!link(me,to),409,'这两台设备已经连接')
    const existing=get('SELECT id,source AS "from",target AS "to",expires FROM invites WHERE owner=? AND expires>? AND ((source=? AND target=?) OR (source=? AND target=?))',
      me.userId,me.now,me.id,to,to,me.id)
    if(existing){
      check(existing.from===me.id,409,'对方已经发出连接邀请，请刷新后确认。')
      return existing
    }
    const result={id:randomUUID(),from:me.id,to,expires:me.now+180}
    run('INSERT INTO invites(id,owner,source,target,expires) VALUES(?,?,?,?,?)',
        result.id,me.userId,me.id,to,result.expires)
    return result
  }
  function answer(me,id,allow){
    check(isId(id)&&typeof allow==='boolean',400,'无效的确认')
    return atomic(()=>{
      const invitation=get('SELECT * FROM invites WHERE id=? AND owner=? AND target=? AND expires>?',id,me.userId,me.id,me.now)
      check(invitation,410,'对方的邀请已失效')
      run('DELETE FROM invites WHERE id=?',id)
      if(allow)run('INSERT INTO links(id,owner,a,b) VALUES(?,?,?,?)',id,me.userId,...canonical(me.id,invitation.source))
      return {ok:true}
    })
  }
  function link(me,id){
    return get('SELECT id FROM links WHERE owner=? AND a=? AND b=?',me.userId,...canonical(me.id,id))
  }
  function forget(me,id){
    check(isId(id)&&me.id!==id,400,'无效的设备')
    return atomic(()=>{
      run('DELETE FROM invites WHERE owner=? AND ((source=? AND target=?) OR (source=? AND target=?))',
        me.userId,me.id,id,id,me.id)
      run('DELETE FROM links WHERE owner=? AND a=? AND b=?',me.userId,...canonical(me.id,id))
      return {ok:true}
    })
  }
  function remove(me){
    run('DELETE FROM peers WHERE id=? AND account=?',me.id,me.userId)
    return {ok:true}
  }
  function send(me,{to,id,cipher,linkId}){
    check(isId(to)&&isId(id)&&isId(linkId),400,'传递信息不完整')
    check(link(me,to)?.id===linkId,403,'请先在两台设备上完成连接')
    check(typeof cipher==='string'&&cipher.length>=64&&cipher.length<=1048576&&cipher.length%4===0&&b64.test(cipher),413,'密文超出大小限制或格式有误')
    const prior=get('SELECT seq,id FROM mail WHERE source=? AND target=? AND id=?',me.id,to,id)
    if(prior)return prior
    const {size,count}=get('SELECT COALESCE(SUM(bytes),0) AS size,COUNT(*) AS count FROM mail WHERE target=?',to)
    check(size+cipher.length<=maxBytes&&count<3500,429,'接收设备的同步空间已满，请先在对方设备上完成同步。')
    const result=run('INSERT INTO mail(id,source,target,link_id,at,payload,bytes) VALUES(?,?,?,?,?,?,?)',id,me.id,to,linkId,me.now,cipher,cipher.length)
    return {id,seq:Number(result.lastInsertRowid)}
  }
  function cleanup(now){
    run('DELETE FROM invites WHERE expires<=?',now)
    run('DELETE FROM mail WHERE at<? OR (at<? AND seq<=(SELECT ack FROM peers WHERE id=target))',now-7*86400,now-3600)
    run('DELETE FROM peers WHERE last_seen<? AND NOT EXISTS(SELECT 1 FROM links WHERE a=peers.id OR b=peers.id)',now-30*86400)
  }
  return {verify,upsert,sync,observation,invite,answer,forget,remove,send,cleanup,close:()=>db.close()}
}
