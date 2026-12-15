'use strict'

const { linearMotionAt } = require('@emdr/shared/linear-motion')

function attachLinearPlayback(engine, serverNow, onBounce) {
  const updatePhysics = engine.update.bind(engine)
  let current = null
  let pending = null
  let lastSample = null
  let lastClock = null
  let lastFrameTime = null

  engine.update = (delta) => {
    if (engine.state.paused || (!current && !pending)) {
      lastClock = null
      updatePhysics(delta)
      return
    }

    const frameTime = performance.now()
    const targetTime = serverNow()
    let now = targetTime
    if (lastClock !== null) {
      // The renderer caps its delta. Clock corrections use actual elapsed time.
      const elapsed = frameTime - lastFrameTime
      const earliest = lastClock + elapsed * 0.9
      const latest = lastClock + elapsed * 1.1
      now = Math.max(earliest, Math.min(latest, targetTime))
    }
    lastClock = now
    lastFrameTime = frameTime
    if (pending && now >= pending.at) {
      current = pending
      pending = null
      lastSample = null
    }
    if (!current) return

    if (current.phase !== undefined) {
      const t =
        (current.phase + ((now - current.at) * current.speed) / 10000) %
        (2 * Math.PI)
      const sin = Math.sin(t)
      const cos = Math.cos(t)
      const scale = (0.95 * cos) / (1 + sin * sin)
      const { worldWidth, worldHeight, trackBand } = engine.options
      const top = trackBand === 'bottom' ? worldHeight / 2 : 0
      const bottom = trackBand === 'top' ? worldHeight / 2 : worldHeight
      const halfWidth = Math.max(
        0,
        Math.min(worldWidth / 2, (worldWidth / 2 - engine.ball.radius) / 0.95)
      )
      engine.setPosition(
        worldWidth / 2 + halfWidth * scale,
        (top + bottom) / 2 + ((bottom - top) / 2) * scale * sin
      )
      engine.setVelocity(0, 0)
      engine._infinityT = t
      if (lastSample && lastSample.cos * cos < 0)
        onBounce(cos < 0 ? 'left' : 'right')
      lastSample = { cos }
      return
    }
    const sample = linearMotionAt(current, now)
    engine.setPosition(sample.x, sample.y)
    engine.setVelocity(sample.vx, sample.vy)
    if (lastSample) {
      if (sample.wallsX > lastSample.wallsX) {
        onBounce(sample.vx >= 0 ? 'left' : 'right')
      } else if (sample.wallsY > lastSample.wallsY) {
        onBounce(sample.vy >= 0 ? 'top' : 'bottom')
      }
    }
    lastSample = sample
  }

  return {
    setMotion(motion) {
      if (!motion) {
        current = null
        pending = null
        lastSample = null
        lastClock = null
      } else if (motion.at !== current?.at && motion.at !== pending?.at) {
        pending = motion
      }
    },
    hasMotion() {
      return Boolean(current || pending)
    }
  }
}

module.exports = attachLinearPlayback
