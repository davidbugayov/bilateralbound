/* jshint esversion: 11, browser: true, node: true, -W119 */
/* global globalThis, WS_MSG, AudioManager, BallRenderer, getSessionIdFromUrl, RealtimeClient, debugWarn, debugError */
'use strict'
// Require dependencies (side effects populate globalThis)
require('./core/debug-logger')
require('./config')
require('./common')
require('./domain/session-state')
require('./domain/direction')
require('./domain/counters')
require('./audio/audio-manager')
require('./i18n/constants')
require('./i18n/i18n')
require('./i18n/language-selector')
require('./rendering/renderer')
require('./ui/shared-components')
require('./network/websocket-client')
require('./network/realtime-client')
require('./network/csrf')
require('./ui/controller-settings')
const qrCode = require('qrcode-generator')
globalThis.drawInviteCode = (canvas, url) => {
  const qr = qrCode(0, 'M')
  qr.addData(url)
  qr.make()
  const size = qr.getModuleCount()
  const scale = 8
  canvas.width = canvas.height = (size + 8) * scale
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (qr.isDark(y, x))
        ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale)
    }
  }
}

const PhysicsEngine = require('@emdr/shared/physics-engine')
const _ViewerStatus = require('./application/controller/viewer-status')
const _PlayPause = require('./application/controller/play-pause')
const _UIControls = require('./application/controller/ui-controls')
const _UISync = require('./application/controller/ui-sync')
const _Fullscreen = require('./application/controller/fullscreen')
const _Notifications = require('./application/controller/notifications')
const _BrainspottingDrag = require('./application/controller/brainspotting-drag')
const _Settings = require('./application/controller/settings')
const _DirectionUI = require('./application/controller/direction-ui')
const { applyAdaptiveSmoothing } = require('@emdr/shared/smoothing-utils')
const {
  getDirectionVector,
  isDiagonalMode,
  getCurrentDirectionMode,
  setCurrentDirectionMode,
  setDirectionState,
  recalculateDiagonalDirection
} = require('./domain/direction')
const {
  bbCounters,
  detectAndCountBounceFromServer
} = require('./domain/counters')
globalThis.PhysicsEngine = PhysicsEngine

// Wire viewer-status module (deps are function declarations → hoisted)
_ViewerStatus.init({
  hideWaitingForViewer,
  updatePreviewSize,
  setControlsEnabled,
  showWaitingForViewer,
  updateViewerInfo,
  getLastServerState: () => lastServerState
})

// Wire play-pause module — deps connected at runtime when called
_PlayPause.init()

// Wire notifications module
const {
  showCriticalError,
  showNotification,
  showViewerNotConnectedWarning,
  showViewerSizeNotReadyWarning,
  requireViewerConnection,
  initViewerConnectionWarnings,
  toggleDebugOverlay
} = _Notifications

// Wire direction-ui module (must be before _UISync which references its exports)
_DirectionUI.init({
  getCurrentDirectionMode
})
const { updateDirectionButtons, updateDirectionDisplay } = _DirectionUI

// Destructure brainspotting-drag exports before _UISync.init references disableBrainspottingDrag
const { enable: enableBrainspottingDrag, disable: disableBrainspottingDrag } =
  _BrainspottingDrag

// Wire ui-sync module
_UISync.init(globalThis.components, {
  getLastServerState: () => lastServerState,
  getPreviewPhysicsEngine: () => previewPhysicsEngine,
  getIgnorePausedUntilTs: () => globalThis.__ignoreServerPausedUntilTs ?? 0,
  getIgnoreDirectionUntilTs: () => __ignoreServerDirectionUntilTs,
  getCurrentDirectionMode,
  setDirectionState,
  setCurrentDirectionMode,
  setIsPlaying: (v) => {
    isPlaying = v
    _PlayPause.setIsPlaying(v)
  },
  syncFsPlayPauseButton: _PlayPause.syncFsPlayPauseButton,
  updatePlayPauseButton: _PlayPause.updatePlayPauseButton,
  updateDirectionButtons,
  updateDirectionDisplay,
  updateViewerAudioIndicators: _ViewerStatus.updateAudioIndicators,
  disableBrainspottingDrag
})

/**
 * Controller - Логика управления сессией BilateralBound v2.2
 * Модульная архитектура с улучшенной обработкой ошибок
 * @version 2.2
 * @module Controller
 */
/* exported setDirection, resetCenter, updateSpeed, setBallColor, setBallSize, setBackgroundColor, togglePlayPause, resetSession, setSoundEnabled, setSoundType, showViewerSizeNotReadyWarning */
/* global debugWarn, debugError, RealtimeClient */

// Wire settings module
_Settings.init({
  safeSend: (type, payload) => safeSend(type, payload),
  getLastServerState: () => lastServerState,
  getPreviewPhysicsEngine: () => previewPhysicsEngine,
  getIsPlaying: () => isPlaying,
  showViewerNotConnectedWarning,
  updateAudioIndicators: () => _ViewerStatus.updateAudioIndicators(),
  setPreviewBackgroundColor: (color) =>
    _Fullscreen.setPreviewBackgroundColor(color),
  centerBallInViewer: () => centerBallInViewer(),
  debugWarn
})
const {
  updateSpeed,
  setBallColor,
  setBallSize,
  setSoundEnabled,
  setSoundType,
  setBallSizeMultiplier,
  setBackgroundColor,
  setIllustration,
  applyCustomIllustration,
  switchIllusTab,
  setTrackBand
} = _Settings

// Wire brainspotting drag module
_BrainspottingDrag.init({
  getPreviewPhysicsEngine: () => previewPhysicsEngine,
  safeSend: (type, payload) => safeSend(type, payload)
})

globalThis.__controllerLoaded = true

if (typeof globalThis.BBDebug === 'undefined') {
  globalThis.BBDebug = { isEnabled: false, log: () => {} }
}
globalThis.__current = globalThis.__current || {
  sessionId: null,
  viewerConnected: false,
  viewerScreenSize: { width: 0, height: 0 },
  isInitializing: true // Глобальный флаг инициализации
}
globalThis.__previewRenderer = globalThis.__previewRenderer || null
globalThis.__previewScale = globalThis.__previewScale || 1 // Коэффициент масштабирования
const components = globalThis.components || {}
if (typeof globalThis !== 'undefined') {
  globalThis.components = components
}
const attachLinearPlayback = require('./application/linear-playback')
const { dispatchBounceEvent } = require('@emdr/shared/bounce-utils')
let linearPlayback
let lastServerState = null // Кэшируем последнее состояние от сервера
let isPlaying = false
let wsClient
let __ignoreServerDirectionUntilTs = 0 // Кратковременная блокировка переопределения направления сервером
let previewPhysicsEngine = null // Локальный движок физики для превью
let hiddenThrottleMs = 100 // при скрытой вкладке обновляем ~10 FPS
if (globalThis.BBConfig?.rendering?.hiddenThrottleMs != null) {
  hiddenThrottleMs = globalThis.BBConfig.rendering.hiddenThrottleMs
}
let physicsInterval = null // Глобальный интервал физики для возможности остановки извне
let _previewRafLast = 0 // Timestamp последнего rAF кадра для dt физики
let previewFsCanvas = null
let isPreviewFullscreen = false
let _syncMonitorTimer = null
let _waitingTimerInterval = null // Timer counting time since session creation while waiting for viewer

function startSyncMonitor() {
  stopSyncMonitor()
  _syncMonitorTimer = setInterval(() => {
    if (!previewPhysicsEngine || !wsClient?.isConnected) return
    if (
      previewPhysicsEngine.state?.paused ||
      previewPhysicsEngine.state?.stopping
    )
      return
    const diag = previewPhysicsEngine.getSyncDiagnostics
      ? previewPhysicsEngine.getSyncDiagnostics()
      : null
    if (!diag) return
    if (diag.driftPx > 120 || diag.jitterMs > 35) {
      debugWarn(
        `[SYNC_MONITOR][controller] drift=${diag.driftPx}px jitter=${diag.jitterMs}ms spring=${diag.springActive}`
      )
      // Track sync drift in Metrika
      try {
        globalThis.dispatchEvent(
          new CustomEvent('bb_metrika_sync_drift', {
            detail: {
              driftPx: diag.driftPx,
              jitterMs: diag.jitterMs,
              role: 'controller'
            }
          })
        )
      } catch (_) {
        /* noop */
      }
    }
  }, 2000)
}

function stopSyncMonitor() {
  if (_syncMonitorTimer) {
    clearInterval(_syncMonitorTimer)
    _syncMonitorTimer = null
  }
}
document.addEventListener('DOMContentLoaded', () => {
  initializeController().catch(debugError)
  bbCounters.initDom()
  initHintSystem()
  bbCounters.onAutoStop = () => _setPlayPauseState(false)
  const autoStopPassesInput = document.getElementById('autoStopPassesInput')
  const autoStopSecondsInput = document.getElementById('autoStopSecondsInput')
  if (autoStopPassesInput) {
    autoStopPassesInput.addEventListener('input', () => {
      bbCounters.autoStopPasses = Math.max(
        0,
        Number.parseInt(autoStopPassesInput.value, 10) || 0
      )
    })
  }
  if (autoStopSecondsInput) {
    autoStopSecondsInput.addEventListener('input', () => {
      bbCounters.autoStopSeconds = Math.max(
        0,
        Number.parseInt(autoStopSecondsInput.value, 10) || 0
      )
    })
  }
  globalThis.addEventListener('resize', () => {
    const size = globalThis.__current?.viewerScreenSize
    if (size?.width > 0 && size?.height > 0) {
      updatePreviewSize(size)
    }
  })
  // Update viewer links when theme changes
  globalThis.addEventListener('bb_theme_changed', () => {
    const sid = globalThis.__current?.sessionId
    if (sid) {
      updateViewerLink(sid)
      const fsLink = document.getElementById('fsViewLink')
      if (fsLink) fsLink.value = buildViewerUrl(sid)
    }
  })
})
/**
 * Современная инициализация контроллера с улучшенной обработкой ошибок
 */
async function initializeController() {
  const logger = createLogger('Controller')
  try {
    if (globalThis.__current) globalThis.__current.isInitializing = true
    const sessionId = getSessionIdFromUrl()
    if (!sessionId) {
      debugError('ID сессии не найден в URL')
      showCriticalError(
        globalThis.i18n?.t('controller.errorTitle') || 'Error',
        'ID сессии не найден в URL'
      )
      if (globalThis.__current) globalThis.__current.isInitializing = false
      return
    }
    globalThis.__current.sessionId = sessionId
    await registerControllerOnServer(sessionId, logger)
    await initializeDOMElements(sessionId)
    await initializePreviewUI()
    initializeComponents()
    await initializePreview()
    setupFullscreenListeners()
    await initializeWebSocketClient(sessionId)
    // Note: isInitializing will be reset to false in websocket 'open' handler
  } catch (error) {
    if (globalThis.__current) globalThis.__current.isInitializing = false
    debugError('Error initializing controller:', error)
    const errorMsg = String(error?.message || error)
    if (
      /Realtime connection|failed to fetch|networkerror|load failed/i.test(
        errorMsg
      )
    ) {
      _Notifications.showConnectionError()
      return
    }
    if (!/not found/i.test(errorMsg)) {
      showCriticalError(
        globalThis.i18n?.t('controller.errorTitle') || 'Error',
        globalThis.i18n?.t('controller.connectionError') ||
          'Reload the page and try again.',
        {
          label: globalThis.i18n?.t('viewer.reload') || 'Reload page',
          callback: () => globalThis.location.reload()
        }
      )
      return
    }
    showCriticalError(
      globalThis.i18n?.t('hint.sessionNotFound') || 'Session not found',
      globalThis.i18n?.t('hint.sessionNotFoundMsg') ||
        'Check the link or create a new session.'
    )
  }
}
async function registerControllerOnServer(sessionId, logger) {
  try {
    const connectResponse = await globalThis.csrfFetch(
      `/api/session/${sessionId}/controller/connect`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      }
    )
    if (connectResponse.ok) {
      // Connection established
    } else {
      // Connection failed
    }
  } catch {
    // Silently ignore connection errors
  }
}
async function initializePreviewUI() {
  const previewWrap = document.getElementById('previewWrap')
  if (previewWrap) {
    previewWrap.style.display = 'block'
  }
}
function setupFullscreenListeners() {
  const openFsBtn = document.getElementById('openPreviewFullscreenBtn')
  const exitFsBtn = document.getElementById('exitPreviewFullscreenBtn')
  previewFsCanvas = document.getElementById('previewFullscreenCanvas')
  _Fullscreen.initFullscreen(previewFsCanvas, {
    getPreviewPhysicsEngine: () => previewPhysicsEngine,
    centerBallInViewer,
    setDirection,
    togglePlayPause,
    getIsPlaying: () => _PlayPause.getIsPlaying(),
    getComponents: () => components,
    calculatePreviewDimensions,
    setCanvasDimensions,
    syncFsPlayPauseButton: _PlayPause.syncFsPlayPauseButton,
    buildViewerUrl
  })
  document.addEventListener('keydown', handleFullscreenKeydown, true)
  globalThis.addEventListener('popstate', handlePopState)
  if (openFsBtn) {
    openFsBtn.addEventListener('click', () => {
      openPreviewFullscreen()
    })
  }
  if (exitFsBtn) {
    exitFsBtn.addEventListener('click', closePreviewFullscreen)
  }
  globalThis.addEventListener('resize', () => {
    if (isPreviewFullscreen) resizePreviewFullscreen()
  })
}
function handleFullscreenKeydown(e) {
  if (document.body.classList.contains('sub-dialog-open')) return
  if (e.key === 'Escape' && isPreviewFullscreen) {
    e.preventDefault()
    e.stopPropagation()
    closePreviewFullscreen()
    return
  }
  if (
    e.defaultPrevented ||
    e.repeat ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.target.closest?.(
      'input, textarea, select, dialog, [contenteditable], #settingsModal, #deskInvite, #selfViewNotice'
    )
  ) {
    return
  }
  const key = e?.key?.toLowerCase()
  if (key === ' ' || e?.code === 'Space') {
    if (e.target.closest?.('button, summary, a')) return
    e.preventDefault()
    e.stopPropagation()
    togglePlayPause()
  } else if (key === 'f') {
    e.preventDefault()
    e.stopPropagation()
    if (isPreviewFullscreen) {
      closePreviewFullscreen()
    } else {
      openPreviewFullscreen()
    }
  }
}
function handlePopState() {
  if (isPreviewFullscreen) {
    closePreviewFullscreen()
  } else if (globalThis.location.hash === '#fullscreen-preview') {
    openPreviewFullscreen()
  }
}
/**
 * Современная инициализация DOM элементов
 */
async function initializeDOMElements(sessionId) {
  const curSidEl = document.getElementById('curSid')
  if (curSidEl) {
    curSidEl.textContent = sessionId
  }
  globalThis.i18n.ready(updateSessionTimestampDisplay)
  globalThis.addEventListener(
    'i18nLanguageChanged',
    updateSessionTimestampDisplay
  )
  const viewerStatusEl = document.getElementById('viewerStatus')
  if (viewerStatusEl) {
    viewerStatusEl.textContent =
      globalThis.i18n?.t('controller.waitingViewer') || 'Waiting...'
    viewerStatusEl.classList.add('disconnected')
  }
  updateViewerLink(sessionId)
}
function buildViewerUrl(sessionId) {
  return `${globalThis.location.origin}/s/${sessionId}`
}
function updateViewerLink(sessionId) {
  const viewLinkInput = document.getElementById('view')
  if (viewLinkInput) {
    viewLinkInput.value = buildViewerUrl(sessionId)
  }
}

/**
 * Updates the session timestamp display using i18n-aware label
 */
function updateSessionTimestampDisplay() {
  const timestampEl = document.getElementById('sessionTimestamp')
  if (!timestampEl) return
  const i18n = globalThis.i18n
  if (!i18n?.isReady) return
  const createdAt = globalThis.__current?.sessionCreatedAt || Date.now()
  const date = new Date(createdAt).toLocaleString(i18n.currentLanguage)
  timestampEl.textContent = i18n.t('controller.sessionCreated') + date
}
/**
 * Современная инициализация RealtimeClient (WebSocket по умолчанию)
 */
async function initializeWebSocketClient(sessionId) {
  const logger = createLogger('RealtimeClient')
  wsClient = new RealtimeClient(sessionId, 'controller', {
    maxReconnectAttempts: 10,
    reconnectInterval: 2000,
    heartbeatInterval: 25000,
    coalesceDelayMs: 8 // Уменьшаем задержку для большей плавности
  })
  globalThis.wsClient = wsClient
  setupWebSocketEventHandlers(wsClient, logger, sessionId)
  require('./application/session-signals').countBrowserStart(
    wsClient,
    sessionId
  )
  drawMini = require('./application/controller/desk')(
    wsClient,
    sessionId,
    () => ({
      ...previewPhysicsEngine?.getState(),
      ...lastServerState,
      direction: getCurrentDirectionMode()
    })
  )
  await Promise.race([
    (async () => {
      try {
        await wsClient.connect()
      } catch (error) {
        throw new Error(`Realtime connection failed: ${error.message}`, {
          cause: error
        })
      }
    })(),
    new Promise((_resolve, reject) =>
      setTimeout(() => reject(new Error('Realtime connection timeout')), 15000)
    )
  ])
}
/**
 * Настройка обработчиков RealtimeClient событий
 */
function setupWebSocketEventHandlers(wsClient, logger, sessionId) {
  let lastPlayingState = false
  const viewerSetupConfirmed = document.getElementById('viewerSetupConfirmed')
  const setup = document.getElementById('setupStatus')
  function resetViewerSetup() {
    setup.open = false
    setup.hidden = false
    viewerSetupConfirmed?.classList.add('hidden')
    const pending = document.getElementById('setupPending')
    if (pending) pending.hidden = false
  }
  const appearance = require('./application/setup-appearance')
  let confirmedVisual
  let confirmedSound
  const soundMode = () =>
    lastServerState?.soundEnabled ? lastServerState.soundType : null
  wsClient.on('viewer_check', (data) => {
    if (
      !setup.hidden &&
      data?.confirmed === true &&
      globalThis.__current?.viewerConnected
    ) {
      confirmedVisual = appearance(lastServerState)
      confirmedSound = soundMode()
      viewerSetupConfirmed?.classList.remove('hidden')
    }
  })
  function syncSessionLanguage() {
    const language = globalThis.i18n?.currentLanguage
    if (!language || !sessionId) return
    globalThis
      .csrfFetch(`/api/session/${sessionId}/language`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language })
      })
      .catch(() => {})
  }
  globalThis.addEventListener('i18nLanguageChanged', syncSessionLanguage)
  wsClient.on('open', (event) => {
    _Notifications.clearCriticalError()
    startSyncMonitor()
    // isInitializing stays true until initial_state arrives (prevents warning on page open).
    // On reconnection reset immediately — initial_state won't arrive again.
    if (event?.isReconnection && globalThis.__current) {
      globalThis.__current.isInitializing = false
    } else {
      // Safety: if initial_state never arrives, unblock after 5s
      setTimeout(() => {
        if (globalThis.__current?.isInitializing) {
          globalThis.__current.isInitializing = false
        }
      }, 5000)
    }
    updateConnectionStatus(true)
    syncSessionLanguage()
    if (event?.isReconnection) {
      safeSend('request_state_sync', {
        timestamp: Date.now(),
        sessionId: sessionId,
        role: 'controller'
      })
      if (lastPlayingState && globalThis.__current?.viewerConnected) {
        setTimeout(async () => {
          // Don't restore if user explicitly changed play state recently
          if (performance.now() < (globalThis.__ignoreServerPausedUntilTs ?? 0))
            return
          // Verify server is actually playing before restoring local state
          try {
            const resp = await globalThis.csrfFetch(
              `/api/session/${sessionId}/state`
            )
            if (!resp.ok) return
            const state = await resp.json()
            if (state.paused === true) return // Server is paused, don't restore
          } catch {
            return // If fetch failed, don't restore
          }
          if (previewPhysicsEngine) {
            previewPhysicsEngine.setPaused(false)
          }
          isPlaying = true
          // eslint-disable-next-line require-atomic-updates
          globalThis.__current.isPlaying = true
          // eslint-disable-next-line require-atomic-updates
          globalThis.isPlaying = true
          _PlayPause.updatePlayPauseButton()
        }, 500)
      }
    }
    safeSend('controller_connected', {
      timestamp: Date.now(),
      sessionId: sessionId,
      role: 'controller'
    })
  })
  wsClient.on('close', (event) => {
    _PlayPause.confirmPreviewPause()
    cancelDirectionRestart()
    stopSyncMonitor()
    updateConnectionStatus(false)
    lastPlayingState = isPlaying
    if (event.code === 1006) {
      if (previewPhysicsEngine) {
        previewPhysicsEngine.setPaused(true)
        const centerX =
          previewPhysicsEngine.centerX ||
          (globalThis.__previewCanvas?.width || 500) / 2
        const centerY =
          previewPhysicsEngine.centerY ||
          (globalThis.__previewCanvas?.height || 375) / 2
        previewPhysicsEngine.setPosition(centerX, centerY)
        previewPhysicsEngine.setVelocity(0, 0)
      }
      isPlaying = false
      globalThis.__current.viewerConnected = false
      resetViewerSetup()
      _PlayPause.updatePlayPauseButton()
    }
    _ViewerStatus.updateStatusUI()
  })
  wsClient.on('error', () => {})
  wsClient.on(WS_MSG.viewerStatus, (data) => {
    const wasConnected = globalThis.__current.viewerConnected
    const isConnected = data.connected === true || data.viewerConnected === true
    globalThis.__current.viewerConnected = isConnected
    if (data.screenSize) {
      globalThis.__current.viewerScreenSize = data.screenSize
    }
    if (isConnected) {
      // Track session ready (both viewer+controller connected)
      if (!wasConnected) {
        try {
          globalThis.dispatchEvent(new CustomEvent('bb_metrika_session_ready'))
        } catch (_) {
          /* noop */
        }
      }
      _ViewerStatus.updateStatusUI()
    }
    if (!isConnected) resetViewerSetup()
    if (wasConnected && !isConnected) {
      cancelDirectionRestart()
      globalThis.__current.viewerAudioActivated = false
      globalThis.__current.viewerScreenSize = null
      isPlaying = false
      globalThis.__current.isPlaying = false
      if (previewPhysicsEngine) {
        previewPhysicsEngine.setPaused(true)
      }
      setDirectionState(1, 0)
      setCurrentDirectionMode('horizontal')
      updateDirectionDisplay(1, 0)
      updateDirectionButtons()
      if (bbCounters && typeof bbCounters.resetAll === 'function') {
        bbCounters.resetAll()
      }
      lastServerState = null
      const viewerStatusEl = document.getElementById('viewerStatus')
      if (viewerStatusEl) {
        viewerStatusEl.textContent =
          globalThis.i18n?.t('controller.waitingViewer') || 'Waiting...'
        viewerStatusEl.classList.remove('connected')
        viewerStatusEl.classList.add('disconnected')
        viewerStatusEl.style.fontWeight = '400'
      }
      centerBallInViewer()
      showWaitingForViewer()
      _PlayPause.updatePlayPauseButton()
      _ViewerStatus.updateStatusUI()
    }
  })
  wsClient.on(WS_MSG.initialState, (state) => {
    // Page is fully ready — allow warnings from now on
    if (globalThis.__current) globalThis.__current.isInitializing = false
    lastServerState = state // Кэшируем состояние
    if (typeof state.viewerConnected === 'boolean') {
      globalThis.__current.viewerConnected = state.viewerConnected
    }
    if (typeof state.viewerAudioActivated === 'boolean') {
      globalThis.__current.viewerAudioActivated = state.viewerAudioActivated
    }
    if (state.viewerScreenSize && state.viewerScreenSize.width > 0) {
      globalThis.__current.viewerScreenSize = state.viewerScreenSize
      updatePreviewSize(state.viewerScreenSize)
      updateViewerInfo(state.viewerScreenSize)
    }
    applyServerStateToPreview(state)
    syncUIWithState(state)
    _ViewerStatus.updateAudioIndicators() // Обновляем индикаторы звука
    _ViewerStatus.updateStatusUI() // Update status UI with connection info

    // Update session timestamp display after initial state is received
    updateSessionTimestampDisplay()
  })
  attachLinearPlayback.onUpdate(
    wsClient,
    () => linearPlayback,
    (state) => {
      lastServerState = state
      if (
        !setup.hidden &&
        !viewerSetupConfirmed.classList.contains('hidden') &&
        (confirmedSound !== soundMode() ||
          confirmedVisual !== appearance(state))
      )
        resetViewerSetup()
      if (typeof state.viewerConnected === 'boolean') {
        const wasConnected = globalThis.__current.viewerConnected
        globalThis.__current.viewerConnected = state.viewerConnected
        if (wasConnected !== state.viewerConnected) {
          if (!state.viewerConnected) resetViewerSetup()
          _ViewerStatus.updateStatusUI()
        }
        // FIXED: Always keep preview in clientSimulation mode for consistent physics.
        // The viewer also runs in clientSimulation: true — both sides use the same physics
        // engine with the same speed/direction params. Drift correction keeps them in sync.
        // Previously, we toggled clientSimulation which caused mode-switching artifacts
        // (preview would jump from local physics to "follow server" without interpolation).
      }
      // A delayed resize can still carry the previous viewer's dimensions after disconnect.
      if (
        globalThis.__current.viewerConnected &&
        state.viewerScreenSize?.width > 0
      ) {
        const prevSize = globalThis.__current?.viewerScreenSize || {
          width: 0,
          height: 0
        }
        const nextSize = state.viewerScreenSize
        const sizeChanged =
          !prevSize ||
          prevSize.width !== nextSize.width ||
          prevSize.height !== nextSize.height
        globalThis.__current.viewerScreenSize = nextSize
        if (sizeChanged) {
          updatePhysicsEngineWorldSize(nextSize)
          const canvas = document.getElementById('preview')
          if (canvas) {
            const { previewWidth, previewHeight } = calculatePreviewDimensions(
              canvas,
              nextSize
            )
            setCanvasDimensions(canvas, previewWidth, previewHeight)
          }
          updateViewerInfo(nextSize)
          _ViewerStatus.updateStatusUI()
        }
      }
      applyServerStateToPreview(state)
      _ViewerStatus.updateAudioIndicators() // Обновляем индикаторы звука при каждом обновлении состояния
      _UISync.syncSpeed(state)
      _UISync.syncSize(state)
      _UISync.syncColors(state)
      _UISync.syncSound(state)
      _UISync.syncPause(state)
      _UISync.syncInfinity(state)
      _UISync.syncDirection(state)
    }
  )
  wsClient.on(WS_MSG.netMetrics, ({ jitterMs }) => {
    applyAdaptiveSmoothing(previewPhysicsEngine, jitterMs)
  })
  wsClient.on(WS_MSG.viewerAudioActivated, (data) => {
    if (globalThis.__current) {
      globalThis.__current.viewerAudioActivated = data.activated
    }
    _ViewerStatus.updateAudioIndicators()
  })
  let fastestAnchorArrival = Infinity
  wsClient.on(WS_MSG.bounceSync, (data) => {
    const engine = previewPhysicsEngine
    if (
      linearPlayback?.hasMotion() ||
      !engine ||
      engine.state.paused ||
      engine.state.seekingCenter
    )
      return

    let elapsed = 0
    if (Number.isFinite(data.timestamp)) {
      const clockOffset = wsClient.getStats().clockOffsetMs
      const apparentAge = Date.now() - data.timestamp
      if (data.clockSynced && clockOffset !== null) {
        elapsed = Math.max(0, apparentAge + clockOffset) / 1000
      } else {
        fastestAnchorArrival = Math.min(fastestAnchorArrival, apparentAge)
        const typicalDelay = Math.max(0, Math.min(20, fastestAnchorArrival))
        elapsed = (apparentAge - fastestAnchorArrival + typicalDelay) / 1000
      }
      if (elapsed > 0.25) return
    }

    if (engine.ball.infinity) {
      if (Number.isFinite(data.phase)) {
        engine._infinityT =
          (data.phase + elapsed * engine.ball.speed * 0.1) % (2 * Math.PI)
      }
      return
    }
    if (data.phase !== undefined) return
    if (!Number.isFinite(data.dirX) || !Number.isFinite(data.dirY)) return
    if (!Number.isFinite(data.x) || !Number.isFinite(data.y)) {
      engine.setDirection(data.dirX, data.dirY)
      return
    }

    const { worldWidth, worldHeight, trackBand, maxSpeed } = engine.options
    const { radius, speed } = engine.ball
    const travel = (speed / 100) * maxSpeed * elapsed
    const minY = trackBand === 'bottom' ? worldHeight / 2 : 0
    const maxY = trackBand === 'top' ? worldHeight / 2 : worldHeight
    const x = projectAnchorAxis(
      data.x,
      data.dirX,
      travel,
      radius,
      worldWidth - radius
    )
    const y = projectAnchorAxis(
      data.y,
      data.dirY,
      travel,
      minY + radius,
      maxY - radius
    )
    engine.setDirection(x.direction, y.direction)
    if (
      Math.hypot(engine.ball.x - x.position, engine.ball.y - y.position) > 12
    ) {
      engine.setPosition(x.position, y.position)
    }
    if (data.side) engine._lastBounceSide = data.side
  })
  wsClient.on('maxReconnectAttemptsReached', () => {
    logger.error('Max reconnect attempts reached')
    _Notifications.showConnectionError()
  })
  wsClient.on('session_timeout', () => {
    previewPhysicsEngine?.setPaused(true)
    setControlsEnabled(false)
    showCriticalError(
      globalThis.i18n?.t('controller.disconnected') || 'Disconnected',
      globalThis.i18n?.t('controller.sessionLost') ||
        'Session expired. Please reload the page.',
      {
        label: globalThis.i18n?.t('desk.retry') || 'Try again',
        callback: () => globalThis.location.reload()
      }
    )
  })
  wsClient.on('session_lost', () => {
    logger.error('Session lost (evicted by server)')
    showCriticalError(
      globalThis.i18n?.t('hint.sessionNotFound') || 'Session expired',
      globalThis.i18n?.t('hint.sessionNotFoundMsg') ||
        'This session has ended. Create a new session to continue.'
    )
  })
}
function projectAnchorAxis(position, direction, travel, min, max) {
  const size = max - min
  if (size <= 0 || direction === 0) return { position, direction }
  const period = 2 * size
  const projected = position - min + direction * travel
  const phase = ((projected % period) + period) % period
  if (phase <= size) return { position: min + phase, direction }
  return { position: min + period - phase, direction: -direction }
}

/**
 * Применяет состояние от viewer/сервера к превью контроллера
 * АРХИТЕКТУРА: Превью в viewer режиме (isViewer: true) следует за состоянием от viewer через WebSocket
 */
function applyServerStateToPreview(state) {
  if (state?.paused === true) _PlayPause.confirmPreviewPause()
  if (state?.motion !== undefined || state?.infinityMotion !== undefined)
    linearPlayback?.setMotion(state.infinityMotion ?? state.motion)
  if (!previewPhysicsEngine || !state) return
  if (
    state.viewerScreenSize &&
    typeof state.viewerScreenSize.width === 'number' &&
    typeof state.viewerScreenSize.height === 'number' &&
    state.viewerScreenSize.width > 0 &&
    state.viewerScreenSize.height > 0
  ) {
    const currentW = previewPhysicsEngine.options.worldWidth
    const currentH = previewPhysicsEngine.options.worldHeight
    if (
      currentW !== state.viewerScreenSize.width ||
      currentH !== state.viewerScreenSize.height
    ) {
      previewPhysicsEngine.setWorldSize(
        state.viewerScreenSize.width,
        state.viewerScreenSize.height
      )
    }
  }
  // First server update after play pressed — snap to server position and unpause.
  // Safe: if user pressed stop, _pendingPlaySync is already cleared in _setPlayPauseState.
  if (previewPhysicsEngine._pendingPlaySync && state.paused === false) {
    previewPhysicsEngine._pendingPlaySync = false
    previewPhysicsEngine._hasReceivedFirstMovingUpdate = true
    if (typeof state.x === 'number' && typeof state.y === 'number') {
      previewPhysicsEngine.ball.x = state.x
      previewPhysicsEngine.ball.y = state.y
      previewPhysicsEngine._prevPos.x = state.x
      previewPhysicsEngine._prevPos.y = state.y
      previewPhysicsEngine._currPos.x = state.x
      previewPhysicsEngine._currPos.y = state.y
    }
    if (state.dirX !== undefined)
      previewPhysicsEngine.state.lastDirection.x = state.dirX
    if (state.dirY !== undefined)
      previewPhysicsEngine.state.lastDirection.y = state.dirY
    if (state.speed !== undefined) previewPhysicsEngine.setSpeed(state.speed)
    previewPhysicsEngine.setPaused(false)
    if (state.colorBall) previewPhysicsEngine.setBallColor(state.colorBall)
    if (state.colorBg) previewPhysicsEngine.setBgColor(state.colorBg)
    isPlaying = true
    _PlayPause.updatePlayPauseButton()
    bbCounters.start()
    return
  }
  if (previewPhysicsEngine.options.clientSimulation) {
    const localCommand = {
      dirX: state.dirX,
      dirY: state.dirY,
      speed: state.speed,
      colorBall: state.colorBall,
      colorBg: state.colorBg,
      radius: state.radius
    }
    if (
      localCommand.dirX !== undefined &&
      localCommand.dirY !== undefined &&
      Math.abs(localCommand.dirX) < 1e-6 &&
      Math.abs(localCommand.dirY) < 1e-6
    ) {
      delete localCommand.dirX
      delete localCommand.dirY
    }
    // CLIENT-SIDE AUTHORITY: Parameter-based sync filter (identical to viewer.js).
    // Near walls (immunity zone) or when already in sync by velocity, we ignore x/y.
    const isMoving =
      !previewPhysicsEngine.state.paused && !previewPhysicsEngine.state.stopping
    if (
      isMoving &&
      typeof state.x === 'number' &&
      typeof state.y === 'number'
    ) {
      const serverVx = state.vx
      const serverVy = state.vy
      if (typeof serverVx === 'number' && typeof serverVy === 'number') {
        const velDx = Math.abs(serverVx - previewPhysicsEngine.ball.vx)
        const velDy = Math.abs(serverVy - previewPhysicsEngine.ball.vy)
        const velocitiesMatch = velDx < 10 && velDy < 10
        const posDrift = Math.hypot(
          state.x - previewPhysicsEngine.ball.x,
          state.y - previewPhysicsEngine.ball.y
        )
        const driftThreshold =
          previewPhysicsEngine.options.smoothing?.driftThresholdPx || 100
        const isNearWall = previewPhysicsEngine._isNearWall()

        // VECTOR GUARDING: If client and server disagree on direction near a wall,
        // the client MUST remain authoritative.
        const directionMismatchX = serverVx * previewPhysicsEngine.ball.vx < 0
        const directionMismatchY = serverVy * previewPhysicsEngine.ball.vy < 0
        const isMismatched = directionMismatchX || directionMismatchY

        if (
          isNearWall ||
          isMismatched ||
          (velocitiesMatch && posDrift < driftThreshold)
        ) {
          // Drop coordinate fields to prevent jitter
          delete localCommand.x
          delete localCommand.y

          // Also ignore direction from server if we are mismatched or near wall
          if (isNearWall || isMismatched) {
            delete localCommand.lastDirection
            delete localCommand.dirX
            delete localCommand.dirY
            delete localCommand.vx
            delete localCommand.vy
          }
        }
      }
    }

    previewPhysicsEngine.applyCommand(localCommand)
    // Store server position for drift correction (same mechanism as viewer)
    if (
      typeof state.x === 'number' &&
      typeof state.y === 'number' &&
      !previewPhysicsEngine.state.paused
    ) {
      // First update after play: hard-snap to server position to start in sync
      if (!previewPhysicsEngine._hasReceivedFirstMovingUpdate) {
        previewPhysicsEngine._hasReceivedFirstMovingUpdate = true
        previewPhysicsEngine.ball.x = state.x
        previewPhysicsEngine.ball.y = state.y
        previewPhysicsEngine._prevPos.x = state.x
        previewPhysicsEngine._prevPos.y = state.y
        previewPhysicsEngine._currPos.x = state.x
        previewPhysicsEngine._currPos.y = state.y
      } else {
        // Store server position for drift correction — include vx/vy so the
        // velocity guard in _checkDriftCorrection works correctly
        previewPhysicsEngine._lastServerPos = {
          x: state.x,
          y: state.y,
          vx: state.vx,
          vy: state.vy,
          ts: performance.now(),
          serverTime: state.serverTimestamp || Date.now()
        }
      }
    }
  } else {
    previewPhysicsEngine.applyCommand(state)
  }
  const pausedState = previewPhysicsEngine.options.clientSimulation
    ? previewPhysicsEngine.state.paused
    : state.paused
  // Apply paused state from server only when it changes AND user hasn't recently toggled play/pause.
  // Without the timestamp guard, server's delayed response overrides user's stop action (double-space bug).
  if (
    typeof state.paused === 'boolean' &&
    previewPhysicsEngine.state.paused !== state.paused &&
    performance.now() >= (globalThis.__ignoreServerPausedUntilTs ?? 0)
  ) {
    previewPhysicsEngine.setPaused(state.paused)
    // Reset first-update flag on pause so next play starts with hard-snap
    if (state.paused) {
      previewPhysicsEngine._hasReceivedFirstMovingUpdate = false
    }
  }
  if (
    typeof pausedState === 'boolean' &&
    performance.now() >= (globalThis.__ignoreServerPausedUntilTs ?? 0)
  ) {
    // Sync isPlaying with server state (only when user hasn't recently toggled)
    const newIsPlaying = !state.paused
    if (isPlaying !== newIsPlaying) {
      isPlaying = newIsPlaying
      _PlayPause.updatePlayPauseButton()
      // Show notification when viewer toggles play/pause (no title, just message)
      // A manual positioning command also starts playback on the server.
      const manualStart =
        newIsPlaying && getCurrentDirectionMode() === 'brainspotting'
      if (!globalThis.__suppressPauseNotification && !manualStart) {
        const _t = (k, fallback) => globalThis.i18n?.t(k) || fallback
        if (state.paused) {
          globalThis.notificationSystem?.info(
            '',
            _t('controller.viewerStopped', 'Viewer stopped')
          )
        } else {
          globalThis.notificationSystem?.info(
            '',
            _t('controller.viewerStarted', 'Viewer started')
          )
        }
      }
    }
    if (state.paused) {
      bbCounters.stop(false)
    } else {
      bbCounters.start()
    }
  }
  if (lastServerState) {
    detectAndCountBounceFromServer(lastServerState, state)
  }
}
/**
 * Улучшенный рендер-цикл с линейной интерполяцией (accumulator-based alpha).
 * Physics engine runs at 60Hz tick rate; renderer interpolates between
 * _prevPos and _currPos using the accumulator fraction for smooth motion.
 */
let drawMini
let lastIdleDraw = 0
function renderPreviewLoop(timestamp) {
  bbCounters.tick(timestamp)
  if (!previewPhysicsEngine || !globalThis.__previewRenderer) {
    requestAnimationFrame(renderPreviewLoop)
    return
  }
  // Drive physics from rAF using real elapsed time — eliminates jitter caused by
  // running physics on a separate setInterval. When fullscreen is active,
  // BallRenderer.start() drives physics; skip here to avoid double-stepping.
  if (!isPreviewFullscreen) {
    if (_previewRafLast > 0) {
      const dt = Math.min(timestamp - _previewRafLast, 50) / 1000
      previewPhysicsEngine.update(dt)
    }
    _previewRafLast = timestamp
  } else {
    // Reset so there's no dt spike when exiting fullscreen
    _previewRafLast = 0
  }
  // Pause is set before the animated return to center has finished.
  const { paused, stopping, seekingCenter } = previewPhysicsEngine.state
  const atRest = !isPreviewFullscreen && paused && !stopping && !seekingCenter
  if (atRest && lastIdleDraw && timestamp - lastIdleDraw < 80) {
    requestAnimationFrame(renderPreviewLoop)
    return
  }
  lastIdleDraw = atRest ? timestamp : 0
  const alpha = previewPhysicsEngine.getInterpolationAlpha
    ? previewPhysicsEngine.getInterpolationAlpha()
    : 1
  const interpolatedState = previewPhysicsEngine.getInterpolatedBall(alpha)
  const stateToRender = getScaledState(interpolatedState)
  globalThis.__previewRenderer?.drawFrame(stateToRender)
  drawMini?.()
  if (document.hidden) {
    setTimeout(() => requestAnimationFrame(renderPreviewLoop), hiddenThrottleMs)
  } else {
    requestAnimationFrame(renderPreviewLoop)
  }
}
/**
 * Обновление статуса соединения
 */
function updateConnectionStatus(isConnected) {
  const wsStatus = document.getElementById('wsStatus')
  if (wsStatus) {
    wsStatus.className = isConnected
      ? 'status-indicator connected'
      : 'status-indicator disconnected'
    wsStatus.textContent = isConnected
      ? globalThis.i18n?.t('controller.connected') || 'Connected'
      : globalThis.i18n?.t('controller.disconnected') || 'Disconnected'
  }
}
/**
 * Создание логгера для модуля
 */
function createLogger(moduleName) {
  return {
    info: () => {},
    success: () => {},
    warning: () => {},
    error: (message, data) => {
      if (data?.type === 'connection_closed' || message.includes('соединение'))
        return
      console.error(`[${moduleName}] ${message}`, data || '')
    }
  }
}
// (brainspotting drag functions extracted to application/controller/brainspotting-drag.js)

function syncUIWithState(ballState) {
  try {
    _UISync.syncAll(ballState)
  } catch (err) {
    debugWarn('Error in syncUIWithState:', err)
  }
}
let _controllerAudioManager = null
function _initializeControllerAudio() {
  const monitorCheckbox = document.getElementById('controllerMonitorCheckbox')
  const volumeSlider = document.getElementById('controllerVolumeSlider')
  const volumeValue = document.getElementById('controllerVolumeValue')
  const volumeControl = document.getElementById('controllerVolumeControl')
  if (!monitorCheckbox) return

  monitorCheckbox.addEventListener('change', (e) => {
    const enabled = e.target.checked
    if (enabled) {
      if (!_controllerAudioManager && typeof AudioManager !== 'undefined') {
        _controllerAudioManager = new AudioManager()
        _controllerAudioManager.init(true)
        _controllerAudioManager.setVolume((volumeSlider?.value ?? 50) / 100)
        _controllerAudioManager.setSoundType(
          lastServerState?.soundType || 'soft'
        )
      } else if (_controllerAudioManager) {
        _controllerAudioManager.init()
      }
      if (_controllerAudioManager) _controllerAudioManager.setEnabled(true)
      if (volumeControl) {
        volumeControl.style.opacity = '1'
        volumeControl.style.pointerEvents = 'auto'
      }
    } else {
      if (_controllerAudioManager) _controllerAudioManager.setEnabled(false)
      if (volumeControl) {
        volumeControl.style.opacity = '0.5'
        volumeControl.style.pointerEvents = 'none'
      }
    }
  })

  if (volumeSlider) {
    volumeSlider.addEventListener('input', () => {
      if (volumeValue) volumeValue.textContent = `${volumeSlider.value}%`
      if (_controllerAudioManager)
        _controllerAudioManager.setVolume(volumeSlider.value / 100)
    })
  }

  // Play sound on bounce when monitoring is active
  globalThis.addEventListener('bb_bounce', ({ detail }) => {
    if (
      !_controllerAudioManager?.enabled ||
      !wsClient?.canPlayBounce ||
      previewPhysicsEngine?.state.paused
    )
      return
    const soundType = lastServerState?.soundType || 'soft'
    if (_controllerAudioManager.soundType !== soundType) {
      _controllerAudioManager.setSoundType(soundType)
    }
    _controllerAudioManager.playTick(undefined, detail?.side)
  })
}
function initializeComponents() {
  _UIControls.initializeComponents({
    onSpeedChange: updateSpeed,
    onBallColorChange: setBallColor,
    onBgColorChange: setBackgroundColor,
    onSizeChange: setBallSize,
    onSoundEnabledChange: setSoundEnabled,
    onSoundTypeChange: setSoundType,
    getLastServerState: () => lastServerState,
    updateAudioIndicators: _ViewerStatus.updateAudioIndicators,
    updateDirectionDisplay
  })
  _initializeControllerAudio()
  // Lock controls until viewer connects (updateViewerStatusUI will unlock when ready)
  setControlsEnabled(false)
  updateDirectionButtons()
  globalThis.i18n.ready(() => updateDirectionDisplay())
  globalThis.addEventListener('i18nLanguageChanged', () => {
    updateDirectionDisplay()
    const { viewerConnected, viewerScreenSize } = globalThis.__current
    if (viewerConnected && viewerScreenSize?.width > 0) {
      updateViewerInfo(viewerScreenSize)
    } else if (_waitingTimerInterval) {
      startWaitingTimer()
    }
  })
}
function setControlsEnabled(enabled) {
  const main = document.querySelector('main.wrap')
  if (!main) return
  main.classList.toggle('controls-locked', !enabled)
  // A reconnected client can report its dimensions after its presence.
  const size = globalThis.__current?.viewerScreenSize
  const canPlay = enabled && size?.width > 0 && size?.height > 0
  for (const button of main.querySelectorAll(
    '#playPauseBtn, #fsPlayPauseBtn'
  )) {
    button.disabled = !canPlay
  }
  main.querySelector('.session-reset-btn').disabled = !enabled
  for (const control of main.querySelectorAll(
    '.controls-card, .fs-reset-btn, .fs-btn-grid, .fs-control-group, .fs-slider-group'
  )) {
    control.inert = !enabled
  }
}
function safeSend(type, payload) {
  try {
    if (typeof wsClient?.send === 'function') {
      const result = wsClient.send(type, payload)
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          if (err.message === 'Session not found') {
            const msg =
              globalThis.i18n?.t('controller.sessionLost') ||
              'Session expired. Please reload the page.'
            showNotification(msg, 'error')
          }
        })
      }
    }
  } catch {
    // Silently ignore errors in speed update
  }
}
// (settings functions extracted to application/controller/settings.js)

async function initializePreview() {
  showWaitingForViewer()
  const previewWrap = document.getElementById('previewWrap')
  if (previewWrap) {
    previewWrap.style.display = 'block'
  }
  const canvas = document.getElementById('preview')
  if (!canvas) {
    return
  }
  // Default drawing buffer: 500x250 (2:1) — explicit style to prevent CSS stretching.
  // When viewer connects, buffer is resized to match viewer's actual dimensions.
  canvas.width = 500
  canvas.height = 250
  canvas.style.width = '500px'
  canvas.style.height = '250px'
  try {
    previewPhysicsEngine = new PhysicsEngine({
      sessionId: 'preview',
      isViewer: true, // Preview follows viewer physics (local simulation + drift correction)
      clientSimulation: true // Use client-side physics like viewer for smooth motion
    })
    linearPlayback = attachLinearPlayback(
      previewPhysicsEngine,
      () => wsClient?.serverNow() ?? Date.now(),
      (side) => dispatchBounceEvent(side, previewPhysicsEngine.ball),
      50,
      attachLinearPlayback.PLAYOUT_MS
    )
    try {
      globalThis.__previewPhysics = previewPhysicsEngine
    } catch (err) {
      debugWarn('Unable to export preview physics engine:', err)
    }
    previewPhysicsEngine.setPaused(true)
    globalThis.addEventListener('bb_bounce', () => bbCounters.onBounce())
    if (globalThis.BBConfig?.smoothing) {
      previewPhysicsEngine.setSmoothingOptions(globalThis.BBConfig.smoothing)
    }
    if (physicsInterval) clearInterval(physicsInterval)
    physicsInterval = null // Physics now driven by renderPreviewLoop rAF
    _previewRafLast = 0
    requestAnimationFrame(renderPreviewLoop)
    globalThis.__previewRenderer = new BallRenderer(
      canvas,
      previewPhysicsEngine,
      {
        localPhysics: true, // Use accumulator-based alpha for smoother interpolation
        preserveWorldSize: true // Preview canvas ≠ viewer world; prevent canvas resize from overwriting world size
      }
    )
    globalThis.__previewCanvas = canvas
    const canvasWidth = canvas.width
    const canvasHeight = canvas.height
    if (
      globalThis.__current.viewerScreenSize &&
      globalThis.__current.viewerScreenSize.width > 0
    ) {
      previewPhysicsEngine.setWorldSize(
        globalThis.__current.viewerScreenSize.width,
        globalThis.__current.viewerScreenSize.height
      )
      const viewerCenterX = globalThis.__current.viewerScreenSize.width / 2
      const viewerCenterY = globalThis.__current.viewerScreenSize.height / 2
      previewPhysicsEngine.setPosition(viewerCenterX, viewerCenterY)
      previewPhysicsEngine.setVelocity(0, 0)
    } else {
      previewPhysicsEngine.setWorldSize(canvasWidth, canvasHeight)
      previewPhysicsEngine.setPosition(canvasWidth / 2, canvasHeight / 2)
      previewPhysicsEngine.setVelocity(0, 0)
    }
  } catch {
    // Silently ignore canvas size errors
  }
}
function showWaitingForViewer() {
  const viewerInfo = document.getElementById('viewerInfo')
  if (viewerInfo) {
    viewerInfo.classList.remove('hidden')
  }
  // Start elapsed timer — counts seconds since session creation
  startWaitingTimer()
  // Compact preview while waiting for viewer — 500x250 with smaller ball
  const canvas = document.getElementById('preview')
  if (canvas) {
    canvas.width = 500
    canvas.height = 250
    canvas.style.width = '500px'
    canvas.style.height = '250px'
    if (previewPhysicsEngine) {
      previewPhysicsEngine.setWorldSize(500, 250)
      previewPhysicsEngine.setPosition(250, 125)
      previewPhysicsEngine.setVelocity(0, 0)
      previewPhysicsEngine.setPaused(true)
      if (previewPhysicsEngine.ball) {
        previewPhysicsEngine.ball.radius = 12
      }
    }
  }
}
function hideWaitingForViewer() {
  stopWaitingTimer()
  const viewerInfo = document.getElementById('viewerInfo')
  if (viewerInfo) {
    viewerInfo.classList.add('hidden')
  }
}
/**
 * Start elapsed timer showing how long controller has been waiting for viewer.
 */
function startWaitingTimer() {
  stopWaitingTimer()
  const startTs = globalThis.__current?.sessionCreatedAt || Date.now()
  if (!globalThis.__current) globalThis.__current = {}
  globalThis.__current.sessionCreatedAt = startTs

  function tick() {
    const elapsed = Math.floor((Date.now() - startTs) / 1000)
    const min = Math.floor(elapsed / 60)
    const sec = elapsed % 60
    const timeStr = min + ':' + (sec < 10 ? '0' : '') + sec
    const base =
      globalThis.i18n?.t('controller.waitingForViewerConnection') ||
      'Waiting for viewer connection'
    const viewerInfo = document.getElementById('viewerInfo')
    if (viewerInfo) {
      viewerInfo.textContent = base + ' — ' + timeStr
    }
  }
  tick()
  _waitingTimerInterval = setInterval(tick, 1000)
}
function stopWaitingTimer() {
  if (_waitingTimerInterval) {
    clearInterval(_waitingTimerInterval)
    _waitingTimerInterval = null
  }
}
/**
 * Пересчитывает и применяет диагональное направление при изменении размера экрана
 * Центрирует мяч и возобновляет движение с новым направлением от центра
 */
function recalculateDiagonalDirectionIfNeeded() {
  if (!isDiagonalMode()) {
    return
  }
  const directionVector = recalculateDiagonalDirection()
  if (!directionVector) {
    return
  }
  const { dirX, dirY } = directionVector
  if (isPlaying) {
    safeSend(WS_MSG.controllerUpdate, {
      paused: true,
      returnToCenter: true
    })
    setTimeout(() => {
      safeSend(WS_MSG.controllerUpdate, {
        paused: false,
        dirX,
        dirY
      })
    }, 200)
  } else {
    safeSend(WS_MSG.controllerUpdate, {
      dirX,
      dirY
    })
  }
}
function updatePreviewSize(viewerScreenSize) {
  if (canUpdatePreview(viewerScreenSize)) {
    const canvas = document.getElementById('preview')
    if (!canvas) return
    const { previewWidth, previewHeight } = calculatePreviewDimensions(
      canvas,
      viewerScreenSize
    )
    setCanvasDimensions(canvas, previewWidth, previewHeight)
    updatePhysicsEngineWorldSize(viewerScreenSize)
    recalculateDiagonalDirectionIfNeeded()
    updateViewerInfo(viewerScreenSize)
  } else {
    showWaitingForViewer()
    centerBallInViewer()
  }
}
function canUpdatePreview(viewerScreenSize) {
  const isReady =
    viewerScreenSize && globalThis.__previewRenderer && previewPhysicsEngine
  return Boolean(isReady)
}
function calculatePreviewDimensions(canvas, viewerScreenSize) {
  const container = canvas.parentElement
  const containerRect = container.getBoundingClientRect()
  const maxWidth = Math.min(containerRect.width - 40, 500)
  const maxHeight = Math.min(400, maxWidth * 0.75)
  const viewerRatio = viewerScreenSize.width / viewerScreenSize.height
  let previewWidth = maxWidth
  let previewHeight = previewWidth / viewerRatio
  if (previewHeight > maxHeight) {
    previewHeight = maxHeight
    previewWidth = previewHeight * viewerRatio
  }
  return { previewWidth, previewHeight }
}
function setCanvasDimensions(canvas, previewWidth, previewHeight) {
  canvas.width = previewWidth
  canvas.height = previewHeight
  canvas.style.width = canvas.width + 'px'
  canvas.style.height = canvas.height + 'px'
}
function updatePhysicsEngineWorldSize(viewerScreenSize) {
  if (
    previewPhysicsEngine &&
    viewerScreenSize &&
    typeof viewerScreenSize.width === 'number' &&
    typeof viewerScreenSize.height === 'number'
  ) {
    previewPhysicsEngine.setWorldSize(
      viewerScreenSize.width,
      viewerScreenSize.height
    )
  }
}
function centerBallInViewer() {
  if (!previewPhysicsEngine) return
  if (globalThis.__current?.viewerScreenSize?.width > 0) {
    const viewerCenterX = globalThis.__current.viewerScreenSize.width / 2
    const viewerCenterY = globalThis.__current.viewerScreenSize.height / 2
    previewPhysicsEngine.setPosition(viewerCenterX, viewerCenterY)
    previewPhysicsEngine.setVelocity(0, 0)
  } else if (isPreviewFullscreen && previewFsCanvas) {
    const centerX = previewFsCanvas.width / 2
    const centerY = previewFsCanvas.height / 2
    previewPhysicsEngine.setPosition(centerX, centerY)
    previewPhysicsEngine.setVelocity(0, 0)
  } else if (globalThis.__previewCanvas) {
    // Ensure canvas has valid dimensions before centering
    const canvas = globalThis.__previewCanvas
    const width = canvas.width || 500
    const height = canvas.height || 375
    previewPhysicsEngine.setPosition(width / 2, height / 2)
    previewPhysicsEngine.setVelocity(0, 0)
  }
}
function updateViewerInfo(viewerScreenSize) {
  const viewerInfo = document.getElementById('viewerInfo')
  if (viewerInfo) {
    const label = globalThis.i18n?.t('controller.viewerSize') || 'Viewer'
    viewerInfo.textContent = `${label}: ${viewerScreenSize.width}×${viewerScreenSize.height}`
    viewerInfo.classList.remove('hidden')
  }
}
/**
 * @private
 * Handles the direction change logic when the session is active.
 * It smoothly transitions by pausing, centering, and then resuming with the new direction.
 * @param {number} dirX - The new X direction component.
 * @param {number} dirY - The new Y direction component.
 */
let directionRestartTimer = null

function cancelDirectionRestart() {
  clearTimeout(directionRestartTimer)
  directionRestartTimer = null
  globalThis.__suppressPauseNotification = false
}

function _applyDirectionChangeWhenPlaying(dirX, dirY, settings) {
  // Suppress "Viewer stopped/started" notifications during direction change pause cycle
  globalThis.__suppressPauseNotification = true
  safeSend(WS_MSG.controllerUpdate, {
    paused: true,
    returnToCenter: true
  })
  if (previewPhysicsEngine) {
    // Center first, then pause — setPosition cancels seekingCenter so
    // the manual centering won't be overridden by the animation
    centerBallInViewer()
    previewPhysicsEngine.setPaused(true)
  }
  // 400ms: enough for server to process + broadcast + viewer to receive & center
  directionRestartTimer = setTimeout(() => {
    directionRestartTimer = null
    if (!globalThis.__current?.viewerConnected) {
      globalThis.__suppressPauseNotification = false
      return
    }
    safeSend(WS_MSG.controllerUpdate, {
      ...settings,
      paused: false,
      dirX,
      dirY,
      infinity: false,
      brainspotting: false
    })
    if (previewPhysicsEngine) {
      previewPhysicsEngine.setDirection(dirX, dirY)
      previewPhysicsEngine.setPaused(false)
    }
    // Allow pause notifications again after the resume broadcast is received
    setTimeout(() => {
      globalThis.__suppressPauseNotification = false
    }, 600)
  }, 400)
}
/**
 * @private
 * Handles the direction change logic when the session is paused.
 * It updates the direction on the server without starting the movement.
 * @param {number} dirX - The new X direction component.
 * @param {number} dirY - The new Y direction component.
 */
function _applyDirectionChangeWhenPaused(dirX, dirY, settings) {
  safeSend(WS_MSG.controllerUpdate, {
    ...settings,
    dirX,
    dirY,
    infinity: false,
    brainspotting: false
  })
}
/**
 * Устанавливает направление движения шарика.
 * @param {string} directionMode - Режим направления для установки.
 */
function setDirection(directionMode, settings = {}) {
  if (!directionMode) return
  // Во время инициализации просто обновляем локальное состояние
  if (globalThis.__current?.isInitializing) {
    return
  }
  const restartPending = directionRestartTimer !== null
  if (restartPending) cancelDirectionRestart()
  try {
    // Exit infinity or brainspotting mode when switching to a different direction
    const exitingSpecialMode =
      (lastServerState?.infinity && directionMode !== 'infinity') ||
      (lastServerState?.brainspotting && directionMode !== 'brainspotting')
    if (exitingSpecialMode) {
      if (previewPhysicsEngine) {
        previewPhysicsEngine.ball.infinity = false
        previewPhysicsEngine._infinityT = 0
        previewPhysicsEngine.ball.brainspotting = false
      }
      if (lastServerState) {
        lastServerState.infinity = false
        lastServerState.brainspotting = false
      }
      disableBrainspottingDrag()
    }

    if (directionMode === 'infinity') {
      setCurrentDirectionMode('infinity')
      __ignoreServerDirectionUntilTs = performance.now() + 1500
      if (previewPhysicsEngine) {
        previewPhysicsEngine.ball.infinity = true
        previewPhysicsEngine._infinityT = 0
      }
      // Track infinity mode usage
      try {
        globalThis.dispatchEvent(
          new CustomEvent('bb_metrika_feature_used', {
            detail: { feature: 'infinity', action: 'enable' }
          })
        )
      } catch (_) {
        /* noop */
      }
      if (lastServerState) {
        lastServerState.infinity = true
        lastServerState.dirX = 0
        lastServerState.dirY = 0
      }
      updateDirectionButtons()
      updateDirectionDisplay(0, 0)
      safeSend(WS_MSG.controllerUpdate, {
        ...settings,
        ...(restartPending ? { paused: false } : {}),
        infinity: true,
        dirX: 0,
        dirY: 0
      })
      return
    }

    if (directionMode === 'brainspotting') {
      setCurrentDirectionMode('brainspotting')
      __ignoreServerDirectionUntilTs = performance.now() + 1500
      if (previewPhysicsEngine) {
        previewPhysicsEngine.ball.brainspotting = true
        previewPhysicsEngine.ball.infinity = false
      }
      try {
        globalThis.dispatchEvent(
          new CustomEvent('bb_metrika_feature_used', {
            detail: { feature: 'brainspotting', action: 'enable' }
          })
        )
      } catch (_) {
        /* noop */
      }
      if (lastServerState) {
        lastServerState.brainspotting = true
        lastServerState.infinity = false
      }
      updateDirectionButtons()
      updateDirectionDisplay(0, 0)
      safeSend(WS_MSG.controllerUpdate, {
        ...settings,
        brainspotting: true,
        infinity: false,
        paused: false
      })
      // Enable mouse/touch drag on preview canvas for manual ball positioning
      enableBrainspottingDrag()
      return
    }

    const directionVector = getDirectionVector(directionMode)
    if (!directionVector) return
    const { dirX, dirY } = directionVector
    setDirectionState(dirX, dirY)
    setCurrentDirectionMode(directionMode)
    __ignoreServerDirectionUntilTs = performance.now() + 1500
    if (isPlaying || restartPending) {
      _applyDirectionChangeWhenPlaying(dirX, dirY, settings)
    } else {
      if (previewPhysicsEngine) {
        previewPhysicsEngine.setDirection(dirX, dirY)
      }
      _applyDirectionChangeWhenPaused(dirX, dirY, settings)
    }
    updateDirectionButtons()
    updateDirectionDisplay(dirX, dirY)
    try {
      globalThis.dispatchEvent(
        new CustomEvent('bb_metrika_settings_changed', {
          detail: { setting: 'direction', value: directionMode }
        })
      )
    } catch (e) {
      void e
    }
  } catch (error) {
    console.error('Ошибка установки направления:', error)
  }
}
// (settings functions extracted to application/controller/settings.js)
// (direction UI functions extracted to application/controller/direction-ui.js)

function _setPlayPauseState(shouldPlay) {
  if (!shouldPlay) cancelDirectionRestart()
  const result = _PlayPause.setPlayPauseState(shouldPlay)
  isPlaying = _PlayPause.getIsPlaying()
  globalThis.isPlaying = isPlaying
  return result
}

function togglePlayPause() {
  _setPlayPauseState(
    directionRestartTimer === null && !_PlayPause.getIsPlaying()
  )
}

function _normalizeCoordinate(coord, fallback) {
  return typeof coord === 'number' && Number.isFinite(coord) ? coord : fallback
}
/**
 * Масштабирует состояние мяча из координат вьювера в координаты превью.
 * @param {object} state - Состояние мяча для масштабирования.
 * @returns {object} - Масштабированное состояние.
 */
function getScaledState(state) {
  const targetCanvas =
    isPreviewFullscreen && previewFsCanvas
      ? previewFsCanvas
      : globalThis.__previewCanvas

  const canScale =
    globalThis.__current.viewerScreenSize && targetCanvas && state
  if (canScale) {
    const viewerSize = globalThis.__current.viewerScreenSize
    const previewSize = {
      width: targetCanvas.width,
      height: targetCanvas.height
    }
    if (viewerSize.width > 0 && viewerSize.height > 0) {
      const scaleX = previewSize.width / viewerSize.width
      const scaleY = previewSize.height / viewerSize.height
      const scaleRadius = Math.min(scaleX, scaleY)
      const scaledState = { ...state }
      const rawX = _normalizeCoordinate(state.x, viewerSize.width / 2)
      const rawY = _normalizeCoordinate(state.y, viewerSize.height / 2)
      scaledState.x = rawX * scaleX
      scaledState.y = rawY * scaleY
      if (typeof scaledState.radius === 'number') {
        scaledState.radius *= scaleRadius
      }
      return scaledState
    }
  }
  return state
}
function openPreviewFullscreen() {
  _Fullscreen.openPreviewFullscreen()
  isPreviewFullscreen = _Fullscreen.isFullscreenActive()
}
function closePreviewFullscreen() {
  _Fullscreen.closePreviewFullscreen()
  isPreviewFullscreen = _Fullscreen.isFullscreenActive()
}
function resizePreviewFullscreen() {
  _Fullscreen.resizePreviewFullscreen()
}
function resetSession() {
  try {
    bbCounters.resetAll()
    if (isPlaying) {
      _setPlayPauseState(false)
    }
    safeSend(WS_MSG.controllerUpdate, {
      paused: true,
      returnToCenter: true
    })
    setDirection('horizontal')
    showNotification(
      globalThis.i18n?.t('controller.sessionReset') || 'Session reset',
      'info'
    )
  } catch (error) {
    console.error('Session reset error:', error)
    showNotification(
      globalThis.i18n?.t('controller.sessionResetError') ||
        'Error resetting session',
      'error'
    )
  }
}
/**
 * Единая система подсказок контроллера: tip про ссылки + hotkeys.
 * Использует общий компонент HintBanner (public/js/ui/hint-banner.js).
 */
function initHintSystem() {
  if (typeof globalThis.HintBanner !== 'function') return
  // i18n подгружает переводы асинхронно (fetch /locales/<lang>/common.json).
  // Пока не готов — t() возвращает ключ вместо текста, ждём события i18nReady.
  if (!globalThis.i18n?.isReady) {
    globalThis.addEventListener('i18nReady', initHintSystem, { once: true })
    return
  }
  const t = (key, fallback) => globalThis.i18n?.t(key) || fallback

  const hkContainer = document.getElementById('hotkeysHintContainer')
  if (hkContainer) {
    const hotkeysHtml =
      '<kbd>Space</kbd> ' +
      t('controller.hotkeySpaceAction', '— Start/Stop') +
      ' &nbsp;·&nbsp; <kbd>F</kbd> ' +
      t('controller.hotkeyFAction', '— Fullscreen') +
      ' &nbsp;·&nbsp; <kbd>↑↓←→</kbd> ' +
      t('controller.hotkeyArrowsAction', '— Direction')
    new globalThis.HintBanner({
      container: hkContainer,
      type: 'info',
      icon: '⌨️',
      title: t('controller.hotkeysTitle', 'Hotkeys'),
      message: hotkeysHtml,
      dismissKey: 'bb_hotkeys_hint_dismissed',
      closeLabel: t('hint.close', 'Close hint')
    }).show()
  }
}
// (notification & warning functions extracted to application/controller/notifications.js)

// Экспорт функций в глобальную область видимости для доступа из HTML onclick
globalThis.togglePlayPause = togglePlayPause
globalThis.setDirection = setDirection
globalThis.updateSpeed = updateSpeed
globalThis.setBallColor = setBallColor
globalThis.setBallSize = setBallSize
globalThis.setBackgroundColor = setBackgroundColor
globalThis.resetSession = resetSession
globalThis.setSoundEnabled = setSoundEnabled
globalThis.setSoundType = setSoundType
globalThis.setBallSizeMultiplier = setBallSizeMultiplier
globalThis.showViewerNotConnectedWarning = showViewerNotConnectedWarning
globalThis.showViewerSizeNotReadyWarning = showViewerSizeNotReadyWarning
globalThis.showNotification = showNotification
globalThis.safeSend = safeSend
globalThis.requireViewerConnection = requireViewerConnection
globalThis.reinitializeViewerConnectionWarnings = initViewerConnectionWarnings
globalThis.toggleDebugOverlay = toggleDebugOverlay
globalThis.setIllustration = setIllustration
globalThis.applyCustomIllustration = applyCustomIllustration
globalThis.switchIllusTab = switchIllusTab
globalThis.setTrackBand = setTrackBand

// Инициализация обработчиков предупреждений после загрузки DOM
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initViewerConnectionWarnings)
} else {
  initViewerConnectionWarnings()
}

module.exports = { initializeController }
