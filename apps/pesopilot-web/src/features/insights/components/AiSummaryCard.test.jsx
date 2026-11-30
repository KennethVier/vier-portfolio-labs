// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiSummaryCard } from './AiSummaryCard.jsx'
import { clearAiSummaryCache } from '../services/aiSummaryCache.js'
import {
  aiSummaryService,
  AI_SUMMARY_ERROR_CODES,
  AiSummaryError,
} from '../services/aiSummaryService.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('AiSummaryCard Component (Batch 2 Gemini Cloud AI, E-1 Stale Context, E-3/E-4 Consent)', () => {
  let container
  let root

  const sampleCutoff = Object.freeze({
    id: 'cut-1',
    name: 'Oct 1-15 Salary Cutoff',
    startDate: '2026-10-01',
    endDate: '2026-10-15',
  })

  const sampleSummary = Object.freeze({
    version: '1.0.0',
    diagnostics: { state: 'ready' },
    sections: [
      {
        title: 'Overview',
        paragraphs: [{ text: 'Deterministic summary line: P12,500 remaining.' }],
      },
    ],
  })

  const sampleInsightBundle = Object.freeze({
    cutoff: { metrics: { currentCutoff: sampleCutoff } },
    cashflow: { metrics: { remainingCash: 12500, position: 'Positive' } },
    recommendations: [{ id: 'rec-1', title: 'Save more' }],
    summary: sampleSummary,
  })

  beforeEach(() => {
    clearAiSummaryCache()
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
    clearAiSummaryCache()
    vi.restoreAllMocks()
  })

  async function renderCard(overrides = {}) {
    const props = {
      cloudAiConsent: true,
      currentCutoff: sampleCutoff,
      financialSummary: sampleSummary,
      insightBundle: sampleInsightBundle,
      isSummaryEmpty: false,
      recommendationBundle: { recommendations: sampleInsightBundle.recommendations },
      ...overrides,
    }

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AiSummaryCard {...props} />
        </MemoryRouter>,
      )
    })

    return props
  }

  it('requires explicit cloud AI consent by default and makes zero AI calls without opt-in', async () => {
    const explainSpy = vi.spyOn(aiSummaryService, 'generateSummaryExplanation')
    const onEnableConsent = vi.fn().mockResolvedValue(true)

    await renderCard({
      cloudAiConsent: false,
      onEnableConsent,
    })

    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
    expect(container.querySelector('#explain-with-ai-btn')).toBeNull()
    expect(container.textContent).toContain('Rules Only • Offline')
    expect(container.textContent).not.toContain('127.0.0.1:11434')
    expect(container.textContent).not.toContain('ollama')
    expect(explainSpy).not.toHaveBeenCalled()

    const enableBtn = container.querySelector('#ai-enable-consent-btn')
    expect(enableBtn.disabled).toBe(true)

    const checkbox = container.querySelector('#ai-consent-checkbox')
    await act(async () => {
      checkbox.click()
    })

    expect(container.querySelector('#ai-enable-consent-btn').disabled).toBe(false)

    await act(async () => {
      container.querySelector('#ai-enable-consent-btn').click()
    })

    expect(onEnableConsent).toHaveBeenCalledTimes(1)
    expect(explainSpy).not.toHaveBeenCalled()
  })

  it('treats non-boolean string cloudAiConsent values as strictly false (E-4)', async () => {
    await renderCard({ cloudAiConsent: 'true' })
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
    expect(container.querySelector('#explain-with-ai-btn')).toBeNull()

    await renderCard({ cloudAiConsent: 'false' })
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
  })

  it('renders consent persistence errors cleanly when enable or revoke fails (E-3)', async () => {
    const onEnableConsent = vi.fn().mockResolvedValue(false)
    await renderCard({
      cloudAiConsent: false,
      consentError: 'Unable to save Cloud AI consent preference locally.',
      onEnableConsent,
    })

    expect(container.querySelector('[data-testid="ai-consent-error"]')).not.toBeNull()
    expect(container.textContent).toContain('Unable to save Cloud AI consent preference locally.')
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()
  })

  it('renders in idle state when consent is active without initiating any AI call on mount', async () => {
    const explainSpy = vi.spyOn(aiSummaryService, 'generateSummaryExplanation')

    await renderCard({ cloudAiConsent: true })

    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()
    expect(container.querySelector('#explain-with-ai-btn')).not.toBeNull()
    expect(container.textContent).toContain('Cloud AI • Consent Active')
    expect(container.textContent).toContain('internet connectivity')
    expect(explainSpy).not.toHaveBeenCalled()
  })

  it('triggers Gemini explanation on explicit click and renders advisory explanation cleanly', async () => {
    const explainSpy = vi
      .spyOn(aiSummaryService, 'generateSummaryExplanation')
      .mockResolvedValue({
        explanation: 'Your net savings rate is on track for this cutoff cycle.',
        requestId: 'req-user-1',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(explainSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()
    expect(container.textContent).toContain(
      'Your net savings rate is on track for this cutoff cycle.',
    )
    expect(container.textContent).toContain('Deterministic PesoPilot figures')
    expect(container.querySelector('#ai-summary-regenerate-btn')).not.toBeNull()
  })

  it('clears displayed explanation when financial data updates after generation without auto-retriggering AI (E-1)', async () => {
    const explainSpy = vi
      .spyOn(aiSummaryService, 'generateSummaryExplanation')
      .mockResolvedValue({
        explanation: 'Summary for P12,500 remaining.',
        requestId: 'req-e1-after',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()

    // Underlying financial figure changes WITHOUT changing timestamp or cutoff id
    const updatedSummary = {
      ...sampleSummary,
      sections: [
        {
          title: 'Overview',
          paragraphs: [{ text: 'Deterministic summary line: P9,200 remaining.' }],
        },
      ],
    }
    const updatedBundle = {
      ...sampleInsightBundle,
      cashflow: { metrics: { remainingCash: 9200, position: 'Positive' } },
      summary: updatedSummary,
    }

    await renderCard({
      cloudAiConsent: true,
      financialSummary: updatedSummary,
      insightBundle: updatedBundle,
    })

    // Stale explanation cleared, back to idle, and ZERO automatic AI calls triggered
    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()
    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()
    expect(explainSpy).toHaveBeenCalledTimes(1)
  })

  it('aborts in-flight generation and discards stale late response when financial data or cutoff changes mid-flight (E-1)', async () => {
    let resolvePromise
    let capturedSignal = null
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve
    })

    const explainSpy = vi
      .spyOn(aiSummaryService, 'generateSummaryExplanation')
      .mockImplementation(({ options }) => {
        capturedSignal = options?.signal ?? null
        return pendingPromise
      })

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-loading"]')).not.toBeNull()
    expect(capturedSignal.aborted).toBe(false)

    // Switch salary cutoff mid-flight
    const nextCutoff = {
      id: 'cut-2',
      name: 'Oct 16-31 Salary Cutoff',
      startDate: '2026-10-16',
      endDate: '2026-10-31',
    }
    await renderCard({
      cloudAiConsent: true,
      currentCutoff: nextCutoff,
      insightBundle: {
        ...sampleInsightBundle,
        cutoff: { metrics: { currentCutoff: nextCutoff } },
      },
    })

    expect(capturedSignal.aborted).toBe(true)
    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()

    // Late response from cut-1 resolves — MUST NOT render on cut-2
    await act(async () => {
      resolvePromise({
        explanation: 'Stale cut-1 response must never render on cut-2.',
        requestId: 'req-stale-cutoff',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })
    })

    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()
    expect(container.textContent).not.toContain('Stale cut-1 response')
    expect(explainSpy).toHaveBeenCalledTimes(1)
  })

  it('clears prior errors when financial context switches to a new cutoff (E-1)', async () => {
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockRejectedValue(
      new AiSummaryError({
        code: AI_SUMMARY_ERROR_CODES.RATE_LIMITED,
        message: 'AI rate limit exceeded.',
      }),
    )

    await renderCard({ cloudAiConsent: true })
    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-error"]')).not.toBeNull()

    const nextCutoff = {
      id: 'cut-2',
      name: 'Oct 16-31 Salary Cutoff',
      startDate: '2026-10-16',
      endDate: '2026-10-31',
    }
    await renderCard({
      cloudAiConsent: true,
      currentCutoff: nextCutoff,
      insightBundle: {
        ...sampleInsightBundle,
        cutoff: { metrics: { currentCutoff: nextCutoff } },
      },
    })

    expect(container.querySelector('[data-testid="ai-summary-error"]')).toBeNull()
    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()
  })

  it('preserves displayed explanation across equivalent rerenders with new object references (E-1)', async () => {
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockResolvedValue({
      explanation: 'Stable explanation for equivalent context.',
      requestId: 'req-stable',
      providerId: 'gemini',
      generatedAt: '2026-10-18T10:00:00.000Z',
    })

    await renderCard({ cloudAiConsent: true })
    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })
    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()

    // Rerender with freshly cloned objects containing identical financial values
    await renderCard({
      cloudAiConsent: true,
      currentCutoff: JSON.parse(JSON.stringify(sampleCutoff)),
      financialSummary: JSON.parse(JSON.stringify(sampleSummary)),
      insightBundle: JSON.parse(JSON.stringify(sampleInsightBundle)),
      recommendationBundle: {
        recommendations: JSON.parse(JSON.stringify(sampleInsightBundle.recommendations)),
      },
    })

    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()
    expect(container.textContent).toContain('Stable explanation for equivalent context.')
  })

  it('displays offline fallback notice without Ollama copy when offline', async () => {
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockRejectedValue(
      new AiSummaryError({
        code: AI_SUMMARY_ERROR_CODES.OFFLINE_UNAVAILABLE,
        message: 'Internet connectivity is required for Cloud AI summaries.',
      }),
    )

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(container.querySelector('[data-testid="ai-summary-offline"]')).not.toBeNull()
    expect(container.textContent).toContain('Offline — Cloud AI Unavailable')
    expect(container.textContent).not.toContain('127.0.0.1:11434')
  })

  it('displays backend unavailable notice when Gemini gateway is unavailable', async () => {
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockRejectedValue(
      new AiSummaryError({
        code: AI_SUMMARY_ERROR_CODES.PROVIDER_UNAVAILABLE,
        message: 'AI execution service is currently unavailable',
      }),
    )

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(container.querySelector('[data-testid="ai-summary-unavailable"]')).not.toBeNull()
    expect(container.textContent).toContain('Cloud AI Service Temporarily Unavailable')
    expect(container.textContent).not.toContain('127.0.0.1:11434')
    expect(container.textContent).not.toContain('ollama')
    expect(container.querySelector('#ai-summary-retry-btn')).not.toBeNull()
  })

  it('displays rate-limit / error notice and allows retry', async () => {
    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockRejectedValue(
      new AiSummaryError({
        code: AI_SUMMARY_ERROR_CODES.RATE_LIMITED,
        message: 'AI rate limit exceeded. Please wait before retrying.',
      }),
    )

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(container.querySelector('[data-testid="ai-summary-error"]')).not.toBeNull()
    expect(container.textContent).toContain('AI Usage Limit Reached')
    expect(container.querySelector('#ai-summary-error-retry-btn')).not.toBeNull()
  })

  it('prevents duplicate submissions on repeated rapid clicks', async () => {
    let resolvePromise
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve
    })

    const explainSpy = vi
      .spyOn(aiSummaryService, 'generateSummaryExplanation')
      .mockImplementation(() => pendingPromise)

    await renderCard({ cloudAiConsent: true })

    const button = container.querySelector('#explain-with-ai-btn')
    await act(async () => {
      button.click()
      button.click()
      button.click()
    })

    expect(explainSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvePromise({
        explanation: 'Resolved once.',
        requestId: 'req-once',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })
    })

    expect(container.querySelector('[data-testid="ai-summary-content"]')).not.toBeNull()
  })

  it('aborts in-flight request on cancel and discards stale late response', async () => {
    let resolvePromise
    let capturedSignal = null
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve
    })

    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockImplementation(
      ({ options }) => {
        capturedSignal = options?.signal ?? null
        return pendingPromise
      },
    )

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(container.querySelector('[data-testid="ai-summary-loading"]')).not.toBeNull()
    expect(capturedSignal).not.toBeNull()
    expect(capturedSignal.aborted).toBe(false)

    await act(async () => {
      container.querySelector('#ai-summary-cancel-btn').click()
    })

    expect(capturedSignal.aborted).toBe(true)
    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()

    await act(async () => {
      resolvePromise({
        explanation: 'Stale late arrival.',
        requestId: 'req-stale',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })
    })

    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()
    expect(container.querySelector('[data-testid="ai-summary-idle"]')).not.toBeNull()
  })

  it('aborts in-flight generation and clears output when consent is revoked mid-flight', async () => {
    let resolvePromise
    let capturedSignal = null
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve
    })

    vi.spyOn(aiSummaryService, 'generateSummaryExplanation').mockImplementation(
      ({ options }) => {
        capturedSignal = options?.signal ?? null
        return pendingPromise
      },
    )

    await renderCard({ cloudAiConsent: true })

    await act(async () => {
      container.querySelector('#explain-with-ai-btn').click()
    })

    expect(container.querySelector('[data-testid="ai-summary-loading"]')).not.toBeNull()

    await renderCard({ cloudAiConsent: false })

    expect(capturedSignal.aborted).toBe(true)
    expect(container.querySelector('[data-testid="ai-summary-consent-required"]')).not.toBeNull()

    await act(async () => {
      resolvePromise({
        explanation: 'Should never display after consent revocation.',
        requestId: 'req-revoked',
        providerId: 'gemini',
        generatedAt: '2026-10-18T10:00:00.000Z',
      })
    })

    expect(container.querySelector('[data-testid="ai-summary-content"]')).toBeNull()
    expect(container.textContent).not.toContain('Should never display')
  })

  it('renders disabled state when summary data is empty', async () => {
    await renderCard({ isSummaryEmpty: true })

    expect(container.querySelector('[data-testid="ai-summary-disabled"]')).not.toBeNull()
    expect(container.querySelector('#explain-with-ai-btn')).toBeNull()
    expect(container.textContent).toContain('Insufficient financial records')
  })
})
