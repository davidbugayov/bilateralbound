'use strict'
const assert = require('node:assert/strict')
const Engine = require('../public/js/breathing/breathing-engine')
const practice = new Engine('478', 1000, { cycles: 4 })
assert.equal(practice.duration, 76000)
assert.equal(practice.cyclesFor(1, true), 3)
assert.equal(practice.cyclesFor(1), 4)
assert.equal(practice.cyclesFor(19, true), 60)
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
assert.equal(new Engine('box', 750, { minutes: 1 }).at(9000).phase, 3)
for (const method of ['equal', 'long']) {
  const timer = new Engine(method, 1000, { minutes: 3 })
  assert.equal(timer.duration, 180000)
  assert.equal(timer.at(5000).phase, 2)
  assert.equal(timer.at(10000).phase, 0)
}

for (const [minutes, beat, cycles] of [
  [3, 1000, 10],
  [10, 1000, 32],
  [10, 750, 43],
  [60, 1000, 190]
]) {
  const timer = new Engine('478', beat, { minutes })
  assert.equal(timer.cycles, cycles)
  assert.equal(timer.duration, cycles * 19 * beat)
  assert.equal(timer.at(timer.duration - 1).phase, 2)
  assert.deepEqual(timer.at(timer.duration), { done: true, completed: cycles })
}
const fast = new Engine('custom', 750, { custom: [1, 0, 1, 0], minutes: 60 })
assert.equal(fast.cycles, 2400)
assert.equal(fast.duration, 3600000)

for (const [rhythm, ms, cycles] of [
  ['fast', 3750, 24],
  ['moderate', 4362, 21],
  ['slow', 5000, 18]
]) {
  const timer = new Engine('belly', 750, { minutes: 3, rhythm })
  assert.equal(timer.cycles, cycles)
  assert.equal(timer.at(0).phase, 0)
  assert.equal(timer.at(ms / 2).expansion, 0.5)
  assert.equal(timer.at(ms).phase, 2)
  assert.equal(timer.at(ms).expansion, 1)
  assert.equal(timer.at(ms * 2).completed, 1)
  assert.equal(timer.at(timer.duration - 1).phase, 2)
  assert.deepEqual(timer.at(ms * 2 * cycles), { done: true, completed: cycles })
}

for (const locale of ['ru', 'en', 'de', 'fr', 'es', 'pt', 'ja', 'zh']) {
  const { breathing } = require('../public/locales/' + locale + '/common.json')
  for (const [id, length] of [
    ['grounding', 4],
    ['listening', 4],
    ['shavasana', 8],
    ['night', 4]
  ]) {
    const steps = breathing.guides[id]
    assert.equal(steps.length, length)
    const timer = new Engine.Meditation(steps, 20)
    steps.forEach((prompt, phase) => {
      assert.ok(prompt.length)
      assert.deepEqual(timer.at((phase * timer.duration) / length), {
        phase,
        prompt
      })
    })
    assert.deepEqual(timer.at(1200000), { done: true })
  }
}

const relaxation = new Engine.Meditation(
  require('../public/locales/ru/common.json').breathing.guides.shavasana,
  20,
  'shavasana'
)
assert.equal(relaxation.at(59999).phase, 0)
assert.equal(relaxation.at(60000).phase, 1)
assert.equal(relaxation.at(826000).phase, 6)
assert.equal(relaxation.at(1170000).phase, 7)
assert.equal(relaxation.at(1200000).done, true)

const night = new Engine.Meditation(
  require('../public/locales/ru/common.json').breathing.guides.night,
  30,
  'night'
)
assert.equal(night.at(93999).phase, 0)
assert.equal(night.at(94000).phase, 1)
assert.equal(night.at(320000).phase, 2)
assert.equal(night.at(502000).phase, 3)
assert.equal(night.at(1800000).done, true)
