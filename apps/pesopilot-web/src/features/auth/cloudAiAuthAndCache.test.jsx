// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiSummaryCard } from '../insights/components/AiSummaryCard.jsx'
import {
  clearAiSummaryCache,
  createAiSummaryCache,
} from '../insights/services/aiSummaryCache.js'
import {
  AI_SUMMARY_ERROR_CODES,
  AiSummaryError,
} from '../insights/services/aiSummaryService.js'
import {
  getSupabaseAuthClient,
  getSupabaseAuthConfig,
  resetSupabaseAuthClientForTests,
} from '../../lib/auth/supabaseClient.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const BASE_CUTOFF = {
  id: 'cutoff-1',
  name: 'Oct 1-15 Cutoff',
  startDate: '2026-10-01',
  endDate: '2026-10-15',
}

const BASE_SUMMARY = {
  version: '1.0.0',
  scope: 'current_cutoff',
  generatedAt: '2026-10-18T10:00:00Z',
  diagnostics: { state: 'ready' },
  metadata: {
    summaryId: 's1',
    summaryType: 'cutoff',
    engineVersion: '1.0.0',
    narrativeVersion: '1.0.0',
    templateVersion: '1.0.0',
    language: 'en',
    currency: 'PHP',
  },
  sections: [
    {
      type: 'overview',
      title: 'Overview',
      paragraphs: [
        {
          key: 'p1',
          text: 'Remaining cash is P12,500.',
          horizon: 'current',
          relatedInsights: ['cashflow'],
          relatedRecommendations: [],
        },
      ],
    },
  ],
}

const BASE_INSIGHTS = {
  cutoff: { metrics: { currentCutoff: BASE_CUTOFF } },
  cashflow: {
    metrics: {
      remainingCash: 12500,
      netCashflow: 15000,
      position: 'Positive',
      spendingPace: 'On Pace',
      incomeCoverage: 115,
      savingsCoverage: 100,
      stability: 'Stable',
    },
  },
  recommendations: [],
}

describe('Optional Cloud AI Auth, Session Expiry, and Local Explanation Cache', () => {
  let container
  let root

  beforeEach(() => {
    clearAiSummaryCache()
    resetSupabaseAuthClientForTests()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    clearAiSummaryCache()
    resetSupabaseAuthClientForTests()
  })

  it('keeps local-first mode completely independent when Supabase env vars are absent', () => {
    const config = getSupabaseAuthConfig({})
    expect(config.isConfigured).toBe(false)
    expect(getSupabaseAuthClient({})).toBeNull()
  })

  it('caches explanations by user, context, model, and prompt version and clears on invalidation', async () => {
    const cache = createAiSummaryCache()
    const key1 = {
      userScope: 'user-1',
      contextKey: 'ctx-a',
      modelVersion: 'gemini-3.5-flash-lite',
      promptVersion: '1.0.0',
    }
    cache.set(key1, { explanation: 'Cached explanation A' })

    expect(cache.get(key1)?.explanation).toBe('Cached explanation A')
    expect(cache.get({ ...key1, contextKey: 'ctx-b' })).toBeNull()
    expect(cache.get({ ...key1, modelVersion: 'gemini-4-hydrogen' })).toBeNull()
    expect(cache.get({ ...key1, promptVersion: '2.0.0' })).toBeNull()
    expect(cache.get({ ...key1, userScope: 'user-2' })).toBeNull()

    let resolveFn
    const promise = new Promise((resolve) => {
      resolveFn = resolve
    })
    cache.setInFlight(key1, promise)
    expect(cache.getInFlight(key1)).toBe(promise)
    resolveFn({ explanation: 'done' })
    await promise
    expect(cache.getInFlight(key1)).toBeNull()

    cache.clear()
    expect(cache.get(key1)).toBeNull()
    expect(cache.size()).toBe(0)
  })

  it('requires both verified session and explicit consent when Supabase auth is configured, and handles session expiry & sign-out', async () => {
    const signInWithGoogle = vi.fn()
    const signOut = vi.fn()
    const markSessionExpired = vi.fn()
    const summaryService = {
      generateSummaryExplanation: vi.fn().mockResolvedValue({
        explanation: 'Your remaining cash is P12,500.',
        requestId: 'req-1',
        generatedAt: '2026-10-18T10:05:00Z',
      }),
    }

    async function renderCard(cloudAiAuth) {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <AiSummaryCard
              cloudAiConsent={true}
              cloudAiAuth={cloudAiAuth}
              currentCutoff={BASE_CUTOFF}
              financialSummary={BASE_SUMMARY}
              insightBundle={BASE_INSIGHTS}
              isSummaryEmpty={false}
              recommendationBundle={{ recommendations: [] }}
              summaryService={summaryService}
            />
          </MemoryRouter>,
        )
      })
    }

    // 1. Consent active, Supabase configured, NOT signed in -> prompts sign-in, never calls AI
    await renderCard({
      isConfigured: true,
      isAuthenticated: false,
      isLoading: false,
      isBusy: false,
      sessionExpired: false,
      accessToken: null,
      userSubject: null,
      signInWithGoogle,
      signOut,
      markSessionExpired,
    })

    expect(container.querySelector('[data-testid="ai-summary-auth-required"]')).not.toBeNull()
    await act(async () => {
      container.querySelector('[data-testid="ai-google-signin-button"]').click()
    })
    expect(signInWithGoogle).toHaveBeenCalledTimes(1)
    expect(summaryService.generateSummaryExplanation).not.toHaveBeenCalled()

    // 2. Signed in -> Explain with AI passes Bearer accessToken and idempotencyKey
    await renderCard({
      isConfigured: true,
      isAuthenticated: true,
      isLoading: false,
      isBusy: false,
      sessionExpired: false,
      accessToken: 'supabase-jwt-token',
      userSubject: 'owner-sub-1',
      signInWithGoogle,
      signOut,
      markSessionExpired,
    })

    await act(async () => {
      container.querySelector('[data-testid="explain-with-ai-button"]').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()
    expect(summaryService.generateSummaryExplanation).toHaveBeenCalledTimes(1)
    const callOptions = summaryService.generateSummaryExplanation.mock.calls[0][0].options
    expect(callOptions.accessToken).toBe('supabase-jwt-token')
    expect(typeof callOptions.idempotencyKey).toBe('string')
    expect(callOptions.idempotencyKey.length).toBeGreaterThan(0)

    // 3. Sign out clears displayed explanation and triggers signOut callback
    await act(async () => {
      container.querySelector('[data-testid="ai-signout-button"]').click()
    })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()

    // 4. 401 Unauthorized triggers markSessionExpired
    summaryService.generateSummaryExplanation.mockRejectedValueOnce(
      new AiSummaryError({
        code: AI_SUMMARY_ERROR_CODES.UNAUTHORIZED,
        message: 'Authentication token is invalid or expired',
      }),
    )
    await act(async () => {
      container.querySelector('[data-testid="explain-with-ai-button"]').click()
    })
    expect(markSessionExpired).toHaveBeenCalledTimes(1)
  })
})
