import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { api, captureDeveloperToken } from './api'

captureDeveloperToken()
void api('/api/hello', {})        // one visit per page load, under this browser's pseudonym

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
