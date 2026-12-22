'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Client = require('../src/network/websocket-client')

function harness(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const old = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  globalThis.location = { protocol: 'https:', host: 'localhost' }
  const sockets = []
  class Socket {
    constructor() {
      sockets.push(this)
    }
    static OPEN = 1
    readyState = 1
    send(data) {
      this.last = JSON.parse(data)
    }
    close() {
      this.closed = true
    }
  }
  Object.defineProperty(globalThis, 'WebSocket', {
    value: Socket,
    configurable: true
  })
  t.after(() => {
    delete globalThis.location
    Object.defineProperty(globalThis, 'WebSocket', old)
  })
  const client = new Client('sample', 'viewer', {
    maxReconnectAttempts: 3,
    reconnectInterval: 10
  })
  client.log = () => {}
  client._startHeartbeat = () => {}
  return { client, sockets }
}

test('expired or rejected credentials do not trigger retries', async (t) => {
  const { client, sockets } = harness(t)
  let failed = 0
  client.on('maxReconnectAttemptsReached', () => failed++)
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  sockets[0].onclose({ code: 4001 })
  t.mock.timers.tick(100000)
  assert.equal(failed, 1)
  assert.equal(sockets.length, 1)
  assert.equal(client.reconnectTimer, null)
})

test('one retry for error plus close, bounded retries for rapid opens, stale callbacks ignored', async (t) => {
  const { client, sockets } = harness(t)
  const refused = client.connect()
  sockets[0].onerror({})
  sockets[0].onclose({ code: 1006 })
  await assert.rejects(refused)
  for (let i = 1; i <= 3; i++) {
    t.mock.timers.tick(100)
    assert.equal(sockets.length, i + 1)
    sockets[i].onopen()
    sockets[0].onclose({ code: 1006 })
    assert.equal(client.isConnected, true)
    assert.equal(client.getStats().reconnectCount, i)
    sockets[i].onclose({ code: 1006 })
  }
  t.mock.timers.tick(100000)
  assert.equal(sockets.length, 4)
  assert.equal(client.reconnectTimer, null)
})
test('stable recovery restores budget and intentional close cancels pending retry', async (t) => {
  const { client, sockets } = harness(t)
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  sockets[0].onclose({ code: 1006 })
  t.mock.timers.tick(100)
  sockets[1].onopen()
  acknowledge(sockets[1], Date.now())
  t.mock.timers.tick(15001)
  assert.equal(client.getStats().reconnectCount, 0)
  sockets[1].onclose({ code: 1006 })
  client.close()
  t.mock.timers.tick(100000)
  assert.equal(sockets.length, 2)
})
test('pending commands cannot bypass retry delays or revive a cancelled connection', async (t) => {
  const { client, sockets } = harness(t)
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  sockets[0].onclose({ code: 1006 })
  await client.send('request_state_sync', {})
  assert.equal(sockets.length, 1)
  const manual = client.connect()
  client.close()
  await assert.rejects(manual, /cancelled/)
  t.mock.timers.tick(100000)
  assert.equal(sockets.length, 2)
})

function acknowledge(socket, clientTime) {
  socket.onmessage({
    data: JSON.stringify({
      type: 'heartbeat_ack',
      payload: { clientTime, serverTime: Date.now() }
    })
  })
}

test('silent sockets are closed once and cannot reset the retry budget', async (t) => {
  const { client, sockets } = harness(t)
  delete client._startHeartbeat
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(25001)
    assert.equal(sockets[i].closed, true)
    assert.equal(client.isConnected, false)
    t.mock.timers.tick(100)
    sockets[i + 1]?.onopen()
  }
  assert.equal(sockets.length, 4)
  assert.equal(client.getStats().reconnectCount, 3)
})

test('background suspension grants a fresh heartbeat on return and an ACK keeps the socket open', async (t) => {
  const { client, sockets } = harness(t)
  delete client._startHeartbeat
  globalThis.document = { hidden: true, visibilityState: 'hidden' }
  t.after(() => delete globalThis.document)
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  t.mock.timers.tick(25001)
  assert.equal(client.isConnected, true)
  globalThis.document = { hidden: false, visibilityState: 'visible' }
  client._visibilityHandler()
  const resumeTime = client.audioResumeTime
  assert.ok(Number.isFinite(resumeTime))
  acknowledge(sockets[0], resumeTime - 1)
  assert.equal(client.audioResumeTime, resumeTime)
  acknowledge(sockets[0], sockets[0].last.payload.timestamp)
  assert.equal(client.audioResumeTime, null)
  t.mock.timers.tick(25001)
  assert.equal(client.isConnected, true)
  acknowledge(sockets[0], 0)
  t.mock.timers.tick(25001)
  assert.equal(client.isConnected, false)
})

test('slow asymmetric startup is recalibrated before the next heartbeat', async (t) => {
  const { client, sockets } = harness(t)
  delete client._startHeartbeat
  const ready = client.connect()
  const socket = sockets[0]
  socket.onopen()
  await ready
  const tickBurst = () => {
    for (const delay of [250, 175, 175, 175, 175]) t.mock.timers.tick(delay)
  }
  tickBurst()
  const sent = socket.last.id
  // Six probes delayed 290 ms outbound, with a normal 25 ms return trip.
  for (let i = 0; i < 6; i++) client.clock.sample(1000, 1315, 1340)
  assert.equal(client.clock.offset, 145.5)
  t.mock.timers.tick(250)
  assert.equal(socket.last.id, sent + 1)
  client.clock.sample(2000, 2025, 2050)
  t.mock.timers.tick(350)
  assert.equal(socket.last.id, sent + 2)
  client.clock.sample(2500, 2525, 2550)
  assert.equal(client.clock.offset, 0.5)
  t.mock.timers.tick(10000)
  assert.equal(socket.last.id, sent + 2)
  client.close()
})

test('clock retries are bounded and cancelled on socket close', async (t) => {
  const { client, sockets } = harness(t)
  delete client._startHeartbeat
  const ready = client.connect()
  const socket = sockets[0]
  socket.onopen()
  await ready
  for (let i = 0; i < 80; i++) t.mock.timers.tick(250)
  assert.equal(socket.last.id, 11)
  client.refreshHeartbeat()
  const last = socket.last.id
  client.close()
  t.mock.timers.tick(25000)
  assert.equal(socket.last.id, last)
})

test('unpaired timeout requests a manual reload without retrying', async (t) => {
  const { client, sockets } = harness(t)
  const expired = t.mock.fn()
  const failed = t.mock.fn()
  client.on('session_timeout', expired)
  client.on('maxReconnectAttemptsReached', failed)
  const ready = client.connect()
  sockets[0].onopen()
  await ready
  sockets[0].onclose({ code: 1008, reason: 'Participant timeout' })
  t.mock.timers.tick(900000)
  assert.equal(expired.mock.callCount(), 1)
  assert.equal(failed.mock.callCount(), 0)
  assert.equal(sockets.length, 1)
  assert.equal(client.reconnectTimer, null)
})
