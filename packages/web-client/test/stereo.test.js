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
