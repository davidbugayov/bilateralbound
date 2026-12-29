'use strict'

const trackSessionStart = require('./session-metrics')
/**
 * PlayPause Controller — управление воспроизведением
 * @module application/controller/play-pause
 *
 * Self-contained: accesses previewPhysicsEngine via globalThis.__previewPhysics,
 * uses direction/counter domain modules directly. No DI needed — runs in same
 * webpack bundle as controller.js.
 */
/* global showViewerNotConnectedWarning, showNotification, showViewerSizeNotReadyWarning, safeSend, WS_MSG */

const {
  getDirectionVector,
  getCurrentDirectionMode
} = require('../../domain/direction')
const { bbCounters } = require('../../domain/counters')

let _isPlaying = false
let _ignoreServerPausedUntilTs = 0

// Allow one delayed delivery plus the shared playout buffer. A socket close
// ends the wait immediately, and a missing acknowledgement still has a cap.
const PAUSE_ACK_TIMEOUT_MS = 450
let pauseTimer = null

function cancelPreviewPause() {
  clearTimeout(pauseTimer)
  pauseTimer = null
}

function confirmPreviewPause() {
  if (pauseTimer === null) return
  cancelPreviewPause()
  globalThis.__previewPhysics?.applyCommand({
    paused: true,
    returnToCenter: true
  })
}

function init() {
  _isPlaying = false
  _ignoreServerPausedUntilTs = 0
}

function getIsPlaying() {
  return _isPlaying
}

function setIsPlaying(v) {
  _isPlaying = v
  globalThis.__current.isPlaying = v
}

function updatePlayPauseButton() {
  const btn = document.getElementById('playPauseBtn')
  if (!btn) return
  btn.dataset.i18n = _isPlaying ? 'controller.stop' : 'controller.start'
  btn.textContent =
    globalThis.i18n?.t(btn.dataset.i18n) || (_isPlaying ? 'Stop' : 'Start')
  btn.classList.toggle('playing', _isPlaying)
  btn.disabled = false
}

function syncFsPlayPauseButton() {
  const fsBtn = document.getElementById('fsPlayPauseBtn')
  if (!fsBtn) return
  fsBtn.dataset.i18n = _isPlaying ? 'controller.stop' : 'controller.start'
  fsBtn.textContent =
    globalThis.i18n?.t(fsBtn.dataset.i18n) || (_isPlaying ? 'Stop' : 'Start')
  fsBtn.classList.toggle('playing', _isPlaying)
}

function _updateAllButtons() {
  updatePlayPauseButton()
  syncFsPlayPauseButton()
}

function _scheduleAnimations() {
  _updateAllButtons()
  setTimeout(_updateAllButtons, 150)
  setTimeout(_updateAllButtons, 300)
}

function setPlayPauseState(shouldPlay) {
  const previewPhysicsEngine = globalThis.__previewPhysics

  // Не отправляем команды во время инициализации
  if (globalThis.__current?.isInitializing) {
    return
  }
  if (!globalThis.__current?.viewerConnected) {
    if (shouldPlay) {
      if (typeof showViewerNotConnectedWarning === 'function') {
        showViewerNotConnectedWarning()
      } else if (typeof showNotification === 'function') {
        showNotification(
          globalThis.i18n?.t('controller.clientNotConnected') ||
            'Viewer not connected',
          'warning'
        )
      }
    }
    return
  }
  // Guard: don't start if viewer screen size is unknown — physics needs world dimensions
  const vs = globalThis.__current?.viewerScreenSize
  if (shouldPlay && (!vs || vs.width <= 0 || vs.height <= 0)) {
    if (typeof showViewerSizeNotReadyWarning === 'function') {
      showViewerSizeNotReadyWarning()
    }
    return
  }

  const directionVector = getDirectionVector(getCurrentDirectionMode()) || {
    dirX: 1,
    dirY: 0
  }
  const payload = shouldPlay
    ? {
        paused: false,
        ...directionVector,
        speed: Number(globalThis.components?.speed?.getSpeed?.() ?? 40)
      }
    : { paused: true, returnToCenter: true }

  // safeSend via globalThis (set up by controller.js)
  if (typeof safeSend === 'function') {
    safeSend(WS_MSG.controllerUpdate, payload)
  }

  _isPlaying = shouldPlay
  globalThis.__current.isPlaying = shouldPlay
  globalThis.forcePauseUntilUserAction = false

  if (shouldPlay) {
    bbCounters.start()
    try {
      const setupStatus = document.getElementById('viewerSetupConfirmed')
      const clientSetupConfirmed = Boolean(
        setupStatus && !setupStatus.classList.contains('hidden')
      )
      const checklist = document.getElementById('setupStatus')
      if (checklist) checklist.hidden = true
      const pending = document.getElementById('setupPending')
      if (pending) pending.hidden = true
      trackSessionStart(clientSetupConfirmed)
      globalThis.dispatchEvent(
        new CustomEvent('bb_metrika_session_started', {
          detail: { clientSetupConfirmed }
        })
      )
    } catch (e) {
      void e
    }
  } else {
    bbCounters.stop(true)
    try {
      globalThis.dispatchEvent(new CustomEvent('bb_metrika_session_stopped'))
      globalThis.dispatchEvent(
        new CustomEvent('bb_metrika_session_duration', {
          detail: { seconds: bbCounters.getElapsedSeconds?.() || 0 }
        })
      )
    } catch (e) {
      void e
    }
  }

  cancelPreviewPause()
  if (previewPhysicsEngine) {
    if (shouldPlay) {
      // Don't unpause preview yet — wait for first server state_update to sync position.
      // This prevents jitter caused by preview moving ahead of server during network latency.
      const dirOnly = { ...payload }
      delete dirOnly.paused
      previewPhysicsEngine.applyCommand(dirOnly)
      previewPhysicsEngine._pendingPlaySync = true
      previewPhysicsEngine._hasReceivedFirstMovingUpdate = false
    } else {
      previewPhysicsEngine._pendingPlaySync = false
      // Start both return animations on the server echo. Never wait indefinitely
      // for an acknowledgement if the connection drops.
      if (previewPhysicsEngine.state.paused)
        previewPhysicsEngine.applyCommand(payload)
      else pauseTimer = setTimeout(confirmPreviewPause, PAUSE_ACK_TIMEOUT_MS)
    }
  }

  _ignoreServerPausedUntilTs = performance.now() + 800
  globalThis.__ignoreServerPausedUntilTs = _ignoreServerPausedUntilTs
  _scheduleAnimations()
  return true
}

function togglePlayPause() {
  setPlayPauseState(!_isPlaying)
}

function shouldIgnoreServerPaused() {
  return performance.now() < _ignoreServerPausedUntilTs
}

if (typeof globalThis !== 'undefined') {
  globalThis.PlayPauseController = {
    init,
    setIsPlaying,
    updateButton: updatePlayPauseButton,
    syncFsButton: syncFsPlayPauseButton,
    toggle: togglePlayPause,
    setState: setPlayPauseState
  }
}

module.exports = {
  init,
  confirmPreviewPause,
  getIsPlaying,
  setIsPlaying,
  updatePlayPauseButton,
  syncFsPlayPauseButton,
  togglePlayPause,
  setPlayPauseState,
  shouldIgnoreServerPaused,
  _scheduleAnimations
}
