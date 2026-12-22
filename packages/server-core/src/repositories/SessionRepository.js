'use strict'
const backgrounds = require('@emdr/shared/session-backgrounds')
// Интерфейс для управления данными сессий

// Maximum number of sessions to prevent memory exhaustion
const MAX_SESSIONS = 1000

class SessionRepository {
  /**
   * Конструктор SessionRepository
   */
  constructor() {
    this.sessions = new Map()
    // LRU tracking - Map сохраняет порядок вставки, первый = самый старый
    this.accessOrder = new Map() // sessionId -> lastAccessTime
  }

  /**
   * Update access time for LRU tracking
   * @param {string} sessionId
   * @private
   */
  _touchSession(sessionId) {
    // Удаляем и добавляем заново чтобы переместить в конец Map
    this.accessOrder.delete(sessionId)
    this.accessOrder.set(sessionId, Date.now())
  }

  _ensureCapacity() {
    if (this.sessions.size < MAX_SESSIONS) return true
    for (const id of this.accessOrder.keys()) {
      if (!this.sessions.get(id).clients.size) return this.delete(id)
    }
    return false
  }

  /**
   * Валидация пользовательского ID сессии: латиница/цифры/подчеркивание/дефис, 3..64 символа
   * @param {string} id - ID для валидации
   * @returns {boolean} Результат валидации
   */
  isValidCustomId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(id)
  }

  /**
   * Создает новую сессию с случайным ID
   * @param {Object} sessionData - Данные сессии
   * @returns {Promise<Object>} Созданная сессия
   */
  async create(sessionData = {}) {
    const { v4: uuidv4 } = await import('uuid')
    return this._createInternal(uuidv4().substring(0, 6), sessionData)
  }

  /**
   * Находит или создает сессию по ID
   * @param {string} id - ID сессии
   * @param {Object} sessionData - Данные сессии
   * @returns {Object|null} Сессия или null если ID невалиден
   */
  findOrCreateById(id, sessionData = {}) {
    if (!this.isValidCustomId(id)) {
      return null
    }
    return this.sessions.get(id) || this._createInternal(id, sessionData)
  }

  /**
   * Внутренний метод создания сессии
   * @param {string} id - ID сессии
   * @param {Object} sessionData - Данные сессии
   * @returns {Object} Созданная сессия
   */
  _createInternal(id, sessionData = {}) {
    // Создаем базовый ballState с дефолтными значениями
    const defaultBallState = {
      speed: 30,
      radius: 40,
      colorBall: '#60a5fa',
      colorBg: backgrounds.night,
      paused: true,
      soundEnabled: false,
      soundType: 'soft',
      ballEmoji: null,
      infinity: false,
      trackBand: 'center'
    }

    // Применяем пользовательские значения только если они есть
    const ballState =
      sessionData.ballState && Object.keys(sessionData.ballState).length > 0
        ? { ...defaultBallState, ...sessionData.ballState }
        : defaultBallState

    // Enforce session limit before creating new one
    if (!this._ensureCapacity()) return null

    const session = {
      id,
      ballState,
      controllerConnected: false,
      viewerConnected: false,
      viewerScreenSize: null,
      language: 'en', // Язык сессии (синхронизируется между контроллером и вьювером)
      createdAt: Date.now(),
      lastActivity: Date.now(),
      lastStateUpdate: Date.now(), // Время последнего обновления состояния (для детекции неактивности)
      pendingDeleteAt: null,
      /**
       * @type {Map<WebSocket, {role: string, connectedAt: number, sessionId: string}>}
       */
      clients: new Map()
    }

    this.sessions.set(session.id, session)
    this._touchSession(session.id) // Track in LRU
    return session
  }

  /**
   * Находит сессию по ID
   * @param {string} sessionId - ID сессии
   * @returns {Object|null} Сессия или null если не найдена
   */
  findById(sessionId) {
    const session = this.sessions.get(sessionId)
    if (session) {
      this._touchSession(sessionId) // Update LRU on access
    }
    return session || null
  }

  /**
   * Удаляет сессию по ID
   * @param {string} sessionId - ID сессии
   * @returns {boolean} Успех удаления
   */
  delete(sessionId) {
    this.accessOrder.delete(sessionId)
    return this.sessions.delete(sessionId)
  }

  /**
   * Возвращает все сессии
   * @returns {Array} Массив сессий
   */
  getAll() {
    return Array.from(this.sessions.values())
  }

  cleanupExpired(maxAge = 60 * 60 * 1000) {
    const now = Date.now()
    const expired = []
    for (const [id, session] of this.sessions) {
      if (session.clients.size) continue
      // A recent disconnect always gets its full reconnect window.
      const deadline =
        session.pendingDeleteAt ??
        Math.min(
          session.createdAt + maxAge,
          session.lastActivity + 30 * 60 * 1000
        )
      if (now < deadline) continue
      this.delete(id)
      expired.push({
        id,
        session,
        reason: session.pendingDeleteAt ? 'disconnected' : 'inactive'
      })
    }
    return expired
  }
}

module.exports = SessionRepository
