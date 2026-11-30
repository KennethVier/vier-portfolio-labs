import { useCallback, useEffect, useState } from 'react'

import { clearAiSummaryCache } from '../insights/services/aiSummaryCache.js'
import { getSupabaseAuthClient } from '../../lib/auth/supabaseClient.js'
import { isNativeMobile, NATIVE_AUTH_ERROR_EVENT, startNativeGoogleOAuth } from '../../lib/mobile/nativeAuth.js'

function extractSafeSessionState(session) {
  if (!session || typeof session !== 'object') {
    return {
      accessToken: null,
      isAuthenticated: false,
      userEmail: null,
      userSubject: null,
    }
  }
  const accessToken =
    typeof session.access_token === 'string' && session.access_token.trim()
      ? session.access_token.trim()
      : null
  const userSubject =
    typeof session.user?.id === 'string' && session.user.id.trim()
      ? session.user.id.trim()
      : null
  const userEmail =
    typeof session.user?.email === 'string' && session.user.email.trim()
      ? session.user.email.trim()
      : null

  // Deliberately never read or retain session.provider_token or provider_refresh_token.
  return {
    accessToken,
    isAuthenticated: Boolean(accessToken && userSubject),
    userEmail,
    userSubject,
  }
}

export function useCloudAiAuth({ supabaseClient: injectedClient } = {}) {
  const client = injectedClient !== undefined ? injectedClient : getSupabaseAuthClient()
  const isConfigured = Boolean(client)

  const [isLoading, setIsLoading] = useState(isConfigured)
  const [sessionState, setSessionState] = useState(() => extractSafeSessionState(null))
  const [sessionExpired, setSessionExpired] = useState(false)
  const [authError, setAuthError] = useState(null)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    if (!client) {
      setIsLoading(false)
      return undefined
    }

    let isMounted = true

    client.auth
      .getSession()
      .then(({ data, error }) => {
        if (!isMounted) return
        if (error) {
          setAuthError('Unable to verify Cloud AI session. Please sign in again.')
          setSessionState(extractSafeSessionState(null))
        } else {
          setSessionState(extractSafeSessionState(data?.session ?? null))
        }
        setIsLoading(false)
      })
      .catch(() => {
        if (!isMounted) return
        setSessionState(extractSafeSessionState(null))
        setIsLoading(false)
      })

    const { data: subscriptionWrapper } = client.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return
      const next = extractSafeSessionState(session)
      setSessionState(next)
      setIsLoading(false)

      if (event === 'SIGNED_OUT') {
        clearAiSummaryCache()
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        setSessionExpired(false)
        setAuthError(null)
      }
    })

    return () => {
      isMounted = false
      subscriptionWrapper?.subscription?.unsubscribe?.()
    }
  }, [client])

  useEffect(() => {
    if (!isNativeMobile()) return undefined
    const handleError = () => setAuthError('Unable to complete Google sign-in. Please try again.')
    window.addEventListener(NATIVE_AUTH_ERROR_EVENT, handleError)
    return () => window.removeEventListener(NATIVE_AUTH_ERROR_EVENT, handleError)
  }, [])

  const signInWithGoogle = useCallback(async () => {
    if (!client) {
      setAuthError('Cloud AI sign-in is not configured in this environment.')
      return false
    }
    setAuthError(null)
    setSessionExpired(false)
    setIsBusy(true)
    try {
      if (isNativeMobile()) {
        await startNativeGoogleOAuth(client)
        return true
      }
      const redirectTo =
        typeof window !== 'undefined' && window.location?.origin
          ? `${window.location.origin}${window.location.pathname || '/insights'}`
          : undefined

      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          ...(redirectTo ? { redirectTo } : {}),
        },
      })
      if (error) {
        setAuthError(error.message || 'Unable to start Google sign-in.')
        return false
      }
      return true
    } catch (err) {
      setAuthError(err?.message || 'Unable to start Google sign-in.')
      return false
    } finally {
      setIsBusy(false)
    }
  }, [client])

  const signOut = useCallback(async () => {
    clearAiSummaryCache()
    setSessionExpired(false)
    setAuthError(null)
    if (!client) {
      setSessionState(extractSafeSessionState(null))
      return true
    }
    setIsBusy(true)
    try {
      const { error } = await client.auth.signOut()
      setSessionState(extractSafeSessionState(null))
      if (error) {
        setAuthError('Signed out locally, but remote session sign-out could not complete.')
        return false
      }
      return true
    } catch {
      setSessionState(extractSafeSessionState(null))
      setAuthError('Signed out locally, but remote session sign-out could not complete.')
      return false
    } finally {
      setIsBusy(false)
    }
  }, [client])

  const markSessionExpired = useCallback(() => {
    clearAiSummaryCache()
    setSessionExpired(true)
    setSessionState(extractSafeSessionState(null))
  }, [])

  return {
    accessToken: sessionState.accessToken,
    authError,
    isAuthenticated: sessionState.isAuthenticated,
    isBusy,
    isConfigured,
    isLoading,
    markSessionExpired,
    sessionExpired,
    signInWithGoogle,
    signOut,
    userEmail: sessionState.userEmail,
    userSubject: sessionState.userSubject,
  }
}
