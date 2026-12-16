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
let paid, checkout, menu
const telegramBot = {
  answerCallbackQuery: async () => true,
  answerPreCheckoutQuery: (id, ok) => {
    checkout = ok
  },
  setPracticeMenu: (id, lang) => {
    menu = lang
  },
  sendInvoice: async () => {
    invoices++
    return { ok: true }
  },
  sendMessage: (id, text, options) =>
    messages.push(options?.reply_markup?.inline_keyboard || text)
}
const subscriptions = {
  setAutoRenew: () => ({ success: true, autoRenew: true }),
  activate: (...args) => {
    paid = args
    return { success: true, expiresAt: Date.now() }
  },
  getCustomIdOwner: () => 1,
  setUserLanguage: (id, lang) => {
    language = lang
  },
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
function update(body) {
  webhook(
    { headers: { 'x-telegram-bot-api-secret-token': 'test' }, body },
    { status: () => ({ json: () => {} }) }
  )
}
const { SUPPORTED_LANGUAGES } = require('../src/services/bot-translations')
const { labels } = require('../src/services/PracticeReminders')
for (const lang of SUPPORTED_LANGUAGES) {
  update({
    callback_query: {
      id: 1,
      from: { id: 1 },
      message: { chat: { id: 1 } },
      data: 'lang_' + lang
    }
  })
  assert.equal(menu, lang)
  assert.deepEqual(
    Object.keys(labels(lang)).sort(),
    Object.keys(labels('en')).sort()
  )
  for (const command of [
    '/breathe',
    '/start breathe',
    '/start',
    '/menu',
    '/start breathe__lang_' + lang
  ]) {
    const buttons = send(command).flat()
    assert.equal(
      buttons[0].web_app.url,
      'https://emdrbilateral.online/breathing?lang=' +
        lang +
        '&technique=478&go=1'
    )
    assert.equal(buttons[1].text, '🌬 ' + labels(lang).exercises)
    assert.deepEqual(
      buttons
        .slice(2, 6)
        .map((b) => new URL(b.web_app.url).searchParams.get('view')),
      ['emdr', 'stats', 'reminders', 'settings']
    )
    assert.ok(buttons[6].url.startsWith('https://emdrbilateral.'))
  }
}
assert.ok(send('/breathe', 'group')[0][0].url)
subscribed = true
send('/start')
for (const cmd of ['/status', '/lang', '/language', '/autorenew', '/myid'])
  assert.ok(send(cmd))
assert.equal(invoices, 0)
send('/renew')
subscribed = false
send('/start demo__lang_ru')
update({
  callback_query: {
    id: 2,
    from: { id: 1 },
    message: { chat: { id: 1 } },
    data: 'support_renew'
  }
})
assert.equal(invoices, 3)
update({
  pre_checkout_query: { id: 1, from: { id: 1 }, invoice_payload: 'demo' }
})
assert.equal(checkout, true)
update({
  message: {
    chat: { id: 1 },
    from: { id: 1 },
    successful_payment: {
      invoice_payload: 'demo',
      total_amount: 75,
      telegram_payment_charge_id: 'fake'
    }
  }
})
assert.deepEqual(paid, [1, 'fake', 75, 'demo'])
