import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/Button.jsx'
import { Card } from '@/components/ui/Card.jsx'

import { computeAiSummaryContextKey, useAiSummary } from '../hooks/useAiSummary.js'
import { AI_SUMMARY_ERROR_CODES } from '../services/aiSummaryService.js'
import { formatGeneratedAt } from '../utils/insightsViewTransforms.js'

export function AiSummaryCard({
  cloudAiAuth = null,
  cloudAiConsent: cloudAiConsentProp = false,
  consentError = null,
  currency = null,
  currentCutoff,
  financialSummary,
  insightBundle,
  isSummaryEmpty,
  isUpdatingConsent: isUpdatingConsentProp = false,
  onCloudAiConsentChange,
  onEnableConsent,
  onRevokeConsent,
  recommendationBundle,
  summaryService,
}) {
  const [consentChecked, setConsentChecked] = useState(false)
  const [localUpdatingConsent, setLocalUpdatingConsent] = useState(false)
  const [localConsentError, setLocalConsentError] = useState(null)

  // E-4: Strict boolean equality — truthy non-booleans must never enable Cloud AI.
  const cloudAiConsent = cloudAiConsentProp === true
  const isAuthConfigured = cloudAiAuth?.isConfigured === true
  const isAuthenticated = !isAuthConfigured || cloudAiAuth?.isAuthenticated === true
  const isUpdatingConsent = isUpdatingConsentProp || localUpdatingConsent
  const displayedConsentError = consentError || localConsentError

  // E-1: Deterministic financial context fingerprint.
  const contextKey = useMemo(
    () =>
      computeAiSummaryContextKey({
        currentCutoff,
        financialSummary,
        insightBundle,
        isSummaryEmpty,
        recommendationBundle,
        currency,
      }),
    [
      currentCutoff,
      financialSummary,
      insightBundle,
      isSummaryEmpty,
      recommendationBundle,
      currency,
    ],
  )

  const {
    cancel,
    error,
    errorCode,
    explanation,
    generateExplanation,
    generatedAt,
    isGenerating,
    reset,
    status,
  } = useAiSummary({
    accessToken: cloudAiAuth?.accessToken ?? null,
    authRequired: isAuthConfigured,
    cloudAiConsent,
    contextKey,
    isAuthenticated,
    onUnauthorized: cloudAiAuth?.markSessionExpired,
    summaryService,
    userSubject: cloudAiAuth?.userSubject ?? null,
  })

  const hasActiveCutoff = Boolean(currentCutoff)
  const isDataAvailable = hasActiveCutoff && !isSummaryEmpty

  // E-3: Consent persistence lives in the settings hook/callback boundary, never directly in JSX.
  const handleEnableConsent = async () => {
    if (!consentChecked || isUpdatingConsent) return
    setLocalConsentError(null)
    setLocalUpdatingConsent(true)
    try {
      if (typeof onEnableConsent === 'function') {
        const succeeded = await onEnableConsent()
        if (succeeded !== false) {
          setConsentChecked(false)
        }
      } else if (typeof onCloudAiConsentChange === 'function') {
        await onCloudAiConsentChange(true)
        setConsentChecked(false)
      } else {
        setLocalConsentError(
          'Unable to save Cloud AI consent preference. Manage consent in Settings.',
        )
      }
    } catch {
      setLocalConsentError(
        'Unable to save Cloud AI consent preference. Cloud AI remains disabled.',
      )
    } finally {
      setLocalUpdatingConsent(false)
    }
  }

  const handleRevokeConsent = async () => {
    if (isUpdatingConsent) return
    // Immediately abort in-flight work and clear displayed output before waiting on storage.
    reset()
    setConsentChecked(false)
    setLocalConsentError(null)
    setLocalUpdatingConsent(true)
    try {
      if (typeof onRevokeConsent === 'function') {
        await onRevokeConsent()
      } else if (typeof onCloudAiConsentChange === 'function') {
        await onCloudAiConsentChange(false)
      }
    } catch {
      setLocalConsentError(
        'Cloud AI has been disabled for this session, but saving the updated preference failed.',
      )
    } finally {
      setLocalUpdatingConsent(false)
    }
  }

  const handleExplain = (forceRefresh = false) => {
    if (!isDataAvailable || !cloudAiConsent || !isAuthenticated || isGenerating) return
    generateExplanation({
      financialSummary,
      forceRefresh,
      insightBundle,
      recommendationBundle,
      options: {
        accessToken: cloudAiAuth?.accessToken ?? undefined,
        cloudAiConsent: true,
      },
    })
  }

  return (
    <Card
      className="p-0 overflow-hidden border border-outline-variant bg-surface-container-lowest"
      data-testid="ai-summary-container"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant bg-primary-fixed px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-container-lowest text-primary text-xl">auto_awesome</span>
          <div>
            <h2 className="font-heading text-base font-semibold text-on-surface">
              AI Financial Summary
            </h2>
            <p className="text-body-sm text-on-surface-variant">
              Optional cloud explanation of your deterministic cutoff summary via Google Gemini.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cloudAiConsent ? (
            <>
              <span
                className="inline-flex items-center gap-1 rounded-full bg-primary-fixed px-2 py-0.5 text-xs font-semibold text-on-primary-fixed-variant"
                data-testid="ai-consent-active-badge"
              >
                <span className="material-symbols-outlined text-xs">cloud_done</span>
                Cloud AI • Consent Active
              </span>
              <Button
                id="ai-revoke-consent-btn"
                data-testid="ai-revoke-consent-button"
                variant="ghost"
                disabled={isUpdatingConsent}
                onClick={handleRevokeConsent}
                className="h-7 px-2 text-xs"
              >
                Revoke Consent
              </Button>
              {isAuthConfigured && isAuthenticated ? (
                <Button
                  id="ai-signout-btn"
                  data-testid="ai-signout-button"
                  variant="ghost"
                  disabled={cloudAiAuth?.isBusy}
                  onClick={() => {
                    reset()
                    cloudAiAuth?.signOut?.()
                  }}
                  className="h-7 px-2 text-xs"
                >
                  Sign Out
                </Button>
              ) : null}
            </>
          ) : (
            <span
              className="inline-flex items-center gap-1 rounded bg-secondary-container/60 px-2 py-0.5 text-xs font-semibold text-on-secondary-container"
              data-testid="ai-rules-only-badge"
            >
              <span className="material-symbols-outlined text-xs">lock</span>
              Rules Only • Offline
            </span>
          )}
        </div>
      </div>

      {/* Main card body */}
      <div className="p-5 space-y-4">
        {displayedConsentError ? (
          <div
            className="rounded border border-error/30 bg-error/10 p-3 text-body-sm text-error"
            data-testid="ai-consent-error"
            role="alert"
          >
            {displayedConsentError}
          </div>
        ) : null}

        {!isDataAvailable ? (
          <div
            className="rounded border border-outline-variant bg-surface-container-low p-4 text-body-sm text-on-surface-variant"
            data-testid="ai-summary-disabled"
          >
            <div className="flex items-start gap-2">
              <span className="material-symbols-outlined text-on-surface-variant text-base mt-0.5">
                info
              </span>
              <div>
                <p className="font-semibold text-on-surface">
                  AI Summary Unavailable for this Cycle
                </p>
                <p className="mt-1">
                  {!hasActiveCutoff
                    ? 'An active salary cutoff is required before an AI summary explanation can be generated.'
                    : 'Insufficient financial records to synthesize an AI summary for this cycle.'}
                </p>
              </div>
            </div>
          </div>
        ) : !cloudAiConsent ? (
          <div
            className="space-y-4 rounded border border-outline-variant bg-surface-container-low p-4"
            data-testid="ai-summary-consent-required"
          >
            <div className="space-y-1.5">
              <p className="font-semibold text-on-surface">
                Explicit Cloud AI Consent Required
              </p>
              <p className="text-body-sm text-on-surface-variant leading-relaxed">
                Cloud AI summaries are disabled by default and require an internet connection.
                When enabled and triggered by you, PesoPilot transmits only your aggregated cutoff
                summary, category totals, and deterministic recommendations to PesoPilot&apos;s
                backend AI gateway (Google Gemini). Raw transaction histories, notes, and account
                identifiers are never sent.
              </p>
              <p className="text-xs text-on-surface-variant">
                Deterministic insights above remain authoritative and continue working completely
                offline without Cloud AI.
              </p>
            </div>

            <label className="flex items-start gap-2.5 text-body-sm text-on-surface cursor-pointer">
              <input
                id="ai-consent-checkbox"
                data-testid="ai-consent-checkbox"
                type="checkbox"
                checked={consentChecked}
                onChange={(event) => setConsentChecked(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
              />
              <span>
                I understand that selected aggregated financial summary context will be transmitted
                to PesoPilot&apos;s backend AI gateway (Google Gemini) when I click{' '}
                <strong>Explain with AI</strong>.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                to="/settings#ai-&-privacy"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Manage in Settings
              </Link>

              <Button
                id="ai-enable-consent-btn"
                data-testid="ai-enable-consent-button"
                variant="primary"
                disabled={!consentChecked || isUpdatingConsent}
                onClick={handleEnableConsent}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">verified_user</span>
                Enable Cloud AI Summaries
              </Button>
            </div>
          </div>
        ) : isAuthConfigured && !isAuthenticated ? (
          <div
            className="space-y-3 rounded border border-outline-variant bg-surface-container-low p-4"
            data-testid="ai-summary-auth-required"
          >
            <div className="space-y-1">
              <p className="font-semibold text-on-surface">
                {cloudAiAuth?.sessionExpired
                  ? 'Cloud AI Session Expired'
                  : 'Sign In Required for Optional Cloud AI'}
              </p>
              <p className="text-body-sm text-on-surface-variant leading-relaxed">
                {cloudAiAuth?.sessionExpired
                  ? 'Your Cloud AI session has expired. Sign in with Google again to continue generating optional cloud explanations. Your local financial data remains unaffected.'
                  : 'Sign in with an authorized Google account to request optional Cloud AI explanations. Local financial records stay on your device and never sync to Supabase.'}
              </p>
              {cloudAiAuth?.authError ? (
                <p className="text-xs text-error" data-testid="ai-auth-error" role="alert">
                  {cloudAiAuth.authError}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                to="/settings#ai-&-privacy"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Manage in Settings
              </Link>
              <Button
                id="ai-google-signin-btn"
                data-testid="ai-google-signin-button"
                variant="primary"
                disabled={cloudAiAuth?.isBusy || cloudAiAuth?.isLoading}
                onClick={() => cloudAiAuth?.signInWithGoogle?.()}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">login</span>
                Sign in with Google
              </Button>
            </div>
          </div>
        ) : status === 'idle' ? (
          <div
            className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
            data-testid="ai-summary-idle"
          >
            <div className="space-y-1">
              <p className="font-body-md text-on-surface">
                Generate a plain-language explanation of your deterministic financial standing,
                spending pace, and priority recommendations for this cutoff cycle.
              </p>
              <p className="text-xs text-on-surface-variant">
                Requires internet connectivity. Only aggregated summary context is sent through
                PesoPilot&apos;s backend Gemini gateway when you click below.
              </p>
            </div>

            <Button
              id="explain-with-ai-btn"
              data-testid="explain-with-ai-button"
              variant="primary"
              onClick={() => handleExplain(false)}
              className="shrink-0 gap-1.5"
            >
              <span className="material-symbols-outlined text-base">auto_awesome</span>
              Explain with AI
            </Button>
          </div>
        ) : isGenerating ? (
          <div className="space-y-4 py-2" data-testid="ai-summary-loading">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-primary text-2xl animate-spin">
                progress_activity
              </span>
              <div>
                <p className="font-semibold text-on-surface">
                  Generating financial summary explanation...
                </p>
                <p className="text-body-sm text-on-surface-variant">
                  Applying privacy guardrails and requesting explanation from PesoPilot&apos;s
                  backend Gemini gateway.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-on-surface-variant">
                Canceling stops displaying the response in this browser immediately.
              </p>
              <Button
                id="ai-summary-cancel-btn"
                data-testid="ai-summary-cancel-button"
                variant="secondary"
                onClick={cancel}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">close</span>
                Cancel
              </Button>
            </div>
          </div>
        ) : status === 'offline' ? (
          <div
            className="rounded border border-amber-500/30 bg-amber-500/10 p-4 space-y-3"
            data-testid="ai-summary-offline"
          >
            <div className="flex items-start gap-2.5">
              <span className="material-symbols-outlined text-amber-600 dark:text-amber-400 text-xl mt-0.5">
                wifi_off
              </span>
              <div className="space-y-1">
                <p className="font-semibold text-on-surface">
                  Offline — Cloud AI Unavailable
                </p>
                <p className="text-body-sm text-on-surface leading-relaxed">
                  Cloud AI explanations require an active internet connection. Your deterministic
                  insights, cashflow metrics, and recommendations remain fully operational offline.
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                id="ai-summary-retry-btn"
                data-testid="ai-summary-retry-button"
                variant="secondary"
                onClick={() => handleExplain(false)}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">refresh</span>
                Retry
              </Button>
            </div>
          </div>
        ) : status === 'unavailable' ? (
          <div
            className="rounded border border-amber-500/30 bg-amber-500/10 p-4 space-y-3"
            data-testid="ai-summary-unavailable"
          >
            <div className="flex items-start gap-2.5">
              <span className="material-symbols-outlined text-amber-600 dark:text-amber-400 text-xl mt-0.5">
                cloud_off
              </span>
              <div className="space-y-1">
                <p className="font-semibold text-on-surface">
                  Cloud AI Service Temporarily Unavailable
                </p>
                <p className="text-body-sm text-on-surface leading-relaxed">
                  PesoPilot could not complete the explanation through the backend AI gateway.
                  Your local financial data and deterministic insights remain safe and unchanged.
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                id="ai-summary-retry-btn"
                data-testid="ai-summary-retry-button"
                variant="secondary"
                onClick={() => handleExplain(false)}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">refresh</span>
                Retry
              </Button>
            </div>
          </div>
        ) : status === 'error' ? (
          <div
            className="rounded border border-error/30 bg-error/10 p-4 space-y-3"
            data-testid="ai-summary-error"
          >
            <div className="flex items-start gap-2.5">
              <span className="material-symbols-outlined text-error text-xl mt-0.5">error</span>
              <div>
                <p className="font-semibold text-on-surface">
                  {errorCode === AI_SUMMARY_ERROR_CODES.RATE_LIMITED
                    ? 'AI Usage Limit Reached'
                    : 'AI Summary Generation Failed'}
                </p>
                <p className="mt-1 text-body-sm text-on-surface-variant leading-relaxed">
                  {error || 'An unexpected error occurred while generating the explanation.'}
                </p>
                <p className="mt-1 text-xs text-on-surface-variant">
                  Deterministic financial summaries above remain authoritative and unaffected.
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                id="ai-summary-error-retry-btn"
                data-testid="ai-summary-error-retry-button"
                variant="secondary"
                onClick={() => handleExplain(false)}
                className="gap-1.5"
              >
                <span className="material-symbols-outlined text-base">refresh</span>
                Retry
              </Button>
            </div>
          </div>
        ) : status === 'success' ? (
          <div className="space-y-4" data-testid="ai-summary-content">
            <div className="rounded border border-primary/20 bg-surface-container-low p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/60 pb-2">
                <span className="font-label-caps text-label-caps uppercase text-primary">
                  AI-Generated Explanation (Advisory Only)
                </span>
                {generatedAt ? (
                  <span className="text-xs text-on-surface-variant font-data-mono">
                    {formatGeneratedAt(generatedAt)}
                  </span>
                ) : null}
              </div>

              <div className="space-y-2 text-on-surface font-body-md leading-relaxed">
                {String(explanation || '')
                  .split(/\n\s*\n/)
                  .filter((paragraph) => paragraph.trim())
                  .map((paragraph, idx) => (
                    <p key={`p-${idx}`}>{paragraph.trim()}</p>
                  ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-on-surface-variant italic">
                AI observations are explanatory suggestions generated via Google Gemini.
                Deterministic PesoPilot figures and recommendations remain authoritative.
              </p>

              <Button
                id="ai-summary-regenerate-btn"
                data-testid="ai-summary-regenerate-button"
                variant="secondary"
                onClick={() => handleExplain(true)}
                className="gap-1.5 text-xs"
              >
                <span className="material-symbols-outlined text-sm">refresh</span>
                Regenerate
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
