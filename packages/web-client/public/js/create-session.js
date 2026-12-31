void (function () {
  'use strict'
  let pending
  function reset() {
    pending?.removeAttribute('aria-busy')
    pending = null
  }
  globalThis.addEventListener('pageshow', (event) => {
    if (event.persisted) reset()
  })
  globalThis.bbCreateSession = function (button, errorMessage) {
    if (pending) return
    pending = button
    button.setAttribute('aria-busy', 'true')
    return launch().catch(() => {
      reset()
      globalThis.alert(errorMessage)
    })
  }
  async function launch() {
    let colorBg
    try {
      colorBg = localStorage.getItem('bb_session_background')
    } catch {
      // Storage may be disabled in private browsing.
    }
    const visitHeaders = globalThis.bbVisitHeaders?.() || {}
    const response = await globalThis.csrfFetch('/api/session', {
      headers: {
        ...visitHeaders,
        ...(navigator.webdriver ? { 'X-BB-Test': '1' } : {}),
        'Content-Type': 'application/json'
      },
      method: 'POST',
      body: JSON.stringify({
        colorBg,
        language: document.documentElement.lang,
        theme: document.body.classList.contains('light-theme')
          ? 'light'
          : 'dark'
      })
    })

    if (!response.ok) throw new Error('HTTP ' + response.status)
    const { sessionId } = await response.json()
    if (!sessionId) throw new Error('Missing session ID')
    const connectResponse = await globalThis.csrfFetch(
      '/api/session/' + sessionId + '/controller/connect',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      }
    )

    if (!connectResponse.ok) throw new Error('HTTP ' + connectResponse.status)
    try {
      const visit = JSON.parse(sessionStorage.getItem('bb_home_visit'))
      if (visit?.id && visit.id === visitHeaders['X-BB-Visit']) {
        visit.controller = '/c/' + sessionId
        sessionStorage.setItem('bb_home_visit', JSON.stringify(visit))
      }
    } catch {
      // Session creation works without browser storage.
    }
    // Track session creation in Metrika (via event system)
    try {
      globalThis.dispatchEvent(new CustomEvent('bb_metrika_session_created'))
    } catch (_) {
      /* noop */
    }
    const controller = new URL('/c/' + sessionId, location.origin)
    if (!document.getElementById('createSessionBtn'))
      controller.searchParams.set('lang', document.documentElement.lang)
    window.location.href = controller.href
  }
})()
