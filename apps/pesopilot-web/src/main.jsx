import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'

import { router } from './app/router.jsx'
import { getSupabaseAuthClient } from './lib/auth/supabaseClient.js'
import { isNativeMobile, NATIVE_AUTH_ERROR_EVENT, registerNativeAuthCallback } from './lib/mobile/nativeAuth.js'
import './styles/index.css'
import './styles/theme.css'

if (isNativeMobile()) {
  const notifyAuthError = () => window.dispatchEvent(new Event(NATIVE_AUTH_ERROR_EVENT))
  registerNativeAuthCallback(getSupabaseAuthClient(), { onError: notifyAuthError })
    .catch(notifyAuthError)
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
)
