'use strict'
/**
 * UI Controls - Инициализация и управление UI контролами
 * @module application/controller/ui-controls
 */
/* global sharedComponents, throttle */
const backgrounds = require('@emdr/shared/session-backgrounds')
const components = {}
/**
 * Инициализация контрола скорости
 */
function _initializeSpeedControl(onSpeedChange) {
  const container = document.getElementById('speedControl')
  if (!container) return
  components.speed = sharedComponents.createSpeedControl(container, {
    mirror: document.getElementById('fsSpeed'),
    mirrorOutput: document.getElementById('fsSpeedValue'),
    onSpeedChange: throttle((speed) => {
      if (onSpeedChange) onSpeedChange(speed)
    }, 100)
  })
  const range = container.querySelector('#speedRange')
  for (const [delta, label] of [
    [-1, '−'],
    [1, '+']
  ]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'speed-step'
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    icon.setAttribute('viewBox', '0 0 20 20')
    icon.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(icon.namespaceURI, 'path')
    path.setAttribute('d', delta > 0 ? 'M3 10H17 M10 3V17' : 'M3 10H17')
    icon.appendChild(path)
    button.appendChild(icon)
    button.setAttribute('aria-controls', range.id)
    button.setAttribute(
      'aria-label',
      (globalThis.i18n?.t('controller.speedTitle') || 'Speed') +
        ' ' +
        label +
        '1%'
    )
    button.onclick = () => {
      if (range.disabled) return
      const old = range.value
      if (delta > 0) range.stepUp()
      else range.stepDown()
      if (range.value === old) return
      range.dispatchEvent(new globalThis.Event('input', { bubbles: true }))
      range.dispatchEvent(new globalThis.Event('change', { bubbles: true }))
    }
    if (delta < 0) range.before(button)
    else range.after(button)
  }
}

function createFullscreenPalette(labelId, prefix, colors) {
  const label = document.getElementById(labelId)
  if (!label) return []
  const buttons = colors.map((color, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.id = prefix + (index + 1)
    button.className = 'color-btn fs-color-btn'
    button.dataset.color = color
    return button
  })
  label.parentElement.replaceChildren(label, ...buttons)
  return buttons
}

/**
 * Инициализация контрола цвета мяча
 */
function _initializeBallColorControl(onColorChange) {
  const container = document.getElementById('ballColorControl')
  if (!container) return
  const colors = [
    '#60a5fa',
    '#ef4444',
    '#10b981',
    '#f59e0b',
    '#8b5cf6',
    '#f97316',
    '#06b6d4',
    '#84cc16',
    '#fb7185',
    '#ffffff',
    '#a855f7',
    '#14b8a6',
    '#f472b6'
  ]
  components.ballColor = sharedComponents.createColorControl(container, {
    colors,
    defaultValue: '#60a5fa',
    mirrors: createFullscreenPalette('fsBallColorLabel', 'fsBallCol', colors),
    title: '',
    onColorChange: (color) => {
      if (onColorChange) onColorChange(color)
    }
  })
}
/**
 * Инициализация контрола цвета фона
 */
function _initializeBgColorControl(onColorChange) {
  const container = document.getElementById('bgColorControl')
  if (!container) return
  const choices = document.createElement('div')
  choices.className = 'scene-choices'
  for (const [name, color] of Object.entries(backgrounds)) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'color-btn'
    button.dataset.scene = name
    button.dataset.color = color
    button.dataset.i18n = 'controller.scene_' + name
    button.textContent = globalThis.i18n?.t(button.dataset.i18n) || name
    choices.appendChild(button)
  }
  container.appendChild(choices)
  const fullscreen = document.getElementById('fsScenes')
  if (fullscreen) {
    const copy = choices.cloneNode(true)
    copy.onclick = (event) => {
      const color = event.target.dataset.color
      if (color) components.bgColor.setColor(color)
    }
    fullscreen.replaceChildren(copy)
  }
  const colors = [
    '#020617',
    '#000000',
    '#111827',
    '#0a2540',
    '#052e16',
    '#1a102a',
    '#fef3c7',
    '#dbeafe',
    '#fce7f3',
    '#f3f4f6',
    '#e5e7eb',
    '#d1d5db',
    '#2b1b0e',
    '#032f2f',
    '#2a0e14',
    '#0f172a',
    '#1a0b3d',
    '#3d1a0b'
  ]
  components.bgColor = sharedComponents.createColorControl(container, {
    colors,
    defaultValue: backgrounds.night,
    mirrors: [
      ...document.querySelectorAll('#fsScenes [data-color]'),
      ...createFullscreenPalette('fsBgColorLabel', 'fsBg', colors)
    ],
    title: '',
    onColorChange: (color) => {
      if (onColorChange) onColorChange(color)
    }
  })
}
/**
 * Инициализация контрола размера
 */
function _initializeSizeControl(onSizeChange) {
  const container = document.getElementById('sizeControl')
  if (!container) return
  components.size = sharedComponents.createSizeControl(container, {
    sizes: [20, 40, 80, 100],
    mirrors: document.querySelectorAll('#previewFsPanel .fs-size-btn'),
    defaultValue: 40,
    title: '',
    onSizeChange: (size) => {
      if (onSizeChange) onSizeChange(size)
    }
  })
}
/**
 * Инициализация контролов звука
 */
function _initializeSoundControls(
  onSoundEnabledChange,
  onSoundTypeChange,
  getLastServerState,
  updateAudioIndicators
) {
  const soundEnabledCheckbox = document.getElementById('soundEnabledCheckbox')
  const soundTypeSelect = document.getElementById('soundTypeSelect')
  const soundTypeControl = document.getElementById('soundTypeControl')
  if (!soundEnabledCheckbox || !soundTypeSelect || !soundTypeControl) return
  try {
    soundEnabledCheckbox.addEventListener('change', (e) => {
      const enabled = e.target.checked
      if (onSoundEnabledChange) onSoundEnabledChange(enabled)
      // Toggle enabled class for CSS transitions
      if (enabled) {
        soundTypeControl.classList.add('enabled')
        soundTypeControl.style.opacity = ''
        soundTypeControl.style.pointerEvents = ''
      } else {
        soundTypeControl.classList.remove('enabled')
        soundTypeControl.style.opacity = ''
        soundTypeControl.style.pointerEvents = ''
      }
      const lastState = getLastServerState ? getLastServerState() : null
      if (lastState) {
        lastState.soundEnabled = enabled
      }
      if (updateAudioIndicators) updateAudioIndicators()
    })
    soundTypeSelect.addEventListener('change', (e) => {
      const soundType = e.target.value
      if (onSoundTypeChange) onSoundTypeChange(soundType)
      const lastState = getLastServerState ? getLastServerState() : null
      if (lastState) {
        lastState.soundType = soundType
      }
    })
    const lastState = getLastServerState ? getLastServerState() : null
    if (lastState) {
      if (typeof lastState.soundEnabled === 'boolean') {
        soundEnabledCheckbox.checked = lastState.soundEnabled
        if (lastState.soundEnabled) {
          soundTypeControl.classList.add('enabled')
        } else {
          soundTypeControl.classList.remove('enabled')
        }
      }
      if (lastState.soundType) {
        soundTypeSelect.value = lastState.soundType
      }
    }
  } catch (error) {
    console.error('Error initializing sound controls:', error)
  }
}
/**
 * Инициализация всех компонентов
 */
function initializeComponents(callbacks) {
  _initializeSpeedControl(callbacks?.onSpeedChange)
  _initializeBallColorControl(callbacks?.onBallColorChange)
  _initializeBgColorControl(callbacks?.onBgColorChange)
  _initializeSizeControl(callbacks?.onSizeChange)
  _initializeSoundControls(
    callbacks?.onSoundEnabledChange,
    callbacks?.onSoundTypeChange,
    callbacks?.getLastServerState,
    callbacks?.updateAudioIndicators
  )
  // Don't enable controls here — viewer-status module handles enable/disable via CSS class
  if (callbacks?.updateDirectionDisplay) {
    callbacks.updateDirectionDisplay(1, 0)
  }
}
/**
 * Включить/выключить контролы
 */
function setControlsEnabled(enabled) {
  const toggle = (id) => {
    const el = document.getElementById(id)
    if (!el) return
    el.style.pointerEvents = enabled ? '' : 'none'
    el.style.opacity = enabled ? '1' : '0.5'
    el.querySelectorAll('button,input,select').forEach((node) => {
      node.disabled = !enabled
    })
  }
  toggle('ballColorControl')
  toggle('bgColorControl')
  toggle('sizeControl')
  toggle('speedControl')
}
/**
 * Получить компоненты
 */
function getComponents() {
  return components
}
if (typeof globalThis !== 'undefined') {
  globalThis.UIControls = {
    initialize: initializeComponents,
    setEnabled: setControlsEnabled,
    getComponents
  }
  globalThis.components = components
}

module.exports = { initializeComponents, setControlsEnabled, getComponents }
