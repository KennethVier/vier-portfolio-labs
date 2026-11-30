import { create } from 'zustand'

const SESSION_REVOKED_STORAGE_KEY = 'pesopilot.cloudAiSessionRevoked'

function readSessionRevokedFlag() {
  try {
    return globalThis.sessionStorage?.getItem?.(SESSION_REVOKED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function writeSessionRevokedFlag(revoked) {
  try {
    if (revoked) {
      globalThis.sessionStorage?.setItem?.(SESSION_REVOKED_STORAGE_KEY, 'true')
    } else {
      globalThis.sessionStorage?.removeItem?.(SESSION_REVOKED_STORAGE_KEY)
    }
  } catch {
    // Best-effort sessionStorage sync; Zustand in-memory store still enforces fail-closed revocation
  }
}

function applyEffectiveConsent(settings, cloudAiSessionRevoked) {
  if (!settings || typeof settings !== 'object') {
    return settings
  }
  const effectiveConsent = !cloudAiSessionRevoked && settings.cloudAiConsent === true
  if (effectiveConsent === settings.cloudAiConsent && (effectiveConsent || settings.aiMode === 'rules_only')) {
    return settings
  }
  return {
    ...settings,
    cloudAiConsent: effectiveConsent,
    aiMode: effectiveConsent ? settings.aiMode : 'rules_only',
  }
}

export function selectEffectiveCloudAiConsent(state) {
  return !state.cloudAiSessionRevoked && state.settings?.cloudAiConsent === true
}

export const useSettingsStore = create((set) => ({
  settings: null,
  cloudAiSessionRevoked: readSessionRevokedFlag(),
  setSettings: (settings) =>
    set((state) => {
      const revoked = state.cloudAiSessionRevoked || readSessionRevokedFlag()
      return {
        cloudAiSessionRevoked: revoked,
        settings: applyEffectiveConsent(settings, revoked),
      }
    }),
  markCloudAiSessionRevoked: () => {
    writeSessionRevokedFlag(true)
    set((state) => ({
      cloudAiSessionRevoked: true,
      settings: applyEffectiveConsent(state.settings, true),
    }))
  },
  clearCloudAiSessionRevoked: () => {
    writeSessionRevokedFlag(false)
    set({ cloudAiSessionRevoked: false })
  },
  clearSettings: () => {
    writeSessionRevokedFlag(false)
    set({ settings: null, cloudAiSessionRevoked: false })
  },
}))
