'use strict'

function axisAt(position, velocity, min, max, seconds) {
  const size = max - min
  if (size <= 0) return { position: (min + max) / 2, velocity: 0, walls: 0 }

  const start = Math.max(0, Math.min(size, position - min))
  const unfolded = start + velocity * seconds
  const period = 2 * size
  const phase = ((unfolded % period) + period) % period
  const reflected = phase > size
  const count =
    velocity < 0
      ? Math.ceil(start / size) - Math.ceil(unfolded / size)
      : Math.floor(unfolded / size) - Math.floor(start / size)
  return {
    position: min + (reflected ? period - phase : phase),
    velocity: Object.is(velocity, -0) ? 0 : reflected ? -velocity : velocity,
    walls: count
  }
}

function linearMotionAt(motion, timestamp) {
  const elapsed = Math.max(0, timestamp - motion.at) / 1000
  const x = axisAt(motion.x, motion.vx, motion.minX, motion.maxX, elapsed)
  const y = axisAt(motion.y, motion.vy, motion.minY, motion.maxY, elapsed)
  return {
    x: x.position,
    y: y.position,
    vx: x.velocity,
    vy: y.velocity,
    wallsX: x.walls,
    wallsY: y.walls
  }
}

module.exports = { linearMotionAt }
