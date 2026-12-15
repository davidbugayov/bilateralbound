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
function run(hostname, consent, search = '') {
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
