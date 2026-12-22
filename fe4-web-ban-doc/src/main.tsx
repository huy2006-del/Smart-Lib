import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './chung/tokens.css'
import './chung/khung.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
