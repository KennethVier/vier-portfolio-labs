import axios from 'axios'

export function normalizeApiBaseUrl(rawBaseUrl = '') {
  if (typeof rawBaseUrl !== 'string') {
    return ''
  }

  let normalized = rawBaseUrl.trim()
  if (!normalized) {
    return ''
  }

  normalized = normalized.replace(/\/+$/, '')

  // Prevent duplicate /api/api/... URLs when an environment sets VITE_API_BASE_URL=.../api
  if (/\/api$/i.test(normalized)) {
    normalized = normalized.slice(0, -4)
  }

  return normalized
}

export function normalizeApiPath(path = '') {
  if (typeof path !== 'string' || !path.trim()) {
    return '/api'
  }

  const trimmed = path.trim()
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }

  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`

  if (/^\/api(?:\/|$)/i.test(withLeadingSlash)) {
    return withLeadingSlash.replace(/^\/api\/api(\/|$)/i, '/api$1')
  }

  return `/api${withLeadingSlash}`
}

export function buildApiUrl(path, rawBaseUrl = import.meta.env.VITE_API_BASE_URL) {
  const normalizedPath = normalizeApiPath(path)
  if (/^https?:\/\//i.test(normalizedPath)) {
    return normalizedPath
  }

  const baseUrl = normalizeApiBaseUrl(rawBaseUrl)
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath
}

export const apiClient = axios.create({
  baseURL: normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
  headers: {
    'Content-Type': 'application/json',
  },
})

apiClient.interceptors.request.use((config) => {
  const nextConfig = { ...config }
  if (typeof nextConfig.baseURL === 'string') {
    nextConfig.baseURL = normalizeApiBaseUrl(nextConfig.baseURL)
  }
  if (typeof nextConfig.url === 'string') {
    nextConfig.url = normalizeApiPath(nextConfig.url)
  }
  return nextConfig
})

export function normalizeApiError(error) {
  const isCanceled =
    error?.code === 'ERR_CANCELED' ||
    error?.name === 'CanceledError' ||
    error?.name === 'AbortError'

  const status = error?.response?.status ?? error?.status ?? null
  const message =
    error?.response?.data?.message ||
    (isCanceled ? 'Request was cancelled.' : error?.message) ||
    'Unexpected API error'

  const normalized = new Error(message)
  normalized.status = status
  normalized.code = error?.code ?? null
  normalized.isCanceled = isCanceled
  normalized.cause = error
  return normalized
}
