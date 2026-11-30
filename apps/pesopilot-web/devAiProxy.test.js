// @vitest-environment node
import { Buffer } from 'node:buffer'
import http from 'node:http'
import { EventEmitter } from 'node:events'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  createDevAiProxyMiddleware,
  createDevAiProxyPlugin,
  resolveTrustedLoopbackBackendOrigin,
} from './devAiProxy.js'
import viteConfig from './vite.config.js'

function createMockReq({ method = 'POST', url = '/api/v1/ai/explanations', headers = {}, body = '' }) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers
  req.destroy = () => {}

  queueMicrotask(() => {
    if (body) {
      req.emit('data', Buffer.from(body, 'utf8'))
    }
    req.emit('end')
  })

  return req
}

function createMockRes() {
  const headers = {}
  let resolveDone
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })

  const res = {
    statusCode: 200,
    body: '',
    setHeader(name, value) {
      headers[name.toLowerCase()] = value
    },
    getHeader(name) {
      return headers[name.toLowerCase()]
    },
    end(chunk = '') {
      res.body = typeof chunk === 'string' ? chunk : String(chunk || '')
      resolveDone(res)
    },
  }

  return { res, done }
}

describe('devAiProxy (F-1 Secure Loopback-Only Vite Dev Proxy)', () => {
  let mockBackend
  let backendPort
  let receivedRequests = []
  let backendHandler = null

  beforeAll(async () => {
    mockBackend = http.createServer((req, res) => {
      if (backendHandler) {
        backendHandler(req, res)
        return
      }
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', () => {
        receivedRequests.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        })
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            success: true,
            message: 'OK',
            data: { explanation: 'Mocked local backend explanation.' },
          }),
        )
      })
    })

    await new Promise((resolve) => {
      mockBackend.listen(0, '127.0.0.1', () => {
        backendPort = mockBackend.address().port
        resolve()
      })
    })
  })

  afterAll(async () => {
    if (mockBackend) {
      await new Promise((resolve) => mockBackend.close(resolve))
    }
  })

  beforeEach(() => {
    receivedRequests = []
    backendHandler = null
  })

  it('forwards valid same-origin loopback POST with Node-side token and strips caller-supplied gateway token', async () => {
    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    const req = createMockReq({
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
        'x-pesopilot-cloud-ai-consent': 'true',
        'x-pesopilot-gateway-token': 'attacker-forged-token',
      },
      body: JSON.stringify({ context: { version: '1.0.0' } }),
    })
    const { res, done } = createMockRes()

    await middleware(req, res, () => {
      throw new Error('next() should not be called for matched AI route')
    })
    await done

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).success).toBe(true)
    expect(receivedRequests).toHaveLength(1)
    expect(receivedRequests[0].url).toBe('/api/v1/ai/explanations')
    expect(receivedRequests[0].headers['x-pesopilot-gateway-token']).toBe('fake-node-only-dev-token')
    expect(receivedRequests[0].headers['x-pesopilot-cloud-ai-consent']).toBe('true')
  })

  it('preserves missing consent header without forging consent', async () => {
    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    const req = createMockReq({
      headers: {
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'sec-fetch-site': 'same-origin',
      },
      body: JSON.stringify({ context: { version: '1.0.0' } }),
    })
    const { res, done } = createMockRes()

    await middleware(req, res, () => {})
    await done

    expect(receivedRequests).toHaveLength(1)
    expect(receivedRequests[0].headers['x-pesopilot-cloud-ai-consent']).toBeUndefined()
  })

  it('fails closed with 503 when PESOPILOT_DEV_GATEWAY_TOKEN is missing without contacting backend', async () => {
    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => '',
    })

    const req = createMockReq({
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
        'x-pesopilot-cloud-ai-consent': 'true',
      },
      body: JSON.stringify({ context: { version: '1.0.0' } }),
    })
    const { res, done } = createMockRes()

    await middleware(req, res, () => {})
    await done

    expect(res.statusCode).toBe(503)
    expect(JSON.parse(res.body).message).toContain('PESOPILOT_DEV_GATEWAY_TOKEN')
    expect(receivedRequests).toHaveLength(0)
  })

  it.each([
    [
      'cross-origin Origin header',
      {
        host: '127.0.0.1:5173',
        origin: 'https://evil.example',
        'sec-fetch-site': 'same-origin',
      },
    ],
    [
      'missing Origin header',
      {
        host: '127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      },
    ],
    [
      'wrong port Origin header',
      {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:3000',
      },
    ],
    [
      'cross-site Sec-Fetch-Site header',
      {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'cross-site',
      },
    ],
    [
      'untrusted Host header',
      {
        host: 'evil.local:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      },
    ],
  ])('blocks %s with 403 and zero backend calls', async (_label, headers) => {
    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    const req = createMockReq({ headers, body: '{}' })
    const { res, done } = createMockRes()

    await middleware(req, res, () => {})
    await done

    expect(res.statusCode).toBe(403)
    expect(receivedRequests).toHaveLength(0)
  })

  it('rejects non-loopback backend destinations and passes through non-AI routes', async () => {
    expect(() => resolveTrustedLoopbackBackendOrigin('https://evil.example.com')).toThrow()
    expect(() => resolveTrustedLoopbackBackendOrigin('http://192.168.1.50:8080')).toThrow()
    expect(() => resolveTrustedLoopbackBackendOrigin('http://user:pass@127.0.0.1:8080')).toThrow()
    expect(resolveTrustedLoopbackBackendOrigin('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080')

    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    let nextCalled = false
    const req = createMockReq({ method: 'GET', url: '/api/v1/health' })
    const { res } = createMockRes()
    await middleware(req, res, () => {
      nextCalled = true
    })

    expect(nextCalled).toBe(true)
    expect(receivedRequests).toHaveLength(0)
  })

  it('configures Vite dev server strictly on loopback with serve-only proxy plugin', () => {
    const plugin = createDevAiProxyPlugin()
    expect(plugin.apply).toBe('serve')

    expect(viteConfig.server.host).toBe('127.0.0.1')
    expect(viteConfig.server.strictPort).toBe(true)
    expect(viteConfig.server.allowedHosts).toEqual(['localhost', '127.0.0.1'])
    expect(viteConfig.preview.host).toBe('127.0.0.1')

    const registeredPlugin = (viteConfig.plugins || [])
      .flat()
      .find((entry) => entry && entry.name === 'pesopilot-local-ai-dev-proxy')
    expect(registeredPlugin).toBeDefined()
    expect(registeredPlugin.apply).toBe('serve')
  })

  it('rejects mismatched localhost and 127.0.0.1 Host/Origin combinations with 403 and zero backend calls', async () => {
    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    for (const headers of [
      {
        host: 'localhost:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      },
      {
        host: '127.0.0.1:5173',
        origin: 'http://localhost:5173',
        'sec-fetch-site': 'same-origin',
      },
    ]) {
      const req = createMockReq({ headers, body: '{}' })
      const { res, done } = createMockRes()
      await middleware(req, res, () => {})
      await done

      expect(res.statusCode).toBe(403)
      expect(receivedRequests).toHaveLength(0)
    }
  })

  it('rejects upstream 3xx redirects instead of following or forwarding them', async () => {
    backendHandler = (_req, res) => {
      res.statusCode = 302
      res.setHeader('Location', 'https://evil.example/steal')
      res.end('Redirecting')
    }

    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
    })

    const req = createMockReq({
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      },
      body: '{}',
    })
    const { res, done } = createMockRes()
    await middleware(req, res, () => {})
    await done

    expect(res.statusCode).toBe(502)
    expect(res.getHeader('location')).toBeUndefined()
    expect(JSON.parse(res.body).success).toBe(false)
  })

  it('aborts and rejects oversized upstream response bodies cleanly with 502', async () => {
    backendHandler = (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.write('{"data":"')
      res.write('x'.repeat(2048))
      res.end('"}')
    }

    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
      maxResponseBytes: 512,
    })

    const req = createMockReq({
      headers: {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:5173',
        'sec-fetch-site': 'same-origin',
      },
      body: '{}',
    })
    const { res, done } = createMockRes()
    await middleware(req, res, () => {})
    await done

    expect(res.statusCode).toBe(502)
    expect(JSON.parse(res.body).message).toContain('maximum allowed size')
  })

  it('aborts hanging upstream connections when total upstream deadline expires (504)', async () => {
    let pendingTimer
    backendHandler = (_req, res) => {
      // Never send headers before proxy timeout expires
      pendingTimer = setTimeout(() => {
        if (!res.writableEnded) {
          res.end('too late')
        }
      }, 2000)
    }

    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
      upstreamTimeoutMs: 120,
    })

    try {
      const req = createMockReq({
        headers: {
          host: '127.0.0.1:5173',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
        },
        body: '{}',
      })
      const { res, done } = createMockRes()
      await middleware(req, res, () => {})
      await done

      expect(res.statusCode).toBe(504)
      expect(JSON.parse(res.body).message).toContain('timed out')
    } finally {
      clearTimeout(pendingTimer)
    }
  })

  it('aborts slow upstream response body streaming when total upstream deadline expires (504)', async () => {
    let bodyTimer
    backendHandler = (_req, res) => {
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.write('{"partial":"chunk')
      bodyTimer = setTimeout(() => {
        if (!res.writableEnded) {
          res.end('"}')
        }
      }, 2000)
    }

    const middleware = createDevAiProxyMiddleware({
      allowedPort: 5173,
      backendOrigin: `http://127.0.0.1:${backendPort}`,
      getGatewayToken: () => 'fake-node-only-dev-token',
      upstreamTimeoutMs: 150,
    })

    try {
      const req = createMockReq({
        headers: {
          host: '127.0.0.1:5173',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
        },
        body: '{}',
      })
      const { res, done } = createMockRes()
      await middleware(req, res, () => {})
      await done

      expect(res.statusCode).toBe(504)
      expect(JSON.parse(res.body).message).toContain('timed out')
    } finally {
      clearTimeout(bodyTimer)
    }
  })
})
