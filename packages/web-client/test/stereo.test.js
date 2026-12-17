'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const AudioManager = require('../src/audio/audio-manager')

test('bounce channels follow the wall while setup sounds stay centered', () => {
  const audio = new AudioManager()
  const destination = {}
  const outputs = []
  const gain = { connect: (node) => outputs.push(node) }
  audio.audioContext = {
    destination,
    createStereoPanner: () => ({
      pan: {},
      connect: (node) => assert.equal(node, destination)
    })
  }
  for (const side of ['right', 'left', 'top', 'bottom', 'right'])
    audio.connectOutput(gain, side)
  assert.deepEqual(
    outputs.map((node) => node.pan.value),
    [1, -1, -1, 1, 1]
  )
  audio.connectOutput(gain)
  assert.equal(outputs.pop(), destination)
  delete audio.audioContext.createStereoPanner
  audio.connectOutput(gain, 'left')
  assert.equal(outputs.pop(), destination)
})

test('viewer skips old bounces after a stall and plays the next crossing', (t) => {
  const attach = require('../src/application/linear-playback')
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const engine = { state: {}, update() {}, setPosition() {}, setVelocity() {} }
  const sounds = []
  const playback = attach(
    engine,
    () => time,
    (side) => sounds.push(side),
    50
  )
  playback.setMotion({
    at: 0,
    x: 50,
    y: 50,
    vx: 1000,
    vy: 0,
    minX: 0,
    maxX: 100,
    minY: 0,
    maxY: 100
  })
  engine.update()
  time = 132
  engine.update()
  assert.deepEqual(sounds, [])
  time = 156
  engine.update()
  assert.deepEqual(sounds, ['left'])
  time = 462
  engine.update()
  assert.deepEqual(sounds, ['left', 'right'])
})

test('exact boundary frames keep alternating on both axes', (t) => {
  const attach = require('../src/application/linear-playback')
  let time = 0
  t.mock.method(performance, 'now', () => time)
  for (const [vx, vy, first, second] of [
    [1000, 0, 'right', 'left'],
    [-1000, 0, 'left', 'right'],
    [0, 1000, 'bottom', 'top'],
    [0, -1000, 'top', 'bottom']
  ]) {
    const engine = {
      state: {},
      update() {},
      setPosition() {},
      setVelocity() {}
    }
    const sounds = []
    const playback = attach(
      engine,
      () => time,
      (side) => sounds.push(side)
    )
    playback.setMotion({
      at: 0,
      x: 50,
      y: 50,
      vx,
      vy,
      minX: 0,
      maxX: 100,
      minY: 0,
      maxY: 100
    })
    for (time of [0, 50, 150, 250]) engine.update()
    assert.deepEqual(sounds, [first, second, first])
  }
})

test('pause uses one server cutoff between frames and wins a tie with a bounce', (t) => {
  const attach = require('../src/application/linear-playback')
  let time
  t.mock.method(performance, 'now', () => time)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const at of [49, 50, 51]) {
    for (const arrival of [15, 34, 45]) {
      const engine = {
        state: {},
        update() {},
        setPosition() {},
        setVelocity() {}
      }
      const events = []
      const playback = attach(
        engine,
        () => time,
        (side) => events.push(side),
        50,
        attach.PLAYOUT_MS
      )
      playback.setMotion({
        at: 0,
        x: 50,
        y: 50,
        vx: 1000,
        vy: 0,
        minX: 0,
        maxX: 100,
        minY: 0,
        maxY: 100
      })
      time = attach.PLAYOUT_MS
      engine.update()
      time = attach.PLAYOUT_MS + arrival
      engine.update()
      playback.applyUpdate({ paused: true }, at, () => {
        events.push('pause')
        engine.state.paused = true
        playback.setMotion(null)
      })
      time = attach.PLAYOUT_MS + 55
      if (arrival === 15) engine.update()
      t.mock.timers.tick(100)
      engine.update()
      assert.deepEqual(events, at > 50 ? ['right', 'pause'] : ['pause'])
    }
  }
})
