import { useCallback, useEffect, useState } from 'react'

import {
  selectEffectiveCloudAiConsent,
  useSettingsStore,
} from '@/app/settingsStore.js'

import { settingsService } from '../services/settingsService.js'

export function useCloudAiConsent() {
  const storeSettings = useSettingsStore((state) => state.settings)
  const cloudAiConsent = useSettingsStore(selectEffectiveCloudAiConsent)
  const [isUpdatingConsent, setIsUpdatingConsent] = useState(false)
  const [consentError, setConsentError] = useState(null)

  useEffect(() => {
    if (storeSettings !== null) {
      return undefined
    }

    let isMounted = true
    settingsService.loadSettings().catch(() => {
      // Fail closed across the browser session if prior consent cannot be reliably loaded.
      useSettingsStore.getState().markCloudAiSessionRevoked()
      if (isMounted) {
        setConsentError(
          'Unable to load saved Cloud AI preference. Cloud AI remains disabled for this session.',
        )
      }
    })

    return () => {
      isMounted = false
    }
  }, [storeSettings])

  const enableCloudAiConsent = useCallback(async () => {
    setIsUpdatingConsent(true)
    setConsentError(null)
    try {
      await settingsService.updateSettings({
        cloudAiConsent: true,
        aiMode: 'cloud_ai',
      })
      return true
    } catch {
      setConsentError(
        'Unable to save Cloud AI consent preference. Cloud AI remains disabled.',
      )
      return false
    } finally {
      setIsUpdatingConsent(false)
    }
  }, [])

  const revokeCloudAiConsent = useCallback(async () => {
    // Immediately enforce fail-closed session-wide opt-out before waiting on IndexedDB storage.
    useSettingsStore.getState().markCloudAiSessionRevoked()
    setIsUpdatingConsent(true)
    setConsentError(null)
    try {
      await settingsService.updateSettings({
        cloudAiConsent: false,
        aiMode: 'rules_only',
      })
      return true
    } catch {
      setConsentError(
        'Cloud AI has been disabled for this session, but saving the updated preference failed.',
      )
      return false
    } finally {
      setIsUpdatingConsent(false)
    }
  }, [])

  const clearConsentError = useCallback(() => {
    setConsentError(null)
  }, [])

  return {
    clearConsentError,
    cloudAiConsent,
    consentError,
    enableCloudAiConsent,
    isUpdatingConsent,
    revokeCloudAiConsent,
  }
}
