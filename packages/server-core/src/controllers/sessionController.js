'use strict'
const { isSynthetic } = require('../services/acquisition')

const { SUPPORTED_LANGS } = require('../services/LocalizationService')
const backgrounds = require('@emdr/shared/session-backgrounds')
const ValidationUtils = require('../utils/validation')
const { clearStateCache } = require('../network/middleware')

function registerSessionRoutes(
  app,
  sessionService,
  apiCache,
  analytics,
  { requireSession, logger, localizationService },
  access
) {
  // Health check (from expressApp L466-474)
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      sessions: sessionService.getSessionCount(),
      uptime: process.uptime()
    })
  })

  // Analytics endpoint — localhost only (from expressApp L477-489)
  app.get('/api/analytics', (req, res) => {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
    const host = req.get('host') || ''
    const hasLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
      host
    )
    // The local TLS proxy can itself appear as a loopback client to Express.
    if (
      !loopback.includes(req.socket?.remoteAddress) ||
      !hasLocalHost ||
      req.get('x-forwarded-for') !== undefined
    ) {
      return res.status(403).json({ error: 'Forbidden' })
    }
    const count = sessionService.getSessionCount()
    analytics.updatePeak(count)
    res.json(analytics.getStats(count))
  })

  function visitKey(req) {
    if (isSynthetic(req)) return null
    const host = req.hostname
    if (
      !['emdrbilateral.online', 'emdrbilateral.ru'].includes(host) ||
      req.get('origin') !== 'https://' + host
    )
      return null
    return req.get('x-bb-visit')
  }
  app.post('/api/audience/visit', (req, res) => {
    if (
      !analytics.recordVisit(
        visitKey(req),
        undefined,
        req.get('x-bb-ai'),
        req.get('x-bb-entry') === 'landing',
        req.get('x-bb-group'),
        req.get('x-bb-page')
      )
    )
      return res.sendStatus(400)
    return res.sendStatus(204)
  })

  app.post('/api/audience/metric', (req, res) => {
    res.sendStatus(
      analytics.recordMetric(visitKey(req), req.get('x-bb-metric')) ? 204 : 400
    )
  })
  app.post('/api/audience/copied', (req, res) => {
    analytics.recordCopy(visitKey(req))
    return res.sendStatus(204)
  })

  function sessionOptions(req) {
    const language = req.body?.language
    return {
      synthetic: isSynthetic(req),
      language: SUPPORTED_LANGS.includes(language)
        ? language
        : localizationService.detectLanguage(req)
    }
  }

  // Create session (from expressApp L686-699)
  app.post('/api/session', async (req, res) => {
    try {
      const initial = ValidationUtils.validateBallStateUpdates({
        colorBg: req.body?.colorBg
      })
      if (!initial.colorBg && req.body?.theme === 'light') {
        initial.colorBg = backgrounds.morning
      }
      const session = await sessionService.createSession(
        initial,
        sessionOptions(req)
      )
      const key = visitKey(req)
      if (key)
        analytics.recordVisit(
          key,
          session.id,
          req.get('x-bb-ai'),
          req.get('x-bb-entry') === 'landing',
          req.get('x-bb-group'),
          req.get('x-bb-page')
        )
      logger.debug(
        { sessionId: session.id, requestId: req.id },
        'New session created'
      )
      res.json({ sessionId: session.id })
    } catch (error) {
      logger.error({ err: error, requestId: req.id }, 'Error creating session')
      analytics.recordSessionError('unknown', 'session_create_error')
      res
        .status(500)
        .json({ error: 'Internal server error', requestId: req.id })
    }
  })

  // Reserve/create permanent link — idempotent (from expressApp L701-723)
  // Subscription gating: only premium users can reserve custom/permanent links.
  // Accepts optional proofCustomId body param — if sessionId is not linked but
  // proofCustomId belongs to an active subscription, auto-link sessionId to same user.
  app.post('/api/session/:sessionId/reserve', async (req, res) => {
    const { sessionId } = req.params
    try {
      const allowed = await access.check({
        id: sessionId,
        proof: req.body?.proofCustomId
      })
      if (!allowed) {
        return res.status(402).json({
          error: 'Subscription required',
          i18nKey: 'links.errorCreatingSubscription',
          message:
            'Permanent session links require an active subscription. Support the project via @emdrbilateral_bot'
        })
      }

      const session = sessionService.findOrCreateSession(
        sessionId,
        {},
        sessionOptions(req)
      )
      if (!session) {
        return res
          .status(400)
          .json({ error: 'Invalid session id', requestId: req.id })
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`
      res.json({
        sessionId: session.id,
        viewerUrl: `${baseUrl}/s/${session.id}`,
        controllerUrl: `${baseUrl}/c/${session.id}`
      })
    } catch (error) {
      if (error.status === 503)
        return res.status(503).json({ error: error.message })
      logger.error({ err: error, requestId: req.id }, 'Error reserving session')
      analytics.recordSessionError(sessionId, 'session_reserve_error')
      res
        .status(500)
        .json({ error: 'Internal server error', requestId: req.id })
    }
  })

  // Get session info (from expressApp L724-738)
  app.get('/api/session/:sessionId', requireSession, (req, res) => {
    const session = req.session
    res.json({
      id: session.id,
      controllerConnected: session.controllerConnected,
      viewerConnected: session.viewerConnected,
      language: session.language,
      createdAt: session.createdAt,
      lastActivity: session.lastActivity
    })
  })

  // Get session state with apiCache (from expressApp L739-778)
  app.get('/api/session/:sessionId/state', requireSession, (req, res) => {
    const { sessionId } = req.params
    const session = req.session
    const cacheKey = `state_${sessionId}`
    const cached = apiCache.get(cacheKey)
    const adaptiveTTL = 50
    if (cached && Date.now() - cached.timestamp < adaptiveTTL) {
      res.set('X-Cache-Status', 'HIT')
      return res.json(cached.data)
    }

    const responseData = {
      ...session.ballState,
      viewerConnected: session.viewerConnected,
      controllerConnected: session.controllerConnected,
      viewerScreenSize: session.viewerScreenSize
    }
    // Normalize direction vx/vy briefly after screen size change for API stability
    if (
      session.normalizeDirectionUntilTs &&
      Date.now() < session.normalizeDirectionUntilTs
    ) {
      const clamp01 = (v) =>
        Math.max(-1, Math.min(1, typeof v === 'number' ? v : 0))
      responseData.vx = clamp01(responseData.vx)
      responseData.vy = clamp01(responseData.vy)
    }

    apiCache.set(cacheKey, {
      data: responseData,
      timestamp: Date.now(),
      type: 'ball_state'
    })
    res.set('X-Cache-Status', 'MISS')
    res.json(responseData)
  })

  // Controller connect (from expressApp L779-794)
  app.post(
    '/api/session/:sessionId/controller/connect',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      sessionService.updateBallState(sessionId, req.body)
      const session = req.session
      session.controllerConnected = true
      clearStateCache(apiCache, sessionId)

      sessionService.broadcast.broadcastControllerConnection(sessionId, true)

      res.json({ success: true, message: 'Controller connected' })
    }
  )

  // Controller update (from expressApp L797-815)
  app.post(
    '/api/session/:sessionId/controller/update',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      const updates = req.body

      const success = sessionService.updateBallState(sessionId, updates)

      if (success) {
        clearStateCache(apiCache, sessionId)
        res.json({ success: true })
      } else {
        res.status(400).json({ error: 'Failed to update ball state' })
      }
    }
  )

  // Set language (from expressApp L917-939)
  app.post('/api/session/:sessionId/language', requireSession, (req, res) => {
    const { sessionId } = req.params
    const { language } = req.body || {}

    if (typeof language !== 'string' || !/^[a-z]{2,5}$/.test(language)) {
      return res
        .status(400)
        .json({ error: 'Invalid language code', requestId: req.id })
    }

    const success = sessionService.setLanguage(sessionId, language)
    if (!success) {
      return res
        .status(500)
        .json({ error: 'Failed to set language', requestId: req.id })
    }

    return res.json({ success: true, language })
  })
}

module.exports = { registerSessionRoutes }
