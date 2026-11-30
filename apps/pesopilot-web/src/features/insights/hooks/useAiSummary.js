import { useCallback, useEffect, useRef, useState } from 'react'

import { normalizePromptContextForGateway } from '../../ai-insights/gateway/promptContextNormalizer.js'
import {
  aiSummaryCache as defaultSummaryCache,
  createAiSummaryCache,
} from '../services/aiSummaryCache.js'
import {
  AI_SUMMARY_ERROR_CODES,
  aiSummaryService as defaultAiSummaryService,
} from '../services/aiSummaryService.js'

const PROMPT_CACHE_VERSION = '1.0.0'
const serviceScopedCaches = new WeakMap()

function resolveCacheForService(summaryService, explicitCache) {
  if (explicitCache !== undefined) {
    return explicitCache
  }
  if (!summaryService || summaryService === defaultAiSummaryService) {
    return defaultSummaryCache
  }
  let scoped = serviceScopedCaches.get(summaryService)
  if (!scoped) {
    scoped = createAiSummaryCache()
    serviceScopedCaches.set(summaryService, scoped)
  }
  return scoped
}

function buildIdempotencyKey(contextKey, attemptNonce) {
  let hash = 2166136261
  const input = `${contextKey}::${attemptNonce}`
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `pp-${(hash >>> 0).toString(16)}-${attemptNonce}`
}

/**
 * Computes a deterministic identity key for the active financial context (E-1).
 * Changes whenever cutoff, financial values, summary text, recommendations, currency,
 * or data availability change — even if timestamps are unchanged — while remaining
 * stable across equivalent React rerenders with new object references.
 */
export function computeAiSummaryContextKey({
  currentCutoff = null,
  financialSummary = null,
  insightBundle = null,
  isSummaryEmpty = false,
  recommendationBundle = null,
  currency = null,
} = {}) {
  const hasActiveCutoff = Boolean(currentCutoff)
  const isDataAvailable = hasActiveCutoff && !isSummaryEmpty

  if (!isDataAvailable || !insightBundle || !financialSummary) {
    return JSON.stringify({
      available: false,
      cutoffId: currentCutoff?.id ?? currentCutoff?.cutoffId ?? null,
      currency: currency ?? null,
    })
  }

  let normalized = null
  try {
    normalized = normalizePromptContextForGateway({
      insightBundle,
      recommendationBundle:
        recommendationBundle ||
        insightBundle.recommendationBundle || {
          recommendations: Array.isArray(insightBundle.recommendations)
            ? insightBundle.recommendations
            : [],
        },
      financialSummary,
    })
  } catch {
    return JSON.stringify({
      available: false,
      cutoffId: currentCutoff?.id ?? currentCutoff?.cutoffId ?? null,
      currency: currency ?? null,
    })
  }

  const stableFinancialSummary = {
    version: normalized.financialSummary?.version ?? null,
    scope: normalized.financialSummary?.scope ?? null,
    state: normalized.financialSummary?.state ?? null,
    currency: normalized.financialSummary?.metadata?.currency ?? 'PHP',
    sections: normalized.financialSummary?.sections ?? [],
  }

  return JSON.stringify({
    available: true,
    cutoff: {
      id: currentCutoff?.id ?? currentCutoff?.cutoffId ?? null,
      name: currentCutoff?.name ?? currentCutoff?.cutoffName ?? null,
      startDate: currentCutoff?.startDate ?? null,
      endDate: currentCutoff?.endDate ?? null,
    },
    displayCurrency: currency ?? null,
    scope: normalized.scope ?? null,
    financialSummary: stableFinancialSummary,
    recommendations: normalized.recommendations ?? [],
    insights: normalized.insights ?? null,
  })
}

export function useAiSummary({
  accessToken = null,
  authRequired = false,
  cloudAiConsent = false,
  contextKey = '',
  isAuthenticated = true,
  modelVersion = 'default',
  onUnauthorized = null,
  promptVersion = PROMPT_CACHE_VERSION,
  summaryCache: explicitSummaryCache,
  summaryService = defaultAiSummaryService,
  userSubject = null,
} = {}) {
  const summaryCache = resolveCacheForService(summaryService, explicitSummaryCache)
  const [status, setStatus] = useState('idle')
  const [explanation, setExplanation] = useState(null)
  const [error, setError] = useState(null)
  const [errorCode, setErrorCode] = useState(null)
  const [requestId, setRequestId] = useState(null)
  const [generatedAt, setGeneratedAt] = useState(null)

  const inFlightRef = useRef(false)
  const requestSeqRef = useRef(0)
  const abortControllerRef = useRef(null)
  const isMountedRef = useRef(true)
  const contextKeyRef = useRef(contextKey)
  const prevContextKeyRef = useRef(contextKey)
  const regenerateNonceRef = useRef(0)

  contextKeyRef.current = contextKey

  const isAuthorized = !authRequired || (isAuthenticated === true && Boolean(accessToken))
  const userScope = authRequired ? userSubject || 'unauthenticated' : 'local-dev'

  const abortActiveRequest = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    inFlightRef.current = false
  }, [])

  const clearState = useCallback(() => {
    setStatus('idle')
    setExplanation(null)
    setError(null)
    setErrorCode(null)
    setRequestId(null)
    setGeneratedAt(null)
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      requestSeqRef.current += 1
      abortActiveRequest()
    }
  }, [abortActiveRequest])

  // E-1: Whenever deterministic financial context changes, invalidate & abort any
  // superseded request and clear stale explanations/errors without auto-retriggering AI.
  useEffect(() => {
    if (prevContextKeyRef.current !== contextKey) {
      prevContextKeyRef.current = contextKey
      requestSeqRef.current += 1
      abortActiveRequest()
      clearState()
    }
  }, [abortActiveRequest, clearState, contextKey])

  // Revoking consent immediately aborts any in-flight request, clears local cache,
  // and clears any displayed cloud AI output.
  useEffect(() => {
    if (cloudAiConsent !== true) {
      summaryCache?.clear?.()
      requestSeqRef.current += 1
      abortActiveRequest()
      clearState()
    }
  }, [abortActiveRequest, clearState, cloudAiConsent, summaryCache])

  // Logout or session expiry immediately aborts in-flight requests and clears cache & UI.
  useEffect(() => {
    if (authRequired && !isAuthorized) {
      summaryCache?.clear?.()
      requestSeqRef.current += 1
      abortActiveRequest()
      clearState()
    }
  }, [abortActiveRequest, authRequired, clearState, isAuthorized, summaryCache])

  const generateExplanation = useCallback(
    async ({
      forceRefresh = false,
      insightBundle,
      recommendationBundle,
      financialSummary,
      options = {},
    } = {}) => {
      if (inFlightRef.current) {
        return
      }

      const effectiveConsent = options.cloudAiConsent ?? cloudAiConsent
      const effectiveToken = options.accessToken ?? accessToken
      const effectiveAuthorized =
        !authRequired || (isAuthenticated === true && Boolean(effectiveToken))

      if (effectiveConsent !== true) {
        summaryCache?.clear?.()
        setStatus('error')
        setErrorCode(AI_SUMMARY_ERROR_CODES.CONSENT_REQUIRED)
        setError('Explicit cloud AI consent is required before generating an AI summary.')
        return
      }

      if (!effectiveAuthorized) {
        summaryCache?.clear?.()
        setStatus('error')
        setErrorCode(AI_SUMMARY_ERROR_CODES.UNAUTHORIZED)
        setError('Please sign in with Google to use optional Cloud AI summaries.')
        return
      }

      const capturedContextKey = contextKeyRef.current
      const cacheKeyParts = {
        contextKey: capturedContextKey,
        modelVersion,
        promptVersion,
        userScope,
      }

      // Return local volatile cached explanation ONLY when consent & auth are active and not forcing refresh
      if (!forceRefresh && capturedContextKey && summaryCache?.get) {
        const cached = summaryCache.get(cacheKeyParts)
        if (cached) {
          setStatus('success')
          setExplanation(cached.explanation)
          setRequestId(cached.requestId ?? null)
          setGeneratedAt(cached.generatedAt ?? null)
          setError(null)
          setErrorCode(null)
          return cached
        }
      }

      const seq = requestSeqRef.current + 1
      requestSeqRef.current = seq

      const controller = new AbortController()
      abortControllerRef.current = controller
      inFlightRef.current = true

      setStatus('loading')
      setError(null)
      setErrorCode(null)

      if (forceRefresh) {
        regenerateNonceRef.current += 1
      }
      const idempotencyKey =
        options.idempotencyKey ||
        buildIdempotencyKey(capturedContextKey, regenerateNonceRef.current)

      try {
        let executionPromise = !forceRefresh ? summaryCache?.getInFlight?.(cacheKeyParts) : null
        if (!executionPromise) {
          executionPromise = summaryService.generateSummaryExplanation({
            insightBundle,
            recommendationBundle,
            financialSummary,
            options: {
              ...options,
              accessToken: effectiveToken || undefined,
              cloudAiConsent: true,
              idempotencyKey,
              signal: controller.signal,
            },
          })
          if (!forceRefresh && capturedContextKey && summaryCache?.setInFlight) {
            summaryCache.setInFlight(cacheKeyParts, executionPromise)
          }
        }

        const result = await executionPromise

        if (
          !isMountedRef.current ||
          requestSeqRef.current !== seq ||
          contextKeyRef.current !== capturedContextKey
        ) {
          return
        }

        if (capturedContextKey && summaryCache?.set) {
          summaryCache.set(cacheKeyParts, result)
        }

        setStatus('success')
        setExplanation(result.explanation)
        setRequestId(result.requestId ?? null)
        setGeneratedAt(result.generatedAt ?? null)
        return result
      } catch (err) {
        if (
          !isMountedRef.current ||
          requestSeqRef.current !== seq ||
          contextKeyRef.current !== capturedContextKey
        ) {
          return
        }

        const resolvedCode = err?.code || AI_SUMMARY_ERROR_CODES.GENERAL_ERROR
        if (resolvedCode === AI_SUMMARY_ERROR_CODES.CANCELLED) {
          setStatus('idle')
          return
        }

        if (resolvedCode === AI_SUMMARY_ERROR_CODES.UNAUTHORIZED) {
          summaryCache?.clear?.()
          if (typeof onUnauthorized === 'function') {
            onUnauthorized()
          }
        }

        setErrorCode(resolvedCode)
        setError(err?.message || 'Failed to generate AI summary.')

        if (resolvedCode === AI_SUMMARY_ERROR_CODES.OFFLINE_UNAVAILABLE) {
          setStatus('offline')
        } else if (resolvedCode === AI_SUMMARY_ERROR_CODES.PROVIDER_UNAVAILABLE) {
          setStatus('unavailable')
        } else {
          setStatus('error')
        }
      } finally {
        if (requestSeqRef.current === seq) {
          inFlightRef.current = false
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null
          }
        }
      }
    },
    [
      accessToken,
      authRequired,
      cloudAiConsent,
      isAuthenticated,
      modelVersion,
      onUnauthorized,
      promptVersion,
      summaryCache,
      summaryService,
      userScope,
    ],
  )

  const cancel = useCallback(() => {
    requestSeqRef.current += 1
    abortActiveRequest()
    setStatus('idle')
    setError(null)
    setErrorCode(null)
  }, [abortActiveRequest])

  const reset = useCallback(() => {
    summaryCache?.clear?.()
    requestSeqRef.current += 1
    abortActiveRequest()
    clearState()
  }, [abortActiveRequest, clearState, summaryCache])

  return {
    cancel,
    errorCode,
    error,
    explanation,
    generateExplanation,
    generatedAt,
    isGenerating: status === 'loading',
    requestId,
    reset,
    status,
  }
}
