import { describe, expect, it } from 'vitest'

import {
  buildApiUrl,
  normalizeApiBaseUrl,
  normalizeApiError,
  normalizeApiPath,
} from './client.js'

describe('API client URL normalization and error handling', () => {
  it('strips trailing slashes and trailing /api from base URLs to prevent /api/api duplication', () => {
    expect(normalizeApiBaseUrl('http://localhost:8080')).toBe('http://localhost:8080')
    expect(normalizeApiBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080')
    expect(normalizeApiBaseUrl('http://localhost:8080/api')).toBe('http://localhost:8080')
    expect(normalizeApiBaseUrl('http://localhost:8080/api/')).toBe('http://localhost:8080')
    expect(normalizeApiBaseUrl('https://pesopilot-api.onrender.com/api')).toBe(
      'https://pesopilot-api.onrender.com',
    )
    expect(normalizeApiBaseUrl('')).toBe('')
  })

  it('normalizes endpoint paths cleanly without duplicating /api', () => {
    expect(normalizeApiPath('/api/v1/ai/explanations')).toBe('/api/v1/ai/explanations')
    expect(normalizeApiPath('/api/api/v1/ai/explanations')).toBe('/api/v1/ai/explanations')
    expect(normalizeApiPath('/api/health')).toBe('/api/health')
    expect(normalizeApiPath('/health')).toBe('/api/health')
  })

  it('builds consistent full URLs for both root-origin and legacy /api env configurations', () => {
    expect(buildApiUrl('/api/v1/ai/explanations', 'http://localhost:8080')).toBe(
      'http://localhost:8080/api/v1/ai/explanations',
    )
    expect(buildApiUrl('/api/v1/ai/explanations', 'http://localhost:8080/api')).toBe(
      'http://localhost:8080/api/v1/ai/explanations',
    )
    expect(buildApiUrl('/api/health', 'http://localhost:8080/api')).toBe(
      'http://localhost:8080/api/health',
    )
    expect(buildApiUrl('/api/v1/ai/explanations', '')).toBe('/api/v1/ai/explanations')
  })

  it('preserves status, code, and cancellation flags in normalizeApiError', () => {
    const httpErr = normalizeApiError({
      response: {
        status: 429,
        data: { message: 'AI rate limit exceeded.' },
      },
      code: 'ERR_BAD_REQUEST',
    })
    expect(httpErr.message).toBe('AI rate limit exceeded.')
    expect(httpErr.status).toBe(429)
    expect(httpErr.isCanceled).toBe(false)

    const cancelErr = normalizeApiError({
      code: 'ERR_CANCELED',
      name: 'CanceledError',
      message: 'canceled',
    })
    expect(cancelErr.isCanceled).toBe(true)
    expect(cancelErr.code).toBe('ERR_CANCELED')
  })
})
