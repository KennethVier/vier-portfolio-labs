import { useEffect, useState } from 'react'
import { useCompactViewport } from '@/components/layout/useCompactViewport.js'
import { MobileHomePage } from '@/features/dashboard/components/MobileHomePage.jsx'
import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { isIndependentRhythm } from '../services/rhythmModel.js'
import { rhythmService } from '../services/rhythmService.js'
import { HorizonLink } from '@/features/horizon/components/HorizonLink.jsx'
import { RhythmActivity } from './RhythmActivity.jsx'

// Keep the proven payday feature intact. Independent schedules and periods without
// a checkpoint use a date-based summary until the confirmed-funds engine is ready.
export function RhythmRoute(props) {
  const mobile = useCompactViewport()
  if (props.page === 'dashboard' && mobile) return <MobileHomePage />
  return <RhythmRouteContent {...props} />
}

function RhythmRouteContent({ children, page }) {
  const [state, setState] = useState(null)
  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const period = await cutoffService.findCurrentCutoff()
        const activity = !period || isIndependentRhythm(period) ? await rhythmService.loadActivity(period) : null
        if (mounted) setState({ activity, period })
      } catch (error) {
        if (mounted) setState({ error: error.message })
      }
    }
    load()
    return () => { mounted = false }
  }, [])
  if (!state) return <LoadingState label="Loading your rhythm" />
  if (state.error) return <ErrorState title="Unable to load your rhythm" message={state.error} />
  if (state.activity) return <RhythmActivity page={page} period={state.period} activity={state.activity} />
  return page === 'dashboard' ? children : <div className="space-y-4">{children}<HorizonLink /></div>
}
