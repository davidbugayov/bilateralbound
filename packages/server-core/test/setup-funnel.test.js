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
