import { aiGateway as defaultAiGateway } from '../../ai-insights/gateway/aiGateway.js'
import { normalizePromptContextForGateway } from '../../ai-insights/gateway/promptContextNormalizer.js'
import { guardrailEngine as defaultGuardrailEngine } from '../../ai-insights/guardrails/guardrailEngine.js'
import {
  scanForPromptInjection,
  scanForSensitiveData,
} from '../../ai-insights/guardrails/threatPatterns.js'

const MAX_CLOUD_CONTEXT_CHARS = 24000
const DEFAULT_REQUEST_TIMEOUT_MS = 25000

export const AI_SUMMARY_ERROR_CODES = Object.freeze({
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  OFFLINE_UNAVAILABLE: 'OFFLINE_UNAVAILABLE',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  GUARDRAIL_REJECTED: 'GUARDRAIL_REJECTED',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
  NO_ACTIVE_CUTOFF: 'NO_ACTIVE_CUTOFF',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
  CANCELLED: 'CANCELLED',
  GENERAL_ERROR: 'GENERAL_ERROR',
})

export class AiSummaryError extends Error {
  constructor({ code, message, cause = null }) {
    super(message)
    this.name = 'AiSummaryError'
    this.code = code
    this.cause = cause
  }
}

function mapGatewayErrorCode(err) {
  if (
    err?.isCanceled ||
    err?.code === 'ERR_CANCELED' ||
    err?.name === 'CanceledError' ||
    err?.name === 'AbortError'
  ) {
    return AI_SUMMARY_ERROR_CODES.CANCELLED
  }

  const status = err?.status ?? err?.response?.status ?? null
  const rawCode = err?.code || ''
  const msg = (err?.message || '').toLowerCase()

  if (status === 403 && !msg.includes('consent') && rawCode !== 'CONSENT_REQUIRED') {
    return AI_SUMMARY_ERROR_CODES.FORBIDDEN
  }
  if (status === 403 || rawCode === 'CONSENT_REQUIRED' || msg.includes('consent')) {
    return AI_SUMMARY_ERROR_CODES.CONSENT_REQUIRED
  }
  if (status === 401 || rawCode === 'UNAUTHORIZED' || msg.includes('unauthorized') || msg.includes('expired')) {
    return AI_SUMMARY_ERROR_CODES.UNAUTHORIZED
  }
  if (
    status === 429 ||
    rawCode === 'RATE_LIMITED' ||
    msg.includes('rate limit') ||
    msg.includes('usage limit') ||
    msg.includes('quota')
  ) {
    return AI_SUMMARY_ERROR_CODES.RATE_LIMITED
  }
  if (
    status === 422 ||
    rawCode === 'GUARDRAIL_REJECTED' ||
    msg.includes('guardrail') ||
    msg.includes('safety')
  ) {
    return AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED
  }
  if (
    status === 504 ||
    rawCode === 'ECONNABORTED' ||
    rawCode === 'ETIMEDOUT' ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  ) {
    return AI_SUMMARY_ERROR_CODES.PROVIDER_TIMEOUT
  }
  if (
    status === 503 ||
    rawCode === 'ERR_NETWORK' ||
    rawCode === 'PROVIDER_UNAVAILABLE' ||
    msg.includes('unavailable') ||
    msg.includes('network error') ||
    msg.includes('failed to fetch') ||
    msg.includes('connection refused')
  ) {
    return AI_SUMMARY_ERROR_CODES.PROVIDER_UNAVAILABLE
  }
  if (status === 502 || rawCode === 'INVALID_RESPONSE' || msg.includes('malformed')) {
    return AI_SUMMARY_ERROR_CODES.INVALID_RESPONSE
  }

  return AI_SUMMARY_ERROR_CODES.GENERAL_ERROR
}

function validateCloudContextGuardrails(normalizedContext) {
  if (
    normalizedContext.insights?.health !== null ||
    normalizedContext.insights?.goals !== null ||
    normalizedContext.conversationContext !== null ||
    normalizedContext.memoryContext !== null
  ) {
    throw new AiSummaryError({
      code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
      message: 'Cloud AI context violated MVP v1 data minimization boundaries.',
    })
  }

  const serialized = JSON.stringify(normalizedContext)
  if (serialized.length > MAX_CLOUD_CONTEXT_CHARS) {
    throw new AiSummaryError({
      code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
      message: 'Prepared financial context exceeds maximum cloud request size.',
    })
  }

  const injectionCheck = scanForPromptInjection(serialized)
  if (injectionCheck.detected) {
    throw new AiSummaryError({
      code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
      message: `Cloud AI input rejected by safety guardrails: ${injectionCheck.reasons.join('; ')}`,
    })
  }

  const sensitiveCheck = scanForSensitiveData(serialized)
  if (sensitiveCheck.detected) {
    throw new AiSummaryError({
      code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
      message: `Cloud AI input rejected: ${sensitiveCheck.reasons.join('; ')}`,
    })
  }
}

export function createAiSummaryService({
  gateway = defaultAiGateway,
  guardrails = defaultGuardrailEngine,
  isOnline = () => globalThis.navigator?.onLine !== false,
} = {}) {
  return {
    async generateSummaryExplanation({
      insightBundle,
      recommendationBundle,
      financialSummary,
      options = {},
    } = {}) {
      if (!insightBundle || typeof insightBundle !== 'object') {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.INSUFFICIENT_DATA,
          message: 'A valid insight bundle is required to generate an AI summary explanation.',
        })
      }

      const currentCutoff = insightBundle.cutoff?.metrics?.currentCutoff
      if (!currentCutoff) {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.NO_ACTIVE_CUTOFF,
          message: 'An active salary cutoff is required before an AI summary can be generated.',
        })
      }

      if (
        !financialSummary ||
        typeof financialSummary !== 'object' ||
        financialSummary.diagnostics?.state === 'empty'
      ) {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.INSUFFICIENT_DATA,
          message: 'Insufficient financial records to synthesize an AI summary.',
        })
      }

      if (options.cloudAiConsent !== true) {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.CONSENT_REQUIRED,
          message: 'Explicit cloud AI consent is required before generating an AI summary.',
        })
      }

      if (isOnline() === false) {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.OFFLINE_UNAVAILABLE,
          message:
            'Internet connectivity is required for Cloud AI summaries. Deterministic insights remain available offline.',
        })
      }

      const recBundle =
        recommendationBundle ||
        insightBundle.recommendationBundle || {
          recommendations: Array.isArray(insightBundle.recommendations)
            ? insightBundle.recommendations
            : [],
        }

      const normalizedContext = normalizePromptContextForGateway({
        insightBundle,
        recommendationBundle: recBundle,
        financialSummary,
      })

      validateCloudContextGuardrails(normalizedContext)

      const timeoutMs =
        typeof options.timeoutMs === 'number' && options.timeoutMs > 0
          ? options.timeoutMs
          : DEFAULT_REQUEST_TIMEOUT_MS

      let gatewayResult
      try {
        gatewayResult = await gateway.requestExplanation(normalizedContext, {
          cloudAiConsent: true,
          signal: options.signal,
          timeoutMs,
          gatewayToken: options.gatewayToken,
          accessToken: options.accessToken,
          idempotencyKey: options.idempotencyKey,
        })
      } catch (err) {
        const code = mapGatewayErrorCode(err)
        throw new AiSummaryError({
          code,
          message: err?.message || 'Failed to generate AI summary explanation.',
          cause: err,
        })
      }

      const explanationText =
        typeof gatewayResult?.explanation === 'string'
          ? gatewayResult.explanation.trim()
          : ''

      if (!explanationText) {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.INVALID_RESPONSE,
          message: 'AI gateway returned an empty or invalid explanation.',
        })
      }

      const responseDecision = guardrails.validateResponse({ content: explanationText })
      if (responseDecision.decision === 'reject') {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
          message: `AI explanation rejected by response guardrails: ${responseDecision.reasons.join('; ')}`,
        })
      }

      const guidanceDecision = guardrails.validateFinancialGuidance({
        content: explanationText,
      })
      if (guidanceDecision.decision === 'reject') {
        throw new AiSummaryError({
          code: AI_SUMMARY_ERROR_CODES.GUARDRAIL_REJECTED,
          message: `AI explanation rejected by financial guidance guardrails: ${guidanceDecision.reasons.join('; ')}`,
        })
      }

      return Object.freeze({
        explanation: explanationText,
        requestId: gatewayResult?.requestId ?? null,
        providerId: 'gemini',
        generatedAt: gatewayResult?.generatedAt || new Date().toISOString(),
      })
    },
  }
}

export const aiSummaryService = createAiSummaryService()
