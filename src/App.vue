<script setup lang="ts">
import { CheckOutlined, ExportOutlined, FolderOpenOutlined, InfoCircleOutlined, LeftOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons-vue'
import { notification } from 'ant-design-vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { manualOrder } from './data/manualOrder'
import packageInfo from '../package.json'

notification.config({ placement: 'bottomLeft' })

type AudioItem = { key: string; collection: string; name: string; path: string; url: string }
type ScanResult = { root: string; collections: string[]; keys: string[]; items: AudioItem[] }

const root = ref('')
const outputRoot = ref('')
const directExport = ref(false)
const appVersion = packageInfo.version
const updateStatus = ref<Record<string, unknown> | null>(null)
const updateChecking = ref(false)
const updateCheckLoading = ref(false)
const updateRestartLoading = ref(false)
const updateDownloading = ref(false)
const updateDisplayPercent = ref(0)
let updatePercentTarget = 0
let updatePercentTimer: number | undefined
const collections = ref<string[]>([])
const keys = ref<string[]>([])
const items = ref<AudioItem[]>([])
const currentIndex = ref(0)
const selections = ref<Record<string, string>>({})
const status = ref('')
const scanning = ref(false)
const scanProgress = ref(0)
const scanStatus = ref('')
const exportProgress = ref(0)
const exporting = ref(false)
const lastExportOutput = ref('')
const exportModalVisible = ref(false)
const exportLogs = ref<string[]>([])
const exportConsoleRef = ref<HTMLElement | null>(null)
const pathInfoVisible = ref(false)
const viewMode = ref<'overview' | 'compare'>('overview')
const overviewModalVisible = ref(false)
const overviewModalKey = ref('')
const customOrder = ref<string[]>([...manualOrder])
const overviewSearch = ref('')
const hoverPlayEnabled = ref(false)
const initialLoading = ref(true)
const draggedOverviewKey = ref('')
const overviewMeta = ref<Array<{ item_name?: unknown; engname?: unknown; item_icon?: unknown; category_label?: unknown }>>([])
let hoverAudio: HTMLAudioElement | null = null
const tradeName = ref('')
const lookupStatus = ref('')
const lookupResult = ref<{
  item_name?: unknown
  engname?: unknown
  buy_avg?: unknown
  sell_avg?: unknown
  latest_buy1?: unknown
  currency_unit?: unknown
  item_icon?: unknown
} | null>(null)
const tradeMappings = ref<Record<string, string>>({})
let lookupTimer: number | undefined
const stateReady = ref(false)

const currentKey = computed(() => keys.value[currentIndex.value] || '')
const currentItems = computed(() => items.value.filter(item => item.key === currentKey.value))

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return window.ipcRenderer.invoke(channel, ...args)
}

async function persistState() {
  if (!stateReady.value) return
  await invoke('audio-compare:set-state', {
    selections: selections.value,
    customOrder: customOrder.value,
    tradeMappings: tradeMappings.value
  })
}

watch([selections, customOrder, hoverPlayEnabled, tradeMappings], () => {
  void persistState()
}, { deep: true })

async function scan() {
  initialLoading.value = true
  scanning.value = true
  scanProgress.value = 0
  scanStatus.value = '准备扫描...'
  status.value = '扫描中...'
  const progressTimer = window.setInterval(() => {
    if (scanProgress.value < 80) scanProgress.value = Math.min(80, scanProgress.value + 0.25)
  }, 80)
  const result = await invoke<ScanResult>('audio-compare:scan', root.value)
  window.clearInterval(progressTimer)
  if (scanProgress.value < 80) scanProgress.value = 80
  const finishStart = Date.now()
  while (Date.now() - finishStart < 300) {
    scanProgress.value = Math.min(100, 80 + (Date.now() - finishStart) / 300 * 20)
    await new Promise(resolve => window.requestAnimationFrame(resolve))
  }
  scanProgress.value = 100
  await new Promise(resolve => window.setTimeout(resolve, 300))
  await new Promise(resolve => window.setTimeout(resolve, 300))
  scanning.value = false
  notification.success({ message: '扫描完成', description: `${result.collections.join(' | ')}（共 ${result.keys.length} 个不重复名称）`, duration: 5 })
  initialLoading.value = false
  root.value = result.root
  collections.value = result.collections
  keys.value = result.keys
  items.value = result.items
  const existingPaths = new Set(result.items.map(item => item.path))
  const validKeys = new Set(result.keys)
  customOrder.value = customOrder.value.filter(key => validKeys.has(key))
  localStorage.setItem('audio-compare-custom-order', JSON.stringify(customOrder.value))
  const validSelections = Object.fromEntries(
    Object.entries(selections.value).filter(([key, source]) => validKeys.has(key) && existingPaths.has(source))
  )
  if (Object.keys(validSelections).length !== Object.keys(selections.value).length) {
    selections.value = validSelections
    localStorage.setItem('audio-compare-selections', JSON.stringify(validSelections))
  }
  goToFirstUnselected()
  status.value = `${result.collections.join(' | ')}（共 ${result.keys.length} 个不重复名称）`
}

const overviewSortedKeys = computed(() => {
  const ordered = customOrder.value.filter(key => keys.value.includes(key))
  const orderedSet = new Set(ordered)
  return [...ordered, ...keys.value.filter(key => !orderedSet.has(key))]
})

const filteredOverviewKeys = computed(() => {
  const query = overviewSearch.value.trim().toLowerCase()
  if (!query) return overviewSortedKeys.value
  return overviewSortedKeys.value.filter(key =>
    key.toLowerCase().includes(query) ||
    overviewName(key).toLowerCase().includes(query)
  )
})

function reorderOverview(targetKey: string) {
  const dragged = draggedOverviewKey.value
  if (!dragged || dragged === targetKey) return
  const existing = customOrder.value.filter(key => keys.value.includes(key))
  const targetIsCustom = existing.includes(targetKey)
  if (targetIsCustom) {
    const draggedIndex = existing.indexOf(dragged)
    if (draggedIndex >= 0) existing.splice(draggedIndex, 1)
    const targetIndex = existing.indexOf(targetKey)
    existing.splice(targetIndex < 0 ? existing.length : targetIndex, 0, dragged)
  } else {
    const draggedIndex = existing.indexOf(dragged)
    if (draggedIndex >= 0) existing.splice(draggedIndex, 1)
    else existing.push(dragged)
  }
  customOrder.value = existing
  localStorage.setItem('audio-compare-custom-order', JSON.stringify(existing))
  draggedOverviewKey.value = ''
}

function overviewMetaFor(key: string) {
  return overviewMeta.value.find(meta =>
    String(meta.item_name ?? '') === key ||
    tradeMappings.value[key] === String(meta.engname ?? '') ||
    tradeName.value === String(meta.engname ?? '')
  )
}

function overviewName(key: string) {
  return String(overviewMetaFor(key)?.item_name ?? tradeMappings.value[key] ?? key)
}

function overviewIcon(key: string) {
  const icon = overviewMetaFor(key)?.item_icon
  return typeof icon === 'string' ? icon : ''
}

function overviewSelectedItem(key: string) {
  const source = selections.value[key]
  return source ? items.value.find(item => item.path === source) : undefined
}

function playOverview(event: MouseEvent, key: string) {
  if (!hoverPlayEnabled.value) return
  const item = overviewSelectedItem(key)
  if (!item) return
  hoverAudio?.pause()
  hoverAudio = new Audio(item.url)
  void hoverAudio.play().catch(() => {})
  ;(event.currentTarget as HTMLElement).classList.add('hover-playing')
}

function stopOverview(event: MouseEvent) {
  hoverAudio?.pause()
  hoverAudio = null
  ;(event.currentTarget as HTMLElement).classList.remove('hover-playing')
}

function updateHoverPlay(enabled: boolean) {
  hoverPlayEnabled.value = enabled
  if (!enabled) {
    hoverAudio?.pause()
    hoverAudio = null
  }
}

function openComparison(key: string) {
  const index = keys.value.indexOf(key)
  if (index >= 0) currentIndex.value = index
  overviewModalKey.value = key
  overviewModalVisible.value = true
  tradeName.value = tradeMappings.value[key] || key
  void lookupValue()
}

watch(overviewModalVisible, visible => {
  if (!visible) stopLookupForModal()
})

const overviewModalItems = computed(() =>
  items.value.filter(item => item.key === overviewModalKey.value)
)

function selectOverview(item: AudioItem) {
  selections.value = { ...selections.value, [overviewModalKey.value]: item.path }
  localStorage.setItem('audio-compare-selections', JSON.stringify(selections.value))
  overviewModalVisible.value = false
}

function goToFirstUnselected() {
  const index = keys.value.findIndex(key => !selections.value[key])
  if (index >= 0) {
    currentIndex.value = index
  } else if (keys.value.length) {
    currentIndex.value = Math.min(currentIndex.value, keys.value.length - 1)
  }
}

async function chooseRoot() {
  const chosen = await invoke<string | null>('audio-compare:choose-root')
  if (chosen) {
    root.value = chosen
    await scan()
  }
}

async function chooseOutputRoot() {
  const chosen = await invoke<string | null>('audio-compare:choose-output-root')
  if (chosen) {
    outputRoot.value = chosen
    await invoke('audio-compare:set-direct-export', false)
    directExport.value = false
  }
}

async function openResourceDownload() {
  await invoke('open-external', 'https://www.jxpoe.cn/voice/index')
}

async function chooseOutputFolderAndExport() {
  const chosen = await invoke<string | null>('audio-compare:choose-output-root')
  if (!chosen) return
  outputRoot.value = chosen
  await invoke('audio-compare:set-direct-export', true)
  directExport.value = true
  await exportSelected()
}

function select(item: AudioItem) {
  selections.value = { ...selections.value, [currentKey.value]: item.path }
  localStorage.setItem('audio-compare-selections', JSON.stringify(selections.value))
  goToFirstUnselected()
}

async function exportSelected() {
  exporting.value = true
  exportProgress.value = 1
  lastExportOutput.value = ''
  exportLogs.value = []
  exportModalVisible.value = true
  try {
    const plainSelections = JSON.parse(JSON.stringify(selections.value)) as Record<string, string>
    const result = await invoke<{ output: string; count: number } | null>('audio-compare:export', plainSelections)
    exporting.value = false
    if (!result) {
      status.value = '已取消导出'
      notification.info({ message: '导出已取消', description: status.value })
    } else if (result.count === 0) {
      status.value = '没有可导出的已选择文件'
      notification.warning({ message: '没有可导出的文件', description: status.value })
    } else {
      lastExportOutput.value = result.output
      exportProgress.value = 100
    }
  } catch (error) {
    exporting.value = false
    status.value = `导出失败：${String(error)}`
    exportLogs.value = [...exportLogs.value, `[错误] ${String(error)}`]
    notification.error({ message: '导出失败', description: String(error), duration: 8 })
  }
}

async function openExportPath() {
  if (!lastExportOutput.value) return
  await invoke<boolean>('audio-compare:open-path', lastExportOutput.value)
}

async function checkForUpdates() {
  updateChecking.value = true
  updateCheckLoading.value = true
  const result = await invoke<{ status?: string; message?: string }>('update-check')
  if (result.status === 'disabled-in-dev') {
    updateChecking.value = false
    updateCheckLoading.value = false
    notification.info({ message: '开发模式不检查更新', placement: 'bottomLeft' })
  } else if (result.status === 'error') {
    updateChecking.value = false
    updateCheckLoading.value = false
    notification.error({ message: '检查更新失败', description: result.message, placement: 'bottomLeft' })
  }
}

const updateButtonText = computed(() => {
  const status = String(updateStatus.value?.status ?? '')
  if (status === 'available') return '下载更新'
  if (status === 'downloading') return `下载中 ${updateDisplayPercent.value}%`
  if (status === 'downloaded') return '重启应用'
  if (status === 'checking' || updateChecking.value) return '检查中'
  return '检查更新'
})

function setUpdatePercentTarget(percent: number) {
  const target = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)))
  updatePercentTarget = target

  if (updateDisplayPercent.value > target) {
    updateDisplayPercent.value = target
  }
  if (updatePercentTimer !== undefined || updateDisplayPercent.value >= target) return

  updatePercentTimer = window.setInterval(() => {
    if (updateDisplayPercent.value < updatePercentTarget) {
      updateDisplayPercent.value += 1
    } else {
      window.clearInterval(updatePercentTimer)
      updatePercentTimer = undefined
    }
  }, 30)
}

function stopUpdatePercentAnimation() {
  if (updatePercentTimer !== undefined) {
    window.clearInterval(updatePercentTimer)
    updatePercentTimer = undefined
  }
}

function handleUpdateAction() {
  const status = String(updateStatus.value?.status ?? '')
  if (status === 'available') {
    void downloadUpdate()
  } else if (status === 'downloaded') {
    void installUpdate()
  } else if (status !== 'downloading') {
    updateChecking.value = true
    updateCheckLoading.value = true
    updateStatus.value = { status: 'checking' }
    void checkForUpdates()
  }
}

async function downloadUpdate() {
  if (updateDownloading.value) return
  updateDownloading.value = true
  stopUpdatePercentAnimation()
  updateDisplayPercent.value = 0
  updatePercentTarget = 0
  updateStatus.value = { status: 'downloading', percent: 0 }
  await invoke('update-download')
}

async function installUpdate() {
  if (updateRestartLoading.value) return
  updateRestartLoading.value = true
  await invoke('update-install')
}

function next(direction: number) {
  currentIndex.value = Math.max(0, Math.min(keys.value.length - 1, currentIndex.value + direction))
}

function playOnHover(event: MouseEvent) {
  if (!hoverPlayEnabled.value) return
  const audio = (event.currentTarget as HTMLElement).querySelector('audio')
  if (!audio) return
  void audio.play().catch(() => {})
}

function pauseOnLeave(event: MouseEvent) {
  const audio = (event.currentTarget as HTMLElement).querySelector('audio')
  if (!audio) return
  audio.pause()
  audio.currentTime = 0
}

async function lookupValue() {
  if (!tradeName.value.trim()) return
  lookupStatus.value = '查询中...'
  const result = await invoke<{ ok: boolean; error?: string; item_name?: unknown; engname?: unknown; buy_avg?: unknown; sell_avg?: unknown; latest_buy1?: unknown; currency_unit?: unknown; item_icon?: unknown }>('audio-compare:lookup-value', tradeName.value)
  lookupResult.value = result.ok ? result : null
  const latestBuy1 = Number(result.latest_buy1)
  lookupStatus.value = result.ok
    ? (!Number.isFinite(latestBuy1) || latestBuy1 <= 0
      ? '无价格信息'
      : `POE Currency：${String(result.item_name)} / ${String(result.engname)}`)
    : result.error || '查询失败'
  if (result.ok && currentKey.value) {
    tradeMappings.value = { ...tradeMappings.value, [currentKey.value]: tradeName.value }
    localStorage.setItem('audio-compare-trade-mappings', JSON.stringify(tradeMappings.value))
  }
}

function stopLookupForModal() {
  if (lookupTimer) window.clearTimeout(lookupTimer)
}

function unitLabel(unit: unknown) {
  const labels: Record<string, string> = {
    c: '混沌石',
    e: '崇高石',
    d: '神圣石'
  }
  return labels[String(unit)] || String(unit || '')
}

const latestPriceText = computed(() => {
  if (!lookupResult.value) return '无价格信息'
  const latest = Number(lookupResult.value.latest_buy1)
  if (!Number.isFinite(latest) || latest <= 0) return '无价格信息'
  const unit = unitLabel(lookupResult.value.currency_unit)
  return `${latest} ${unit}`.trim()
})

const displayItemName = computed(() =>
  lookupResult.value?.item_name ? String(lookupResult.value.item_name) : tradeName.value
)
const itemIcon = computed(() =>
  typeof lookupResult.value?.item_icon === 'string' ? lookupResult.value.item_icon : ''
)

watch(currentKey, key => {
  tradeName.value = tradeMappings.value[key] || key
  lookupResult.value = null
  lookupStatus.value = ''
})

watch(currentIndex, () => {
  void nextTick(() => {
    document.querySelector('.key-sider .ant-list-item.active')?.scrollIntoView({
      block: 'center',
      behavior: 'smooth'
    })
  })
}, { immediate: true })

watch(tradeName, () => {
  if (lookupTimer) window.clearTimeout(lookupTimer)
  lookupTimer = window.setTimeout(() => {
    if (tradeName.value.trim()) void lookupValue()
  }, 700)
})

watch(exportLogs, () => {
  void nextTick(() => {
    if (exportConsoleRef.value) {
      exportConsoleRef.value.scrollTop = exportConsoleRef.value.scrollHeight
    }
  })
})

onMounted(async () => {
  window.ipcRenderer.on('update-status', (_event, status: Record<string, unknown>) => {
    if (status.status === 'downloading') {
      setUpdatePercentTarget(Number(status.percent || 0))
    } else if (status.status === 'downloaded') {
      stopUpdatePercentAnimation()
      updateDisplayPercent.value = 100
    } else {
      stopUpdatePercentAnimation()
    }
    updateStatus.value = status
    if (status.status === 'checking') {
      updateChecking.value = true
      updateCheckLoading.value = true
    } else {
      updateChecking.value = false
      updateCheckLoading.value = false
    }
    if (status.status === 'restart-dev') {
      window.setTimeout(() => {
        updateRestartLoading.value = false
      }, 800)
    }
    if (status.status !== 'downloaded' && status.status !== 'restart-dev') {
      updateRestartLoading.value = false
    }
    if (status.status === 'downloading' || status.status === 'downloaded' || status.status === 'error') {
      updateDownloading.value = status.status === 'downloading'
    }
    if (status.status === 'not-available') {
      notification.info({ message: '已是最新版本', description: `当前版本 ${status.version ?? ''}`, placement: 'bottomLeft' })
    } else if (status.status === 'available') {
      notification.info({ message: '发现新版本', description: `新版本 ${status.version ?? '未知版本'} 已可下载`, placement: 'bottomLeft' })
    } else if (status.status === 'downloaded') {
      notification.success({ message: '更新下载完成', description: `版本 ${status.version ?? ''} 已下载完成，可重启应用安装`, placement: 'bottomLeft' })
    } else if (status.status === 'restart-dev') {
      notification.info({ message: '开发模式无法重启应用', description: '此操作仅在生产构建中执行重启并安装', placement: 'bottomLeft' })
    } else if (status.status === 'error') {
      notification.error({ message: '检查更新失败', description: String(status.message || '未知错误'), placement: 'bottomLeft' })
      updateDownloading.value = false
    }
  })
  window.ipcRenderer.on('audio-compare:scan-progress', (_event, progress: { completed: number; total: number }) => {
    scanProgress.value = progress.total ? Math.round(progress.completed / progress.total * 100) : 100
  })
  window.ipcRenderer.on('audio-compare:scan-status', (_event, text: string) => {
    scanStatus.value = text
  })
  window.ipcRenderer.on('audio-compare:export-progress', (_event, progress: { completed: number; total: number }) => {
    exportProgress.value = progress.total ? Math.round(progress.completed / progress.total * 100) : 0
  })
  window.ipcRenderer.on('audio-compare:export-log', (_event, line: string) => {
    exportLogs.value = [...exportLogs.value, line]
  })
  const savedState = await invoke<{
    selections?: Record<string, string>
    customOrder?: string[]
    hoverPlayEnabled?: boolean
    tradeMappings?: Record<string, string>
  } | null>('audio-compare:get-state')
  if (savedState) {
    selections.value = savedState.selections ?? {}
    customOrder.value = savedState.customOrder ?? [...manualOrder]
    hoverPlayEnabled.value = false
    tradeMappings.value = savedState.tradeMappings ?? {}
  } else {
    const legacySelections = JSON.parse(localStorage.getItem('audio-compare-selections') || '{}')
    const legacyMappings = JSON.parse(localStorage.getItem('audio-compare-trade-mappings') || '{}')
    const legacyOrder = localStorage.getItem('audio-compare-custom-order')
    const hasLegacy = Object.keys(legacySelections).length > 0 || Object.keys(legacyMappings).length > 0 || legacyOrder !== null
    if (hasLegacy) {
      selections.value = legacySelections
      tradeMappings.value = legacyMappings
      customOrder.value = legacyOrder === null ? [...manualOrder] : JSON.parse(legacyOrder)
      stateReady.value = true
      await persistState()
    }
  }
  stateReady.value = true
  root.value = await invoke<string>('audio-compare:get-root')
  outputRoot.value = await invoke<string>('audio-compare:get-output-root')
  directExport.value = await invoke<boolean>('audio-compare:get-direct-export')
  await scan()
  initialLoading.value = false
  tradeName.value = tradeMappings.value[currentKey.value] || currentKey.value
  overviewMeta.value = await invoke<Array<{ item_name?: unknown; engname?: unknown; item_icon?: unknown; category_label?: unknown }>>('audio-compare:items-meta')
})

onUnmounted(() => {
  stopUpdatePercentAnimation()
})
</script>

<template>
  <a-layout class="app-layout">
    <a-layout-header class="topbar">
      <div class="topbar-title"></div>
      <a-space class="topbar-actions">
        <a-button shape="circle" title="查看系统信息" @click="pathInfoVisible = true">
          <template #icon><InfoCircleOutlined /></template>
        </a-button>
        <a-radio-group v-model:value="viewMode" button-style="solid">
          <a-radio-button value="overview">总览</a-radio-button>
          <a-radio-button value="compare">选择</a-radio-button>
        </a-radio-group>
        <a-button @click="chooseRoot"><template #icon><FolderOpenOutlined /></template>设置资源路径</a-button>
        <a-button @click="chooseOutputRoot"><template #icon><FolderOpenOutlined /></template>设置输出目录</a-button>
        <a-button @click="chooseOutputFolderAndExport"><template #icon><FolderOpenOutlined /></template>输出到文件夹</a-button>
        <a-button @click="exportSelected"><template #icon><ExportOutlined /></template>导出</a-button>
        <a-button @click="scan"><template #icon><ReloadOutlined /></template>重新扫描</a-button>
        <a-button @click="openResourceDownload">下载资源</a-button>
        <a-button
          :loading="updateCheckLoading || ((String(updateStatus?.status ?? '') === 'downloaded' || String(updateStatus?.status ?? '') === 'restart-dev') && updateRestartLoading)"
          :disabled="String(updateStatus?.status ?? '') === 'downloading'"
          @click="handleUpdateAction"
        >
          {{ updateButtonText }}
        </a-button>
        <a-switch v-model:checked="hoverPlayEnabled" class="hover-play-switch" @change="updateHoverPlay">
          <template #checkedChildren>播放</template>
          <template #unCheckedChildren>关闭</template>
        </a-switch>
      </a-space>
    </a-layout-header>

    <a-layout>
      <a-layout-sider v-if="viewMode === 'compare'" width="270" theme="light" class="key-sider">
        <a-list size="small" :data-source="keys">
          <template #renderItem="{ item, index }">
            <a-list-item :class="{ active: index === currentIndex, chosen: selections[item] }" @click="currentIndex = index">
              <span>{{ item }}</span>
              <CheckOutlined v-if="selections[item]" class="chosen-icon" />
            </a-list-item>
          </template>
        </a-list>
      </a-layout-sider>

      <a-layout-content class="content">
        <a-alert :message="status" type="info" show-icon class="status-alert" />
        <template v-if="viewMode === 'overview'">
          <div v-if="initialLoading" class="initial-loading">
            <a-progress :percent="Math.floor(scanProgress)" :status="scanning ? 'active' : 'success'" />
            <div>{{ scanStatus || '准备扫描...' }}</div>
          </div>
          <template v-else>
          <a-space class="overview-tools">
            <a-input-search
              v-model:value="overviewSearch"
              class="overview-search"
              placeholder="搜索物品"
              allow-clear
            />
          </a-space>
          <a-row :gutter="[16, 16]" class="overview-grid">
            <a-col v-for="key in filteredOverviewKeys" :key="key" :xs="12" :sm="8" :md="6" :lg="4" :xl="3">
              <a-card
                hoverable
                class="overview-card"
                :class="{ 'has-selection': selections[key] }"
                draggable="true"
                @dragstart="draggedOverviewKey = key"
                @dragend="draggedOverviewKey = ''"
                @dragover.prevent
                @drop="reorderOverview(key)"
                @mouseenter="playOverview($event, key)"
                @mouseleave="stopOverview"
                @click="openComparison(key)"
              >
                <div class="overview-icon">
                  <img v-if="overviewIcon(key)" :src="overviewIcon(key)" alt="" />
                  <span v-else class="overview-placeholder">无图片</span>
                </div>
                <div class="overview-name">{{ overviewName(key) }}</div>
                <div v-if="!selections[key]" class="overview-unselected">未选择</div>
              </a-card>
            </a-col>
          </a-row>
          </template>
        </template>
        <template v-else-if="keys.length">
          <div class="navigation">
            <a-button @click="next(-1)" :disabled="currentIndex === 0"><LeftOutlined />上一个</a-button>
            <a-typography-title :level="4">{{ currentIndex + 1 }} / {{ keys.length }} — {{ currentKey }}</a-typography-title>
            <a-button @click="next(1)" :disabled="currentIndex === keys.length - 1">下一个<RightOutlined /></a-button>
          </div>
          <a-card size="small" class="value-card">
            <a-row align="middle" :gutter="[16, 16]">
              <a-col :xs="24" :md="itemIcon ? 8 : 14">
                <div class="value-label">POE Currency 物品名</div>
                <div class="price-name">{{ displayItemName }}</div>
                <div v-if="lookupResult?.engname" class="eng-name">{{ lookupResult.engname }}</div>
                <a-typography-text type="secondary" class="lookup-status">{{ lookupStatus }}</a-typography-text>
              </a-col>
              <a-col v-if="itemIcon" :xs="24" :md="6" class="icon-column">
                <img :src="itemIcon" class="item-icon" alt="" />
              </a-col>
              <a-col :xs="24" :md="itemIcon ? 10 : 10">
                <div class="price-row">
                  <div class="price-value">{{ latestPriceText }}</div>
                  <a-button shape="circle" :title="'刷新价格'" @click="lookupValue">
                    <ReloadOutlined />
                  </a-button>
                </div>
              </a-col>
            </a-row>
          </a-card>
          <a-row :gutter="[16, 16]">
            <a-col v-for="item in currentItems" :key="item.path" :xs="24" :md="12" :xl="8">
              <a-card
                :class="{ selected: selections[currentKey] === item.path }"
                hoverable
                @mouseenter="playOnHover"
                @mouseleave="pauseOnLeave"
              >
                <template #title>{{ item.collection }}</template>
                <a-space direction="vertical" :size="12" class="card-content">
                  <a-typography-text type="secondary">{{ item.name }}</a-typography-text>
                  <audio :src="item.url" controls preload="metadata" @mouseenter.stop @mouseleave.stop></audio>
                  <a-button block :type="selections[currentKey] === item.path ? 'primary' : 'default'" @click="select(item)">
                    {{ selections[currentKey] === item.path ? '已选择' : '选择这个版本' }}
                  </a-button>
                </a-space>
              </a-card>
            </a-col>
          </a-row>
        </template>
        <a-empty v-else description="根目录下没有音频集合。请在根目录中放入子文件夹，每个子文件夹代表一个版本集合。" />
      </a-layout-content>
    </a-layout>
  </a-layout>
  <a-modal
    v-model:open="pathInfoVisible"
    title="系统信息"
    :footer="null"
  >
    <a-descriptions bordered :column="1" size="small">
      <a-descriptions-item label="资源目录">{{ root || '未选择' }}</a-descriptions-item>
      <a-descriptions-item label="输出目录">{{ outputRoot || '未选择' }}</a-descriptions-item>
      <a-descriptions-item label="版本号">v{{ appVersion }}</a-descriptions-item>
    </a-descriptions>
  </a-modal>
  <a-modal
    v-model:open="exportModalVisible"
    title="导出进度"
    width="760px"
    :closable="!exporting"
    :maskClosable="!exporting"
    :footer="null"
  >
    <a-progress :percent="exportProgress" :status="exporting ? 'active' : 'success'" />
    <div ref="exportConsoleRef" class="export-console" role="log">
      <div v-for="(line, index) in exportLogs" :key="index">{{ line }}</div>
    </div>
    <div v-if="!exporting" class="export-modal-actions">
      <a-button v-if="lastExportOutput" type="primary" @click="openExportPath">打开目录</a-button>
      <a-button @click="exportModalVisible = false">关闭</a-button>
    </div>
  </a-modal>
  <a-modal
    v-model:open="overviewModalVisible"
    :title="overviewModalKey"
    width="760px"
    :footer="null"
  >
    <div class="modal-value">
      <img v-if="itemIcon" :src="itemIcon" class="modal-item-icon" alt="" />
      <div>
        <div class="modal-item-name">{{ displayItemName }}</div>
        <div class="modal-price">{{ latestPriceText }}</div>
      </div>
      <a-button shape="circle" :title="'刷新价格'" @click="lookupValue">
        <ReloadOutlined />
      </a-button>
    </div>
    <a-row :gutter="[12, 12]">
      <a-col v-for="item in overviewModalItems" :key="item.path" :xs="24" :md="12">
        <a-card
          hoverable
          :class="{ selected: selections[overviewModalKey] === item.path }"
          @mouseenter="playOnHover"
          @mouseleave="pauseOnLeave"
        >
          <template #title>{{ item.collection }}</template>
          <audio :src="item.url" controls preload="metadata" @mouseenter.stop @mouseleave.stop></audio>
          <a-button
            block
            class="modal-select"
            :type="selections[overviewModalKey] === item.path ? 'primary' : 'default'"
            @click="selectOverview(item)"
          >
            {{ selections[overviewModalKey] === item.path ? '已选择' : '选择这个版本' }}
          </a-button>
        </a-card>
      </a-col>
    </a-row>
  </a-modal>
</template>
