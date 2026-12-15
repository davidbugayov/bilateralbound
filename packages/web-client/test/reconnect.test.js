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
    close() {}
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
