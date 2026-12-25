'use strict'

module.exports = function setupAppearance(state) {
  return JSON.stringify([
    state?.colorBall,
    state?.colorBg,
    state?.radius,
    state?.ballEmoji,
    state?.trackBand
  ])
}
