import {createHash,createPublicKey,sign,verify} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {isAbsolute,join,relative} from 'node:path'

const [version,code,date,...notes]=process.argv.slice(2)
if(!/^\d+\.\d+\.\d+(?:-(?:beta|preview|rc)\.\d+)?$/.test(version)||!/^\d+$/.test(code)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!notes.length)throw Error('Expected VERSION VERSION_CODE YYYY-MM-DD NOTE [NOTE ...]')
const path=process.env.LINGYUAN_MARKET_SIGNING_KEY
if(!path||!isAbsolute(path)||!relative(process.cwd(),path).startsWith('..'))throw Error('The release signing file must be outside this repository')
const key=await readFile(path)
const pub=createPublicKey(key)
const signers=JSON.parse(await readFile('src/catalog/signers.json','utf8'))
if(pub.export({type:'spki',format:'der'}).toString('base64')!==signers.v1)throw Error('Signing identity mismatch')
const dir=join('release',version)
const files=[]
const packageName='Lingyuan-'+version+'-'
for(const [type,file] of Object.entries({apk:'Android.apk',exe:'Windows-x64.exe',zip:'Windows-x64.zip',guide:'Guide.html'})){
  const name=packageName+file
  const absolute=join(dir,name)
  const digest=createHash('sha256')
  for await (const bytes of createReadStream(absolute))digest.update(bytes)
  const local=process.env.LINGYUAN_MIRRORED?.split(',').includes(type)||false
  files.push({name,type,bytes:(await stat(absolute)).size,sha256:digest.digest('hex'),local})
}
const payload=JSON.stringify({app:'lingyuan',version,versionCode:Number(code),date,notes,files})
const signature=sign('sha256',Buffer.from(payload),{key,dsaEncoding:'ieee-p1363'})
if(!verify('sha256',Buffer.from(payload),{key:pub,dsaEncoding:'ieee-p1363'},signature))throw Error('Verification failed')
const envelope=JSON.stringify({signer:'v1',signature:signature.toString('base64'),payload})+'\n'
await writeFile(join(dir,'release.json'),envelope)
await writeFile(join(dir,'SHA256SUMS.txt'),files.map(f=>f.sha256+'  '+f.name).join('\n')+'\n')
console.log('Checksums and release signature verified',version,files.map(f=>[f.type,f.bytes,f.local]))
