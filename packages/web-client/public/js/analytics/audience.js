void (function () {
  'use strict'
  const home = ['/', '/index.html'].includes(globalThis.location.pathname)
  const sources = new Map([
    ['alice', 'alice'],
    ['alice.yandex.ru', 'alice'],
    ['alisa.yandex.ru', 'alice'],
    ['alice.yandex.com', 'alice'],
    ['claude', 'claude'],
    ['claude.ai', 'claude'],
    ['chatgpt', 'chatgpt'],
    ['chatgpt.com', 'chatgpt'],
    ['chat.openai.com', 'chatgpt'],
    ['perplexity', 'perplexity'],
    ['perplexity.ai', 'perplexity'],
    ['gemini', 'gemini'],
    ['gemini.google.com', 'gemini'],
    ['copilot', 'copilot'],
    ['copilot.microsoft.com', 'copilot'],
    ['copilot.cloud.microsoft', 'copilot']
  ])
  function referral() {
    try {
      const url = document.referrer && new URL(document.referrer)
      if (url && url.hostname === globalThis.location.hostname) return
      const tag = new URLSearchParams(globalThis.location.search).get(
        'utm_source'
      )
      const host = url && /^https?:$/.test(url.protocol) ? url.hostname : ''
      return sources.get(
        (tag || host)
          .trim()
          .toLowerCase()
          .replace(/^www\./, '')
      )
    } catch {
      return undefined
    }
  }
  function channel(source) {
    if (source) return source
    const ref = document.referrer
    const host = ref ? new URL(ref).hostname.replace(/^www\./, '') : ''
    const tag = new URLSearchParams(globalThis.location.search)
      .get('utm_source')
      ?.toLowerCase()
    const value = tag || host
    if (/^(?:ya\.ru|yandex\.(?:by|kz|uz|com\.tr))$/.test(value)) return 'yandex'
    if (/^google\.(?:ca|cl|co\.uk|com\.(?:mx|ar|co))$/.test(value))
      return 'google'
    if (
      /^(google|yandex|bing)(?:\.(com|ru|de|es|fr|pt|co\.jp|com\.br))?$/.test(
        value
      )
    )
      return value.split('.')[0]
    if (['telegram', 't.me', 'web.telegram.org'].includes(value))
      return 'telegram'
    return value && value !== globalThis.location.hostname
      ? 'referral'
      : 'direct'
  }
  function group(source) {
    let variant = localStorage.getItem('bb_demo_v1')
    if (!['A', 'B'].includes(variant)) {
      variant = Math.random() < 0.5 ? 'A' : 'B'
      localStorage.setItem?.('bb_demo_v1', variant)
    }
    return (
      (globalThis.location.hostname.endsWith('.ru') ? 'r' : 'o') +
      variant +
      channel(source)
    )
  }
  const storageKey = 'bb_home_visit'
  let pageVisit
  function currentVisit() {
    const now = Date.now()
    if (pageVisit?.until > now) return pageVisit
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey))
      if (
        stored?.until > now &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(stored.id)
      )
        return (pageVisit = stored)
    } catch {
      /* Continue with a page-scoped visit. */
    }
    const source = pageVisit ? undefined : referral()

    const crypto = globalThis.crypto
    const id =
      crypto.randomUUID?.() ||
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const n = crypto.getRandomValues(new Uint8Array(1))[0] & 15
        return (c === 'x' ? n : (n & 3) | 8).toString(16)
      })
    const path = home ? '/' : globalThis.location.pathname
    const language = document.documentElement?.lang || 'en'
    const layout = globalThis.matchMedia?.('(max-width: 799px)').matches
      ? 'narrow'
      : 'wide'
    const page = /^\/(?:[a-z0-9-]+(?:\/[a-z-]+){0,2})?$/.test(path)
      ? [path, language, layout].join('|')
      : undefined
    pageVisit = { id, source, group: group(source), page, until: now + 1800000 }
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(pageVisit))
    } catch {
      /* The same page can still attribute session creation. */
    }
    return pageVisit
  }
  function visitHeaders() {
    try {
      const query = new URLSearchParams(globalThis.location.search)
      if (
        !['emdrbilateral.online', 'emdrbilateral.ru'].includes(
          globalThis.location.hostname
        ) ||
        query.has('client') ||
        localStorage.getItem('bb_cookie_consent') !== 'accepted'
      )
        return {}
      if (
        globalThis.telegramReady ||
        query.has('mini') ||
        query.has('tgWebAppStartParam') ||
        /tgWebApp(Data|Version|Platform)=/.test(globalThis.location.hash) ||
        globalThis.navigator?.webdriver
      )
        return {}
      const visit = currentVisit()
      if (!visit) return {}
      const headers = { 'X-BB-Visit': visit.id }
      if (visit.page) headers['X-BB-Page'] = visit.page
      if (visit.group) headers['X-BB-Group'] = visit.group
      if (visit.source && sources.get(visit.source) === visit.source)
        headers['X-BB-AI'] = visit.source
      if (!home) headers['X-BB-Entry'] = 'landing'
      return headers
    } catch {
      return {}
    }
  }
  globalThis.bbVisitHeaders = visitHeaders
  function measure(metric) {
    const headers = visitHeaders()
    if (!headers['X-BB-Group'] || !globalThis.csrfFetch) return
    return globalThis
      .csrfFetch('/api/audience/metric', {
        method: 'POST',
        headers: { ...headers, 'X-BB-Metric': metric },
        keepalive: true
      })
      .catch(() => {})
  }
  globalThis.bbMeasure = measure
  function retention() {
    try {
      const day = Math.floor(Date.now() / 86400000)
      const first = localStorage.getItem('bb_first_day')
      const age = first === null ? 0 : day - Number(first)
      if (first === null) localStorage.setItem('bb_first_day', String(day))
      if (
        [0, 7, 30].includes(age) &&
        localStorage.getItem('bb_seen_day') !== String(day)
      ) {
        measure('D' + age)?.then((res) => {
          if (
            res?.ok &&
            localStorage.getItem('bb_cookie_consent') === 'accepted'
          )
            localStorage.setItem('bb_seen_day', String(day))
        })
      }
    } catch {
      /* Storage unavailable */
    }
  }
  let registered = false
  function reportTag() {
    const state = globalThis.bbMetrikaState
    if (registered && ['tagLoaded', 'tagError'].includes(state)) measure(state)
  }
  globalThis.addEventListener('bb_metrika_state', reportTag)
  function countVisit() {
    const headers = visitHeaders()
    if (headers['X-BB-Visit'] && globalThis.csrfFetch) {
      globalThis
        .csrfFetch('/api/audience/visit', {
          method: 'POST',
          headers,
          keepalive: true
        })
        .then((res) => {
          if (!res?.ok) return
          registered = true
          reportTag()
          if (home) retention()
        })
        .catch(() => {})
    }
  }
  globalThis.addEventListener('bb_cookie_consent_accepted', countVisit)
  globalThis.addEventListener('bb_cookie_consent_declined', () => {
    try {
      registered = false
      pageVisit = null
      sessionStorage.removeItem(storageKey)
      for (const key of ['bb_demo_v1', 'bb_first_day', 'bb_seen_day'])
        localStorage.removeItem(key)
    } catch {
      return
    }
  })
  globalThis.addEventListener('pageshow', (event) => {
    if (event.persisted) countVisit()
  })
  if (home && globalThis.i18n && !globalThis.i18n.isReady) {
    globalThis.addEventListener('i18nReady', countVisit, { once: true })
  } else countVisit()
})()
