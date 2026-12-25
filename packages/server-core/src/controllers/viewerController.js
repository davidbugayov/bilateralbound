'use strict'

const { clearStateCache } = require('../network/middleware')
const ValidationUtils = require('../utils/validation')

function registerViewerRoutes(
  app,
  sessionService,
  webSocketManager,
  broadcastService,
  { requireSession, logger, analytics }
) {
  app.post(
    '/api/session/:sessionId/viewer/setup',
    requireSession,
    (req, res) => {
      const stage = req.body?.stage
      if (stage !== 'shown' && stage !== 'opened') return res.sendStatus(400)
      if (!req.session.viewerConnected) return res.sendStatus(409)
      analytics.recordSetup(req.params.sessionId, stage)
      return res.sendStatus(204)
    }
  )

  app.post(
    '/api/session/:sessionId/viewer/check',
    requireSession,
    (req, res) => {
      const { session } = req
      const hasController = [
        ...webSocketManager.getClients(req.params.sessionId)
      ].some(
        ({ client, info }) =>
          info.role === 'controller' && client.readyState === 1
      )
      const soundType = session.ballState.soundEnabled
        ? session.ballState.soundType
        : null
      if (
        !session.viewerConnected ||
        !hasController ||
        !session.ballState.paused ||
        (req.body?.soundType ?? null) !== soundType
      ) {
        return res.status(409).json({ success: false })
      }

      const delivered = broadcastService.broadcastState(req.params.sessionId, {
        stateType: 'viewer_check',
        payload: { confirmed: true }
      })
      if (delivered) analytics.recordSetup(req.params.sessionId, 'confirmed')
      return res.status(delivered ? 200 : 409).json({ success: delivered })
    }
  )

  // Audio activated notification (from expressApp L831-851)
  app.post(
    '/api/session/:sessionId/viewer/audio-activated',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      const session = req.session

      session.viewerAudioActivated = req.body?.activated ?? true

      // Use dedicated broadcastViewerAudioActivated instead of broadcastState with 3 args
      broadcastService.broadcastViewerAudioActivated(
        sessionId,
        session.viewerAudioActivated
      )

      res.json({ success: true })
    }
  )

  // Bounce sync - viewer sends ball position for controller preview sync (from expressApp L852-879)
  app.post(
    '/api/session/:sessionId/viewer/bounce',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      const validated = ValidationUtils.validateBouncePayload(req.body)
      if (!validated) {
        return res
          .status(400)
          .json({ error: 'Invalid bounce data', requestId: req.id })
      }

      // Broadcast bounce_sync to controllers via WebSocket
      const bounceMessage = JSON.stringify({
        type: 'bounce_sync',
        payload: validated
      })
      for (const { client, info } of webSocketManager.getClients(sessionId)) {
        if (info.role === 'controller' && client.readyState === 1) {
          try {
            client.send(bounceMessage)
          } catch {
            /* ignore */
          }
        }
      }

      res.json({ success: true })
    }
  )

  // Viewer connect (from expressApp L880-898)
  app.post(
    '/api/session/:sessionId/viewer/connect',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      const { screenSize } = req.body
      const session = req.session
      session.viewerConnected = true

      if (screenSize) {
        sessionService.setViewerScreenSize(sessionId, screenSize)
        clearStateCache(sessionService.apiCache, sessionId)
      }

      broadcastService.broadcastViewerConnection(sessionId, true, screenSize)

      res.json({ success: true, message: 'Viewer connected' })
    }
  )

  // Viewer screen size (from expressApp L899-916)
  app.post(
    '/api/session/:sessionId/viewer/screen-size',
    requireSession,
    (req, res) => {
      const { sessionId } = req.params
      const { width, height } = req.body || {}

      if (typeof width === 'number' && typeof height === 'number') {
        sessionService.setViewerScreenSize(sessionId, { width, height })
        clearStateCache(sessionService.apiCache, sessionId)
        return res.json({ success: true })
      }

      return res
        .status(400)
        .json({ error: 'Invalid screen size', requestId: req.id })
    }
  )
}

module.exports = { registerViewerRoutes }
