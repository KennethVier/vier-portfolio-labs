// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSettingsStore } from '@/app/settingsStore.js'
import { HeaderProvider } from '@/components/layout/HeaderContent.jsx'
import { apiClient } from '@/lib/api/client.js'
import { resetSupabaseAuthClientForTests } from '@/lib/auth/supabaseClient.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { db } from '@/lib/db/dexie.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { settingsService } from '@/features/settings/services/settingsService.js'

import { clearAiSummaryCache } from './services/aiSummaryCache.js'
import { InsightsPage } from './pages/InsightsPage.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

async function flushUi(ms = 60) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

async function seedSyntheticCutoffRecords() {
  const today = new Date().toISOString().slice(0, 10)
  const start = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10)
  const end = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)

  const cutoffId = await db.salary_cutoffs.add({
    name: 'Synthetic Oct 1-15 Cutoff',
    mode: 'semi_monthly',
    startDate: start,
    endDate: end,
    expectedIncome: 25000,
    status: 'active',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })

  await db.income.add({
    amount: 25000,
    source: 'Synthetic Salary',
    date: start,
    cutoffId,
    note: 'PRIVATE_INCOME_NOTE_MUST_NOT_LEAK',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })

  await db.expenses.add({
    amount: 7500,
    categoryId: 'food',
    merchant: 'Synthetic Grocer',
    date: today,
    cutoffId,
    paymentMethod: 'Cash',
    source: 'manual',
    note: 'PRIVATE_EXPENSE_NOTE_MUST_NOT_LEAK',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })

  await db.savings.add({
    amount: 5000,
    source: 'Synthetic Emergency Reserve',
    date: today,
    cutoffId,
    note: 'PRIVATE_SAVINGS_NOTE_MUST_NOT_LEAK',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  })

  return { cutoffId }
}

describe('InsightsPage Full-Chain AI Summary Integration (H-1 HTTP-Boundary Only Mock)', () => {
  let container
  let root

  beforeEach(async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    resetSupabaseAuthClientForTests()
    clearAiSummaryCache()
    await db.open()
    await clearDatabase()
    await seedDatabase()
    useSettingsStore.getState().clearSettings()

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount()
      })
    }
    container?.remove()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    resetSupabaseAuthClientForTests()
    clearAiSummaryCache()
    useSettingsStore.getState().clearSettings()
    await clearDatabase()
    db.close()
  })

  async function renderPage() {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <HeaderProvider>
            <InsightsPage />
          </HeaderProvider>
        </MemoryRouter>,
      )
    })
    await flushUi(80)
  }

  it('exercises full InsightsPage -> AiSummaryCard -> useAiSummary -> aiSummaryService -> promptContextNormalizer -> aiGateway -> apiClient chain without mutating Dexie', async () => {
    await seedSyntheticCutoffRecords()

    const incomeBefore = await db.income.toArray()
    const expensesBefore = await db.expenses.toArray()
    const savingsBefore = await db.savings.toArray()

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        success: true,
        message: 'OK',
        data: {
          explanation: 'Full-chain AI summary: Remaining cash is P12,500 in PHP for this cutoff.',
          requestId: 'req-full-chain-1',
          providerId: 'gemini',
          generatedAt: '2026-10-18T10:05:00.000Z',
        },
      },
    })

    await renderPage()

    // 1. Deterministic cards render from real Dexie data before any AI consent
    expect(container.textContent).toContain('Active Cutoff Cycle')
    expect(container.textContent).toContain('Synthetic Oct 1-15 Cutoff')
    expect(container.textContent).toContain('₱12,500.00')
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
    expect(postSpy).not.toHaveBeenCalled()

    // 2. Explicit opt-in persisted via useCloudAiConsent -> settingsService -> Dexie
    await act(async () => {
      container.querySelector('#ai-consent-checkbox').click()
    })
    await act(async () => {
      container.querySelector('#ai-enable-consent-btn').click()
    })
    await flushUi(60)

    expect(postSpy).not.toHaveBeenCalled()
    expect(container.querySelector('#explain-with-ai-btn')).not.toBeNull()

    // 3. Explicit click runs full normalization + gateway + HTTP call
    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    await flushUi(60)

    expect(postSpy).toHaveBeenCalledTimes(1)
    const [path, requestBody, requestConfig] = postSpy.mock.calls[0]
    expect(path).toBe('/api/v1/ai/explanations')
    expect(requestConfig.headers['X-PesoPilot-Cloud-Ai-Consent']).toBe('true')
    // Must never send client-side gateway secret headers from browser code
    expect(requestConfig.headers['X-PesoPilot-Gateway-Token']).toBeUndefined()

    // Verify canonical normalized AiPromptContextDto contract produced by real pipeline
    const ctx = requestBody.context
    expect(ctx.version).toBe('1.0.0')
    expect(ctx.scope).toBe('current_cutoff')
    expect(ctx.financialSummary.metadata.currency).toBe('PHP')
    expect(ctx.insights.health).toBeNull()
    expect(ctx.insights.goals).toBeNull()
    expect(ctx.conversationContext).toBeNull()
    expect(ctx.memoryContext).toBeNull()
    expect(ctx.insights.cashflow.remainingCash).toBe(12500)

    const serializedBody = JSON.stringify(requestBody)
    expect(serializedBody).not.toContain('PRIVATE_INCOME_NOTE_MUST_NOT_LEAK')
    expect(serializedBody).not.toContain('PRIVATE_EXPENSE_NOTE_MUST_NOT_LEAK')
    expect(serializedBody).not.toContain('PRIVATE_SAVINGS_NOTE_MUST_NOT_LEAK')

    // 4. Rendered explanation & preserved deterministic records
    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()
    expect(container.textContent).toContain('Full-chain AI summary: Remaining cash is P12,500')
    expect(container.textContent).toContain('₱12,500.00')

    // 5. Dexie financial records remain 100% unchanged
    expect(await db.income.toArray()).toEqual(incomeBefore)
    expect(await db.expenses.toArray()).toEqual(expensesBefore)
    expect(await db.savings.toArray()).toEqual(savingsBefore)
  })

  it('handles HTTP 503 unavailability and consent storage failure gracefully while keeping deterministic UI intact', async () => {
    await seedSyntheticCutoffRecords()

    const updateSpy = vi
      .spyOn(settingsService, 'updateSettings')
      .mockRejectedValueOnce(new Error('IndexedDB write failed'))

    await renderPage()

    // Consent persistence failure must keep user opted out and surface error
    await act(async () => {
      container.querySelector('#ai-consent-checkbox').click()
    })
    await act(async () => {
      container.querySelector('#ai-enable-consent-btn').click()
    })
    await flushUi(60)

    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="ai-consent-error"]')).not.toBeNull()

    // Restore settings persistence, enable consent, then test 503 backend unavailability
    updateSpy.mockRestore()
    await act(async () => {
      container.querySelector('#ai-enable-consent-btn').click()
    })
    await flushUi(60)

    vi.spyOn(apiClient, 'post').mockRejectedValue({
      response: {
        status: 503,
        data: {
          success: false,
          message: 'AI execution service is currently unavailable',
          data: null,
        },
      },
    })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    await flushUi(60)

    expect(container.querySelector('[data-testid="ai-summary-unavailable"]')).not.toBeNull()
    expect(container.textContent).toContain('Cloud AI Service Temporarily Unavailable')
    expect(container.textContent).toContain('₱12,500.00')
  })

  it('handles offline mode without making network calls through apiClient', async () => {
    await seedSyntheticCutoffRecords()
    await settingsService.updateSettings({ cloudAiConsent: true, aiMode: 'cloud_ai' })

    const postSpy = vi.spyOn(apiClient, 'post')
    const onlineGetter = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)

    try {
      await renderPage()

      await act(async () => {
        container.querySelector('#explain-with-ai-btn').click()
      })
      await flushUi(60)

      expect(postSpy).not.toHaveBeenCalled()
      expect(container.querySelector('[data-testid="ai-summary-offline"]')).not.toBeNull()
      expect(container.textContent).toContain('₱12,500.00')
    } finally {
      onlineGetter.mockRestore()
    }
  })
})
