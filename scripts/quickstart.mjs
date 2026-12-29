import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import QRCode from 'qrcode'

const origin = 'https://tonkenbyg.com/lingyuan/'
const download = origin + '#download'
const classroom = origin + 'samples.html#classroom'
const makeCode = async (url) =>
  QRCode.toString(url, {
    type: 'svg',
    errorCorrectionLevel: 'Q',
    maskPattern: url === classroom ? 2 : undefined,
    margin: 4,
    color: { dark: '#101934ff', light: '#ffffffff' },
  })
const picture = async (path, mime) =>
  'data:image/' + mime + ';base64,' + (await readFile(path)).toString('base64')
const [mark, cover, first, second] = await Promise.all([
  picture('site/media/mark.svg', 'svg+xml'),
  picture('site/media/academy.webp', 'webp'),
  makeCode(download),
  makeCode(classroom),
])

const html = `<!doctype html>
<html lang="zh-Hans"><head><meta charset="utf-8">
<title>灵元工作台 · 一页上手</title>
<style>
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box}
body{margin:0;background:white;color:#172143;font:15px/1.64 "Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC",sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact}
main{width:210mm;padding:9mm 12mm 8mm}
header,footer,.brand,.side{display:flex;align-items:center;justify-content:space-between}
header{height:42px;margin-bottom:14px}
.brand{gap:12px;color:#1c2360;font-size:23px;font-weight:800}
.brand img{width:40px;height:40px}
.brand small{color:#5959bc;font:700 17px Arial;letter-spacing:.04em}
aside{font-size:14px;color:#525c79;font-weight:600}
.cover{background-image:linear-gradient(100deg,#15215b70 0%,#14235c42 38%,transparent 66%),url("${cover}");background-position:center center;background-size:cover;color:white;height:224px;border-radius:22px;padding:25px 32px}
.cover small{color:#baf7e5;font-size:13px;letter-spacing:.07em;font-weight:700}
h1,h2,h3,p{margin:0}
h1{font-size:36px;line-height:1.35;margin:11px 0;letter-spacing:.025em}
.cover p{color:#f2f6ff;font-size:15px;font-weight:560}
a{color:#413bb7;text-decoration:none}
.row{display:grid;grid-template-columns:50px minmax(0,1fr) 184px;column-gap:8px;align-items:center;padding:13px 0;border-bottom:1px solid #dce1ec}
.number{font:700 24px/1 Arial;color:#514cc6;align-self:start;padding-top:8px}
h2{font-size:23px;line-height:1.38;margin:3px 0 6px;letter-spacing:.01em;color:#172143}
.row p{font-size:14px;line-height:1.7;color:#354161;margin-top:4px}
.row b{font-weight:680;color:#212b58}
.link{margin-top:8px;display:inline-block;font-size:14px;font-weight:650}
.qr{display:grid;text-align:center;justify-items:center;align-content:center;font-size:13px;font-weight:650;color:#172143;line-height:1.5}
.qr svg{width:164px;height:164px}.row.study .qr svg{width:180px;height:180px}
.wide{grid-template-columns:50px minmax(0,1fr)}
.wide .paths{display:grid;grid-template-columns:1fr 1fr;gap:27px;margin-top:8px}
.wide .paths p{font-size:14px}
h3{font-size:15px;color:#3937a0}
.side{gap:20px;align-items:flex-start;padding:13px 18px;margin:14px 0 11px;border-radius:15px;background:#f0f3fc}
.side b{color:#343384;font-size:15px;white-space:nowrap}
.side p{font-size:13.5px;color:#344260}
footer{font-size:13px;color:#495578}
footer a{font-weight:640}
footer span{font:600 13px Arial}
</style></head>
<body><main>
<header><div class="brand"><img src="${mark}" alt="">灵元工作台 <small>Lingyuan</small></div><aside>一页上手　/　Windows 与 Android</aside></header>
<section class="cover"><small>科研　·　办公　·　开发</small><h1>电脑开工，<br>手机接着做。</h1><p>一份任务，两台设备都能跟进。</p></section>
<section class="row">
<span class="number">01</span><div>
<h2>装好灵元，选一个模型</h2>
<p><b>电脑</b>　安装 Windows x64 版，或解压 ZIP 打开 Lingyuan.exe。<br><b>安卓</b>　扫码打开官网，下载并安装 APK。</p>
<p>点「登录灵元」，到「模型与分组」选择分组、令牌和模型。<br>打开「使用记录」核对请求与费用。</p>
<a class="link" href="${download}">tonkenbyg.com/lingyuan/　↗</a>
</div><a class="qr" href="${download}">${first}<span>扫码下载与校验</span></a>
</section>
<section class="row wide">
<span class="number">02</span><div>
<h2>在两台设备间继续任务</h2>
<div class="paths">
<div><h3>同一网络</h3><p>打开「设备接力 → 局域网」。电脑点「开始配对」，手机点「扫码配对」。核对后，在电脑点「确认配对」。</p></div>
<div><h3>不同网络</h3><p>两端登录同一灵元账号。进入「设备接力 → 灵元账号」，开启账号连接，邀请对方。两端核对校验码后确认。</p></div>
</div>
<p>原设备保持在线。手机可回复电脑任务，电脑可接收手机对话。只发文字请选「只传摘录」。</p>
</div></section>
<section class="row study">
<span class="number">03</span><div>
<h2>用一份课堂笔记试试</h2>
<p>在「技能市场 → 灵元精选」选「带练习」，打开「课堂笔记溯源师」。先自测，再点「安装并练习」放入草稿。</p>
<p>使用自己的材料时，点「填模板」。扫码还能下载离线题册，教师可一次汇总 30 份答题卡到 Excel。</p>
<a class="link" href="${classroom}">打开课堂资料包　↗</a>
</div><a class="qr" href="${classroom}">${second}<span>学生包与教师包</span></a>
</section>
<div class="side"><b>发送之前</b><p>先移除个人信息和密钥，检查所选材料。云端模型可能产生费用。录音须事先征得同意，识别出的时间、数字和引用请对照原文复核。</p></div>
<footer><a href="${origin}manual.html">查看完整操作手册　↗</a><a href="${origin}privacy.html">数据与隐私　↗</a><span>LINGYUAN　/　3.3</span></footer>
</main></body></html>`

const browser = await chromium.launch({
  channel: process.env.LINGYUAN_PRINT_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, offline: true })
  await page.emulateMedia({ media: 'print' })
  await page.setContent(html)
  const height = await page.evaluate(async () => {
    await document.fonts.ready
    return document.querySelector('main').getBoundingClientRect().height
  })
  if (height > 1122) throw Error('A4 sheet exceeds print area: ' + height)
  const bytes = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true })
  const path = resolve(process.argv[2] || 'site/quickstart.pdf')
  await writeFile(path, bytes)
  console.log('A4', height, 'CSS pixels,', bytes.byteLength, 'bytes', path)
} finally {
  await browser.close()
}
