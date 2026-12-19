'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(
  path.resolve(__dirname, '../public/js/main-page.js'),
  'utf8'
)
function run(hostname, consent, search = '', overrides = {}) {
  const requests = []
  const events = {}
  const store = new Map()
  const context = {
    URLSearchParams,
    window: {},
    document: { readyState: 'loading', addEventListener() {} },
    addEventListener: (key, handler) => {
      events[key] = handler
    },
    crypto: require('node:crypto'),
    location: { hostname, search },
    localStorage: { getItem: () => consent },
    sessionStorage: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k)
    },
    csrfFetch: async (url, params) =>
      requests.push([url, params.headers['X-BB-Visit']])
  }
  Object.assign(context, overrides)
  vm.runInNewContext(source, context)
  return { requests, store, events }
}
test('only consented visits on the two website hosts count and no client link is tracked', () => {
  for (const alias of [
    'localhost',
    'dev.emdrbilateral.online',
    'ikev2.emdrbilateral.online',
    'emdrbilateral.ru.example.org'
  ]) {
    assert.equal(run(alias, 'accepted').requests.length, 0)
  }
  for (const domain of ['emdrbilateral.ru', 'emdrbilateral.online']) {
    assert.equal(run(domain, 'accepted', '?client=demo').requests.length, 0)
    assert.equal(run(domain, 'declined').requests.length, 0)
    const { requests, store, events } = run(domain, 'accepted')
    assert.equal(requests[0][0], '/api/audience/visit')
    events.bb_cookie_consent_accepted()
    assert.equal(requests[1][1], requests[0][1])
    events.bb_cookie_consent_declined()
    assert.equal(store.size, 0)
  }
})

test('visit survives unavailable storage, invalid JSON and older mobile browsers', () => {
  for (const value of ['{', null]) {
    const { events, requests } = run('emdrbilateral.ru', 'accepted', '', {
      crypto: {
        getRandomValues: (array) =>
          require('node:crypto').getRandomValues(array)
      },
      sessionStorage: {
        getItem: () => value,
        setItem() {
          throw Error('disabled')
        }
      }
    })
    events.pageshow({ persisted: true })
    assert.match(requests[0][1], /^[a-f0-9-]{36}$/)
    assert.equal(requests[0][1], requests[1][1])
  }
})

test('session metrics send a sanitized hit and both goal values only from the same-site parent', () => {
  const script = fs.readFileSync(
    path.resolve(__dirname, '../public/js/analytics/session-metrics.js'),
    'utf8'
  )
  for (const hostname of [
    'emdrbilateral.online',
    'emdrbilateral.ru',
    'dev.emdrbilateral.online'
  ]) {
    const origin = 'https://' + hostname
    const parent = {}
    let receive
    const context = {
      location: { hostname, origin },
      parent,
      addEventListener: (name, fn) => {
        if (name === 'message') receive = fn
      },
      document: { createElement: () => ({}), head: { append() {} } }
    }
    vm.runInNewContext(script, context)
    const send = (source, url, value) =>
      receive({ source, origin: url, data: { clientSetupConfirmed: value } })
    send({}, origin, true)
    send(parent, 'https://other.invalid', false)
    send(parent, origin, 'false')
    assert.equal(context.ym, undefined)
    send(parent, origin, true)
    send(parent, origin, false)
    if (hostname.startsWith('dev.')) {
      assert.equal(context.ym, undefined)
      continue
    }
    const calls = JSON.parse(
      JSON.stringify(Array.from(context.ym.a, (args) => Array.from(args)))
    )
    assert.equal(calls[0][1], 'init')
    assert.deepEqual(calls[1], [
      104698530,
      'hit',
      origin + '/session-metrics.html',
      { referer: '', title: 'Session analytics' }
    ])
    assert.deepEqual(
      calls.slice(2),
      ['true', 'false'].map((value) => [
        104698530,
        'reachGoal',
        'session_started',
        {
          site: hostname,
          clientSetupConfirmed: value,
          startKind: value === 'true' ? 'first_on_page' : 'repeat_on_page'
        }
      ])
    )
  }
})
