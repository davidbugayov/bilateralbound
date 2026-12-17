'use strict'

const { linearMotionAt } = require('@emdr/shared/linear-motion')

// Keep a short shared playout buffer so a pause can reach both screens
// before either renderer samples a crossing beyond the server timestamp.
const PLAYOUT_MS = 75

function attachLinearPlayback(
  engine,
  serverNow,
  onBounce,
  maxBounceAgeMs = Infinity,
  delayMs = 0
) {
  const updatePhysics = engine.update.bind(engine)
  let current = null
  let pending = null
  let lastSample = null
  let lastClock = null
  let lastFrameTime = null

  let pause = null

  function cancelPause() {
    if (pause) clearTimeout(pause.timer)
    pause = null
  }

  function finishPause() {
    const { at, apply } = pause
    cancelPause()
    // Sample the final partial frame once. The pause wins an exact tie.
    if (
      !engine.state.paused &&
      lastClock !== null &&
      lastClock < at &&
      serverNow() - delayMs - at < 50 &&
      !globalThis.document?.hidden
    )
      sample(at - 0.001)
    apply()
  }

  engine.update = (delta) => {
    if (engine.state.paused || (!current && !pending)) {
      lastClock = null
      updatePhysics(delta)
      return
    }

    const frameTime = performance.now()
    const targetTime = serverNow() - delayMs
    if (pause && targetTime >= pause.at) {
      finishPause()
      return
    }
    let now = targetTime
    if (lastClock !== null) {
      // The renderer caps its delta. Clock corrections use actual elapsed time.
      const elapsed = frameTime - lastFrameTime
      const earliest = lastClock + elapsed * 0.9
      const latest = lastClock + elapsed * 1.1
      now = Math.max(earliest, Math.min(latest, targetTime))
    }
    sample(pause ? Math.min(now, pause.at - 0.001) : now, frameTime)
  }

  function sample(now, frameTime = performance.now()) {
    // After a stalled frame, only signal crossings that are still audible in sync.
    const cutoff = now - maxBounceAgeMs
    const stalled = lastClock !== null && lastClock < cutoff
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
      const previousCos = stalled
        ? Math.cos(
            current.phase + ((cutoff - current.at) * current.speed) / 10000
          )
        : lastSample?.cos
      if (lastSample && previousCos * cos < 0)
        onBounce(cos < 0 ? 'left' : 'right')
      lastSample = { cos }
      return
    }
    const sample = linearMotionAt(current, now)
    engine.setPosition(sample.x, sample.y)
    engine.setVelocity(sample.vx, sample.vy)
    if (lastSample) {
      const previous = stalled ? linearMotionAt(current, cutoff) : lastSample
      if (sample.wallsX > previous.wallsX) {
        // At an exact boundary the sampled velocity may still point into the wall.
        const right = (sample.wallsX % 2 === 1) === current.vx > 0
        onBounce(right ? 'right' : 'left')
      } else if (sample.wallsY > previous.wallsY) {
        const bottom = (sample.wallsY % 2 === 1) === current.vy > 0
        onBounce(bottom ? 'bottom' : 'top')
      }
    }
    lastSample = sample
  }

  return {
    applyUpdate(state, timestamp, apply) {
      // A settings delta must not discard an already acknowledged pause.
      if (pause && state.paused === undefined) {
        const previous = pause.apply
        pause.apply = () => {
          previous()
          apply()
        }
        return
      }
      if (
        state.paused &&
        current &&
        !engine.state.paused &&
        Number.isFinite(timestamp) &&
        !globalThis.document?.hidden
      ) {
        if (pause) {
          pause.apply = apply
          return
        }
        const wait = timestamp + delayMs - serverNow()
        if (wait <= delayMs + 10 && wait > -50) {
          pause = {
            at: timestamp,
            apply,
            timer: wait > 0 ? setTimeout(finishPause, wait) : null
          }
          if (wait <= 0) finishPause()
          return
        }
      }
      cancelPause()
      apply()
    },
    setMotion(motion) {
      cancelPause()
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
module.exports.PLAYOUT_MS = PLAYOUT_MS
module.exports.onUpdate = (client, getPlayback, handler) => {
  client.on('message', ({ type, payload, timestamp }) => {
    if (type !== 'state_update') return
    const playback = getPlayback()
    if (playback)
      playback.applyUpdate(payload, timestamp, () => handler(payload))
    else handler(payload)
  })
}
