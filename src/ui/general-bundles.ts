import { Box, ClipboardCheck, Feather, Languages, PanelsTopLeft, Workflow } from 'lucide-react'

export const generalBundles = [
  {
    title: '家庭收纳与搬家',
    icon: Box,
    tone: 'amber',
    caption: '从标签照片整理物件，关联说明书，按箱编号并打印点收单',
    roles: ['photo-list', 'home-index', 'move-boxes', 'print-check'],
  },
  {
    title: '门店日常经营',
    icon: ClipboardCheck,
    tone: 'teal',
    caption: '核对商品规格和库存，按单分装，再按客流和拣货量排班',
    roles: ['sku-board', 'stock-recount', 'order-pick', 'shift-grid'],
  },
  {
    title: '自由接单与交件',
    icon: Workflow,
    tone: 'blue',
    caption: '把询价拆成计价项目，核对报价、改稿轮次和交件版本',
    roles: ['service-scope', 'service-quote', 'round-comments', 'delivery-cover'],
  },
  {
    title: '活动邀约与回顾',
    icon: Feather,
    tone: 'rose',
    caption: '起草邀请，写配图说明，改成各渠道文案，按实况编排回顾展映',
    roles: ['community-invite', 'image-words', 'channel-cuts', 'event-reel'],
  },
  {
    title: '结伴出行',
    icon: Languages,
    tone: 'green',
    caption: '核对换乘时间，安排变动预案，整理行李和双语随身卡',
    roles: ['trip-transfer', 'trip-pivot', 'trip-bag', 'phrase-pocket'],
  },
  {
    title: '作品展示与答疑',
    icon: PanelsTopLeft,
    tone: 'teal',
    caption: '梳理作品证据，安排演示，交付离线作品集，再答复会后追问',
    roles: ['job-evidence', 'demo-tour', 'offline-showcase', 'demo-answers'],
  },
]
