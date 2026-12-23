'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const SessionRepository = require('../src/repositories/SessionRepository')
const WebSocketManager = require('../src/network/WebSocketManager')
const PhysicsService = require('../src/services/PhysicsService')
const SessionService = require('../src/services/SessionService')

function pair(t) {
  const repo = new SessionRepository()
  const logger = { logSession() {}, info() {} }
  const analytics = {
    recordSessionCreated() {},
    updatePeak() {},
    recordFirstStart() {},
    recordSessionEnded() {},
    recordPhysicsTick() {}
  }
  const options = {
    logger,
    analytics,
    clientSimulationOnly: true,
    apiCache: new Map()
  }
  const ws = new WebSocketManager(repo, logger)
  const broadcast = {
    broadcastControllerConnection: t.mock.fn(),
    broadcastViewerStatus: t.mock.fn(),
    broadcastViewerConnection() {},
    broadcastInitialState() {},
    broadcastState() {},
    clearDeltaCache() {}
  }
  const physics = new PhysicsService(repo, broadcast, ws, options)
  t.after(() => physics.destroy())
  const service = new SessionService(repo, physics, broadcast, ws, options)
  const session = service.findOrCreateSession('demo')
  function connect(role) {
    const socket = {}
    service.handleWebSocketConnection(socket, session.id, role)
    return socket
  }
  const controller = connect('controller')
  const viewer = connect('viewer')
  service.setViewerScreenSize(session.id, { width: 390, height: 844 })
  return { service, session, connect, controller, viewer, broadcast }
}

test('last close drains pending speed and preserves settings on reconnect', (t) => {
  const { service, session, controller, viewer, connect } = pair(t)
  service.updateBallState(session.id, {
    paused: false,
    dirX: 0,
    dirY: 1,
    colorBall: '#ccaabb',
    trackBand: 'bottom'
  })
  service.updateBallState(session.id, { speed: 44 })
  assert.ok(session.pendingBallUpdateTimer)
  service.handleWebSocketDisconnection(viewer)
  service.handleWebSocketDisconnection(controller)
  assert.equal(session.pendingBallUpdateTimer, null)
  connect('controller')
  connect('viewer')
  assert.equal(session.pendingDeleteAt, null)
  const { speed, dirX, dirY, colorBall, trackBand, paused } =
    session.physicsEngine.getState()
  assert.deepEqual(
    [speed, dirX, dirY, colorBall, trackBand, paused],
    [44, 0, 1, '#ccaabb', 'bottom', true]
  )
})

test('cleanup waits for both roles to leave and respects the reconnect deadline', (t) => {
  const { service, session, controller, viewer } = pair(t)
  session.createdAt =
    session.lastActivity =
    session.lastStateUpdate =
      Date.now() - 61 * 60000
  assert.equal(service.cleanupExpiredSessions(), 0)
  service.handleWebSocketDisconnection(viewer)
  assert.equal(service.cleanupExpiredSessions(), 0)
  service.handleWebSocketDisconnection(controller)
  assert.equal(service.cleanupExpiredSessions(), 0)
  session.pendingDeleteAt = Date.now() - 1
  assert.equal(service.cleanupExpiredSessions(), 1)
  assert.equal(service.getSession(session.id), null)
  assert.equal(session.physicsEngine, null)
})

test('closing a superseded socket keeps both roles connected', (t) => {
  const { service, session, controller, viewer, connect, broadcast } = pair(t)
  connect('controller')
  connect('viewer')
  broadcast.broadcastControllerConnection.mock.resetCalls()
  broadcast.broadcastViewerStatus.mock.resetCalls()
  service.handleWebSocketDisconnection(controller)
  service.handleWebSocketDisconnection(viewer)
  assert.equal(session.viewerConnected, true)
  assert.equal(session.controllerConnected, true)
  assert.equal(broadcast.broadcastControllerConnection.mock.callCount(), 0)
  assert.equal(broadcast.broadcastViewerStatus.mock.callCount(), 0)
})

test('one role times out after 15 minutes even with duplicate tabs', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const repo = new SessionRepository()
  const manager = new WebSocketManager(repo, { logSession() {} })
  const { id } = repo.findOrCreateById('waiting')
  const first = { readyState: 1, close: t.mock.fn() }
  const second = { readyState: 1, close: t.mock.fn() }
  manager.addClient(id, first, 'controller')
  t.mock.timers.tick(899999)
  manager.addClient(id, second, 'controller')
  assert.equal(first.close.mock.callCount(), 0)
  t.mock.timers.tick(1)
  for (const socket of [first, second]) {
    assert.equal(socket.disconnectCause, 'participant_timeout')
    assert.deepEqual(socket.close.mock.calls[0].arguments, [
      1008,
      'Participant timeout'
    ])
    manager.removeClient(socket)
  }
  assert.equal(manager.getClients(id).length, 0)
})

test('returning partner cancels expiry and a later departure starts a full new window', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const repo = new SessionRepository()
  const manager = new WebSocketManager(repo, { logSession() {} })
  const { id } = repo.findOrCreateById('paired')
  const viewer = { close: t.mock.fn() }
  const controller = { close: t.mock.fn() }
  manager.addClient(id, viewer, 'viewer')
  manager.addClient(id, controller, 'controller')
  t.mock.timers.tick(7200000)
  manager.removeClient(controller)
  t.mock.timers.tick(899999)
  manager.addClient(id, controller, 'controller')
  t.mock.timers.tick(900000)
  manager.removeClient(controller)
  t.mock.timers.tick(899999)
  assert.equal(viewer.close.mock.callCount(), 0)
  t.mock.timers.tick(1)
  assert.equal(viewer.close.mock.callCount(), 1)
  assert.equal(controller.close.mock.callCount(), 0)
})

test('disconnect logs only trusted causes and no peer text', (t) => {
  const { EventEmitter } = require('node:events')
  const { observeDisconnect } = require('../src/network/wsDisconnect')
  for (const [role, code, cause, expected] of [
    [null, 4001, undefined, 'rejected'],
    ['viewer', 1000, undefined, 'normal'],
    ['controller', 1006, undefined, 'abnormal'],
    ['viewer', 1008, undefined, 'policy_violation'],
    ['viewer', 1006, 'heartbeat_timeout', 'heartbeat_timeout'],
    ['controller', 1008, 'participant_timeout', 'participant_timeout']
  ]) {
    const ws = new EventEmitter()
    const info = t.mock.fn()
    observeDisconnect(ws, { info }).role = role
    ws.disconnectCause = cause
    ws.emit('close', code, Buffer.from('Participant timeout'))
    ws.emit('close', code, Buffer.from('private'))
    assert.equal(info.mock.callCount(), 1)
    const [fields, message] = info.mock.calls[0].arguments
    assert.equal(message, 'WebSocket disconnected')
    assert.ok(fields.durationMs >= 0)
    assert.deepEqual(fields, {
      role,
      code,
      cause: expected,
      durationMs: fields.durationMs
    })
  }
})
