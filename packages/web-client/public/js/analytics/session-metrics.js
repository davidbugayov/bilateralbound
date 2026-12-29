void (function () {
  'use strict'

  const id = 104698530
  let started = false

  function initMetrika() {
    if (typeof globalThis.ym === 'function') return
    if (!/^(emdrbilateral\.online|emdrbilateral\.ru)$/.test(location.hostname))
      return

    globalThis.ym = function () {
      globalThis.ym.a ||= []
      globalThis.ym.a.push(arguments)
    }
    globalThis.ym.l = Date.now()
    const script = document.createElement('script')
    script.async = true
    script.src = 'https://mc.yandex.ru/metrika/tag.js'
    document.head.append(script)
    // Anchor the goal to a fixed page without the private controller URL.
    globalThis.ym(id, 'init', {
      defer: true,
      webvisor: false,
      clickmap: false,
      trackLinks: false
    })
    globalThis.ym(id, 'hit', location.origin + '/session-metrics.html', {
      referer: '',
      title: 'Session analytics'
    })
  }

  globalThis.addEventListener('message', (event) => {
    if (event.source !== globalThis.parent || event.origin !== location.origin)
      return
    if (typeof event.data?.clientSetupConfirmed !== 'boolean') return

    initMetrika()
    // Store both values as categories in the goal parameters report.
    globalThis.ym?.(id, 'reachGoal', 'session_started', {
      clientSetupConfirmed: String(event.data.clientSetupConfirmed),
      firstSource:
        typeof event.data.firstSource === 'string' &&
        /^(chatgpt|perplexity|copilot|gemini|alice|claude|google|yandex|bing|telegram|referral|direct)$/.test(
          event.data.firstSource
        )
          ? event.data.firstSource
          : 'unknown',
      site: location.hostname,
      startKind: started ? 'repeat_on_page' : 'first_on_page'
    })
    started = true
  })
})()
