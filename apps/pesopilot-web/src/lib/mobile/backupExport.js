import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

import { isNativeMobile } from './nativeAuth.js'

export async function exportBackupFile(backupData, fileName, {
  native = isNativeMobile(),
  filesystem = Filesystem,
  share = Share,
} = {}) {
  const json = JSON.stringify(backupData, null, 2)
  if (!native) {
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    try {
      const link = document.createElement('a')
      link.href = url
      link.download = fileName
      link.click()
    } finally {
      URL.revokeObjectURL(url)
    }
    return
  }

  // Native browser downloads aren't portable. Share only after an explicit
  // local export action, using an app-private cache file instead of public storage.
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(fileName)) {
    throw new Error('Invalid backup file name.')
  }
  const path = `pesopilot-export/${Date.now()}-${fileName}`
  try {
    const { uri } = await filesystem.writeFile({
      path,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    })
    await share.share({ title: 'PesoPilot backup', files: [uri], dialogTitle: 'Save or share backup' })
  } finally {
    // The receiving app controls its own copy, if the user elected to share it.
    try { await filesystem.deleteFile({ path, directory: Directory.Cache }) } catch { /* Cache cleanup is best-effort. */ }
  }
}
