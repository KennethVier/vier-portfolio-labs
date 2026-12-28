import {useEffect} from 'react'
import {watchNotifications} from '@/features/grow/notifications'
import { Outlet } from 'react-router-dom'

import { AppLayout } from '@/components/layout/AppLayout.jsx'

export function App() {
  useEffect(watchNotifications, [])
  return (
    <AppLayout>
      <Outlet />
    </AppLayout>
  )
}
