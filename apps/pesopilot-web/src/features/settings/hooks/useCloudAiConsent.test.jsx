// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSettingsStore } from '@/app/settingsStore.js'
import { HeaderProvider } from '@/components/layout/HeaderContent.jsx'
import { clearDatabase } from '@/lib/db/devTools.js'
import { db } from '@/lib/db/dexie.js'
import { settingsRepository } from '@/lib/db/repositories/index.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { AiSummaryCard } from '@/features/insights/components/AiSummaryCard.jsx'
import { aiSummaryService } from '@/features/insights/services/aiSummaryService.js'

import { SettingsPage } from '../pages/SettingsPage.jsx'
import { settingsService } from '../services/settingsService.js'
import { useCloudAiConsent } from './useCloudAiConsent.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

async function flushUi(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

function ConsentHarness({ onApi }) {
  const api = useCloudAiConsent()
  onApi(api)
  return (
    <div data-testid="consent-state">
      <span data-testid="consent-flag">{String(api.cloudAiConsent)}</span>
      <span data-testid="consent-err">{api.consentError || ''}</span>
    </div>
  )
}

function InsightsConsentHarness({ onApi }) {
  const api = useCloudAiConsent()
  onApi(api)
  const cutoff = { id: 'c1', name: 'Oct 1-15', startDate: '2026-10-01', endDate: '2026-10-15' }
  const summary = {
    version: '1.0.0',
    diagnostics: { state: 'ready' },
    sections: [{ title: 'Overview', paragraphs: [{ text: 'P12,500 remaining.' }] }],
  }
  return (
    <AiSummaryCard
      cloudAiConsent={api.cloudAiConsent}
      consentError={api.consentError}
      currentCutoff={cutoff}
      financialSummary={summary}
      insightBundle={{ cutoff: { metrics: { currentCutoff: cutoff } }, recommendations: [], summary }}
      isSummaryEmpty={false}
      isUpdatingConsent={api.isUpdatingConsent}
      onEnableConsent={api.enableCloudAiConsent}
      onRevokeConsent={api.revokeCloudAiConsent}
      recommendationBundle={{ recommendations: [] }}
    />
  )
}

describe('Session-wide Cloud AI consent revocation (E-3)', () => {
  let container
  let root

  beforeEach(async () => {
    await db.open()
    await clearDatabase()
    await seedDatabase()
    globalThis.sessionStorage?.clear?.()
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
    globalThis.sessionStorage?.clear?.()
    useSettingsStore.getState().clearSettings()
    await clearDatabase()
    db.close()
  })

  it('keeps consent disabled on failed enablement and surfaces error', async () => {
    vi.spyOn(settingsRepository, 'upsertSettings').mockRejectedValueOnce(
      new Error('IndexedDB quota exceeded'),
    )

    let latestApi = null
    await act(async () => {
      root.render(<ConsentHarness onApi={(api) => { latestApi = api }} />)
    })
    await flushUi()

    expect(latestApi.cloudAiConsent).toBe(false)

    let enabled
    await act(async () => {
      enabled = await latestApi.enableCloudAiConsent()
    })

    expect(enabled).toBe(false)
    expect(latestApi.cloudAiConsent).toBe(false)
    expect(latestApi.consentError).toContain('Unable to save Cloud AI consent')
  })

  it('persists session revocation across unmount/remount, store refresh, and Insights <-> Settings navigation after failed IndexedDB write', async () => {
    // Start with persisted consent = true
    await settingsService.updateSettings({ cloudAiConsent: true, aiMode: 'cloud_ai' })

    let latestApi = null
    await act(async () => {
      root.render(<ConsentHarness onApi={(api) => { latestApi = api }} />)
    })
    await flushUi()
    expect(latestApi.cloudAiConsent).toBe(true)

    // Simulate IndexedDB failure during revocation
    const upsertSpy = vi
      .spyOn(settingsRepository, 'upsertSettings')
      .mockRejectedValueOnce(new Error('IndexedDB write failed'))

    let revoked
    await act(async () => {
      revoked = await latestApi.revokeCloudAiConsent()
    })
    expect(revoked).toBe(false)
    expect(latestApi.cloudAiConsent).toBe(false)
    expect(latestApi.consentError).toContain('disabled for this session')

    // 1. Unmount and remount component — revocation MUST persist across component lifecycle
    await act(async () => {
      root.unmount()
    })
    root = createRoot(container)
    await act(async () => {
      root.render(<ConsentHarness onApi={(api) => { latestApi = api }} />)
    })
    await flushUi()
    expect(latestApi.cloudAiConsent).toBe(false)

    // 2. Store refresh from IndexedDB (where stale cloudAiConsent: true still lives) MUST NOT restore consent
    let reloaded
    await act(async () => {
      reloaded = await settingsService.loadSettings()
    })
    expect(reloaded.cloudAiConsent).toBe(false)
    expect(latestApi.cloudAiConsent).toBe(false)

    // 3. Navigate to SettingsPage — Settings must also reflect Rules Only (Offline)
    await act(async () => {
      root.render(
        <MemoryRouter>
          <HeaderProvider>
            <SettingsPage />
          </HeaderProvider>
        </MemoryRouter>,
      )
    })
    await flushUi(80)
    expect(container.textContent).toContain('Rules Only (Offline)')
    expect(container.querySelector('#cloud-ai-consent-toggle')?.textContent).toContain(
      'Enable Cloud AI Consent',
    )

    // 4. Failed re-opt-in keeps session revocation active
    upsertSpy.mockRejectedValueOnce(new Error('Still failing'))
    await act(async () => {
      root.render(<ConsentHarness onApi={(api) => { latestApi = api }} />)
    })
    await flushUi()
    let reOptInFailed
    await act(async () => {
      reOptInFailed = await latestApi.enableCloudAiConsent()
    })
    expect(reOptInFailed).toBe(false)
    expect(latestApi.cloudAiConsent).toBe(false)

    // 5. Successful explicit user re-opt-in clears revocation override
    upsertSpy.mockRestore()
    let reOptInOk
    await act(async () => {
      reOptInOk = await latestApi.enableCloudAiConsent()
    })
    expect(reOptInOk).toBe(true)
    expect(latestApi.cloudAiConsent).toBe(true)
  })

  it('aborts pending AI generation, clears output, and rejects late results when revocation fails to persist', async () => {
    await settingsService.updateSettings({ cloudAiConsent: true, aiMode: 'cloud_ai' })

    let resolvePending
    let capturedSignal = null
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockImplementation(({ options }) => {
      capturedSignal = options?.signal ?? null
      return new Promise((resolve) => {
        resolvePending = resolve
      })
    })

    let latestApi = null
    await act(async () => {
      root.render(
        <MemoryRouter>
          <InsightsConsentHarness onApi={(api) => { latestApi = api }} />
        </MemoryRouter>,
      )
    })
    await flushUi()

    // Trigger in-flight request
    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-loading"]')).not.toBeNull()
    expect(capturedSignal.aborted).toBe(false)

    // Fail persistence on revoke
    vi.spyOn(settingsRepository, 'upsertSettings').mockRejectedValueOnce(
      new Error('Storage failure'),
    )
    await act(async () => {
      await latestApi.revokeCloudAiConsent()
    })

    expect(capturedSignal.aborted).toBe(true)
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()

    // Late response resolves — MUST be discarded
    await act(async () => {
      resolvePending({
        explanation: 'Late result must never appear after revocation.',
        requestId: 'req-late',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00Z',
      })
    })
    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()
    expect(container.textContent).not.toContain('Late result must never appear')
  })
})
