import { apiClient, normalizeApiError } from '../../../lib/api/client.js'

const CLOUD_AI_CONSENT_HEADER = 'X-PesoPilot-Cloud-Ai-Consent'
const GATEWAY_ACCESS_TOKEN_HEADER = 'X-PesoPilot-Gateway-Token'
const AUTHORIZATION_HEADER = 'Authorization'
const IDEMPOTENCY_KEY_HEADER = 'X-PesoPilot-Idempotency-Key'
const CANONICAL_EXPLANATIONS_PATH = '/api/v1/ai/explanations'

async function requestExplanation(context, options = {}) {
  if (!context || typeof context !== 'object') {
    throw new Error('requestExplanation requires a valid context object.')
  }

  if (options?.cloudAiConsent !== true) {
    const consentError = new Error(
      'Explicit cloud AI consent is required before transmitting financial context.',
    )
    consentError.code = 'CONSENT_REQUIRED'
    consentError.status = 403
    throw consentError
  }

  const headers = {
    [CLOUD_AI_CONSENT_HEADER]: 'true',
  }

  if (typeof options.accessToken === 'string' && options.accessToken.trim()) {
    headers[AUTHORIZATION_HEADER] = `Bearer ${options.accessToken.trim()}`
  }

  if (typeof options.idempotencyKey === 'string' && options.idempotencyKey.trim()) {
    headers[IDEMPOTENCY_KEY_HEADER] = options.idempotencyKey.trim()
  }

  if (typeof options.gatewayToken === 'string' && options.gatewayToken.trim()) {
    headers[GATEWAY_ACCESS_TOKEN_HEADER] = options.gatewayToken.trim()
  }

  const requestConfig = {
    headers,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? { timeout: options.timeoutMs }
      : {}),
  }

  try {
    const response = await apiClient.post(
      CANONICAL_EXPLANATIONS_PATH,
      { context },
      requestConfig,
    )
    return response?.data?.data
  } catch (error) {
    throw normalizeApiError(error)
  }
}

export const aiGateway = Object.freeze({
  name: 'ai-gateway',
  status: 'ready',
  requestExplanation,
})
