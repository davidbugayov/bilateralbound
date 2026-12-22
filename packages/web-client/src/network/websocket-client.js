/**
 * WebSocketClient - Модернизированный клиент для WebSocket соединений
 * Использует современные возможности JavaScript для лучшей надежности
 */
'use strict'

const { SessionClock, epoch } = require('./session-clock')
const CLOCK_RETRY_DELAYS = [250, 350, 700, 1400, 2800]

class WebSocketClient {
  constructor(sessionId, role, options = {}) {
    if (!sessionId || typeof sessionId !== 'string') {
      throw new Error(
        'Valid sessionId (string) is required for WebSocket connection'
      )
    }
    if (!role || !['controller', 'viewer'].includes(role)) {
      throw new Error(
        'Valid role ("controller" or "viewer") is required for WebSocket connection'
      )
    }
    const globalConfig = globalThis.BBConfig?.network || {}
    this.config = {
      isSecure: globalThis.location.protocol === 'https:',
      maxReconnectAttempts: globalConfig.maxReconnectAttempts || 50,
      reconnectInterval: globalConfig.reconnectDelay || 3000,
      heartbeatInterval: globalConfig.heartbeatInterval || 25000,
      messageTimeout: globalConfig.messageTimeout || 5000,
      coalesceTypes: globalConfig.coalesceTypes || ['controller_update'],
      coalesceDelayMs: globalConfig.coalesceDelayMs || 16, // ~60fps
      ...options
    }
    this.sessionId = sessionId
    this.role = role
    this.ws = null
    this._intentionallyClosed = false
    this.isConnected = false
    this.isConnecting = false
    this.eventHandlers = new Map()
    this.pendingMessages = new Map()
    this.messageIdCounter = 0
    this.reconnectTimer = null
    this.heartbeatTimer = null
    this._coalesceBuffers = new Map() // type -> latest payload
    this._coalesceTimers = new Map() // type -> timer id
    this.url = this._generateWebSocketUrl()
    this._stats = {
      messagesSent: 0,
      messagesReceived: 0,
      reconnectCount: 0,
      lastActivity: Date.now(),
      rttMs: 0,
      jitterMs: 0,
      _lastRttSamples: []
    }
    // Фоновая живучесть: отслеживаем visibility для немедленного переподключения
    this.audioResumeTime = null
    this._visibilityHandler = () => {
      // A fresh heartbeat ACK follows any pause queued while the tab was frozen.
      this.audioResumeTime = document.hidden ? Infinity : Math.round(epoch())
      if (document.visibilityState === 'visible' && this.isConnected) {
        this.refreshHeartbeat?.()
        return
      }
      if (
        document.visibilityState === 'visible' &&
        !this._intentionallyClosed &&
        !this.isConnected &&
        !this.isConnecting
      ) {
        this.log('Tab visible — triggering immediate reconnect', 'info')
        this.connect().catch(() => {})
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._visibilityHandler)
    }
  }
  _generateWebSocketUrl() {
    const protocol = this.config.isSecure ? 'wss:' : 'ws:'
    const host = globalThis.location.host
    const url = new URL(`${protocol}//${host}`)
    // Use HMAC-signed WS token for authentication (set by server in HTML)
    const token = globalThis.__WS_TOKEN__
    if (token) {
      url.searchParams.set('token', token)
    } else {
      // Fallback for legacy / dev: pass sessionId and role directly
      url.searchParams.set('sessionId', this.sessionId)
      url.searchParams.set('role', this.role)
    }
    return url.toString()
  }
  /**
   * Подключение к WebSocket серверу
   */
  async connect() {
    if (this.isConnected || this.isConnecting) {
      this.log('Connection already in progress or established')
      return
    }
    if (this._intentionallyClosed) return
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    return new Promise((resolve, reject) => {
      this.isConnecting = true
      let socket
      try {
        socket = new WebSocket(this.url)
      } catch (error) {
        this.isConnecting = false
        this._scheduleReconnect()
        reject(error)
        return
      }
      this.ws = socket
      this.cancelOpening = () => {
        clearTimeout(timeout)
        reject(new Error('Connection cancelled'))
      }
      let opened = false
      const timeout = setTimeout(() => {
        if (this.ws !== socket || opened) return
        socket.close()
        this._handleClose({ code: 1006, reason: 'Connection timeout' })
        reject(new Error('Connection timeout'))
      }, 10000)
      socket.onopen = () => {
        clearTimeout(timeout)
        if (this.ws !== socket) return
        this.cancelOpening = null
        opened = true
        this._handleConnectionSuccess()
        resolve()
      }
      socket.onmessage = (event) => {
        if (this.ws === socket) this._handleMessage(event)
      }
      socket.onerror = (error) => {
        if (this.ws !== socket) return
        this._handleError(error)
        // The browser follows error with close. Only close owns retry scheduling.
        if (!opened) reject(new Error('WebSocket connection failed'))
      }
      socket.onclose = (event) => {
        clearTimeout(timeout)
        if (this.ws !== socket) return
        if (!opened) reject(new Error('WebSocket closed before opening'))
        this._handleClose(event)
      }
    })
  }
  /**
   * Улучшенная отправка с приоритетами и буферизацией.
   * Queues messages when not connected instead of throwing — they are flushed on open.
   */
  async send(type, payload, options = {}) {
    if (!this.isConnected) {
      // Queue for later delivery when connection is established
      if (!this._sendQueue) this._sendQueue = []
      // Cap queue to prevent unbounded memory growth during long disconnections
      const MAX_QUEUE = 50
      if (this._sendQueue.length >= MAX_QUEUE) {
        this._sendQueue.shift()
        this.log(
          `Send queue full (${MAX_QUEUE}), dropping oldest message`,
          'warning'
        )
      }
      this._sendQueue.push({ type, payload, options })
      this.log(
        `Queued ${type} message (${this._sendQueue.length} pending)`,
        'warning'
      )
      // Trigger connection if not already connecting
      if (
        !this.isConnecting &&
        !this.reconnectTimer &&
        !this._stats.reconnectCount
      ) {
        this.connect().catch(() => {})
      }
      return
    }
    const priorityTypes = ['controller_update', 'heartbeat']
    const isPriority = priorityTypes.includes(type)
    if (isPriority) {
      const messageId = ++this.messageIdCounter
      const message = {
        id: messageId,
        type,
        payload,
        timestamp: Date.now(),
        priority: true
      }
      return this._sendWithResponse(message, type, options)
    } else if (
      this.config.coalesceTypes.includes(type) &&
      !options.expectResponse
    ) {
      this._coalesceMessage(type, payload)
    } else {
      const messageId = ++this.messageIdCounter
      const message = { id: messageId, type, payload, timestamp: Date.now() }
      return this._sendWithResponse(message, type, options)
    }
  }
  _sendWithResponse(message, type, options) {
    if (options.expectResponse) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.pendingMessages.delete(message.id)
          reject(new Error(`Message timeout: ${type}`))
        }, this.config.messageTimeout)
        this.pendingMessages.set(message.id, { resolve, reject, timeout })
        this._sendMessage(message)
      })
    } else {
      this._sendMessage(message)
    }
  }
  _coalesceMessage(type, payload) {
    this._coalesceBuffers.set(type, payload)
    if (!this._coalesceTimers.has(type)) {
      const timerId = setTimeout(() => {
        const latest = this._coalesceBuffers.get(type)
        this._coalesceBuffers.delete(type)
        this._coalesceTimers.delete(type)
        const coalescedMessage = {
          id: ++this.messageIdCounter,
          type,
          payload: latest,
          timestamp: Date.now(),
          batched: true
        }
        try {
          this._sendMessage(coalescedMessage)
        } catch (e) {
          this.log(`Coalesced send failed: ${e.message}`, 'warning')
        }
      }, this.config.coalesceDelayMs)
      this._coalesceTimers.set(type, timerId)
    }
  }
  /**
   * Регистрация обработчика события
   */
  on(eventType, handler) {
    if (!this.eventHandlers.has(eventType)) {
      this.eventHandlers.set(eventType, [])
    }
    this.eventHandlers.get(eventType).push(handler)
  }
  off(eventType, handler) {
    const handlers = this.eventHandlers.get(eventType)
    if (!handlers) return
    const idx = handlers.indexOf(handler)
    if (idx !== -1) handlers.splice(idx, 1)
  }
  close() {
    this._intentionallyClosed = true
    this.cancelOpening?.()
    this.cancelOpening = null
    this._clearTimers()
    if (typeof document !== 'undefined' && this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler)
    }
    if (this.ws) {
      this.ws.onclose = null // prevent reconnect on intentional close
      const ws = this.ws
      this.ws = null
      try {
        ws.close(1000, 'Client closed')
      } catch {
        /* already closing */
      }
    }
    this.isConnected = false
    this.isConnecting = false
  }
  getStats() {
    return {
      messagesSent: this._stats.messagesSent,
      messagesReceived: this._stats.messagesReceived,
      reconnectCount: this._stats.reconnectCount,
      lastActivity: this._stats.lastActivity,
      clockOffsetMs: this.clockOffsetMs ?? null,
      rttMs: this._stats.rttMs,
      jitterMs: this._stats.jitterMs
    }
  }
  _handleConnectionSuccess() {
    this.isConnected = true
    this.isConnecting = false
    const isReconnection = this._stats.reconnectCount > 0
    this.awaitingHeartbeat = false
    this.stableTimer = null
    this._stats.lastActivity = Date.now()
    this.clockOffsetMs = null
    this.clock = new SessionClock()
    this._stats._lastRttSamples = []
    this._startHeartbeat()
    this._emit('open', {
      sessionId: this.sessionId,
      role: this.role,
      isReconnection
    })
    this.log(
      'Connected successfully' + (isReconnection ? ' (reconnected)' : '')
    )
    // Flush queued messages
    if (this._sendQueue && this._sendQueue.length > 0) {
      const queue = this._sendQueue
      this._sendQueue = []
      this.log(`Flushing ${queue.length} queued messages`)
      for (const msg of queue) {
        this.send(msg.type, msg.payload, msg.options)
      }
    }
  }
  _handleMessage(event) {
    try {
      const message = JSON.parse(event.data)
      this._stats.messagesReceived++
      this._stats.lastActivity = Date.now()
      if (message.type === 'heartbeat_ack') {
        const { clientTime, serverTime } = message.payload || {}
        if (!Number.isFinite(clientTime) || !Number.isFinite(serverTime)) return
        if (this.audioResumeTime !== null && clientTime >= this.audioResumeTime)
          this.audioResumeTime = null
        if (clientTime >= this.lastHeartbeat) this.awaitingHeartbeat = false
        // An open socket alone cannot prove that the server receives messages.
        if (this._stats.reconnectCount && this.stableTimer === null) {
          this.stableTimer = setTimeout(() => {
            this._stats.reconnectCount = 0
            globalThis.dispatchEvent?.(
              new CustomEvent('bb_metrika_ws_reconnect')
            )
          }, 15000)
        }
        const poor = this.clock.poor
        const rtt = this.clock.sample(clientTime, serverTime)
        if (rtt !== null) {
          this.clockOffsetMs =
            this.clock.offset === null ? null : this.clock.now() - Date.now()
          this._updateNetworkMetrics(rtt)
          if (poor !== this.clock.poor)
            this._emit('link_quality', this.clock.poor)
        }
        return
      }
      if (this._handlePendingMessage(message)) return
      this._emit(message.type, message.payload)
      this._emit('message', message)
    } catch (error) {
      this.log(`Failed to parse message: ${error.message}`, 'error')
      this._emit('error', { error, type: 'parse', rawData: event.data })
    }
  }
  _handlePendingMessage(message) {
    if (!message.id || !this.pendingMessages.has(message.id)) return false
    const pending = this.pendingMessages.get(message.id)
    clearTimeout(pending.timeout)
    this.pendingMessages.delete(message.id)
    pending.resolve(message.payload)
    return true
  }
  _updateNetworkMetrics(rtt) {
    this._stats._lastRttSamples.push(rtt)
    if (this._stats._lastRttSamples.length > 20) {
      this._stats._lastRttSamples.shift()
    }
    const n = this._stats._lastRttSamples.length
    const avg = this._stats._lastRttSamples.reduce((a, b) => a + b, 0) / n
    const variance =
      this._stats._lastRttSamples.reduce(
        (a, b) => a + Math.pow(b - avg, 2),
        0
      ) / n
    const jitter = Math.sqrt(variance)
    this._stats.rttMs = Math.round(avg)
    this._stats.jitterMs = Math.round(jitter)
    this._emit('net_metrics', {
      rttMs: this._stats.rttMs,
      jitterMs: this._stats.jitterMs
    })
  }
  _handleClose(event) {
    this.ws = null
    this.cancelOpening = null
    this.isConnecting = false
    this.isConnected = false
    this._clearTimers()
    const terminal = [1008, 4001].includes(event.code)
    if (terminal) this.close()
    this._emit('close', event)
    if (event.code === 1008 && event.reason === 'Participant timeout') {
      this._emit('session_timeout')
      return
    }
    if (terminal) this._emit('maxReconnectAttemptsReached')
    // Если обработчик 'close' намеренно закрыл сокет (close() во время события) —
    // не планировать переподключение (например, сессия удалена на сервере).
    if (event.code !== 1000 && !this._intentionallyClosed) {
      this._scheduleReconnect()
    }
  }
  _handleError(error) {
    this._emit('error', { error, type: 'websocket' })
  }
  _scheduleReconnect() {
    if (
      this._intentionallyClosed ||
      this.reconnectTimer ||
      this.isConnected ||
      this.isConnecting
    )
      return
    if (this._stats.reconnectCount >= this.config.maxReconnectAttempts) {
      this.log('Max reconnection attempts reached', 'error')
      this._emit('maxReconnectAttemptsReached')
      return
    }
    this._stats.reconnectCount++
    const baseDelay =
      this.config.reconnectInterval *
      Math.pow(1.5, this._stats.reconnectCount - 1)
    // Cap at 60s and add jitter to prevent thundering herd on server restart
    const maxDelay = 60000
    const cappedDelay = Math.min(maxDelay, baseDelay)
    const jitter = cappedDelay * (0.5 + Math.random() * 0.5)
    const delay = Math.round(jitter)
    this.log(
      `Reconnecting in ${Math.round(delay / 1000)}s (attempt ${this._stats.reconnectCount})`
    )
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect().catch(() => {})
    }, delay)
  }
  _startHeartbeat() {
    // Use setTimeout chain instead of setInterval — more reliable in background tabs
    // where setInterval gets throttled to 1+ minute.
    const socket = this.ws
    const expire = () => {
      if (this.ws !== socket) return
      socket.onclose = null
      socket.close()
      this._handleClose({ code: 1006, reason: 'Heartbeat timeout' })
    }
    const sendHeartbeat = () => {
      if (this.ws !== socket || !this.isConnected) return
      if (this.awaitingHeartbeat && !globalThis.document?.hidden) {
        expire()
        return
      }
      this.awaitingHeartbeat = true
      this.lastHeartbeat = Math.round(epoch())
      this.send('heartbeat', { timestamp: this.lastHeartbeat }).catch(expire)
      this.heartbeatTimer = setTimeout(
        sendHeartbeat,
        this.config.heartbeatInterval
      )
    }
    // Keep clock probes independent of the heartbeat watchdog. A slow initial
    // burst should not leave both screens on different clocks for 25 seconds.
    const calibrate = (remaining) => {
      clearTimeout(this.clockProbeTimer)
      let retry = 0
      const probe = () => {
        if (
          this.ws !== socket ||
          !this.isConnected ||
          globalThis.document?.hidden
        )
          return
        if (!remaining && !this.clock.needsCalibration()) return
        this.send('heartbeat', { timestamp: Math.round(epoch()) }).catch(
          () => {}
        )
        if (remaining) remaining--
        const delay = remaining ? 175 : CLOCK_RETRY_DELAYS[retry++]
        if (delay !== undefined) this.clockProbeTimer = setTimeout(probe, delay)
      }
      this.clockProbeTimer = setTimeout(probe, 250)
    }
    // A suspended tab may resume before the browser delivers its queued ACK.
    this.refreshHeartbeat = () => {
      clearTimeout(this.heartbeatTimer)
      this.awaitingHeartbeat = false
      sendHeartbeat()
      calibrate(2)
    }
    sendHeartbeat()
    calibrate(5)
  }
  _sendMessage(message) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message))
      this._stats.messagesSent++
    } else {
      throw new Error('WebSocket is not connected')
    }
  }
  _emit(eventType, data) {
    const handlers = this.eventHandlers.get(eventType)
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(data)
        } catch (error) {
          this.log(
            `Error in event handler for ${eventType}: ${error.message}`,
            'error'
          )
        }
      }
    }
  }
  _clearTimers() {
    this.refreshHeartbeat = null
    clearTimeout(this.stableTimer)
    clearTimeout(this.clockProbeTimer)
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.heartbeatTimer) {
      clearTimeout(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    for (const timerId of this._coalesceTimers.values()) {
      clearTimeout(timerId)
    }
    this._coalesceTimers.clear()
    this._coalesceBuffers.clear()
  }
  log(message, type = 'info') {
    const timestamp = new Date().toLocaleTimeString()
    const prefix = `[WS:${this.role}]`
    const coloredMessage = `%c${prefix} ${message}`
    let style
    if (type === 'error') {
      style = 'color: #ef4444; font-weight: bold;'
    } else if (type === 'warning') {
      style = 'color: #f59e0b; font-weight: bold;'
    } else {
      style = 'color: #3b82f6; font-weight: bold;'
    }
    console[type === 'error' ? 'error' : 'log'](
      coloredMessage,
      style,
      timestamp
    )
  }
}

if (typeof globalThis !== 'undefined') {
  globalThis.WebSocketClient = WebSocketClient
}

module.exports = WebSocketClient
