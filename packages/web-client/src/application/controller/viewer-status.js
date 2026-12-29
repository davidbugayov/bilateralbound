'use strict'
/**
 * Viewer Status - управление статусом подключения вьювера
 * @module application/controller/viewer-status
 */

let _deps = {}
let _lastAudioState = null
function init(deps) {
  _deps = deps
}
function updateStatusUI() {
  const el = document.getElementById('viewerStatus')
  const previewWrap = document.getElementById('previewWrap')
  if (el) {
    if (globalThis.__current.viewerConnected) {
      el.dataset.i18n = 'controller.viewerConnected'
      el.textContent = globalThis.i18n?.t(el.dataset.i18n) || 'Connected'
      el.classList.add('connected')
      el.classList.remove('disconnected')
      el.style.fontWeight = '600'
      _deps.hideWaitingForViewer()
      if (globalThis.__current.viewerScreenSize?.width > 0) {
        _deps.updateViewerInfo(globalThis.__current.viewerScreenSize)
        _deps.updatePreviewSize(globalThis.__current.viewerScreenSize)
      }
      _deps.setControlsEnabled(true)
      if (previewWrap) previewWrap.classList.add('viewer-connected')
    } else {
      el.dataset.i18n = 'controller.waitingViewer'
      el.textContent = globalThis.i18n?.t(el.dataset.i18n) || 'Waiting...'
      el.classList.add('disconnected')
      el.classList.remove('connected')
      el.style.fontWeight = '400'
      _deps.showWaitingForViewer()
      _deps.setControlsEnabled(false)
      if (previewWrap) previewWrap.classList.remove('viewer-connected')
    }
  }
  updateFullscreenStatus()
  updateAudioIndicators()
}
function updateAudioIndicators() {
  const indicator = document.getElementById('viewerAudioIndicator')
  const text = document.getElementById('viewerAudioText')
  if (!indicator || !text) return
  const soundEnabled = _deps.getLastServerState()?.soundEnabled ?? false
  const audioActivated = globalThis.__current?.viewerAudioActivated ?? false
  const state = `${soundEnabled}-${audioActivated}`
  if (_lastAudioState === state) return
  _lastAudioState = state
  if (soundEnabled) {
    if (!audioActivated) {
      indicator.classList.remove('hidden', 'ready')
      indicator.classList.add('warning')
      text.dataset.i18n = 'controller.viewerSoundNotActivated'
      text.textContent =
        globalThis.i18n?.t(text.dataset.i18n) ||
        'Waiting: viewer must click "Enable sound"'
    } else {
      indicator.classList.remove('hidden', 'warning')
      indicator.classList.add('ready')
      text.dataset.i18n = 'controller.viewerHearingSound'
      text.textContent =
        globalThis.i18n?.t(text.dataset.i18n) || 'Viewer sound activated'
    }
  } else {
    indicator.classList.add('hidden')
  }
}
function updateFullscreenStatus() {
  const el = document.getElementById('fsViewerStatus')
  const label = el?.querySelector('.fs-status-text')
  if (!label) return
  const connected = Boolean(globalThis.__current?.viewerConnected)
  el.classList.toggle('connected', connected)
  el.classList.toggle('disconnected', !connected)
  label.dataset.i18n = connected
    ? 'controller.viewerConnected'
    : 'controller.waitingViewer'
  label.textContent =
    globalThis.i18n?.t(label.dataset.i18n) ||
    (connected ? 'Connected' : 'Waiting...')
}
globalThis.ViewerStatus = {
  init,
  updateStatusUI,
  updateAudioIndicators,
  updateFullscreenStatus
}

module.exports = {
  init,
  updateStatusUI,
  updateAudioIndicators,
  updateFullscreenStatus
}
