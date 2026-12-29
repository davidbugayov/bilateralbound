'use strict'
/**
 * Fullscreen - Управление полноэкранным режимом превью
 * @module application/controller/fullscreen
 */
/* global BallRenderer, debugError, debugWarn */

const {
  updateFullscreenStatus: updateFullscreenViewerStatus
} = require('./viewer-status')

let _isPreviewFullscreen = false
let _previewFsCanvas = null
let _previewFsRenderer = null
let _fsPanelHideTimer = null
const _fsPanelDrag = { offsetX: 0, offsetY: 0 }
let _fsListenersAdded = false
let _callbacks = {
  getPreviewPhysicsEngine: () => null,
  centerBallInViewer: () => {},
  setDirection: () => {},
  togglePlayPause: () => {},
  getIsPlaying: () => false,
  getComponents: () => ({}),
  calculatePreviewDimensions: () => ({
    previewWidth: 500,
    previewHeight: 250
  }),
  setCanvasDimensions: () => {},
  syncFsPlayPauseButton: () => {},
  buildViewerUrl: (sid) => `${globalThis.location.origin}/s/${sid}`
}
/**
 * Инициализация модуля
 */
function initFullscreen(canvas, callbacks) {
  _previewFsCanvas = canvas
  if (callbacks) {
    _callbacks = { ..._callbacks, ...callbacks }
  }
}
/**
 * Инициализация fullscreen рендерера
 */
function _initializeFullscreenRenderer() {
  try {
    const previewPhysicsEngine = _callbacks.getPreviewPhysicsEngine()
    if (!previewPhysicsEngine) return
    if (_previewFsRenderer) {
      _previewFsRenderer.setPhysicsEngine(previewPhysicsEngine)
    } else {
      _previewFsRenderer = new BallRenderer(
        _previewFsCanvas,
        previewPhysicsEngine,
        {
          localPhysics: false,
          preserveWorldSize: true // Fullscreen canvas ≠ viewer world; prevent canvas resize from overwriting world size
        }
      )
    }
    _previewFsRenderer.start()
  } catch (err) {
    if (typeof debugError === 'function')
      debugError('Error initializing fullscreen preview:', err)
  }
}
/**
 * Открыть полноэкранный режим
 */
function openPreviewFullscreen() {
  const overlay = document.getElementById('previewOverlay')
  if (!overlay || !_previewFsCanvas || _isPreviewFullscreen) return
  const currentUrl = globalThis.location.href
  const fullscreenUrl = currentUrl.split('#')[0] + '#fullscreen-preview'
  history.pushState(
    { fullscreen: true, returnUrl: currentUrl },
    '',
    fullscreenUrl
  )
  overlay.style.display = 'block'
  overlay.classList.remove('hidden')
  for (const sibling of overlay.parentElement.children) {
    if (sibling !== overlay && !sibling.inert) {
      sibling.inert = true
      sibling.dataset.fsInert = ''
    }
  }
  document
    .getElementById('exitPreviewFullscreenBtn')
    .focus({ preventScroll: true })
  _isPreviewFullscreen = true
  document.body.classList.add('fullscreen-active')
  // Track fullscreen usage
  try {
    globalThis.dispatchEvent(
      new CustomEvent('bb_metrika_feature_used', {
        detail: { feature: 'fullscreen', action: 'open' }
      })
    )
  } catch (e) {
    void e
  }
  _initializeFullscreenRenderer()
  resizePreviewFullscreen()
  setupFsPanelAutoHide()
  setupFsPanelDrag()
  setupFullscreenGestures()
  _fsListenersAdded = true
  if (typeof _callbacks.syncFsPlayPauseButton === 'function') {
    _callbacks.syncFsPlayPauseButton()
  } else {
    syncFsPlayPauseButton()
  }
  wireFullscreenControls()
  fillFsSessionInfo()
  if (!globalThis.__current?.viewerConnected) {
    _callbacks.centerBallInViewer()
  }
}
/**
 * Закрыть полноэкранный режим
 */
function closePreviewFullscreen() {
  const overlay = document.getElementById('previewOverlay')
  if (!overlay) return
  const currentUrl = globalThis.location.href
  const baseUrl = currentUrl.split('#')[0]
  history.replaceState(null, '', baseUrl)
  clearTimeout(_fsPanelHideTimer)
  _previewFsRenderer?.stop()
  overlay.style.display = 'none'
  overlay.classList.add('hidden')
  for (const sibling of document.querySelectorAll('[data-fs-inert]')) {
    sibling.inert = false
    delete sibling.dataset.fsInert
  }
  _isPreviewFullscreen = false
  document.body.classList.remove('fullscreen-active')
  document
    .getElementById('openPreviewFullscreenBtn')
    .focus({ preventScroll: true })
  // Restore preview to correct size after fullscreen
  const canvas = document.getElementById('preview')
  const vs = globalThis.__current?.viewerScreenSize
  const previewPhysicsEngine = _callbacks.getPreviewPhysicsEngine()
  if (canvas) {
    if (vs && vs.width > 0 && vs.height > 0) {
      const { previewWidth, previewHeight } =
        _callbacks.calculatePreviewDimensions(canvas, vs)
      _callbacks.setCanvasDimensions(canvas, previewWidth, previewHeight)
      if (previewPhysicsEngine) {
        previewPhysicsEngine.setWorldSize(vs.width, vs.height)
      }
    } else {
      canvas.width = 500
      canvas.height = 250
      canvas.style.width = '500px'
      canvas.style.height = '250px'
      if (previewPhysicsEngine) {
        previewPhysicsEngine.setWorldSize(500, 250)
      }
    }
    if (previewPhysicsEngine && !globalThis.__current?.viewerConnected) {
      const cx = previewPhysicsEngine.options.worldWidth / 2
      const cy = previewPhysicsEngine.options.worldHeight / 2
      previewPhysicsEngine.setPosition(cx, cy)
      previewPhysicsEngine.setVelocity(0, 0)
      previewPhysicsEngine.setPaused(true)
    }
  }
}
/**
 * Изменить размер fullscreen canvas
 */
function resizePreviewFullscreen() {
  if (!_previewFsCanvas) return
  const panel = document.getElementById('previewFsPanel')
  panel.style.left = panel.style.top = ''
  _previewFsCanvas.width = globalThis.innerWidth
  _previewFsCanvas.height = globalThis.innerHeight
  // Override CSS 100vw/100vh with explicit px values so BallRenderer.renderLoop()
  // sees clientWidth === canvas.width and doesn't call resize() which would
  // overwrite the viewer world size with canvas dimensions, shifting the ball
  _previewFsCanvas.style.width = globalThis.innerWidth + 'px'
  _previewFsCanvas.style.height = globalThis.innerHeight + 'px'
  const previewPhysicsEngine = _callbacks.getPreviewPhysicsEngine()
  if (previewPhysicsEngine) {
    const vs = globalThis.__current?.viewerScreenSize
    if (vs && vs.width > 0 && vs.height > 0) {
      previewPhysicsEngine.setWorldSize(vs.width, vs.height)
    } else {
      previewPhysicsEngine.setWorldSize(
        globalThis.innerWidth,
        globalThis.innerHeight
      )
      if (!globalThis.__current?.viewerConnected) {
        _callbacks.centerBallInViewer()
      }
    }
  }
}
/**
 * Автоскрытие панели
 */
function setupFsPanelAutoHide() {
  const panel = document.getElementById('previewFsPanel')
  const toggle = document.getElementById('fsSettings')
  const show = (visible) => {
    clearTimeout(_fsPanelHideTimer)
    panel.hidden = !visible
    toggle.setAttribute('aria-expanded', String(visible))
  }
  const scheduleHide = () => {
    clearTimeout(_fsPanelHideTimer)
    _fsPanelHideTimer = setTimeout(() => {
      if (!panel.matches(':hover, :focus-within')) show(false)
    }, 3500)
  }
  show(globalThis.innerWidth >= 960 && globalThis.innerHeight >= 600)
  if (!panel.hidden) scheduleHide()
  if (_fsListenersAdded) return
  toggle.onclick = () => show(panel.hidden)
  panel.addEventListener('pointerenter', () => clearTimeout(_fsPanelHideTimer))
  panel.addEventListener('pointerleave', scheduleHide)
  _previewFsCanvas.addEventListener('click', () => show(false))
}

function setupFsPanelDrag() {
  if (_fsListenersAdded) return
  const panel = document.getElementById('previewFsPanel')
  const handle = document.getElementById('fsCurSid')
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    const rect = panel.getBoundingClientRect()
    _fsPanelDrag.offsetX = event.clientX - rect.left
    _fsPanelDrag.offsetY = event.clientY - rect.top
    handle.setPointerCapture(event.pointerId)
  })
  handle.addEventListener('pointermove', (event) => {
    if (!handle.hasPointerCapture(event.pointerId)) return
    const left = Math.min(
      event.clientX - _fsPanelDrag.offsetX,
      globalThis.innerWidth - panel.offsetWidth
    )
    const top = Math.min(
      event.clientY - _fsPanelDrag.offsetY,
      globalThis.innerHeight - panel.offsetHeight
    )
    panel.style.left = Math.max(0, left) + 'px'
    panel.style.top = Math.max(64, top) + 'px'
  })
}

/**
 * Обработка свайпов
 */
function _handleFullscreenSwipe(dx, dy, threshold) {
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > threshold) {
    _callbacks.setDirection(dx > 0 ? 'horizontal' : 'vertical')
  } else if (Math.abs(dy) > threshold) {
    const isSwipedUp = dy < 0
    const isSwipedDown = dy > 0
    const isPlaying = _callbacks.getIsPlaying()
    if ((isSwipedUp && !isPlaying) || (isSwipedDown && isPlaying)) {
      _callbacks.togglePlayPause()
    }
  }
}
/**
 * Настройка жестов
 */
function setupFullscreenGestures() {
  if (_fsListenersAdded) return
  const overlay = document.getElementById('previewOverlay')
  if (!overlay) return
  let startX = 0
  let startY = 0
  let swiping = false
  const threshold = 40
  const handleTouchStart = (e) => {
    swiping = false
    if (
      e.target !== _previewFsCanvas ||
      e.touches.length !== 1 ||
      _callbacks.getPreviewPhysicsEngine()?.ball.brainspotting
    )
      return
    const t = e.touches[0]
    startX = t.clientX
    startY = t.clientY
    swiping = true
  }
  const handleTouchEnd = (e) => {
    if (swiping) {
      swiping = false
      const t = e.changedTouches[0]
      const dx = t.clientX - startX
      const dy = t.clientY - startY
      _handleFullscreenSwipe(dx, dy, threshold)
    }
  }
  overlay.addEventListener('touchstart', handleTouchStart, { passive: true })
  overlay.addEventListener('touchend', handleTouchEnd, { passive: true })
  overlay.addEventListener('touchcancel', () => {
    swiping = false
  })
}
/**
 * Синхронизация кнопки Play/Pause (fallback без DI)
 */
function syncFsPlayPauseButton() {
  const btn = document.getElementById('fsPlayPauseBtn')
  if (!btn) return
  const stopLabel = (() => {
    const v = globalThis.i18n?.t('controller.stop')
    return v && v !== 'controller.stop' ? v : 'Stop'
  })()
  const startLabel = (() => {
    const v = globalThis.i18n?.t('controller.start')
    return v && v !== 'controller.start' ? v : 'Start'
  })()
  btn.textContent = _callbacks.getIsPlaying()
    ? '⏸ ' + stopLabel
    : '▶️ ' + startLabel
}
/**
 * Подключение контролов
 */
function wireFullscreenControls() {
  const speed = document.getElementById('fsSpeed')
  const components = _callbacks.getComponents()
  const original = document.getElementById('speedRange')
  speed.min = original.min
  speed.max = original.max
  speed.value = original.value
  document.getElementById('fsSpeedValue').value = speed.value + '%'
  speed.oninput = () => components.speed.setSpeed(speed.valueAsNumber)
  const sizes = document.querySelectorAll('#sizeControl .size-btn')
  sizes.forEach((source, i) => {
    const btn = document.getElementById('fsSize' + (i + 1))
    btn.onclick = () => source.click()
  })
  const directions = document.querySelector('#previewFsPanel .fs-btn-grid')
  if (!directions.querySelector('button')) {
    for (const source of document.querySelectorAll('.dir-btns [data-mode]')) {
      const button = source.cloneNode(true)
      button.className = 'dir-btn fs-seg-btn'
      directions.appendChild(button)
    }
  }
  document.getElementById('fsCurrentDirection').textContent =
    document.getElementById('currentDirectionDisplay').textContent
  for (const btn of document.querySelectorAll(
    '#previewFsPanel .fs-color-btn'
  )) {
    const color = btn.dataset.color
    const isBall = btn.id.startsWith('fsBallCol')
    const label = document.getElementById(
      isBall ? 'fsBallColorLabel' : 'fsBgColorLabel'
    )
    btn.style.backgroundColor = color
    btn.setAttribute('aria-label', label.textContent + ' ' + color)
    btn.onclick = () =>
      (isBall ? components.ballColor : components.bgColor).setColor(color)
  }
}
/**
 * Заполнить информацию о сессии
 */
function fillFsSessionInfo() {
  try {
    const sid = globalThis.__current?.sessionId ?? '...'
    const fsSid = document.getElementById('fsCurSid')
    if (fsSid) fsSid.textContent = `SID: ${sid}`
    const fsLink = document.getElementById('fsViewLink')
    if (fsLink) {
      fsLink.value = _callbacks.buildViewerUrl(sid)
    }
    updateFullscreenViewerStatus()
  } catch (err) {
    if (typeof debugWarn === 'function')
      debugWarn('Error in fillFsSessionInfo:', err)
  }
}
/**
 * Проверить активен ли fullscreen
 */
function isFullscreenActive() {
  return _isPreviewFullscreen
}
/**
 * Получить canvas
 */
function getFullscreenCanvas() {
  return _previewFsCanvas
}
/**
 * Обновить цвет фона fullscreen рендерера на лету
 */
function setPreviewBackgroundColor(color) {
  if (_previewFsRenderer) {
    _previewFsRenderer.setBackgroundColor(color)
  }
}
globalThis.Fullscreen = {
  init: initFullscreen,
  open: openPreviewFullscreen,
  close: closePreviewFullscreen,
  resize: resizePreviewFullscreen,
  setPreviewBackgroundColor,
  syncPlayPauseButton: syncFsPlayPauseButton,
  updateViewerStatus: updateFullscreenViewerStatus,
  isActive: isFullscreenActive,
  getCanvas: getFullscreenCanvas
}

module.exports = {
  initFullscreen,
  openPreviewFullscreen,
  closePreviewFullscreen,
  resizePreviewFullscreen,
  setPreviewBackgroundColor,
  syncFsPlayPauseButton,
  updateFullscreenViewerStatus,
  isFullscreenActive,
  getFullscreenCanvas
}
