'use strict'

const closeCodes = new Map([
  [1000, 'normal'],
  [1001, 'going_away'],
  [1002, 'protocol_error'],
  [1005, 'no_status'],
  [1006, 'abnormal'],
  [1007, 'invalid_data'],
  [1008, 'policy_violation'],
  [1009, 'message_too_big'],
  [1011, 'internal_error']
])

function observeDisconnect(ws, logger) {
  const started = performance.now()
  const connection = { role: null }
  // The peer controls the close reason and can even echo a server timeout.
  ws.once('close', (code) => {
    const cause = connection.role
      ? (ws.disconnectCause ?? closeCodes.get(code) ?? 'other')
      : 'rejected'
    logger.info(
      {
        role: connection.role,
        code,
        cause,
        durationMs: Math.round(performance.now() - started)
      },
      'WebSocket disconnected'
    )
  })
  return connection
}

module.exports = { observeDisconnect }
