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
let subscribed = false
let language = 'ru'
let invoices = 0
const telegramBot = {
  sendInvoice: async () => {
    invoices++
    return { ok: true }
  },
  sendMessage: (id, text, options) =>
    messages.push(options.reply_markup.inline_keyboard)
}
const subscriptions = {
  getUserLanguage: () => language,
  isActive: () => subscribed,
  getStatus: () => ({ expiresAt: Date.now() + 86400000 }),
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
  const [[quick], [general], [home]] = send(command)
  assert.equal(home.url, 'https://emdrbilateral.ru/')
  assert.equal(
    quick.web_app.url,
    'https://emdrbilateral.ru/breathing?lang=ru&technique=478'
  )
  assert.equal(
    general.web_app.url,
    'https://emdrbilateral.ru/breathing?lang=ru'
  )
}
assert.equal(
  send('/breathe', 'group')[0][0].url,
  'https://emdrbilateral.ru/breathing?lang=ru&technique=478'
)

assert.equal(invoices, 0)
for (subscribed of [true, false]) {
  const links = send('/start').flat()
  assert.ok(links.some((button) => button.url === 'https://emdrbilateral.ru/'))
  assert.ok(
    links.some(
      (button) =>
        button.web_app?.url === 'https://emdrbilateral.ru/breathing?lang=ru'
    )
  )
}
assert.equal(invoices, 1)
language = 'es'
assert.equal(
  send('/breathe')[2][0].url,
  'https://emdrbilateral.online/?lang=es'
)
