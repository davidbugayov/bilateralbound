'use strict'

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const express = require('express')
const Validation = require('../utils/validation')

// Only the bot service owns the payment ledger. These operations never return payment tokens.
function localAccess(subscriptions, auth) {
  function check({ id, proof }) {
    if (!Validation.validateSessionId(id)) return null
    if (
      !subscriptions.isCustomIdAllowed(id) &&
      Validation.validateSessionId(proof) &&
      subscriptions.isCustomIdAllowed(proof)
    ) {
      const owner = subscriptions.getCustomIdOwner(proof)
      if (owner) subscriptions.linkCustomId(id, owner)
    }
    if (!subscriptions.isCustomIdAllowed(id)) return null
    return {
      expiresAt: subscriptions.getStatusForCustomId(id)?.expiresAt ?? null
    }
  }

  function account({ initData, link }) {
    if (!auth?.isConfigured || !initData) return null
    const user = auth.verifyInitData(initData)
    if (!user) return null
    const status = subscriptions.getStatus(user.userId)
    if (link && status.active) {
      if (!Validation.validateSessionId(link)) return null
      const result = subscriptions.linkCustomId(link, user.userId)
      if (!result.success) return { conflict: result.error }
    }
    return { userId: user.userId, status }
  }
  return { check, account }
}

function serve(socketPath, access) {
  const dir = fs.statSync(path.dirname(socketPath))
  if (
    !path.isAbsolute(socketPath) ||
    dir.uid !== process.getuid() ||
    dir.mode & 0o077
  ) {
    throw new Error('Subscription socket requires a private runtime directory')
  }
  const app = express()
  app.use(express.json({ limit: '48kb' }))
  for (const method of ['check', 'account']) {
    app.post('/' + method, (req, res) => res.json(access[method](req.body)))
  }
  const server = http.createServer(app)
  return server.listen(socketPath)
}

function remoteAccess(socketPath) {
  function call(method, params) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          socketPath,
          path: '/' + method,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(1200)
        },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            body += chunk
          })
          res.on('error', reject)
          res.on('end', () => {
            try {
              if (res.statusCode !== 200)
                throw new Error('Subscription service unavailable')
              resolve(JSON.parse(body))
            } catch (error) {
              reject(error)
            }
          })
        }
      )
      req.on('error', reject)
      req.end(JSON.stringify(params))
    }).catch(() => {
      throw Object.assign(new Error('Subscription service unavailable'), {
        status: 503
      })
    })
  }
  return {
    check: (params) => call('check', params),
    account: (params) => call('account', params)
  }
}

function configureAccess(subscriptions, auth) {
  const { SUBSCRIPTION_SOCKET: socket, SUBSCRIPTION_AUTHORITY: authority } =
    process.env
  if (socket && authority) throw new Error('Choose a single subscription role')
  const access = authority
    ? remoteAccess(authority)
    : localAccess(subscriptions, auth)
  if (socket) {
    const server = serve(socket, access)
    process.once('SIGTERM', () => server.close())
    process.once('SIGINT', () => server.close())
  }
  return access
}

module.exports = { configureAccess, localAccess, remoteAccess, serve }
