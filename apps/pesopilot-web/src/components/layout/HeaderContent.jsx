import { useCallback, useEffect, useMemo, useState } from 'react'

import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { localDate } from '@/features/rhythm/services/rhythmModel.js'

import {
  defaultHeaderConfig,
  HeaderContext,
} from './headerContext.js'

function getNextCutoffLabel(period) {
  if (!period) return 'No deadline'
  const daysLeft = Math.max(0, Math.round((Date.parse(period.endDate) - Date.parse(localDate())) / 86400000))
  return Number.isFinite(daysLeft) ? daysLeft + 'd' : '--'
}

export function HeaderProvider({ children }) {
  const [config, setConfig] = useState(defaultHeaderConfig)
  const [statusConfig, setStatusConfig] = useState({
    nextCutoff: defaultHeaderConfig.nextCutoff,
  })

  const refreshHeaderStatus = useCallback(async () => {
    try {
      const period = await cutoffService.findCurrentCutoff()

      setStatusConfig({
        nextCutoff: getNextCutoffLabel(period),
      })
    } catch {
      setStatusConfig({
        nextCutoff: defaultHeaderConfig.nextCutoff,
      })
    }
  }, [])

  useEffect(() => {
    refreshHeaderStatus()
  }, [refreshHeaderStatus])

  const setHeaderConfig = useCallback((nextConfig) => {
    setConfig({
      ...defaultHeaderConfig,
      ...nextConfig,
    })
  }, [])

  const resetHeaderConfig = useCallback(() => {
    setConfig(defaultHeaderConfig)
  }, [])

  const value = useMemo(
    () => ({
      config: {
        ...config,
        ...statusConfig,
      },
      refreshHeaderStatus,
      setHeaderConfig,
      resetHeaderConfig,
    }),
    [config, refreshHeaderStatus, resetHeaderConfig, setHeaderConfig, statusConfig],
  )

  return (
    <HeaderContext.Provider value={value}>
      {children}
    </HeaderContext.Provider>
  )
}
