'use strict'
/**
 * Direction UI — direction buttons active state, direction info lookup,
 * direction display indicator.
 * @module application/controller/direction-ui
 */

let _deps = {}

function init(deps) {
  _deps = deps
}

function updateDirectionButtons() {
  const currentMode = _deps.getCurrentDirectionMode()
  const directionButtons = document.querySelectorAll('[data-mode]')
  for (const button of directionButtons) {
    const active = button.dataset.mode === currentMode
    button.classList.toggle('active', active)
    button.setAttribute('aria-pressed', String(active))
  }
}

const directions = {
  horizontal: ['horizontalFull', '↔️', 'Horizontal'],
  vertical: ['verticalFull', '↕️', 'Vertical'],
  diagRL: ['diagLTRB', '↘️', 'Diagonal'],
  diagRLL: ['diagLBRT', '↗️', 'Diagonal'],
  random: ['randomFull', '🎲', 'Random'],
  infinity: ['infinityFull', '∞', 'Infinity'],
  brainspotting: ['brainspottingFull', '⊕', 'Brainspotting'],
  unknown: ['unknownDirection', '❓', 'Unknown']
}

function getDirectionInfo(mode) {
  const [name, icon, fallback] = directions[mode] || directions.unknown
  const key = 'controller.' + name
  const translated = globalThis.i18n?.t(key)
  return {
    text: translated && translated !== key ? translated : fallback,
    icon
  }
}

function updateDirectionDisplay(dirX, dirY, customText = null) {
  try {
    const directionDisplay = document.getElementById('currentDirectionDisplay')
    let directionText = customText || 'Unknown'
    let directionIcon
    if (!customText) {
      const currentMode = _deps.getCurrentDirectionMode()
      const directionInfo = getDirectionInfo(currentMode)
      directionText = directionInfo.text
      directionIcon = directionInfo.icon
    }
    if (directionDisplay) {
      const label =
        directionText.replace(/^[^\p{L}\p{N}]+/u, '') || directionIcon
      const diagonal = directionIcon === '↘️' || directionIcon === '↗️'
      directionDisplay.textContent = diagonal
        ? directionIcon[0] + ' ' + label
        : label
      directionDisplay.title = directionText
    }
    const fsDirectionDisplay = document.getElementById('fsCurrentDirection')
    if (fsDirectionDisplay) {
      fsDirectionDisplay.textContent =
        directionDisplay?.textContent || directionIcon || '❓'
    }
  } catch (error) {
    console.error('Ошибка обновления отображения направления:', error)
  }
}

module.exports = {
  init,
  updateDirectionButtons,
  getDirectionInfo,
  updateDirectionDisplay
}
