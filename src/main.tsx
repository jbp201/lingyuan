import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/base.css'
import './styles/shell.css'
import './styles/details.css'
import './styles/pages.css'

createRoot(document.getElementById('root')!).render(<App />)
