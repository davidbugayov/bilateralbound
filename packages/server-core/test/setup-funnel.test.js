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
      repeatStarts: 2,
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

test('a pair needs overlap, retries and multiple sessions do not multiply a visit', () => {
  const stats = new TestCollector()
  const id = '00000000-0000-4000-8000-000000000001'
  assert.equal(stats.recordVisit('not-a-visit'), false)
  stats.recordVisit(id)
  stats.recordVisit(id)
  stats.recordSessionCreated('one')
  stats.recordVisit(id, 'one')
  stats.recordControllerConnected('one')
  stats.recordControllerDisconnected('one')
  stats.recordViewerConnected('one')
  const first = Object.values(stats.getStats(0).funnelByCreationDay)[0]
  assert.equal(first.paired, 0)
  stats.recordControllerConnected('one')
  stats.recordViewerDisconnected('one')
  stats.recordViewerConnected('one')
  assert.equal(first.paired, 1)
  assert.equal(first.controllerRejoins, 1)
  assert.equal(first.viewerRejoins, 1)
  stats.recordSetup('one', 'confirmed')
  stats.recordFirstStart('one')
  stats.recordStartKind('one', false)
  stats.recordSessionCreated('two')
  stats.recordVisit(id, 'two')
  stats.recordViewerConnected('two')
  stats.recordControllerConnected('two')
  stats.recordFirstStart('two')
  stats.recordStartKind('two', true)
  const data = stats.getStats(0)
  assert.deepEqual(Object.values(data.audienceByDay), [
    {
      visits: 1,
      created: 1,
      viewerJoined: 1,
      paired: 1,
      started: 1,
      confirmed: 1,
      returning: 1
    }
  ])
  assert.equal(JSON.stringify(data).includes(id), false)
  assert.equal(first.started, 2)
})

test('report combines both sites by UTC day without averaging rates', () => {
  const report = require('../../../scripts/audience')
  const fixture = (visits, started) => ({
    audienceByDay: {
      '2026-12-15': { visits, started },
      '2026-12-14': { visits: 45 }
    },
    funnelByCreationDay: {}
  })
  const result = report(
    { online: fixture(2, 1), ru: fixture(8, 1) },
    '2026-12-15',
    '2026-12-15'
  )
  assert.equal(result.total.visits, 10)
  assert.equal(result.total.startRate, '20.0%')
  assert.equal(result.online.startRate, '50.0%')
})

test('copy and viewer milestones are unique and a preview is not a client', () => {
  const stats = new TestCollector()
  const key = '00000000-0000-4000-8000-000000000001'
  stats.recordVisit(key)
  stats.recordCopy(key)
  const day = Object.values(stats.getStats(0).audienceByDay)[0]
  assert.equal(day.copied, undefined)
  stats.recordSessionCreated('demo')
  stats.recordVisit(key, 'demo')
  stats.recordControllerConnected('demo')
  stats.recordViewerRequest('demo', true)
  stats.recordViewerConnected('demo')
  stats.recordSetup('demo', 'confirmed')
  stats.recordFirstStart('demo')
  assert.equal(day.previewed, 1)
  assert.equal(day.paired, 0)
  assert.equal(day.started, 0)
  assert.equal(day.viewerJoined, undefined)
  stats.recordViewerDisconnected('demo')
  for (let i = 0; i < 2; i++) {
    stats.recordCopy(key)
    stats.recordViewerRequest('demo', false)
    stats.recordViewerConnected('demo')
    stats.recordFirstStart('demo')
    stats.recordViewerDisconnected('demo')
  }
  assert.equal(
    Object.values(stats.getStats(0).funnelByCreationDay)[0].viewerRejoins,
    1
  )
  assert.equal(day.copied, 1)
  assert.equal(day.viewerRequested, 1)
  assert.equal(day.viewerJoined, 1)
  assert.equal(day.paired, 1)
  assert.equal(day.started, 1)
  assert.equal(day.confirmed, 0)
})

test('AI landings do not inflate home visits and paired starts count once', () => {
  const stats = new TestCollector()
  const key = require('node:crypto').randomUUID()
  assert.equal(stats.recordVisit(key, undefined, '__proto__', true), false)
  stats.recordVisit(key, undefined, 'chatgpt', true)
  stats.recordVisit(key, undefined, 'copilot', true)
  assert.deepEqual(stats.audienceByDay, {})
  for (const id of ['one', 'two']) {
    stats.recordSessionCreated(id)
    stats.recordVisit(key, id, 'chatgpt')
    stats.recordControllerConnected(id)
    stats.recordViewerRequest(id, true)
    stats.recordViewerConnected(id)
    stats.recordFirstStart(id)
    assert.equal(
      Object.values(stats.aiByDay)[0].chatgpt.started,
      id === 'one' ? undefined : 1
    )
    stats.recordViewerDisconnected(id)
    stats.recordViewerRequest(id, false)
    stats.recordViewerConnected(id)
    stats.recordFirstStart(id)
    stats.recordFirstStart(id)
  }
  const ai = stats.getStats(0).aiByDay
  const day = Object.keys(ai)[0]
  assert.deepEqual(Object.keys(ai[day]), ['chatgpt'])
  assert.equal(stats.audienceByDay[day].visits, 1)
  const rows = require('../../../scripts/audience').aiReport(
    {
      online: { aiByDay: ai },
      ru: { aiByDay: { [day]: { chatgpt: { visits: 3 } } } }
    },
    day,
    day
  )
  const combined = rows.find(
    (r) => r.site === 'total' && r.source === 'chatgpt'
  )
  assert.deepEqual(
    [
      combined.visits,
      combined.created,
      combined.paired,
      combined.started,
      combined.startRate
    ],
    [4, 1, 1, 1, '25.0%']
  )
  assert.equal(rows.find((r) => r.source === 'gemini').startRate, '—')
})

test('attribute valid groups, count visits and metrics once, combine bot and website', () => {
  const stats = new TestCollector()
  const id = '12345678-1234-1234-1234-123456789012'
  for (let i = 0; i < 2; i++) {
    stats.recordVisit(id, undefined, undefined, false, 'rBgoogle')
    stats.recordMetric(id, 'demo')
    stats.recordMetric(id, 'CLS_good')
  }
  assert.equal(stats.recordMetric(id, 'paid'), false)
  stats.recordPayment('rBgoogle')
  stats.recordPayment('__proto__')
  const day = new Date().toISOString().slice(0, 10)
  const { rows, quality } = require('../../../scripts/audience').channelReport(
    { online: stats },
    day,
    day
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].visits, 1)
  assert.equal(rows[0].demo, 1)
  assert.equal(rows[0].paid, 1)
  assert.equal(quality[0].CLS, '1/1')
  assert.equal(rows[0].site, 'emdrbilateral.ru')
})

test('landing attribution survives the home page and invite actions count once', () => {
  const stats = new TestCollector()
  const key = '00000000-0000-4000-8000-000000000001'
  assert.ok(stats.recordVisit(key, undefined, undefined, true, 'oAgoogle'))
  assert.deepEqual(stats.audienceByDay, {})
  for (const metric of ['tagError', 'tagError', 'tagLoaded'])
    assert.ok(stats.recordMetric(key, metric))
  stats.recordVisit(key, undefined, undefined, false, 'oAgoogle')
  assert.equal(stats.recordMetric(key, 'shared'), false)
  stats.recordSessionCreated('real')
  stats.recordVisit(key, 'real', undefined, false, 'oAgoogle')
  for (const metric of ['qrShown', 'shared', 'qrShown'])
    assert.ok(stats.recordMetric(key, metric))
  stats.recordControllerConnected('real')
  stats.recordViewerConnected('real')
  stats.recordFirstStart('real')
  const { entryReport } = require('../../../scripts/audience')
  assert.deepEqual(entryReport({ online: stats.getStats(0) }, '2000', '2099'), [
    {
      domain: 'online',
      source: 'google',
      visits: 1,
      tagLoaded: 1,
      tagError: 1,
      home: 1,
      created: 1,
      qrShown: 1,
      shared: 1,
      copied: 0,
      paired: 1,
      started: 1,
      confirmed: 0,
      startRate: '100.0%'
    }
  ])
})

test('synthetic creations do not enter the funnel', () => {
  const { isSynthetic } = require('../src/services/acquisition')
  for (const headers of [
    { 'user-agent': 'HeadlessChrome/123' },
    { 'x-bb-test': '1' }
  ])
    assert.ok(isSynthetic({ get: (k) => headers[k] }))
  assert.equal(isSynthetic({ get: () => undefined }), false)
  const stats = new TestCollector()
  stats.recordSessionCreated('test', true)
  stats.recordControllerConnected('test')
  stats.recordViewerConnected('test')
  stats.recordFirstStart('test')
  const data = stats.getStats(0)
  assert.deepEqual(data.funnelByCreationDay, {})
  assert.deepEqual(Object.values(data.excludedByDay), [{ synthetic: 1 }])
})

test('direct guide trial and paired start stay on the original page without a home visit', () => {
  const stats = new TestCollector()
  const id = '00000000-0000-4000-8000-000000000044'
  const landing = '/pelota-emdr|es|narrow'
  stats.recordVisit(id, undefined, undefined, true, 'oAgoogle', landing)
  stats.recordMetric(id, 'trial')
  stats.recordMetric(id, 'trial')
  assert.equal(stats.recordMetric(id, 'shared'), false)
  stats.recordSessionCreated('direct')
  stats.recordVisit(
    id,
    'direct',
    undefined,
    true,
    'oBdirect',
    '/emdr-faq/es|es|wide'
  )
  stats.recordMetric(id, 'shared')
  stats.recordControllerConnected('direct')
  stats.recordViewerConnected('direct')
  stats.recordFirstStart('direct')
  stats.recordFirstStart('direct')
  assert.deepEqual(stats.audienceByDay, {})
  assert.deepEqual(stats.channelsByDay, {})
  const { entryReport } = require('../../../scripts/audience')
  assert.deepEqual(
    entryReport({ online: stats.getStats(0) }, '2000', '2099', true),
    [
      {
        domain: 'online',
        path: '/pelota-emdr',
        lang: 'es',
        layout: 'narrow',
        source: 'google',
        visits: 1,
        home: 0,
        trial: 1,
        created: 1,
        shared: 1,
        qrShown: 0,
        copied: 0,
        paired: 1,
        started: 1,
        confirmed: 0,
        startRate: '100.0%'
      }
    ]
  )
  stats.recordVisit(
    id.replace('44', '45'),
    undefined,
    undefined,
    true,
    'oAgoogle',
    '/c/private|es|narrow'
  )
  assert.ok(!JSON.stringify(stats.pagesByDay).includes('private'))
})
