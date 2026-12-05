import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import i18n from './i18n'
import App from './App'

document.documentElement.lang = i18n.language

const root = document.getElementById('root')
if (!root) throw new Error('#root element missing')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
