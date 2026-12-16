'use strict'
const assert = require('node:assert/strict')
const {
  registerSubscriptionRoutes
} = require('../src/controllers/subscriptionController')

const routes = new Map()
const app = {
  post: (path, handler) => routes.set(path, handler),
  get: () => {}
}
const messages = []
const telegramBot = {
  sendMessage: (id, text, options) =>
    messages.push(options.reply_markup.inline_keyboard)
}
const subscriptions = {
  getUserLanguage: () => 'ru',
  getExpiringAutoRenewSubscriptions: () => []
}
registerSubscriptionRoutes(app, subscriptions, {
  logger: { info: () => {} },
  telegramBot,
  baseUrl: 'https://example.org',
  webhookSecret: 'test'
})
const webhook = routes.get('/api/subscription/webhook')
function send(text, type = 'private') {
  webhook(
    {
      headers: { 'x-telegram-bot-api-secret-token': 'test' },
      body: { message: { chat: { id: 1, type }, from: { id: 1 }, text } }
    },
    { status: () => ({ json: () => {} }) }
  )
  return messages.pop()
}
for (const command of ['/breathe', '/start breathe']) {
  const [[quick], [general]] = send(command)
  assert.equal(
    quick.web_app.url,
    'https://example.org/breathing?lang=ru&technique=478'
  )
  assert.equal(general.web_app.url, 'https://example.org/breathing?lang=ru')
}
assert.equal(
  send('/breathe', 'group')[0][0].url,
  'https://example.org/breathing?lang=ru&technique=478'
)
