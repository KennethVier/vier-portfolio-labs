// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Directory } from '@capacitor/filesystem'
import { exportBackupFile } from './backupExport.js'

afterEach(() => vi.restoreAllMocks())

describe('mobile backup export', () => {
  const backup = { version: 1, data: { expenses: [] } }
  function fakeNativeIO() {
    return {
      native: true,
      filesystem: {
        writeFile: vi.fn().mockResolvedValue({ uri: 'file:///private/cache/export.json' }),
        deleteFile: vi.fn().mockResolvedValue(undefined),
      },
      share: { share: vi.fn().mockResolvedValue(undefined) },
    }
  }
  it('writes the same JSON to app cache, shares it on explicit export, then cleans up', async () => {
    const io = fakeNativeIO()
    await exportBackupFile(backup, 'backup.json', io)
    expect(io.filesystem.writeFile).toHaveBeenCalledWith(expect.objectContaining({
      data: JSON.stringify(backup, null, 2),
      directory: Directory.Cache,
      path: expect.stringMatching(/^pesopilot-export\/.+backup\.json$/),
    }))
    expect(io.share.share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sulyap backup', files: ['file:///private/cache/export.json'] }))
    expect(io.filesystem.deleteFile).toHaveBeenCalledWith({
      path: io.filesystem.writeFile.mock.calls[0][0].path, directory: Directory.Cache,
    })
  })
  it('cleans up when the native share action fails', async () => {
    const io = fakeNativeIO()
    io.share.share.mockRejectedValue(new Error('cancelled'))
    await expect(exportBackupFile(backup, 'backup.json', io)).rejects.toThrow('cancelled')
    expect(io.filesystem.deleteFile).toHaveBeenCalledTimes(1)
  })
  it('rejects path traversal, without writing or sharing', async () => {
    const io = fakeNativeIO()
    await expect(exportBackupFile(backup, '../backup.json', io)).rejects.toThrow('Invalid backup')
    expect(io.filesystem.writeFile).not.toHaveBeenCalled()
  })
  it('retains the existing web download behavior', async () => {
    const io = fakeNativeIO()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    await exportBackupFile(backup, 'backup.json', { ...io, native: false })
    expect(click).toHaveBeenCalledTimes(1)
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(io.filesystem.writeFile).not.toHaveBeenCalled()
  })
})
