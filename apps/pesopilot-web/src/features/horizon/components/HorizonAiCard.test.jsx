// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSettingsStore } from '@/app/settingsStore.js'
import { apiClient } from '@/lib/api/client.js'
import { HorizonAiCard } from './HorizonAiCard.jsx'

const auth = vi.hoisted(() => ({ isConfigured: true, isAuthenticated: true, accessToken: 'auth-token', userSubject: 'owner', markSessionExpired: vi.fn() }))
vi.mock('@/features/auth/useCloudAiAuth.js', () => ({ useCloudAiAuth: () => auth }))
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const initial = { key: 'first', context: { version: '1.0.0', topics: ['positive_room', 'due_bills'] }, details: { roomCents: 10001, dailyCents: 1000, days: 10, dueCents: 3000 } }
let container, root, post
const render = async (snapshot = initial) => act(async () => root.render(<MemoryRouter><HorizonAiCard snapshot={snapshot} format={cents => '₱' + (cents / 100).toFixed(2)} /></MemoryRouter>))
const button = label => [...container.querySelectorAll('button')].find(b => b.textContent === label)
const confirm = async () => act(async () => container.querySelector('input[type=checkbox]').click())
const click = async label => act(async () => button(label).click())
beforeEach(() => {
  vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'true')
  useSettingsStore.getState().clearSettings()
  useSettingsStore.getState().setSettings({ cloudAiConsent: true })
  auth.isAuthenticated = true
  auth.accessToken = 'auth-token'
  auth.userSubject = 'owner'
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { data: { explanation: 'positive_room,due_bills' } } })
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  useSettingsStore.getState().clearSettings()
})

describe('Horizon explanation card', () => {
  it('shows local figures without any network, then requires a deliberate checkbox and click for AI focus', async () => {
    await render()
    expect(container.textContent).toContain('₱100.01')
    expect(container.textContent).toContain('positive_room')
    expect(button('Explain with Gemini').disabled).toBe(true)
    expect(post).not.toHaveBeenCalled()
    await confirm()
    expect(post).not.toHaveBeenCalled()
    await click('Explain with Gemini')
    expect(post).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('Gemini-assisted focus · amounts calculated locally')
    expect(button('Explain with Gemini').disabled).toBe(true)
  })
  it('has complete local fallback with feature disabled, consent absent, or no signed-in account', async () => {
    vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'false')
    await render()
    expect(container.textContent).toContain('₱100.01')
    expect(button('Explain with Gemini')).toBeUndefined()
    vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'true')
    await act(async () => useSettingsStore.getState().markCloudAiSessionRevoked())
    await render()
    expect(container.textContent).toContain('Open Settings')
    expect(button('Explain with Gemini')).toBeUndefined()
    await act(async () => {
      useSettingsStore.getState().clearCloudAiSessionRevoked()
      useSettingsStore.getState().setSettings({ cloudAiConsent: true })
      auth.isAuthenticated = false
      auth.accessToken = null
    })
    await render()
    expect(button('Explain with Gemini')).toBeUndefined()
    expect(post).not.toHaveBeenCalled()
  })
  it('cancels a pending request as the plan changes and never displays its late reply', async () => {
    let resolve
    post.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    await render()
    await confirm()
    await click('Explain with Gemini')
    const signal = post.mock.calls[0][2].signal
    expect(signal.aborted).toBe(false)
    await render({ ...initial, key: 'changed', details: { ...initial.details, roomCents: 20000 } })
    expect(signal.aborted).toBe(true)
    await act(async () => resolve({ data: { data: { explanation: 'positive_room,due_bills' } } }))
    expect(container.textContent).toContain('₱200.00')
    expect(container.textContent).not.toContain('Gemini-assisted focus · amounts calculated locally')
    expect(button('Explain with Gemini').disabled).toBe(true)
  })
  it('cancels on consent revocation and sign out; late responses do not reappear', async () => {
    let resolve
    post.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    await render()
    await confirm()
    await click('Explain with Gemini')
    await act(async () => useSettingsStore.getState().markCloudAiSessionRevoked())
    expect(post.mock.calls[0][2].signal.aborted).toBe(true)
    await act(async () => resolve({ data: { data: { explanation: 'positive_room,due_bills' } } }))
    expect(container.textContent).not.toContain('Gemini-assisted focus · amounts calculated locally')
    await act(async () => {
      useSettingsStore.getState().clearCloudAiSessionRevoked()
      useSettingsStore.getState().setSettings({ cloudAiConsent: true })
    })
    post.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    await confirm()
    await click('Explain with Gemini')
    auth.isAuthenticated = false
    auth.accessToken = null
    auth.userSubject = null
    await render()
    expect(post.mock.calls[1][2].signal.aborted).toBe(true)
    await act(async () => resolve({ data: { data: { explanation: 'positive_room,due_bills' } } }))
    expect(container.textContent).not.toContain('Gemini-assisted focus · amounts calculated locally')
  })
  it('cancels on network loss, retains the local calculation and does not auto-retry after reconnecting', async () => {
    let resolve
    post.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    await render()
    await confirm()
    await click('Explain with Gemini')
    const signal = post.mock.calls[0][2].signal
    vi.stubGlobal('navigator', { onLine: false })
    await act(async () => window.dispatchEvent(new Event('offline')))
    expect(signal.aborted).toBe(true)
    expect(container.textContent).toContain('You are offline')
    expect(container.textContent).toContain('₱100.01')
    await act(async () => resolve({ data: { data: { explanation: 'positive_room,due_bills' } } }))
    vi.unstubAllGlobals()
    await act(async () => window.dispatchEvent(new Event('online')))
    expect(button('Explain with Gemini').disabled).toBe(true)
    expect(post).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toContain('Gemini-assisted focus · amounts calculated locally')
  })
  it('keeps the deterministic explanation on invalid cloud output and never displays arbitrary provider text', async () => {
    post.mockResolvedValueOnce({ data: { data: { explanation: 'private raw output' } } })
    await render()
    await confirm()
    await click('Explain with Gemini')
    expect(container.textContent).toContain('Cloud AI could not organize')
    expect(container.textContent).not.toContain('private raw output')
    expect(container.textContent).toContain('₱100.01')
  })
})
