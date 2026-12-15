import React from 'react'
import ReactDOM from 'react-dom/client'
import { loadBootConfig } from './siteConfig.js'

// Read public/config.json (sign-in IDs, SharePoint site) before the app and
// Microsoft sign-in start. Missing or unreadable keeps the built-in values.
loadBootConfig(import.meta.env.BASE_URL).then(async () => {
  const { default: App } = await import('./App.jsx')
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
