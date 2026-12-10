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
