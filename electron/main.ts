import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { autoUpdater } from 'electron-updater'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
process.env.APP_ROOT = path.join(__dirname, '..')
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

app.setPath('userData', path.join(app.getPath('appData'), 'audio-compare'))

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.opus', '.webm'])
const rootConfig = path.join(app.getPath('userData'), 'audio-compare-root.txt')
const outputConfig = path.join(app.getPath('userData'), 'audio-compare-output.txt')
const directExportConfig = path.join(app.getPath('userData'), 'audio-compare-direct-export.txt')
const stateConfig = path.join(app.getPath('userData'), 'audio-compare-state.json')

function readRoot() {
  try {
    const configured = fs.readFileSync(rootConfig, 'utf8').trim()
    if (configured) return configured
  } catch {}
  return ''
}

let resourcesRoot = readRoot()
let outputRoot = ''
try {
  outputRoot = fs.readFileSync(outputConfig, 'utf8').trim()
} catch {}
let directExport = false
try {
  directExport = fs.readFileSync(directExportConfig, 'utf8').trim() === 'true'
} catch {}
let win: BrowserWindow | null = null

if (!VITE_DEV_SERVER_URL) {
  autoUpdater.autoDownload = false
  autoUpdater.on('checking-for-update', () => {
    win?.webContents.send('update-status', { status: 'checking' })
  })
  autoUpdater.on('update-available', info => {
    win?.webContents.send('update-status', { status: 'available', version: info.version })
  })
  autoUpdater.on('update-not-available', info => {
    win?.webContents.send('update-status', { status: 'not-available', version: info.version })
  })
  autoUpdater.on('download-progress', progress => {
    win?.webContents.send('update-status', { status: 'downloading', percent: progress.percent })
  })
  autoUpdater.on('update-downloaded', info => {
    win?.webContents.send('update-status', { status: 'downloaded', version: info.version })
  })
  autoUpdater.on('error', error => {
    const firstLine = String(error.message || '更新检查失败').split(/\r?\n/)[0]
    const shortMessage = firstLine.length > 160 ? `${firstLine.slice(0, 160)}...` : firstLine
    win?.webContents.send('update-status', { status: 'error', message: shortMessage })
  })
}

async function scanRoot(root: string) {
  if (!root) return { root: '', collections: [], keys: [], items: [] }
  if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true })
  const collections = fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => ({ name: entry.name, path: path.join(root, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))

  const items: Array<{ key: string; collection: string; name: string; path: string; url: string }> = []
  win?.webContents.send('audio-compare:scan-progress', { completed: 0, total: collections.length })
  for (const [index, collection] of collections.entries()) {
    win?.webContents.send('audio-compare:scan-status', `正在扫描 ${index + 1}/${collections.length}：${collection.name}`)
    for (const entry of fs.readdirSync(collection.path, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!AUDIO_EXTENSIONS.has(ext)) continue
      const filePath = path.join(collection.path, entry.name)
      items.push({
        key: path.basename(entry.name, ext),
        collection: collection.name,
        name: entry.name,
        path: filePath,
        url: pathToFileURL(filePath).toString()
      })
    }
    win?.webContents.send('audio-compare:scan-progress', { completed: index + 1, total: collections.length })
    await new Promise(resolve => setTimeout(resolve, 120))
  }
  const keys = [...new Set(items.map(item => item.key))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  win?.webContents.send('audio-compare:scan-status', `扫描完成：找到 ${keys.length} 个不重复名称`)
  return { root, collections: collections.map(collection => collection.name), keys, items }
}

function createWindow() {
  win = new BrowserWindow({
    title: 'Audio Comparer',
    icon: path.join(process.env.APP_ROOT!, 'src', 'assets', 'icon.png'),
    width: 1280,
    height: 820,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      webSecurity: false
    }
  })
  if (VITE_DEV_SERVER_URL) win.loadURL(VITE_DEV_SERVER_URL)
  else win.loadFile(path.join(RENDERER_DIST, 'index.html'))
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  createWindow()
  if (!VITE_DEV_SERVER_URL) {
    setTimeout(() => void autoUpdater.checkForUpdates(), 1500)
  }
})

ipcMain.handle('update-check', async () => {
  if (VITE_DEV_SERVER_URL) {
    win?.webContents.send('update-status', { status: 'checking' })
    setTimeout(() => {
      const version = '0.3.7-dev'
      win?.webContents.send('update-status', { status: 'available', version })
    }, 3000)
    return { status: 'checking' }
  }
  try {
    await autoUpdater.checkForUpdates()
    return { status: 'checking' }
  } catch (error) {
    return { status: 'error', message: String(error) }
  }
})
ipcMain.handle('update-download', async () => {
  if (VITE_DEV_SERVER_URL) {
    const progressSteps = [25, 37, 54, 72, 89, 100]
    progressSteps.forEach((percent, index) => {
      setTimeout(() => {
        win?.webContents.send('update-status', { status: 'downloading', percent })
        if (percent === 100) {
          setTimeout(() => {
            win?.webContents.send('update-status', { status: 'downloaded', version: '0.3.7-dev' })
          }, 350)
        }
      }, 500 + index * 700)
    })
    return true
  }
  void autoUpdater.downloadUpdate().catch(error => {
    win?.webContents.send('update-status', {
      status: 'error',
      message: String(error?.message || error)
    })
  })
  return true
})
ipcMain.handle('update-install', () => {
  if (VITE_DEV_SERVER_URL) {
    win?.webContents.send('update-status', { status: 'restart-dev' })
    return
  }
  autoUpdater.quitAndInstall()
})

ipcMain.handle('audio-compare:get-root', () => resourcesRoot)
ipcMain.handle('open-external', async (_event, url: string) => {
  if (!/^https?:\/\//i.test(url)) return false
  await shell.openExternal(url)
  return true
})
ipcMain.handle('audio-compare:get-output-root', () => outputRoot)
ipcMain.handle('audio-compare:get-direct-export', () => directExport)
ipcMain.handle('audio-compare:set-direct-export', (_event, enabled: boolean) => {
  directExport = enabled
  fs.writeFileSync(directExportConfig, String(enabled))
  return true
})
ipcMain.handle('audio-compare:get-state', () => {
  try {
    if (!fs.existsSync(stateConfig)) return null
    return JSON.parse(fs.readFileSync(stateConfig, 'utf8'))
  } catch {
    return null
  }
})
ipcMain.handle('audio-compare:set-state', (_event, state: unknown) => {
  fs.writeFileSync(stateConfig, JSON.stringify(state ?? {}, null, 2))
  return true
})
ipcMain.handle('audio-compare:scan', async (_event, root?: string) => await scanRoot(root || resourcesRoot))
ipcMain.handle('audio-compare:choose-root', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled) return null
  resourcesRoot = result.filePaths[0]
  fs.mkdirSync(resourcesRoot, { recursive: true })
  fs.writeFileSync(rootConfig, resourcesRoot)
  return resourcesRoot
})
ipcMain.handle('audio-compare:choose-output-root', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: outputRoot || undefined
  })
  if (result.canceled) return null
  outputRoot = result.filePaths[0]
  fs.mkdirSync(outputRoot, { recursive: true })
  fs.writeFileSync(outputConfig, outputRoot)
  return outputRoot
})
ipcMain.handle('audio-compare:export', async (_event, selections: Record<string, string>) => {
  if (!outputRoot) {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: outputRoot || undefined
    })
    if (result.canceled) return null
    outputRoot = result.filePaths[0]
    fs.mkdirSync(outputRoot, { recursive: true })
    fs.writeFileSync(outputConfig, outputRoot)
  }
  let output = outputRoot
  if (!directExport) {
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
    output = path.join(outputRoot, timestamp)
    let suffix = 1
    while (fs.existsSync(output)) {
      output = path.join(outputRoot, `${timestamp}_${suffix}`)
      suffix++
    }
  }
  fs.mkdirSync(output, { recursive: true })
  let count = 0
  const entries = Object.entries(selections).filter(([, source]) => !!source && fs.existsSync(source))
  win?.webContents.send('audio-compare:export-log', `[启动] 导出目录：${output}`)
  win?.webContents.send('audio-compare:export-log', `[计划] 共 ${entries.length} 个文件`)
  win?.webContents.send('audio-compare:export-progress', {
    completed: 0,
    total: entries.length
  })
  for (const [index, [key, source]] of entries.entries()) {
    const destination = path.join(output, `${key}${path.extname(source)}`)
    win?.webContents.send('audio-compare:export-log', `[复制] ${index + 1}/${entries.length} ${source}`)
    try {
      await fs.promises.copyFile(source, destination)
      count++
      win?.webContents.send('audio-compare:export-log', `[完成] ${destination}`)
      win?.webContents.send('audio-compare:export-progress', {
        completed: index + 1,
        total: entries.length
      })
      await new Promise(resolve => setImmediate(resolve))
    } catch (error) {
      win?.webContents.send('audio-compare:export-log', `[失败] ${source}：${String(error)}`)
    }
  }
  win?.webContents.send('audio-compare:export-progress', {
    completed: entries.length,
    total: entries.length
  })
  win?.webContents.send('audio-compare:export-log', `[结束] 成功 ${count} 个，目标：${output}`)
  return { output, count }
})

ipcMain.handle('audio-compare:open-path', async (_event, target: string) => {
  if (!target || !fs.existsSync(target)) return false
  return await shell.openPath(target)
})

ipcMain.handle('audio-compare:lookup-value', async (_event, tradeName: string) => {
  const name = tradeName?.trim()
  if (!name) return { ok: false, error: '请输入物品名（中文或英文）' }
  const response = await fetch('https://poecurrency.top/api/summary?version=2')
  if (!response.ok) return { ok: false, error: `POE Currency API 查询失败：${response.status}` }
  const categories = await response.json() as Array<{ items?: Array<Record<string, unknown>> }>
  const items = categories.flatMap(category => category.items ?? [])
  const normalized = name.toLowerCase()
  const item = items.find(entry =>
    String(entry.item_name ?? '').toLowerCase() === normalized ||
    String(entry.engname ?? '').toLowerCase() === normalized)
  if (!item) return { ok: false, error: '未在 POE Currency 数据中找到该物品' }
  return {
    ok: true,
    item_name: item.item_name,
    engname: item.engname,
    buy_avg: item.buy_avg,
    sell_avg: item.sell_avg,
    latest_buy1: item.latest_buy1,
    currency_unit: item.currency_unit,
    item_icon: item.item_icon
  }
})

ipcMain.handle('audio-compare:items-meta', async () => {
  const response = await fetch('https://poecurrency.top/api/summary?version=2')
  if (!response.ok) return []
  const categories = await response.json() as Array<{ items?: Array<Record<string, unknown>> }>
  return categories.flatMap(category => (category.items ?? []).map(item => ({
    item_name: item.item_name,
    engname: item.engname,
    item_icon: item.item_icon,
    category_label: (category as { category_label?: unknown }).category_label
  })))
})
