'use strict'

const assert = require('node:assert/strict')
const { linearMotionAt } = require('../linear-motion')

const motion = {
  at: 1000,
  x: 400,
  y: 300,
  vx: 3800,
  vy: -2850,
  minX: 35,
  maxX: 765,
  minY: 35,
  maxY: 565
}

assert.deepEqual(linearMotionAt(motion, 900), {
  x: 400,
  y: 300,
  vx: 3800,
  vy: -2850,
  wallsX: 0,
  wallsY: 0
})
const reflected = linearMotionAt(motion, 1100)
assert.equal(reflected.x, 750)
assert.equal(reflected.y, 55)
assert.equal(reflected.vx, -3800)
assert.equal(reflected.vy, 2850)
assert.equal(reflected.wallsX, 1)
assert.equal(reflected.wallsY, 1)

const vertical = { ...motion, vx: 0, vy: 4750 }
let previous = linearMotionAt(vertical, vertical.at)
for (let time = vertical.at + 1; time <= vertical.at + 15000; time++) {
  const sample = linearMotionAt(vertical, time)
  assert.equal(sample.x, vertical.x)
  assert.ok(sample.y >= vertical.minY && sample.y <= vertical.maxY)
  assert.ok(Math.abs(sample.y - previous.y) <= 4.751)
  assert.ok(sample.wallsY >= previous.wallsY)
  previous = sample
}
console.log('Linear motion tests passed')
