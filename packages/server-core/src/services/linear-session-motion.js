'use strict'

const { linearMotionAt } = require('@emdr/shared/linear-motion')

const MOTION_LEAD_MS = 140
const PATH_KEYS = [
  'speed',
  'radius',
  'dirX',
  'dirY',
  'trackBand',
  'paused',
  'reset',
  'returnToCenter'
]

function updateLinearMotion(session, updates) {
  const state = session.ballState
  const screen = session.viewerScreenSize
  if (state.infinity && !state.paused && !state.brainspotting && screen) {
    // Older clients ignore this separate field and continue their local figure eight.
    session.linearMotion = null
    session.activeLinearMotion = null
    const previous = state.infinityMotion
    if (previous && previous.speed === state.speed && !updates.reset) return
    const now = Date.now()
    const at = now + MOTION_LEAD_MS
    if (previous && previous.at <= now) session.activeInfinity = previous
    const active = session.activeInfinity || previous
    const phase =
      active && !updates.reset
        ? (active.phase +
            (Math.max(0, at - active.at) * active.speed) / 10000) %
          (2 * Math.PI)
        : 0
    state.infinityMotion = { at, speed: state.speed, phase }
    return
  }
  session.activeInfinity = null
  if (state.infinityMotion) state.infinityMotion = null
  if (state.paused || state.brainspotting || !screen) {
    session.linearMotion = null
    session.activeLinearMotion = null
    return
  }

  const previous = session.linearMotion
  if (previous && !PATH_KEYS.some((key) => Object.hasOwn(updates, key))) return

  const now = Date.now()
  if (previous && previous.at <= now) session.activeLinearMotion = previous
  const active = session.activeLinearMotion || previous
  const at = Math.max(now + MOTION_LEAD_MS, (previous?.at ?? 0) + 1)
  const before =
    active && !updates.reset && !updates.returnToCenter
      ? linearMotionAt(active, at)
      : null
  const size = state.radius
  const maxY = state.trackBand === 'top' ? screen.height / 2 : screen.height
  const minY = state.trackBand === 'bottom' ? screen.height / 2 : 0
  const speed = (state.speed * session.physicsEngine.options.maxSpeed) / 100
  const oldSpeed = before ? Math.hypot(active.vx, active.vy) : 0
  const directionChanged =
    updates.dirX !== undefined || updates.dirY !== undefined
  const dirX = oldSpeed && !directionChanged ? before.vx / oldSpeed : state.dirX
  const dirY = oldSpeed && !directionChanged ? before.vy / oldSpeed : state.dirY

  session.linearMotion = {
    at,
    x: before?.x ?? state.x,
    y: before?.y ?? state.y,
    vx: dirX * speed,
    vy: dirY * speed,
    minX: size,
    maxX: screen.width - size,
    minY: minY + size,
    maxY: maxY - size
  }
}

module.exports = updateLinearMotion
