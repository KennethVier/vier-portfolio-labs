import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/Button.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { Modal } from '@/components/ui/Modal.jsx'
import { rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { ensureApplicationDefaults } from '@/lib/db/seed.js'
import {
  FIRST_USE_WELCOME_KEY,
  isStorageFlagSet,
  setStorageFlag,
} from '@/components/guidance/guidanceStorage.js'

import { Header } from './Header.jsx'
import { HeaderProvider } from './HeaderContent.jsx'
import { PageContainer } from './PageContainer.jsx'
import { MobileNavigation, Sidebar } from './Sidebar.jsx'

export function AppLayout({ children }) {
  const navigate = useNavigate()
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const [isWelcomeOpen, setIsWelcomeOpen] = useState(false)
  const [startupError, setStartupError] = useState(null)
  const [startupRetryKey, setStartupRetryKey] = useState(0)
  const [startupStatus, setStartupStatus] = useState('loading')

  useEffect(() => {
    let isMounted = true

    async function prepareApplicationDefaults() {
      setStartupStatus('loading')
      setStartupError(null)

      try {
        await ensureApplicationDefaults()

        if (isMounted) {
          setStartupStatus('ready')
        }
      } catch (defaultsError) {
        if (isMounted) {
          setStartupError(
            defaultsError.message || 'Unable to prepare local Sulyap data.',
          )
          setStartupStatus('error')
        }
      }
    }

    prepareApplicationDefaults()

    return () => {
      isMounted = false
    }
  }, [startupRetryKey])

  useEffect(() => {
    if (startupStatus !== 'ready') {
      return undefined
    }

    if (!isStorageFlagSet(FIRST_USE_WELCOME_KEY)) {
      setIsWelcomeOpen(true)
    }
  }, [startupStatus])

  function dismissWelcome() {
    setStorageFlag(FIRST_USE_WELCOME_KEY)
    setIsWelcomeOpen(false)
  }

  async function startTracking() {
    try {
      await rhythmService.chooseFreeFlow()
    } catch (error) {
      // Welcome never blocks access to the local ledger. Preference can be saved from Rhythm.
      console.warn('Unable to save rhythm preference:', error.message)
    }
    dismissWelcome()
  }

  function startWelcomeFlow() {
    dismissWelcome()
    navigate('/salary-cutoff')
  }

  return (
    <HeaderProvider>
      <Sidebar
        isMobileOpen={isMobileNavOpen}
        onClose={() => setIsMobileNavOpen(false)}
      />
      <Header onMenuClick={() => setIsMobileNavOpen(true)} />
      <PageContainer>
        {startupStatus === 'loading' ? (
          <LoadingState label="Preparing local data" />
        ) : null}

        {startupStatus === 'error' ? (
          <div className="space-y-3">
            <ErrorState
              title="Unable to prepare local data"
              message={startupError}
            />
            <Button
              type="button"
              onClick={() => setStartupRetryKey((value) => value + 1)}
            >
              Retry
            </Button>
          </div>
        ) : null}

        {startupStatus === 'ready' ? children : null}
      </PageContainer>
      <MobileNavigation isMoreOpen={isMobileNavOpen} onMoreClick={() => setIsMobileNavOpen(true)} />
      <Modal
        description="A little glimpse into your money, at your own pace. You can start with or without regular income."
        footer={
          <>
            <Button variant="secondary" onClick={startTracking}>Just start tracking</Button>
            <Button onClick={startWelcomeFlow}>Choose my rhythm</Button>
          </>
        }
        isOpen={isWelcomeOpen}
        onClose={dismissWelcome}
        size="md"
        title="Welcome to Sulyap"
      >
        <div className="space-y-2 rounded-lg border border-outline-variant bg-surface-container-low p-4 text-body-sm text-on-surface-variant">
          <p>Record money you receive, expenses, and savings as they happen.</p>
          <p>Choose when you want to review your money — around paydays, every week or month, until a date you choose, or no schedule at all.</p>
          <p>Your records stay on this device. You can change your rhythm later.</p>
        </div>
      </Modal>
    </HeaderProvider>
  )
}
