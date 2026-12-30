import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ConfirmDeleteProvider } from './components/modals/ConfirmDelete'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfirmDeleteProvider>
      <App />
    </ConfirmDeleteProvider>
  </React.StrictMode>
)
