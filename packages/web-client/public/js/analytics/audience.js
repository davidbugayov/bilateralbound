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
    if (!home && !source) return null
    const crypto = globalThis.crypto
    const id =
      crypto.randomUUID?.() ||
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const n = crypto.getRandomValues(new Uint8Array(1))[0] & 15
        return (c === 'x' ? n : (n & 3) | 8).toString(16)
      })
    pageVisit = { id, source, until: now + 1800000 }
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
      if (!visit || (!home && !visit.source)) return {}
      const headers = { 'X-BB-Visit': visit.id }
      if (visit.source && sources.get(visit.source) === visit.source)
        headers['X-BB-AI'] = visit.source
      if (!home) headers['X-BB-Entry'] = 'landing'
      return headers
    } catch {
      return {}
    }
  }
  if (home) globalThis.bbVisitHeaders = visitHeaders
  function countVisit() {
    const headers = visitHeaders()
    if (headers['X-BB-Visit'] && globalThis.csrfFetch) {
      globalThis
        .csrfFetch('/api/audience/visit', {
          method: 'POST',
          headers,
          keepalive: true
        })
        .catch(() => {})
    }
  }
  globalThis.addEventListener('bb_cookie_consent_accepted', countVisit)
  globalThis.addEventListener('bb_cookie_consent_declined', () => {
    try {
      pageVisit = null
      sessionStorage.removeItem(storageKey)
    } catch {
      return
    }
  })
  globalThis.addEventListener('pageshow', (event) => {
    if (event.persisted) countVisit()
  })
  countVisit()
})()
