'use strict'

function registerSessionSignals(
  app,
  { requireSession, wsTokenService, broadcastService, analytics }
) {
  function signed(role) {
    return (req, res, next) => {
      const claim = wsTokenService.verify(req.get('x-session-token'))
      if (claim?.role !== role || claim.sessionId !== req.params.sessionId)
        return res.sendStatus(403)
      next()
    }
  }

  app.post(
    '/api/session/:sessionId/viewer/presence',
    signed('viewer'),
    requireSession,
    (req, res) => {
      const session = req.session
      const { hidden, fullscreen, unstable, pause } = req.body || {}
      if (
        ![hidden, fullscreen, unstable, pause].every(
          (value) => typeof value === 'boolean'
        )
      )
        return res.sendStatus(400)
      if (!session.viewerConnected || !session.controllerConnected)
        return res.sendStatus(409)
      if (pause && session.ballState.paused) return res.sendStatus(409)
      const delivered = broadcastService.broadcastState(req.params.sessionId, {
        stateType: 'viewer_presence',
        payload: { hidden, fullscreen, unstable, pause }
      })
      return res.sendStatus(delivered ? 204 : 409)
    }
  )

  app.post(
    '/api/session/:sessionId/start-kind',
    signed('controller'),
    requireSession,
    (req, res) => {
      const returning = req.body?.returning
      if (typeof returning !== 'boolean') return res.sendStatus(400)
      return res.sendStatus(
        analytics.recordStartKind(req.params.sessionId, returning) ? 204 : 409
      )
    }
  )
}
module.exports = registerSessionSignals
