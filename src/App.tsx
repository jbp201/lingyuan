import {Component,Suspense,lazy,useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowLeft,ArrowUpRight,Boxes,ChevronDown,ChevronRight,Command,Ellipsis,FolderPlus,GalleryVerticalEnd,Grid2x2,HelpCircle,History,Inbox,Lightbulb,Link,Menu as MenuIcon,MessageSquare,MonitorSmartphone,MoreHorizontal,PanelLeft,Pin,Plus,Search,Settings,ShieldCheck,Sparkles,SquarePen,X} from 'lucide-react'
import {platform,isAndroid,isDesktop,readPublic} from './platform'
import {call} from './platform/desktop'
import {back,data,go,id,newChat,newest,openThread,safeError,saveLocal,scope,show,toast,ui,useData,useStoreStatus,useUI,warn} from './core/app'
import {generate,init,useAccount} from './core/models'
import {busy} from './core/runner'
import {loadAttachments} from './core/material'
import {getWorkspace,useCode} from './core/workspace'
import type {PageId,Theme} from './core/types'
import {initLocal,useLocal} from './sync/local'
import {Home} from './ui/Home'
import Thread,{ThreadMenu} from './ui/Thread'
import {IdentityRow,AccountDialogs,Models} from './ui/Accounts'
import {Library,Projects,SearchAll,SettingsPage,Tasks} from './ui/Personal'
import {extras,mobileIds,mobileLabels,pages,sidebarIds} from './ui/navigation'
import {Empty,IconButton,Loading,Mark,Modal,Toast} from './ui/primitives'
const Studio=lazy(()=>import('./studio'))
const Code=lazy(()=>import('./code/CodeDesk'))
const LinkPage=lazy(()=>import('./ui/Link'))
const Skills=lazy(()=>import('./ui/Skills'))
const Workflows=lazy(()=>import('./ui/Workflows'))
const Tools=lazy(()=>import('./ui/Tools'))
const Usage=lazy(()=>import('./ui/Usage'))

class Boundary extends Component<{children:ReactNode},{problem:string}>{
  state={problem:''}
  static getDerivedStateFromError(e:unknown){return {problem:safeError(e)}}
  render(){return this.state.problem?<Empty icon={HelpCircle} title="这个页面暂时无法显示" hint={this.state.problem} action={<button className="btn" onClick={()=>{this.setState({problem:''});go('home')}}>返回工作台</button>}/>:this.props.children}
}
function Nav(){
  const {page,compact,sidebar,thread}=useUI()
  const threads=useData(s=>s.threads)
  const [menu,setMenu]=useState<string>()
  const [more,setMore]=useState(false)
  const history=newest(threads.filter(t=>!t.archived)).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).slice(0,16)
  const count=threads.filter(t=>busy(t)).length
  const pending=useLocal(s=>s.host?.pending.length??0)
  const showLink=(k:PageId)=>{
    const [title,Icon]=pages[k]
    const n=k==='tasks'?count:k==='link'?pending:0
    return <button key={k} title={title} aria-label={title} data-page={k} data-active={page===k} onClick={()=>go(k)}><Icon size={18} strokeWidth={1.75}/><span>{title}</span>{n>0&&<span className="count">{n}</span>}</button>
  }
  const t=threads.find(t=>t.id===menu)
  return <>
    {sidebar&&<button className="drawer-dim" aria-label="关闭侧栏" onClick={()=>show({sidebar:false})}/>}
    <aside className={'side-rail'+(sidebar?' shown':'')}>
      <div className="side-brand"><Mark size={30}/><span className="wordmark">灵元<i>Lingyuan</i></span>
        <IconButton label="切换侧栏" icon={PanelLeft} onClick={()=>{
          if(matchMedia('(max-width:760px)').matches)show({sidebar:false})
          else{localStorage.setItem('ly.slim',compact?'0':'1');show({compact:!compact})}
        }}/>
      </div>
      <button className="start-task" title="新对话" onClick={()=>newChat()}><SquarePen size={17}/><span>新对话</span><kbd>Ctrl N</kbd></button>
      <button className="search-button" title="搜索" onClick={()=>show({search:true,sidebar:false})}><Search size={17}/><span>搜索</span><kbd>Ctrl K</kbd></button>
      <div className="rail-main">
        <nav className="side-nav">{sidebarIds.map(showLink)}
          <button title="更多工具" aria-expanded={more} onClick={()=>compact&&!sidebar?go('tools'):setMore(!more)}><Ellipsis size={18}/><span>更多</span><span style={{marginLeft:'auto'}}>{more?<ChevronDown size={15}/>:<ChevronRight size={15}/>}</span></button>
          {(more||extras.includes(page))&&extras.filter(i=>i!=='creative').map(showLink)}
        </nav>
        {history.length>0&&<><div className="nav-rule"/><div className="history-title">最近对话</div>
          <div className="history-list">{history.map(t=><div key={t.id} className="history-item" data-active={thread===t.id}>
            {t.pinned?<Pin size={12}/>:<span className="small-dot" data-state={busy(t)?.state||t.entries.at(-1)?.state}/>}
            <button title={t.title} onClick={()=>openThread(t.id)}>{t.title}</button><IconButton size={14} icon={Ellipsis} label="对话操作" onClick={()=>setMenu(t.id)}/></div>)}</div></>}
      </div>
      <section className="user-area"><IdentityRow/></section>
      <nav className="side-nav">{showLink('settings')}</nav>
    </aside>
    {t&&<ThreadMenu t={t} close={()=>setMenu(undefined)}/>}
  </>
}
function Top(){
  const page=useUI(s=>s.page)
  const active=useUI(s=>s.thread)
  const t=useData(s=>s.threads.find(i=>i.id===active))
  const [menu,setMenu]=useState(false)
  const [name,Icon]=pages[page]
  const profile=useAccount(s=>s.snapshot?.profile)
  const pending=useLocal(s=>s.host?.pending.length??0)
  return <div className="topbar">
    <IconButton label={page==='thread'?'返回':'打开侧栏'} icon={page==='thread'?ArrowLeft:MenuIcon} extra="top-rail-btn" onClick={()=>page==='thread'?back():show({sidebar:true})}/>
    <div className="title-label"><Icon size={16}/>{t?.title||(isAndroid&&page==='home'?'灵元':name)}</div>
    <div className="top-tools">
      {t?<><IconButton label="对话选项" icon={Ellipsis} onClick={()=>setMenu(true)}/><IconButton label="新对话" icon={SquarePen} onClick={()=>newChat()}/></>:<>
        <button className="text-btn mobile-hide" onClick={()=>go('tools')}><Grid2x2 size={16}/>工具箱</button>
        <IconButton label="搜索" icon={Search} extra="phone-only" onClick={()=>show({search:true})}/>
        <IconButton label="设备接力" icon={MonitorSmartphone} active={pending>0||page==='link'} onClick={()=>go('link')}/>
        {!profile&&<button className="connect-chip" onClick={()=>show({activeDialog:'login'})}>登录</button>}
      </>}
    </div>
    {menu&&t&&<ThreadMenu t={t} close={()=>setMenu(false)}/>}
  </div>
}
function MobileNav(){
  const page=useUI(s=>s.page)
  if(page==='thread'||page==='code')return null
  return <nav className="bottom-nav">{mobileIds.map((item,i)=>{
    const Icon=pages[item][1]
    return <button key={item} data-active={page===item} onClick={()=>go(item)}><span><Icon size={21} strokeWidth={page===item?2.15:1.75}/></span>{mobileLabels[i]}</button>
  })}</nav>
}
function CodeView(){
  const workspace=useCode(s=>s.workspace)
  useEffect(()=>{void getWorkspace().catch(warn)},[])
  if(!workspace)return <Loading label="正在打开本机项目"/>
  return <Code workspace={workspace} ask={prompt=>newChat(prompt,{skillId:'full-stack',mode:'execute'})} openTask={run=>{
    const found=data().threads.find(t=>t.entries.some(e=>e.id===run))
    if(found)openThread(found.id);else go('tasks')
  }}/>
}
function Content({theme,setTheme}:{theme:Theme;setTheme:(t:Theme)=>void}){
  const page=useUI(s=>s.page),request=useUI(s=>s.studioRequest)
  switch(page){
    case 'home':return <Home/>
    case 'tasks':return <Tasks/>
    case 'thread':return <Thread/>
    case 'spaces':return <Projects/>
    case 'library':return <Library/>
    case 'models':return <Models/>
    case 'usage':return <Usage/>
    case 'code':return <CodeView/>
    case 'skills':return <Skills/>
    case 'link':return <LinkPage/>
    case 'workflow':return <Workflows/>
    case 'tools':return <Tools/>
    case 'settings':return <SettingsPage theme={theme} setTheme={setTheme}/>
    case 'studio':return <Studio scope={scope()} request={request} generate={generate} saveFile={platform.saveFile} recognizeText={platform.recognizeText}
      onConsumed={requestId=>{if(ui().studioRequest?.id===requestId)show({studioRequest:undefined})}}
      readPublic={readPublic} openUrl={url=>void platform.openUrl(url).catch(warn)} askChat={prompt=>newChat(prompt)}/>
    default:return <Home/>
  }
}
function useTheme(){
  const [theme,setTheme]=useState<Theme>(()=>(localStorage.getItem('ly.theme') as Theme)||'system')
  useEffect(()=>{
    const query=matchMedia('(prefers-color-scheme: dark)')
    const sync=()=>{
      const dark=theme==='dark'||theme==='system'&&query.matches
      const v=dark?'dark':'light'
      document.documentElement.dataset.theme=v
      document.querySelector('meta[name=theme-color]')?.setAttribute('content',dark?'#17191f':'#ffffff')
      if(isDesktop)void call('desktop.theme',v).catch(()=>{})
    }
    sync()
    localStorage.setItem('ly.theme',theme)
    query.addEventListener('change',sync)
    return ()=>query.removeEventListener('change',sync)
  },[theme])
  return {theme,setTheme}
}
export function App(){
  const platformTheme=useTheme()
  const {ready,error,scope:owner}=useStoreStatus()
  const {page,search,activeDialog,compact}=useUI()
  const [bootError,setBootError]=useState('')
  useEffect(()=>{
    void init().catch(e=>setBootError(safeError(e)))
    const handle=(e:KeyboardEvent)=>{
      if(document.querySelector('dialog[open]'))return
      if(e.ctrlKey||e.metaKey){
        const k=e.key.toLowerCase()
        if(k==='k'){e.preventDefault();show({search:true})}
        if(k==='n'){e.preventDefault();newChat()}
        if(k===','){e.preventDefault();go('settings')}
      }
      if(e.key==='Escape'&&(ui().search||ui().sidebar||ui().activeDialog)){e.preventDefault();back()}
    }
    document.addEventListener('keydown',handle)
    const detach=platform.onBack?.(back)
    return ()=>{document.removeEventListener('keydown',handle);detach?.()}
  },[])
  useEffect(()=>{
    if(!ready)return
    void initLocal().catch(warn)
    return platform.onShared?.(({text,file})=>{
      newChat(text||'')
      if(file)void loadAttachments([new File([Uint8Array.from(file.bytes)],file.name)]).catch(warn)
    })
  },[ready,owner])
  if(bootError||error)return <Empty icon={ShieldCheck} title="无法读取资料" hint={bootError||error} action={<button className="btn" onClick={()=>location.reload()}>重试</button>}/>
  if(!ready)return <div className="loading splash"><Mark size={52}/><span>灵元</span></div>
  return <div className={'workspace '+platform.kind+(compact?' slim':'')} data-active-page={page}>
    <Nav/><div className="workspace-body"><Top/><main className="page-content">
      <Boundary key={page}><Suspense fallback={<Loading/>}><Content {...platformTheme}/></Suspense></Boundary>
    </main><MobileNav/></div>
    {search&&<SearchAll/>}
    <AccountDialogs/>
    {activeDialog==='help'&&<Modal title="隐私与权限" close={()=>show({activeDialog:undefined})}>
      <div className="stack"><p>工作台在本机保存对话、项目和作品。账号令牌和 API 密钥由系统的安全存储保护。</p>
      <p>发送问题时，所选附件、项目背景、近期消息和任务所需的工具结果会发往所选的模型服务。模型生成和多个步骤可能分别计费。</p>
      <p>设备接力需要授权配对。局域网传输不经过云端。跨网消息会加密后暂存于灵元服务。不要在会话正文中粘贴密钥。</p>
      {isAndroid&&<p>图片识字使用随包的 ML Kit，图像与识别结果在本机处理。其 SDK 可能发送运行和使用指标。语音输入使用设备提供的识别服务，部分设备需要联网。</p>}
      <p>请在运行命令前检查内容，脚本有可能修改该项目以外的文件。导出的资料由你自行保管。</p></div>
    </Modal>}
    <Toast/>
  </div>
}
