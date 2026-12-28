import { BookOpenText,Boxes,BriefcaseBusiness,ClipboardList,ChartNoAxesCombined,CheckCheck,CircleUserRound,
  FileText,FolderKanban,Grid2x2,House,LibraryBig,Link2,MessageSquareText,MonitorSmartphone,PanelsTopLeft,
  Settings2,Sparkles,SquareTerminal,Workflow,Wrench,PenTool,FlaskConical,Box,FileSpreadsheet,
  Presentation,Files,ClipboardCheck,Layers,Search,Feather,CalendarDays,Camera,Mail,Moon,
  ChartColumnBig,Globe,ScrollText,Microscope,Bug,GraduationCap,Palette,Database,MessagesSquare} from 'lucide-react'
import type {Glyph} from './primitives'
import type {PageId} from '../core/types'
export const pages:Record<PageId,[string,Glyph]>={
  home:['工作台',House],thread:['对话',MessageSquareText],tasks:['任务中心',ClipboardList],spaces:['项目空间',FolderKanban],
  studio:['科研办公',PanelsTopLeft],code:['编程',SquareTerminal],library:['资料库',LibraryBig],skills:['技能市场',Grid2x2],
  workflow:['工作流',Workflow],tools:['工具箱',Wrench],creative:['创作工坊',Boxes],usage:['使用记录',ChartNoAxesCombined],
  link:['设备接力',MonitorSmartphone],models:['模型与分组',Layers],settings:['设置',Settings2]
}
export const sidebarIds:PageId[]=['home','tasks','spaces','studio','code','skills','library','link']
export const extras:PageId[]=['workflow','tools','creative','models','usage']
export const mobileIds:PageId[]=['home','tasks','studio','skills','settings']
export const mobileLabels=['工作台','任务','办公','技能','我的']
export const icons:Record<string,Glyph>={
  microscope:Microscope,files:Files,code:SquareTerminal,box:Box,moon:Moon,books:BookOpenText,pen:PenTool,
  scan:ClipboardCheck,chart:ChartColumnBig,presentation:Presentation,list:ClipboardList,sheet:FileSpreadsheet,
  mail:Mail,board:FolderKanban,layers:Layers,bug:Bug,palette:Palette,feather:Feather,globe:Globe,graduation:GraduationCap,
  message:MessagesSquare,calendar:CalendarDays,database:Database,camera:Camera,star:Sparkles,lab:FlaskConical,
  doc:FileText,office:BriefcaseBusiness,search:Search,link:Link2,check:CheckCheck,file:ScrollText,user:CircleUserRound
}
