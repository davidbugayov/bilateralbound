'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const PhysicsService = require('../src/services/PhysicsService')

test('pausing a set retains its direction when another session starts', (t) => {
  const service = new PhysicsService(null, null, null, {
    clientSimulationOnly: true
  })
  t.after(() => service.destroy())
  const first = { ballState: {} }
  const second = { ballState: {} }
  service.initializeEngine(first)
  service.applyUpdates(first, { paused: false, dirX: 0, dirY: 1 })
  service.initializeEngine(second)
  service.applyUpdates(second, { paused: false, dirX: 1, dirY: 0 })
  service.applyUpdates(first, { paused: true, returnToCenter: true })
  assert.deepEqual([first.ballState.dirX, first.ballState.dirY], [0, 1])
  assert.deepEqual([second.ballState.dirX, second.ballState.dirY], [1, 0])
})
