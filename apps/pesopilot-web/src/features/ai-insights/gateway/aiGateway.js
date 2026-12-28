import { apiClient, normalizeApiError } from '../../../lib/api/client.js'
import { selectEffectiveCloudAiConsent, useSettingsStore } from '@/app/settingsStore.js'
import { horizonAiEnabled, validHorizonContext, HORIZON_SIGNAL_VERSION } from '@/features/horizon/services/horizonAiContract.js'

const CLOUD_AI_CONSENT_HEADER = 'X-PesoPilot-Cloud-Ai-Consent'
const GATEWAY_ACCESS_TOKEN_HEADER = 'X-PesoPilot-Gateway-Token'
const AUTHORIZATION_HEADER = 'Authorization'
const IDEMPOTENCY_KEY_HEADER = 'X-PesoPilot-Idempotency-Key'
const CANONICAL_EXPLANATIONS_PATH = '/api/v1/ai/explanations'

async function requestAtPath(path, context, options = {}) {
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
      path,
      { context },
      requestConfig,
    )
    return response?.data?.data
  } catch (error) {
    throw normalizeApiError(error)
  }
}

// Defense in depth: callers of the transport cannot accidentally serialize a
// complete local Horizon snapshot or use this route when the capability is off.
async function requestHorizonExplanation(context, options = {}) {
  if (!horizonAiEnabled() || !validHorizonContext(context)
      || options.confirmed !== true || options.cloudAiConsent !== true
      || !selectEffectiveCloudAiConsent(useSettingsStore.getState())
      || typeof options.accessToken !== 'string' || !options.accessToken.trim()
      || globalThis.navigator?.onLine === false || options.signal?.aborted) {
    throw new Error('Horizon cloud explanation is unavailable')
  }
  return requestAtPath('/api/v1/ai/horizon/explanations',
    { version: HORIZON_SIGNAL_VERSION, topics: [...context.topics] }, options)
}

export const aiGateway = Object.freeze({
  name: 'ai-gateway',
  status: 'ready',
  requestExplanation: (context, options) => requestAtPath(CANONICAL_EXPLANATIONS_PATH, context, options),
  requestHorizonExplanation,
})
