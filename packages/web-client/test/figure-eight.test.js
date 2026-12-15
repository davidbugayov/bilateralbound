'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const attach = require('../src/application/linear-playback')
const update = require('../../server-core/src/services/linear-session-motion')

test('figure eight uses server time across refresh rates and speed changes', (t) => {
  let time = 10000
  t.mock.method(Date, 'now', () => time)
  t.mock.method(performance, 'now', () => time)
  const session = {
    ballState: { infinity: true, speed: 95 },
    viewerScreenSize: { width: 320, height: 640 }
  }
  const state = session.ballState
  function screen() {
    const engine = {
      options: { worldWidth: 320, worldHeight: 640 },
      ball: { radius: 25 },
      state: {},
      update() {},
      setVelocity() {},
      setPosition(x, y) {
        this.pos = [x, y]
      }
    }
    const playback = attach(
      engine,
      () => time,
      () => {}
    )
    return { engine, playback }
  }
  const a = screen(),
    b = screen()
  update(session, {})
  const first = state.infinityMotion
  a.playback.setMotion(first)
  time = first.at
  a.engine.update()
  assert.deepEqual(a.engine.pos, [295, 320])
  time += 250
  a.engine.update()
  state.speed = 30
  update(session, { speed: 30 })
  const next = state.infinityMotion
  assert.ok(Math.abs(next.phase - ((next.at - first.at) * 95) / 10000) < 1e-8)
  a.playback.setMotion(next)
  b.playback.setMotion(next)
  for (time = next.at; time < next.at + 1000; time += 8) {
    a.engine.update()
    if ((time - next.at) % 24 === 0) {
      b.engine.update()
      assert.deepEqual(a.engine.pos, b.engine.pos)
    }
  }
  // One hour on different refresh schedules, including a suspended controller.
  for (let frame = 0; frame <= 216000; frame++) {
    time = next.at + 1000 + (frame * 1000) / 60
    b.engine.update()
    if (frame % 2 === 0 && (frame < 18000 || frame >= 19800)) {
      a.engine.update()
      assert.equal(a.engine._infinityT, b.engine._infinityT)
    }
  }
  state.paused = true
  update(session, { paused: true })
  a.playback.setMotion(state.infinityMotion)
  assert.equal(a.playback.hasMotion(), false)
})
