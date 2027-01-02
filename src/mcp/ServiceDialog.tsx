import { useEffect, useState } from 'react'
import { show } from '../core/app'
import Manager from './Manager'
import { manager } from './registry'

export default function ServiceDialog() {
  const close = () => show({ activeDialog: undefined })
  const [api] = useState(() => manager(close))
  useEffect(() => {
    window.addEventListener('lingyuan:scope-leave', close)
    return () => window.removeEventListener('lingyuan:scope-leave', close)
  }, [])
  return <Manager api={api} close={close} />
}
