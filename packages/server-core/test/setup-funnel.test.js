'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const AnalyticsCollector = require('../src/services/AnalyticsCollector')

class TestCollector extends AnalyticsCollector {
  _loadPersistedData() {}
  _persist() {}
}

test('count each pre-start milestone once and freeze the first start', () => {
  const stats = new TestCollector()
  for (const id of ['checked', 'skipped', 'replaced', 'unknown', 'idle']) {
    stats.recordSessionCreated(id)
    stats.recordViewerConnected(id)
  }
  stats.recordSetup('checked', 'confirmed')
  stats.recordSetup('checked', 'shown')
  stats.recordSetup('checked', 'confirmed')
  stats.recordSetup('skipped', 'shown')
  stats.recordSetup('replaced', 'confirmed')
  stats.recordViewerConnected('replaced')
  stats.recordSetup('idle', 'opened')
  for (const id of ['checked', 'skipped', 'replaced', 'unknown']) {
    stats.recordFirstStart(id)
    stats.recordSetup(id, 'confirmed')
    stats.recordFirstStart(id)
  }
  assert.deepEqual(Object.values(stats.getStats(5).setupByCreationDay), [
    {
      created: 5,
      shown: 4,
      opened: 3,
      confirmed: 2,
      firstStart: { confirmed: 1, opened: 1, shown: 1, unobserved: 1 }
    }
  ])
})

test('separate ended drop-offs, delay and confirmed browser returns from play/pause cycles', (t) => {
  const stats = new TestCollector()
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const id of ['absent', 'paired', 'started', 'returning']) {
    stats.recordSessionCreated(id)
    stats.recordControllerConnected(id)
    if (id !== 'absent') stats.recordViewerConnected(id)
    if (id === 'returning' || id === 'started') {
      assert.equal(stats.recordStartKind(id, true), false)
      now += id === 'returning' ? 150000 : 12000
      stats.recordFirstStart(id)
      stats.recordFirstStart(id)
      stats.recordStartKind(id, id === 'returning')
      stats.recordStartKind(id, true)
    }
    stats.recordSessionEnded(id)
  }
  assert.deepEqual(Object.values(stats.getStats(0).funnelByCreationDay), [
    {
      created: 4,
      controllers: 4,
      paired: 3,
      started: 2,
      endedBeforePair: 1,
      endedAfterPairBeforeStart: 1,
      startDelayMs: 162000,
      within30s: 1,
      within120s: 0,
      over120s: 1,
      returningBrowser: 1,
      firstBrowser: 1
    }
  ])
})
