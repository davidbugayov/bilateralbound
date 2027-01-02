'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(
  path.resolve(__dirname, '../public/js/analytics/audience.js'),
  'utf8'
)
function run(hostname, consent, search = '', overrides = {}) {
  const requests = []
  const events = {}
  const store = new Map()
  const context = {
    URL,
    URLSearchParams,
    window: {},
    document: { readyState: 'loading', addEventListener() {} },
    addEventListener: (key, handler) => {
      events[key] = handler
    },
    crypto: require('node:crypto'),
    location: { hostname, search, pathname: '/' },
    localStorage: { getItem: () => consent },
    sessionStorage: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k)
    },
    csrfFetch: async (url, params) =>
      requests.push([url, params.headers['X-BB-Visit'], params.headers])
  }
  Object.assign(context, overrides)
  vm.runInNewContext(source, context)
  return { requests, store, events, context }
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
      receive({
        source,
        origin: url,
        data: {
          clientSetupConfirmed: value,
          firstSource: 'https://private.invalid/c/secret'
        }
      })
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
          firstSource: 'unknown',
          startKind: value === 'true' ? 'first_on_page' : 'repeat_on_page'
        }
      ])
    )
  }
})

test('AI attribution keeps only the first provider on a consented tab', () => {
  for (const hostname of ['emdrbilateral.ru', 'emdrbilateral.online']) {
    for (const [host, provider] of [
      ['chatgpt.com', 'chatgpt'],
      ['www.perplexity.ai', 'perplexity'],
      ['gemini.google.com', 'gemini'],
      ['alice.yandex.ru', 'alice'],
      ['claude.ai', 'claude'],
      ['copilot.microsoft.com', 'copilot']
    ]) {
      const first = run(hostname, 'accepted', '', {
        location: { hostname, pathname: '/breathing', search: '' },
        document: { referrer: 'https://' + host + '/private?question=secret' }
      })
      const headers = first.requests[0][2]
      assert.equal(headers['X-BB-Entry'], 'landing')
      assert.equal(headers['X-BB-AI'], provider)
      const next = run(hostname, 'accepted', '?utm_source=gemini', {
        sessionStorage: first.context.sessionStorage
      })
      const create = next.context.bbVisitHeaders()
      assert.equal(create['X-BB-Visit'], headers['X-BB-Visit'])
      assert.equal(create['X-BB-AI'], provider)
      assert.equal(create['X-BB-Entry'], undefined)
      assert.doesNotMatch(
        JSON.stringify([...first.store, create]),
        /secret|private/
      )
    }
    for (const value of [
      'chatgpt.com',
      'ChatGPT',
      'perplexity',
      'gemini',
      'copilot'
    ]) {
      assert.equal(
        run(hostname, 'accepted', '?utm_source=' + value).requests[0][2][
          'X-BB-AI'
        ],
        value.toLowerCase().split('.')[0]
      )
    }
    for (const host of [
      'chatgpt.com.evil.example',
      'google.com',
      'bing.com',
      'notperplexity.ai'
    ]) {
      assert.equal(
        run(hostname, 'accepted', '', {
          document: { referrer: 'https://' + host }
        }).requests[0][2]['X-BB-AI'],
        undefined
      )
    }
    for (const [consent, params] of [
      ['declined', {}],
      ['accepted', { navigator: { webdriver: true } }],
      ['accepted', { telegramReady: true }]
    ]) {
      const r = run(hostname, consent, '?utm_source=chatgpt', params)
      assert.equal(r.requests.length, 0)
      assert.equal(r.store.size, 0)
    }
  }
})

test('channel and demo variant are consent gated and contain no URL details', () => {
  const site = 'emdrbilateral.ru'
  for (const [host, source] of [
    ['google.com', 'google'],
    ['www.bing.com', 'bing'],
    ['yandex.ru', 'yandex'],
    ['ya.ru', 'yandex'],
    ['www.yandex.kz', 'yandex'],
    ['www.google.com.mx', 'google'],
    ['google.co.uk', 'google'],
    ['www.google.es', 'google'],
    ['google.fr', 'google'],
    ['google.de', 'google'],
    ['google.pt', 'google'],
    ['google.es.example.org', 'referral'],
    ['ya.ru.example.org', 'referral'],
    ['google.com.mx.example.org', 'referral'],
    ['other.test', 'referral'],
    ['chatgpt.com', 'chatgpt']
  ]) {
    const result = run(site, 'accepted', '', {
      document: { referrer: 'https://' + host + '/private' }
    })
    assert.match(
      result.context.bbVisitHeaders()['X-BB-Group'],
      new RegExp('^r[AB]' + source + '$')
    )
  }
  assert.equal(
    run(site, 'declined').context.bbVisitHeaders()['X-BB-Group'],
    undefined
  )
})

test('search landings keep the original channel through home', () => {
  const hostname = 'emdrbilateral.online'
  const first = run(hostname, 'accepted', '', {
    location: { hostname, pathname: '/emdr-faq/en', search: '' },
    document: { referrer: 'https://www.google.com/search?q=private' }
  })
  const headers = first.requests[0][2]
  assert.equal(headers['X-BB-Entry'], 'landing')
  assert.match(headers['X-BB-Group'], /^o[AB]google$/)
  const home = run(hostname, 'accepted', '', {
    sessionStorage: first.context.sessionStorage
  })
  assert.equal(
    home.context.bbVisitHeaders()['X-BB-Group'],
    headers['X-BB-Group']
  )
  assert.doesNotMatch(JSON.stringify([...first.store]), /private/)
})

test('page attribution carries no query, fragment or private URL', () => {
  const hostname = 'emdrbilateral.online'
  const first = run(hostname, 'accepted', '', {
    location: {
      hostname,
      pathname: '/emdr/en/light-bar',
      search: '?token=private',
      hash: '#private'
    },
    document: { documentElement: { lang: 'en' } },
    matchMedia: () => ({ matches: true })
  })
  const next = run(hostname, 'accepted', '', {
    sessionStorage: first.context.sessionStorage
  })
  assert.equal(
    next.context.bbVisitHeaders()['X-BB-Page'],
    '/emdr/en/light-bar|en|narrow'
  )
  assert.doesNotMatch(JSON.stringify([...first.store]), /private/)
  assert.deepEqual(
    Object.keys(run(hostname, 'declined').context.bbVisitHeaders()),
    []
  )
})

test('home records the restored language after dictionaries are ready', () => {
  const { context, events, requests } = run(
    'emdrbilateral.online',
    'accepted',
    '',
    { i18n: { isReady: false }, document: { documentElement: { lang: 'en' } } }
  )
  assert.equal(requests.length, 0)
  context.document.documentElement.lang = 'es'
  events.i18nReady()
  assert.equal(requests[0][2]['X-BB-Page'], '/|es|wide')
})

test('guides register the creation goal only with analytics consent', () => {
  const scripts = require('../../server-core/src/services/guideAnalytics')('es')
  const tags = Array.from(
    scripts.matchAll(/src="(\/js\/[^"?]+)(?:\?[^"]*)?"/g),
    (m) => m[1]
  )
  for (const consent of ['accepted', 'declined']) {
    const events = {},
      calls = []
    const context = {
      location: {
        hostname: 'emdrbilateral.online',
        href: 'https://emdrbilateral.online/pelota-emdr'
      },
      document: {
        readyState: 'complete',
        scripts: [],
        createElement: () => ({}),
        getElementsByTagName: () => [{ parentNode: { insertBefore() {} } }]
      },
      URL,
      URLSearchParams,
      CustomEvent: class {
        constructor(type) {
          this.type = type
        }
      },
      localStorage: { getItem: () => consent },
      addEventListener: (name, fn) => {
        ;(events[name] ??= []).push(fn)
      },
      dispatchEvent: (event) => {
        for (const fn of events[event.type] || []) fn(event)
      }
    }
    for (const file of tags.filter((name) =>
      /metrika-events|cookie-consent/.test(name)
    )) {
      vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '../public', file), 'utf8'),
        context
      )
    }
    if (context.ym) context.ym = (...args) => calls.push(args)
    context.dispatchEvent({ type: 'bb_metrika_session_created' })
    assert.equal(
      calls.filter(
        (args) => args[1] === 'reachGoal' && args[2] === 'session_created'
      ).length,
      consent === 'accepted' ? 1 : 0
    )
  }
})

test('tag diagnostics wait for consent and registration in either load order', async () => {
  for (const consent of ['accepted', 'declined', null]) {
    const calls = []
    const { events, context } = run('emdrbilateral.online', consent, '', {
      location: {
        hostname: 'emdrbilateral.online',
        pathname: '/pelota-emdr',
        search: ''
      },
      bbMetrikaState: 'tagLoaded',
      csrfFetch: async (url, opts) => {
        calls.push(opts.headers['X-BB-Metric'] || url)
        return { ok: true }
      }
    })
    await new Promise((resolve) => setImmediate(resolve))
    context.bbMetrikaState = 'tagError'
    events.bb_metrika_state()
    assert.deepEqual(
      calls,
      consent === 'accepted'
        ? ['/api/audience/visit', 'tagLoaded', 'tagError']
        : []
    )
  }
})
