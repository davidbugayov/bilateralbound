/* jshint node: true, esversion: 11, strict: true */
'use strict'

const { createHash } = require('node:crypto')
const chargeKey = (token) => createHash('sha256').update(token).digest('hex')
const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_DURATION_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

/**
 * In-memory subscription store with JSON file persistence.
 *
 * Subscriptions are tied to a Telegram user ID (telegramUserId from Telegram API),
 * NOT to a custom session ID. A user can have multiple custom IDs linked to one
 * subscription (e.g. anna_2025, client-ivan, session42 — all under one Telegram account).
 *
 * Data model:
 *   _subscriptions: Map<telegramUserId, { token, activatedAt, expiresAt, starsAmount, autoRenew }>
 *   _customIdIndex: Map<customId, telegramUserId>
 *   totalStars: number
 */
class SubscriptionService {
  /**
   * @param {Object} options
   * @param {Object} options.logger
   * @param {number} options.durationMs - Subscription validity (default 30 days)
   * @param {string} options.dataDir - Path to data directory
   */
  constructor({ logger, durationMs, dataDir, testMode } = {}) {
    this.logger = logger || console
    this.durationMs = durationMs || DEFAULT_DURATION_MS
    this._testMode = !!testMode

    /** Map<telegramUserId, { token, activatedAt, expiresAt, starsAmount, autoRenew }> */
    this._subscriptions = new Map()

    /** Map<customId, telegramUserId> — links customer IDs to a Telegram user */
    this._customIdIndex = new Map()

    // Keep only digests for replay protection, including after expiry.
    this._charges = new Set()

    /** Map<telegramUserId, string> — user's language preference (from /start payload) */
    this._userLanguages = new Map()

    // Total Stars received (for analytics)
    this.totalStars = 0

    if (dataDir) {
      this._dataDir = dataDir
    } else {
      this._dataDir = path.join(__dirname, '..', '..', 'data')
    }
    this._filePath = path.join(this._dataDir, 'subscriptions.json')

    // Debounce: coalesce multiple saves within 5s into one write
    this._saveTimer = null
    this._saveDebounceMs = 5000

    this._ensureDataDir()
    this._loadFromDisk()
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Activate subscription for a Telegram user.
   * Tokens must be unique — reusing a token is idempotent.
   * @param {number} telegramUserId - Telegram user ID
   * @param {string} token - Telegram payment charge ID
   * @param {number} starsAmount - Stars paid
   * @returns {{ success: boolean, expiresAt: number, error?: string }}
   */
  activate(telegramUserId, token, starsAmount, customId) {
    if (!telegramUserId || !token) {
      return { success: false, error: 'Missing telegramUserId or token' }
    }

    const key = chargeKey(token)
    const previous = this._subscriptions.get(telegramUserId)
    if (this._charges.has(key)) {
      return {
        success: false,
        duplicate: true,
        error: 'Payment already processed'
      }
    }
    const now = Date.now()
    const active = previous?.expiresAt > now
    const expiresAt = (active ? previous.expiresAt : now) + this.durationMs
    this._subscriptions.set(telegramUserId, {
      token,
      activatedAt: active ? previous.activatedAt : now,
      expiresAt,
      starsAmount: starsAmount || 0,
      autoRenew: active && previous.autoRenew
    })
    const link = customId && !this._customIdIndex.has(customId)
    if (link) this._customIdIndex.set(customId, telegramUserId)
    this._charges.add(key)
    this.totalStars += starsAmount || 0
    if (!this._saveImmediately()) {
      this.totalStars -= starsAmount || 0
      if (link) this._customIdIndex.delete(customId)
      this._charges.delete(key)
      if (previous) this._subscriptions.set(telegramUserId, previous)
      else this._subscriptions.delete(telegramUserId)
      this._scheduleSave()
      return { success: false, error: 'Could not persist payment' }
    }
    this.logger.info(
      {
        telegramUserId,
        expiresAt: new Date(expiresAt).toISOString(),
        stars: starsAmount
      },
      'Subscription activated'
    )

    return { success: true, expiresAt }
  }

  /**
   * Check if a Telegram user has an active subscription.
   * @param {number} telegramUserId
   * @returns {boolean}
   */
  isActive(telegramUserId) {
    this._purgeExpired()
    const sub = this._subscriptions.get(telegramUserId)
    if (!sub) return false
    if (sub.expiresAt <= Date.now()) {
      this._subscriptions.delete(telegramUserId)
      this._removeCustomIdsForUser(telegramUserId)
      this._scheduleSave()
      return false
    }
    return true
  }

  /**
   * Check if a custom session ID can be used (its owner has active subscription).
   * In test mode, IDs starting with '__test_' bypass the subscription check.
   * @param {string} customId
   * @returns {boolean}
   */
  isCustomIdAllowed(customId) {
    if (!customId) return false

    // Test mode bypass: any ID starting with '__test_' is always allowed
    if (this._testMode && customId.startsWith('__test_')) {
      return true
    }

    const telegramUserId = this._customIdIndex.get(customId)
    if (!telegramUserId) return false
    return this.isActive(telegramUserId)
  }

  /**
   * Get the telegramUserId that owns a custom ID.
   * Does NOT check subscription status — just returns the owner.
   * @param {string} customId
   * @returns {number|null}
   */
  getCustomIdOwner(customId) {
    if (!customId) return null
    this._purgeExpired()
    return this._customIdIndex.get(customId) || null
  }

  /**
   * Link a custom ID to a Telegram user.
   * Idempotent — if already linked to the same user, returns success.
   * @param {string} customId
   * @param {number} telegramUserId
   * @returns {{ success: boolean, error?: string }}
   */
  linkCustomId(customId, telegramUserId) {
    if (!customId || !telegramUserId) {
      return { success: false, error: 'Missing customId or telegramUserId' }
    }

    const existingOwner = this._customIdIndex.get(customId)
    if (existingOwner === telegramUserId) {
      return { success: true } // Already linked to this user
    }
    if (existingOwner) {
      return {
        success: false,
        error: 'This Client ID is already linked to another user'
      }
    }

    this._customIdIndex.set(customId, telegramUserId)
    this._saveImmediately()
    this.logger.info({ customId, telegramUserId }, 'Custom ID linked to user')
    return { success: true }
  }

  /**
   * Get subscription info for a Telegram user.
   * @param {number} telegramUserId
   * @returns {{ active: boolean, activatedAt: number|null, expiresAt: number|null, starsAmount: number|null, autoRenew: boolean, customIds: string[] }}
   */
  getStatus(telegramUserId) {
    this._purgeExpired()
    const sub = this._subscriptions.get(telegramUserId)
    if (!sub || sub.expiresAt <= Date.now()) {
      if (sub) {
        this._subscriptions.delete(telegramUserId)
        this._removeCustomIdsForUser(telegramUserId)
        this._scheduleSave()
      }
      return {
        active: false,
        activatedAt: null,
        expiresAt: null,
        starsAmount: null,
        autoRenew: false,
        customIds: []
      }
    }
    // Collect all custom IDs linked to this user
    const customIds = []
    for (const [cid, uid] of this._customIdIndex) {
      if (uid === telegramUserId) customIds.push(cid)
    }
    return {
      active: true,
      activatedAt: sub.activatedAt,
      expiresAt: sub.expiresAt,
      starsAmount: sub.starsAmount,
      autoRenew: sub.autoRenew || false,
      customIds
    }
  }

  /**
   * Get subscription status for a custom ID.
   * Looks up the telegramUserId from the customId index and returns full status.
   * @param {string} customId
   * @returns {{ active: boolean, activatedAt: number|null, expiresAt: number|null, starsAmount: number|null, telegramUserId: number|null }}
   */
  getStatusForCustomId(customId) {
    if (!customId) {
      return {
        active: false,
        activatedAt: null,
        expiresAt: null,
        starsAmount: null,
        telegramUserId: null
      }
    }
    const telegramUserId = this._customIdIndex.get(customId)
    if (!telegramUserId) {
      return {
        active: false,
        activatedAt: null,
        expiresAt: null,
        starsAmount: null,
        telegramUserId: null
      }
    }
    return this.getStatus(telegramUserId)
  }

  /**
   * Store the user's language preference (from /start __lang_ru payload).
   * Persisted to disk for use in subsequent commands (status/renew/cancel/autorenew).
   * @param {number} telegramUserId
   * @param {string} lang - Language code (e.g. 'ru', 'en')
   */
  setUserLanguage(telegramUserId, lang) {
    if (!telegramUserId || !lang) return
    this._userLanguages.set(telegramUserId, lang)
    this._saveImmediately()
    this.logger.info({ telegramUserId, lang }, 'User language stored')
  }

  /**
   * Retrieve stored language preference for a user.
   * Falls back to 'en' if not set.
   * @param {number} telegramUserId
   * @returns {string} Language code (e.g. 'ru', 'en')
   */
  getUserLanguage(telegramUserId) {
    return this._userLanguages.get(telegramUserId) || null
  }

  /**
   * Enable or disable auto-renew for a subscription.
   * @param {number} telegramUserId
   * @param {boolean} enabled
   * @returns {{ success: boolean, autoRenew: boolean, error?: string }}
   */
  setAutoRenew(telegramUserId, enabled) {
    if (!telegramUserId) {
      return { success: false, error: 'Missing telegramUserId' }
    }

    const sub = this._subscriptions.get(telegramUserId)
    if (!sub) {
      return { success: false, error: 'No subscription found for this user' }
    }

    sub.autoRenew = !!enabled
    this._saveImmediately()

    this.logger.info(
      { telegramUserId, autoRenew: sub.autoRenew },
      'Auto-renew ' + (sub.autoRenew ? 'enabled' : 'disabled')
    )

    return { success: true, autoRenew: sub.autoRenew }
  }

  /**
   * Get all subscriptions with autoRenew=true that expire within the given threshold.
   * Only returns subscriptions that haven't received an auto-renew invoice recently.
   * @param {number} thresholdMs - Time in ms until expiry (e.g. 24 hours)
   * @param {number} cooldownMs - Minimum time between auto-renew invoice sends (e.g. 24 hours)
   * @returns {Array<{telegramUserId: number, expiresAt: number, chatId: number}>}
   */
  getExpiringAutoRenewSubscriptions(
    thresholdMs = 24 * 60 * 60 * 1000,
    cooldownMs = 24 * 60 * 60 * 1000
  ) {
    this._purgeExpired()
    const now = Date.now()
    const results = []
    for (const [userId, sub] of this._subscriptions) {
      if (!sub.autoRenew) continue
      const timeUntilExpiry = sub.expiresAt - now
      if (timeUntilExpiry > 0 && timeUntilExpiry <= thresholdMs) {
        const lastSent = sub.invoiceSentAt || 0
        if (now - lastSent >= cooldownMs) {
          results.push({
            telegramUserId: userId,
            expiresAt: sub.expiresAt,
            chatId: userId // In private chats, chatId === telegramUserId
          })
        }
      }
    }
    return results
  }

  /**
   * Mark that an auto-renew invoice was sent to a user.
   * @param {number} telegramUserId
   */
  markAutoRenewInvoiceSent(telegramUserId) {
    const sub = this._subscriptions.get(telegramUserId)
    if (!sub) return
    sub.invoiceSentAt = Date.now()
    if (!this._saveImmediately()) this._scheduleSave()
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  /** Remove expired subscriptions from memory */
  _purgeExpired() {
    const now = Date.now()
    let dirty = false
    for (const [userId, sub] of this._subscriptions) {
      if (sub.expiresAt <= now) {
        this._subscriptions.delete(userId)
        this._removeCustomIdsForUser(userId)
        dirty = true
      }
    }
    if (dirty) this._scheduleSave()
  }

  /** Remove all custom IDs for a user */
  _removeCustomIdsForUser(telegramUserId) {
    for (const [cid, uid] of this._customIdIndex) {
      if (uid === telegramUserId) {
        this._customIdIndex.delete(cid)
      }
    }
  }

  /** Ensure data directory exists */
  _ensureDataDir() {
    try {
      if (!fs.existsSync(this._dataDir)) {
        fs.mkdirSync(this._dataDir, { recursive: true })
      }
    } catch (err) {
      this.logger.warn(
        { err },
        'Could not create data directory for subscriptions'
      )
    }
  }

  /** Load subscriptions from JSON file */
  _loadFromDisk() {
    try {
      if (!fs.existsSync(this._filePath)) {
        this.logger.info('No subscriptions file found, starting fresh')
        return
      }
      const raw = fs.readFileSync(this._filePath, 'utf-8')
      const data = JSON.parse(raw)

      for (const key of data.processedCharges || []) this._charges.add(key)
      // New format: subscriptions keyed by telegramUserId
      if (data.subscriptions && Array.isArray(data.subscriptions)) {
        for (const entry of data.subscriptions) {
          // Support both old (sessionId key) and new (telegramUserId key) formats
          const userId = entry.telegramUserId || entry.sessionId
          this._subscriptions.set(userId, {
            token: entry.token,
            activatedAt: entry.activatedAt,
            expiresAt: entry.expiresAt,
            starsAmount: entry.starsAmount || 0,
            invoiceSentAt: entry.invoiceSentAt || 0,
            autoRenew: entry.autoRenew || false
          })
          if (entry.token) this._charges.add(chargeKey(entry.token))
        }
      }

      // Load custom ID index
      if (data.customIds && Array.isArray(data.customIds)) {
        for (const link of data.customIds) {
          this._customIdIndex.set(link.customId, link.telegramUserId)
        }
      }

      // Load user language preferences
      if (data.userLanguages && typeof data.userLanguages === 'object') {
        for (const [userId, lang] of Object.entries(data.userLanguages)) {
          this._userLanguages.set(Number(userId), lang)
        }
      }

      this.totalStars = data.totalStars || 0
      this.logger.info(
        {
          count: this._subscriptions.size,
          customIds: this._customIdIndex.size,
          languages: this._userLanguages.size
        },
        'Subscriptions loaded from disk'
      )
    } catch (err) {
      this.logger.warn({ err }, 'Failed to load subscriptions, starting fresh')
    }
  }

  _scheduleSave() {
    if (this._saveTimer) clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null
      this._saveToDisk()
    }, this._saveDebounceMs)
  }

  /** Cancel any pending debounced save and persist immediately. */
  _saveImmediately() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer)
      this._saveTimer = null
    }
    return this._saveToDisk()
  }

  /** Persist subscriptions to JSON file (atomic: tmp + rename) */
  _saveToDisk() {
    // Serialize userLanguages Map to plain object
    const userLanguages = {}
    for (const [userId, lang] of this._userLanguages) {
      userLanguages[userId] = lang
    }

    const data = {
      processedCharges: [...this._charges],
      totalStars: this.totalStars,
      subscriptions: Array.from(this._subscriptions.entries()).map(
        ([userId, sub]) => ({
          telegramUserId: userId,
          token: sub.token,
          activatedAt: sub.activatedAt,
          expiresAt: sub.expiresAt,
          starsAmount: sub.starsAmount,
          invoiceSentAt: sub.invoiceSentAt || 0,
          autoRenew: sub.autoRenew || false
        })
      ),
      customIds: Array.from(this._customIdIndex.entries()).map(
        ([customId, userId]) => ({
          customId,
          telegramUserId: userId
        })
      ),
      userLanguages
    }
    const tmpPath = this._filePath + '.tmp'
    try {
      // Atomic write: write to temp file, then rename (filesystem-level atomic)
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
      fs.renameSync(tmpPath, this._filePath)
      return true
    } catch (err) {
      this.logger.error({ err }, 'Failed to save subscriptions to disk')
      // Clean up temp file on error
      try {
        fs.unlinkSync(tmpPath)
      } catch {
        /* ignore */
      }
    }
  }
}

module.exports = SubscriptionService
