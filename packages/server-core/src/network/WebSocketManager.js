'use strict'
const UNPAIRED_TIMEOUT_MS = 15 * 60 * 1000

class WebSocketManager {
  constructor(sessionRepository, logger) {
    this.sessionRepository = sessionRepository
    this.logger = logger
    this._wsIndex = new Map() // reverse map: ws → {sessionId, role}
  }

  addClient(sessionId, ws, role) {
    const session = this.sessionRepository.findById(sessionId)
    if (!session) {
      return false
    }
    session.clients.set(ws, {
      role,
      connectedAt: Date.now(),
      sessionId
    })
    this._wsIndex.set(ws, { sessionId, role })
    // Обновляем статус подключения
    if (role === 'controller') {
      session.controllerConnected = true
    } else if (role === 'viewer') {
      session.viewerConnected = true
    }

    session.pendingDeleteAt = null
    this._updatePairTimer(session)
    this.logger.logSession(sessionId, `${role} connected via WebSocket`)
    return true
  }

  removeClient(ws) {
    const entry = this._wsIndex.get(ws) // O(1)
    if (!entry) return null

    this._wsIndex.delete(ws)
    const { sessionId, role } = entry
    const session = this.sessionRepository.findById(sessionId)
    if (!session) return sessionId

    session.clients.delete(ws)
    this._updateConnectionStatus(session, role)
    this._updatePairTimer(session)
    this.logger.logSession(sessionId, `${role} disconnected via WebSocket`)

    return sessionId
  }

  /**
   * Returns {sessionId, role} for a WS connection in O(1).
   * @param {WebSocket} ws
   * @returns {{sessionId: string, role: string}|null}
   */
  getClientInfo(ws) {
    return this._wsIndex.get(ws) || null
  }

  _updatePairTimer(session) {
    if (
      !session.clients.size ||
      (session.controllerConnected && session.viewerConnected)
    ) {
      clearTimeout(session.pairTimer)
      session.pairTimer = null
      return
    }

    // Additional tabs of the same role must not extend the waiting period.
    if (session.pairTimer) return
    session.pairTimer = setTimeout(() => {
      session.pairTimer = null
      for (const ws of session.clients.keys()) {
        if (ws.readyState === 1) ws.disconnectCause = 'participant_timeout'
        ws.close(1008, 'Participant timeout')
      }
    }, UNPAIRED_TIMEOUT_MS)
    session.pairTimer.unref()
  }

  _updateConnectionStatus(session, disconnectedRole) {
    let hasController = false
    let hasViewer = false
    for (const [, info] of session.clients) {
      if (info.role === 'controller') {
        hasController = true
      }
      if (info.role === 'viewer') {
        hasViewer = true
      }
    }

    if (disconnectedRole === 'controller') {
      session.controllerConnected = hasController
    } else if (disconnectedRole === 'viewer') {
      session.viewerConnected = hasViewer
    }
  }

  getClients(sessionId, role = null) {
    const session = this.sessionRepository.findById(sessionId)
    if (!session) {
      return []
    }

    if (role) {
      return Array.from(session.clients.entries())
        .filter(([, info]) => info.role === role)
        .map(([client, info]) => ({ client, info }))
    }

    return Array.from(session.clients.entries()).map(([client, info]) => ({
      client,
      info
    }))
  }

  /**
   * Check if a session has at least one client of the given role.
   * More efficient than getClients().some() — no array allocation.
   * @param {string} sessionId
   * @param {string} role
   * @returns {boolean}
   */
  hasRole(sessionId, role) {
    const session = this.sessionRepository.findById(sessionId)
    if (!session) return false
    for (const [, info] of session.clients) {
      if (info.role === role) return true
    }
    return false
  }
}

module.exports = WebSocketManager
