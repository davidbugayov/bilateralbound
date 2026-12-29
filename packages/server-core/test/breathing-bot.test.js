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
let paid, checkout, menu, payload, lastMessage
let owner = null
const Bot = require('../src/services/TelegramBotService')
const bot = new Bot({ token: 'mock', logger: { info() {}, error() {} } })
let commands
bot._call = async (method, body) => {
  assert.equal(method, 'setMyCommands')
  commands = body
  return { ok: true }
}
bot.setMyCommands('ru')
assert.equal(commands.language_code, 'ru')
assert.equal(commands.scope.type, 'all_private_chats')
let callbackAnswer, cleared
const telegramBot = {
  setMyCommands: bot.setMyCommands.bind(bot),
  answerCallbackQuery: async (id, opts) => {
    callbackAnswer = opts?.text
    return true
  },
  clearReminder: (id, msg) => {
    cleared = [id, msg]
  },
  answerPreCheckoutQuery: (id, ok) => {
    checkout = ok
  },
  setPracticeMenu: (id, lang) => {
    menu = lang
  },
  sendInvoice: async (chat, invoice) => {
    payload = invoice
    invoices++
    return { ok: true }
  },
  sendMessage: (id, text, options) => {
    lastMessage = text
    messages.push(options?.reply_markup?.inline_keyboard || text)
  }
}
const subscriptions = {
  setAutoRenew: () => ({ success: true, autoRenew: true }),
  activate: (...args) => {
    if (args[3]) owner = args[0]
    paid = args
    return { success: true, expiresAt: Date.now() }
  },
  getCustomIdOwner: () => owner,
  setUserLanguage: (id, lang) => {
    language = lang
  },
  getUserLanguage: () => language,
  isActive: () => subscribed,
  getStatus: () => ({ active: subscribed, expiresAt: Date.now() + 86400000 }),
  linkCustomId: (id, user) => {
    owner = user
    return { success: true }
  },
  getExpiringAutoRenewSubscriptions: () => []
}
const groups = []
registerSubscriptionRoutes(app, subscriptions, {
  reminders: { setLanguage() {}, action: (_id, _nonce, later) => later },
  analytics: { recordPayment: (group) => groups.push(group) },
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
  assert.deepEqual(commands.scope, { type: 'chat', chat_id: 1 })
  assert.equal(commands.language_code, undefined)
  assert.match(lastMessage, /\/help/)
  const help = send('/help')
  for (const { command, description } of commands.commands)
    assert.ok(help.includes('/' + command + ' — ' + description))
  if (lang === 'ru') assert.match(help, /Показать список команд/)
  for (const cmd of [
    'menu',
    'help',
    'status',
    'autorenew',
    'lang',
    'breathe',
    'myid',
    'renew',
    'start'
  ])
    assert.match(help, new RegExp('/' + cmd + ' — .+'))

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
    const [belly, meditations, ...buttons] = send(command).flat()
    assert.match(belly.web_app.url, /technique=belly$/)
    assert.match(meditations.web_app.url, /technique=grounding$/)
    assert.match(lastMessage, /\/help/)
    assert.equal(
      buttons[0].web_app.url,
      'https://emdrbilateral.online/breathing?lang=' +
        lang +
        '&technique=478&go=1'
    )
    assert.equal(buttons[1].text, '🌬 ' + labels(lang).exercises)
    assert.equal(
      buttons[1].web_app.url,
      'https://emdrbilateral.online/breathing?lang=' + lang + '&technique=478'
    )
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
  pre_checkout_query: {
    id: 1,
    from: { id: 1 },
    invoice_payload: 'demo',
    currency: 'XTR',
    total_amount: 75
  }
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

owner = null
for (const id of ['breathe', 'renew_demo', 'renew_1', 'abc__lang_ru']) {
  send('/start ' + id + '__lang_ru_client')
  assert.equal(payload, 'client:' + id)
}
send('/start __lang_ru')
assert.equal(payload, 'subscription:1')
send('/start breathe__lang_ru_client')
let invoice = payload
function approve(id, amount = 75, currency = 'XTR') {
  update({
    pre_checkout_query: {
      id,
      from: { id },
      invoice_payload: invoice,
      total_amount: amount,
      currency
    }
  })
  return checkout
}
assert.equal(approve(1, 74), false)
assert.equal(approve(1, 75, 'USD'), false)
assert.equal(approve(1), true)
assert.equal(approve(2), true)
function pay(id) {
  update({
    message: {
      chat: { id },
      from: { id },
      successful_payment: {
        invoice_payload: invoice,
        total_amount: 75,
        telegram_payment_charge_id: 'fake' + id
      }
    }
  })
}
pay(2)
assert.deepEqual(paid, [2, 'fake2', 75, 'breathe'])
assert.equal(approve(1), false)
const before = invoices
send('/start breathe__lang_ru_client')
assert.equal(invoices, before)
assert.match(lastMessage, /уже привязан/)
pay(1)
assert.deepEqual(paid, [1, 'fake1', 75, null])
assert.equal(owner, 2)
assert.match(lastMessage, /уже привязан/)
assert.doesNotMatch(messages.pop()[0][0].url, /breathe/)
assert.deepEqual(groups, [])
owner = null
send('/start demo__lang_ru_client_rBgoogle')
invoice = payload
assert.equal(invoice, 'client:demo:rBgoogle')
assert.equal(approve(1), true)
pay(1)
assert.deepEqual(paid, [1, 'fake1', 75, 'demo'])
assert.deepEqual(groups, ['rBgoogle'])

function tap(data, chat = 1) {
  update({
    callback_query: {
      id: 45,
      from: { id: 1 },
      message: {
        chat: { id: chat, type: chat === 1 ? 'private' : 'group' },
        message_id: 123
      },
      data
    }
  })
}
for (const lang of SUPPORTED_LANGUAGES) {
  const count = invoices
  const rows = send('  /start@emdrbilateral_bot   __lang_' + lang + '_status  ')
  assert.equal(language, lang)
  assert.equal(invoices, count)
  assert.equal(rows[0][0].callback_data, 'support_renew')
  tap('menu')
  const actions = messages
    .pop()
    .flat()
    .map((b) => b.callback_data)
  assert.ok(actions.includes('status') && actions.includes('lang'))
  tap('lang')
  const choices = messages.pop().flat()
  assert.equal(choices.length, 9)
  assert.equal(
    choices.find((b) => b.text.startsWith('✓')).callback_data,
    'lang_' + lang
  )
  tap('status')
  assert.equal(messages.pop().at(-1)[0].callback_data, 'menu')
  assert.equal(send('unknown text')[0][0].callback_data, 'menu')
  send('/myid')
  assert.doesNotMatch(lastMessage, /Manage Subscription|\/start/)
}
send('/start __lang_ru_status')
subscribed = true
const returning = send('/start demo__lang_ru_client')
assert.equal(new URL(returning[0][0].url).searchParams.get('client'), 'demo')
assert.equal(new URL(returning[0][0].url).hash, '#subscription')
send('/autorenew')
assert.match(lastMessage, /подтверждаете сами/)
send('/status')
assert.match(lastMessage, /Счёт на продление/)
tap('support_renew')
assert.equal(payload, 'renew_1')
subscribed = false
tap('support_renew')
assert.equal(payload, 'subscription:1')
const count = invoices
const original = lastMessage
for (const cmd of [
  '/status',
  '/myid',
  '/renew',
  '/autorenew',
  '/start test__lang_de_client'
])
  send(cmd, 'group')
tap('support_renew', -2)
update({ callback_query: { id: 4, from: { id: 1 }, data: 'support_renew' } })
assert.equal(lastMessage, original)
assert.equal(invoices, count)
assert.equal(language, 'ru')
tap('later:' + 'a'.repeat(36))
assert.deepEqual(cleared, [1, 123])
assert.match(callbackAnswer, /10/)
tap('skip:' + 'a'.repeat(36))
assert.match(callbackAnswer, /уже закрыто/)
