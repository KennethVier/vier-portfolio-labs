import { Buffer } from 'node:buffer'
import process from 'node:process'

const AI_EXPLANATIONS_PATH = '/api/v1/ai/explanations'
const DEFAULT_DEV_BACKEND_ORIGIN = 'http://127.0.0.1:8080'
const DEFAULT_MAX_BODY_BYTES = 65536
const DEFAULT_MAX_RESPONSE_BYTES = 131072
const DEFAULT_UPSTREAM_TIMEOUT_MS = 25000
const GATEWAY_TOKEN_HEADER = 'X-PesoPilot-Gateway-Token'
const CLOUD_CONSENT_HEADER = 'X-PesoPilot-Cloud-Ai-Consent'

export function resolveTrustedLoopbackBackendOrigin(rawOrigin = DEFAULT_DEV_BACKEND_ORIGIN) {
  const candidate =
    typeof rawOrigin === 'string' && rawOrigin.trim()
      ? rawOrigin.trim()
      : DEFAULT_DEV_BACKEND_ORIGIN

  let parsed
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('PESOPILOT_DEV_BACKEND_ORIGIN must be a valid loopback HTTP URL.')
  }

  if (parsed.protocol !== 'http:') {
    throw new Error('PESOPILOT_DEV_BACKEND_ORIGIN must use http:// on loopback only.')
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('PESOPILOT_DEV_BACKEND_ORIGIN must point strictly to 127.0.0.1 or localhost.')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('PESOPILOT_DEV_BACKEND_ORIGIN must not include credentials, query, or hash.')
  }

  return parsed.origin
}

function sendJson(res, statusCode, message) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(
    JSON.stringify({
      success: false,
      message,
      data: null,
    }),
  )
}

function normalizeAllowedLoopbackHost(hostHeader, allowedPort) {
  if (typeof hostHeader !== 'string' || !hostHeader.trim()) {
    return null
  }
  const normalized = hostHeader.trim().toLowerCase()
  const expectedPort = String(allowedPort)
  if (
    normalized === `127.0.0.1:${expectedPort}` ||
    normalized === `localhost:${expectedPort}`
  ) {
    return normalized
  }
  return null
}

function isExactMatchingSameOrigin(originHeader, normalizedHost, allowedPort) {
  if (typeof originHeader !== 'string' || !originHeader.trim() || !normalizedHost) {
    return false
  }
  let parsed
  try {
    parsed = new URL(originHeader.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:') {
    return false
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    return false
  }
  if (parsed.port !== String(allowedPort)) {
    return false
  }
  // Exact normalized Origin host:port must match Host header (no localhost/127.0.0.1 mismatch)
  return parsed.host.toLowerCase() === normalizedHost
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let totalBytes = 0

    req.on('data', (chunk) => {
      totalBytes += chunk.length
      if (totalBytes > maxBytes) {
        const err = new Error('AI request payload exceeds maximum allowed size')
        err.statusCode = 413
        reject(err)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })

    req.on('end', () => {
      resolve(Buffer.concat(chunks))
    })

    req.on('error', (err) => {
      reject(err)
    })
  })
}

async function readBoundedUpstreamResponse(upstreamRes, maxResponseBytes, controller) {
  const declaredContentLength = Number(upstreamRes.headers?.get?.('content-length'))
  if (Number.isFinite(declaredContentLength) && declaredContentLength > maxResponseBytes) {
    await upstreamRes.body?.cancel?.().catch(() => { })
    controller.abort()
    const err = new Error('Local AI backend response exceeded maximum allowed size')
    err.statusCode = 502
    throw err
  }

  if (upstreamRes.body && typeof upstreamRes.body.getReader === 'function') {
    const reader = upstreamRes.body.getReader()
    const chunks = []
    let totalBytes = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        const chunkBuffer = Buffer.from(value)
        totalBytes += chunkBuffer.length
        if (totalBytes > maxResponseBytes) {
          await reader.cancel().catch(() => { })
          controller.abort()
          const err = new Error('Local AI backend response exceeded maximum allowed size')
          err.statusCode = 502
          throw err
        }
        chunks.push(chunkBuffer)
      }
      return Buffer.concat(chunks)
    } finally {
      reader.releaseLock?.()
    }
  }

  const fallbackText = await upstreamRes.text()
  const fallbackBuffer = Buffer.from(fallbackText, 'utf8')
  if (fallbackBuffer.length > maxResponseBytes) {
    const err = new Error('Local AI backend response exceeded maximum allowed size')
    err.statusCode = 502
    throw err
  }
  return fallbackBuffer
}

/**
 * Creates a strict, loopback-only Node-side development proxy middleware for
 * POST /api/v1/ai/explanations (F-1).
 *
 * Security invariants:
 * - Reads PESOPILOT_DEV_GATEWAY_TOKEN strictly from Node process environment (never VITE_*).
 * - Requires exact normalized Host and Origin agreement on loopback + same-origin Sec-Fetch-Site.
 * - Strips any caller-supplied X-PesoPilot-Gateway-Token header.
 * - Fails closed (503) when PESOPILOT_DEV_GATEWAY_TOKEN is missing/blank.
 * - Never injects or modifies X-PesoPilot-Cloud-Ai-Consent.
 * - Forwards exclusively to the fixed trusted loopback backend destination.
 * - Rejects upstream 3xx redirects (502), bounds upstream response bytes (131,072 bytes default),
 *   and enforces a total upstream deadline covering both headers and response body (25s default).
 */
export function createDevAiProxyMiddleware({
  allowedPort = 5173,
  backendOrigin = process.env.PESOPILOT_DEV_BACKEND_ORIGIN || DEFAULT_DEV_BACKEND_ORIGIN,
  getGatewayToken = () => process.env.PESOPILOT_DEV_GATEWAY_TOKEN || '',
  fetchImpl = globalThis.fetch,
  maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
  upstreamTimeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const trustedBackendOrigin = resolveTrustedLoopbackBackendOrigin(backendOrigin)
  const targetUrl = `${trustedBackendOrigin}${AI_EXPLANATIONS_PATH}`
  const safeMaxResponseBytes =
    typeof maxResponseBytes === 'number' && Number.isFinite(maxResponseBytes) && maxResponseBytes >= 1
      ? Math.trunc(maxResponseBytes)
      : DEFAULT_MAX_RESPONSE_BYTES
  const safeTimeoutMs =
    typeof upstreamTimeoutMs === 'number' && Number.isFinite(upstreamTimeoutMs) && upstreamTimeoutMs >= 10
      ? Math.trunc(upstreamTimeoutMs)
      : DEFAULT_UPSTREAM_TIMEOUT_MS

  return async function devAiProxyMiddleware(req, res, next) {
    const pathname = (req.url || '').split('?')[0]
    if (pathname !== AI_EXPLANATIONS_PATH) {
      return next()
    }

    if ((req.method || '').toUpperCase() !== 'POST') {
      return sendJson(res, 405, 'Method not allowed on local AI dev proxy')
    }

    // 1. Validate loopback Host header
    const normalizedHost = normalizeAllowedLoopbackHost(req.headers?.host, allowedPort)
    if (!normalizedHost) {
      return sendJson(res, 403, 'Untrusted Host header blocked by local AI dev proxy')
    }

    // 2. Validate same-origin Sec-Fetch-Site and exact normalized Origin == Host agreement
    const secFetchSite =
      typeof req.headers?.['sec-fetch-site'] === 'string'
        ? req.headers['sec-fetch-site'].trim().toLowerCase()
        : null
    if (secFetchSite && secFetchSite !== 'same-origin') {
      return sendJson(res, 403, 'Cross-site request blocked by local AI dev proxy')
    }

    if (!isExactMatchingSameOrigin(req.headers?.origin, normalizedHost, allowedPort)) {
      return sendJson(res, 403, 'Cross-origin or mismatched Origin blocked by local AI dev proxy')
    }

    // 3. Fail closed when Node-side dev gateway token is missing
    const gatewayToken = String(getGatewayToken() || '').trim()
    if (!gatewayToken) {
      return sendJson(
        res,
        503,
        'Local AI dev proxy is unavailable: PESOPILOT_DEV_GATEWAY_TOKEN is not configured',
      )
    }

    // 4. Read bounded request body
    let bodyBuffer
    try {
      bodyBuffer = await readRequestBody(req, maxBodyBytes)
    } catch (err) {
      if (err?.statusCode === 413) {
        return sendJson(res, 413, err.message)
      }
      return sendJson(res, 400, 'Unable to read request body')
    }

    // 5. Build clean upstream headers:
    //    - Inject trusted server-side gateway token ONLY (never forward caller-supplied token)
    //    - Forward client's explicit consent header as-is (never forge consent)
    const upstreamHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      [GATEWAY_TOKEN_HEADER]: gatewayToken,
    }

    const clientConsent = req.headers?.[CLOUD_CONSENT_HEADER.toLowerCase()]
    if (typeof clientConsent === 'string' && clientConsent.trim()) {
      upstreamHeaders[CLOUD_CONSENT_HEADER] = clientConsent.trim()
    }

    // 6. Forward to fixed loopback backend with total deadline, redirect rejection, and bounded streaming
    const controller = new AbortController()
    let didTimeout = false
    const timeoutId = setTimeout(() => {
      didTimeout = true
      controller.abort()
    }, safeTimeoutMs)

    try {
      const upstreamRes = await fetchImpl(targetUrl, {
        method: 'POST',
        headers: upstreamHeaders,
        body: bodyBuffer,
        redirect: 'manual',
        signal: controller.signal,
      })

      if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
        await upstreamRes.body?.cancel?.().catch(() => { })
        return sendJson(res, 502, 'Unexpected redirect from local AI backend rejected')
      }

      const responseBuffer = await readBoundedUpstreamResponse(
        upstreamRes,
        safeMaxResponseBytes,
        controller,
      )

      res.statusCode = upstreamRes.status
      res.setHeader(
        'Content-Type',
        upstreamRes.headers?.get?.('content-type') || 'application/json; charset=utf-8',
      )
      res.end(responseBuffer.toString('utf8'))
    } catch (err) {
      if (didTimeout || err?.name === 'AbortError' || controller.signal.aborted) {
        if (err?.statusCode === 502) {
          return sendJson(res, 502, err.message)
        }
        return sendJson(res, 504, 'Local AI backend request timed out')
      }
      if (err?.statusCode === 502) {
        return sendJson(res, 502, err.message)
      }
      return sendJson(res, 503, 'Local AI backend service is currently unavailable')
    } finally {
      clearTimeout(timeoutId)
    }
  }
}

export function createDevAiProxyPlugin(options = {}) {
  return {
    name: 'pesopilot-local-ai-dev-proxy',
    apply: 'serve',
    configureServer(server) {
      const configuredPort = server.config?.server?.port ?? options.allowedPort ?? 5173
      server.middlewares.use(
        createDevAiProxyMiddleware({
          ...options,
          allowedPort: configuredPort,
        }),
      )
    },
  }
}
