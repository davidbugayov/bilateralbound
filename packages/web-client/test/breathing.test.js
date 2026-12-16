'use strict'
const assert = require('node:assert/strict')
const Engine = require('../public/js/breathing/breathing-engine')
const practice = new Engine('478', 1000, 1)
assert.equal(practice.duration, 76000)
for (const [ms, phase, count] of [
  [0, 0, 4],
  [3999, 0, 1],
  [4000, 1, 7],
  [11000, 2, 8],
  [19000, 0, 4],
  [75999, 2, 1]
]) {
  assert.equal(practice.at(ms).phase, phase)
  assert.equal(practice.at(ms).count, count)
}
assert.deepEqual(practice.at(76000), { done: true, completed: 4 })
assert.equal(new Engine('box', 750, 0).at(9000).phase, 3)
for (const method of ['equal', 'long']) {
  const timer = new Engine(method, 1000, 1)
  assert.equal(timer.duration, 180000)
  assert.equal(timer.at(5000).phase, 2)
  assert.equal(timer.at(10000).phase, 0)
}
