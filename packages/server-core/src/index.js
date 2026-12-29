'use strict'
const path = require('node:path')
const http = require('node:http')
const { configureAccess } = require('./services/SubscriptionAccess')
const express = require('express')
const config = require('./config')
const { registerPlugins } = require('./plugins')
const SessionRepository = require('./repositories/SessionRepository')
const WebSocketManager = require('./network/WebSocketManager')
const BroadcastService = require('./services/BroadcastService')
const PhysicsService = require('./services/PhysicsService')
const SessionService = require('./services/SessionService')
const LocalizationService = require('./services/LocalizationService')
const SubscriptionService = require('./services/SubscriptionService')
const LinkAccessService = require('./services/LinkAccessService')
const TelegramBotService = require('./services/TelegramBotService')
const WsTokenService = require('./services/WsTokenService')
const TelegramAuthService = require('./services/TelegramAuthService')
const {
  setupMiddleware,
  requireSession,
  setNoCacheHeaders,
  csrfProtection
} = require('./network/middleware')
const { setupWebSocketServer } = require('./network/webSocketServer')
const { registerSessionRoutes } = require('./controllers/sessionController')
const { registerViewerRoutes } = require('./controllers/viewerController')
const { registerSeoRoutes } = require('./controllers/seoController')
const {
  registerStaticRoutes
} = require('./controllers/static_routes_controller')
const {
  registerSubscriptionRoutes
} = require('./controllers/subscriptionController')

// 1. App + Plugins
const app = express()
const { logger, analytics } = registerPlugins(app, config)

// 2. Repositories
const sessionRepository = new SessionRepository()

// 3. Network
const webSocketManager = new WebSocketManager(sessionRepository, logger)

// 4. Services
const apiCache = new Map()
const broadcastService = new BroadcastService(
  sessionRepository,
  webSocketManager,
  {
    clientSimulationOnly: config.runtime.CLIENT_SIM_ONLY,
    logger
  }
)
const physicsService = new PhysicsService(
  sessionRepository,
  broadcastService,
  webSocketManager,
  {
    clientSimulationOnly: config.runtime.CLIENT_SIM_ONLY,
    logger,
    analytics
  }
)
// Use DATA_DIR env var if set (production: /var/data/bilateral-bound/),
// otherwise fall back to relative path inside the app directory (local dev).
const dataDir = config.server.DATA_DIR || path.join(__dirname, '..', 'data')
const subscriptionService = new SubscriptionService({
  logger,
  durationMs: config.subscription.SUBSCRIPTION_DURATION_MS,
  testMode: config.subscription.TEST_MODE,
  dataDir
})

const linkAccessService = new LinkAccessService({ logger, dataDir })

// WS token service — issues HMAC-signed tokens for WebSocket authentication
const wsTokenService = new WsTokenService({ logger })

// Telegram auth service — validates Mini App initData for subscription endpoints
const telegramAuthService = new TelegramAuthService({
  botToken: config.subscription.STARS_BOT_TOKEN || '',
  logger
})

// Telegram bot — only initialised if a token is provided via env
const botOwner =
  config.subscription.WEBHOOK_URL === 'https://emdrbilateral.online' &&
  !config.subscription.TEST_MODE
const telegramBot =
  botOwner && config.subscription.STARS_BOT_TOKEN
    ? new TelegramBotService({
        token: config.subscription.STARS_BOT_TOKEN,
        providerToken: config.subscription.STARS_PROVIDER_TOKEN || '',
        webhookUrl: config.subscription.WEBHOOK_URL || '',
        webhookSecret: config.subscription.WEBHOOK_SECRET || '',
        botUsername: config.subscription.BOT_USERNAME,
        logger
      })
    : null
if (telegramBot) {
  telegramBot.setWebhook()
  telegramBot.setPracticeMenu()
  // Set default (English) commands for all users, then language-specific overrides
  telegramBot.setMyCommands()
  const { SUPPORTED_LANGUAGES } = require('./services/bot-translations')
  SUPPORTED_LANGUAGES.filter((l) => l !== 'en').forEach((lang) => {
    telegramBot.setMyCommands(lang)
  })
}
const sessionService = new SessionService(
  sessionRepository,
  physicsService,
  broadcastService,
  webSocketManager,
  { logger, analytics, apiCache, subscriptionService }
)
const localizationService = new LocalizationService(config, logger)

// 5. HTTP Middleware + Routes
const boundRequireSession = requireSession(sessionService)
const mw = { requireSession: boundRequireSession, logger }
setupMiddleware(app, config, logger)

app.use((req, res, next) => {
  if (req.hostname === 'dev.emdrbilateral.online') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  }
  next()
})

// CSRF protection on all API routes
app.use('/api/', csrfProtection)
require('./controllers/practice-audio')(app)

// Prevent search engines from indexing API endpoints
app.use('/api/', (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  next()
})

// Analytics tracking is handled by the analytics plugin (plugins/analytics.js)
// which registers its own middleware during registerPlugins().

const access = configureAccess(subscriptionService, telegramAuthService)
registerSessionRoutes(
  app,
  sessionService,
  apiCache,
  analytics,
  { ...mw, localizationService },
  access
)
let reminders
if (telegramBot) {
  const { PracticeReminders } = require('./services/PracticeReminders')
  reminders = new PracticeReminders(path.join(dataDir, 'reminders.sqlite'))
  setInterval(() => {
    try {
      reminders.tick(telegramBot.sendMessage.bind(telegramBot))
    } catch {
      logger.error('Reminder scheduler failed')
    }
  }, 15000).unref()
  const { PracticeHistory } = require('./services/PracticeHistory')
  const history = new PracticeHistory(reminders.db)
  app.post(['/api/practice/reminders', '/api/practice/history'], (req, res) => {
    res.set('Cache-Control', 'no-store')
    const raw = req.body?.initData
    const user = telegramAuthService.verifyInitData(raw)
    if (!user || !new URLSearchParams(raw).has('user'))
      return res.sendStatus(401)
    try {
      if (req.path === '/api/practice/history')
        return res.json(history.sync(user.userId, req.body))
      const prefs =
        req.body.prefs === undefined
          ? reminders.read(user.userId)
          : reminders.save(user.userId, req.body.prefs)
      return res.json({ prefs })
    } catch (error) {
      return res.sendStatus(
        error instanceof RangeError || error instanceof TypeError ? 400 : 500
      )
    }
  })
}
registerSubscriptionRoutes(
  app,
  subscriptionService,
  {
    logger,
    telegramBot,
    reminders,
    access,
    analytics,
    priceStars: config.subscription.PRICE_STARS,
    testMode: config.subscription.TEST_MODE,
    webhookSecret: telegramBot ? config.subscription.WEBHOOK_SECRET : '',
    baseUrl: config.server.PUBLIC_URL || '',
    isDev: config.isDev
  },
  linkAccessService
)

registerViewerRoutes(app, sessionService, webSocketManager, broadcastService, {
  ...mw,
  analytics
})
require('./controllers/sessionSignals')(app, {
  requireSession: mw.requireSession,
  wsTokenService,
  broadcastService,
  analytics
})
registerSeoRoutes(app)
registerStaticRoutes(
  app,
  sessionService,
  localizationService,
  {
    setNoCacheHeaders,
    logger
  },
  linkAccessService,
  access,
  wsTokenService
)

// 6. Server + WebSocket
const server = http.createServer(app)
const { heartbeatInterval, wss } = setupWebSocketServer(
  server,
  sessionService,
  webSocketManager,
  broadcastService,
  analytics,
  logger,
  wsTokenService
)

// 7. Start
const PORT = config.server.PORT
let eaddrInuseRetries = 0
const MAX_EADDRINUSE_RETRIES = 5
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && eaddrInuseRetries < MAX_EADDRINUSE_RETRIES) {
    eaddrInuseRetries++
    logger.error(
      { port: PORT, attempt: eaddrInuseRetries, max: MAX_EADDRINUSE_RETRIES },
      `Port ${PORT} is already in use. Waiting before retry...`
    )
    setTimeout(() => {
      logger.info(
        { port: PORT, attempt: eaddrInuseRetries },
        `Attempting to restart server on port ${PORT}...`
      )
      server.close(() => {
        server.listen(PORT)
      })
    }, 3000)
  } else if (err.code === 'EADDRINUSE') {
    logger.error(
      { port: PORT },
      `Port ${PORT} still in use after ${MAX_EADDRINUSE_RETRIES} retries — giving up`
    )
    process.exit(1)
  } else {
    logger.error({ err }, 'Server error')
    process.exit(1)
  }
})
server.listen(PORT, () => {
  logger.info('Modular server architecture is ready.')
})

// 8. Cleanup intervals
const cleanupIntervals = [
  setInterval(() => {
    sessionService.cleanupExpiredSessions()
  }, 60000),
  setInterval(() => {
    const now = Date.now()
    let removedCount = 0
    for (const [key, cached] of apiCache) {
      const adaptiveTTL = cached.type === 'ball_state' ? 50 : 500
      if (now - cached.timestamp > adaptiveTTL) {
        apiCache.delete(key)
        removedCount += 1
      }
    }
    if (removedCount > 0) {
      logger.debug({ removedCount }, 'API cache cleanup')
    }
  }, 30 * 1000)
]

// 9. Graceful shutdown
function gracefulShutdown() {
  logger.info('Shutting down gracefully...')
  clearInterval(heartbeatInterval)
  for (const interval of cleanupIntervals) {
    clearInterval(interval)
  }
  physicsService.destroy()
  broadcastService.destroy()
  wss?.close()
  setTimeout(() => process.exit(0), 3000).unref()
  server.closeAllConnections()
  server.close(() => {
    logger.info('Server stopped.')
    process.exit(0)
  })
}

process.on('SIGTERM', gracefulShutdown)
process.on('SIGINT', gracefulShutdown)
process.on('unhandledRejection', (err) => {
  logger.error({ err }, 'Unhandled rejection — initiating graceful shutdown')
  gracefulShutdown()
})
process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught exception — initiating graceful shutdown')
  gracefulShutdown()
})
logger.info('BilateralBound modular server started successfully')
