'use strict'

let frame
let loaded = false

function trackSessionStart(confirmed) {
  if (document.getElementById('selfViewNotice')?.hidden === false) return
  try {
    if (localStorage.getItem('bb_cookie_consent') !== 'accepted') return
  } catch {
    return
  }

  const send = () => {
    let firstSource = 'unknown'
    try {
      if (localStorage.getItem('bb_cookie_consent') !== 'accepted') return
      const visit = JSON.parse(sessionStorage.getItem('bb_home_visit'))
      const source = visit?.group?.slice(2)
      if (
        visit?.controller === location.pathname &&
        visit.until > Date.now() &&
        typeof source === 'string' &&
        /^(chatgpt|perplexity|copilot|gemini|alice|claude|google|yandex|bing|telegram|referral|direct)$/.test(
          source
        )
      )
        firstSource = source
    } catch {
      // No attribution when storage is unavailable.
    }
    // A sandboxed frame has an opaque origin.
    frame.contentWindow.postMessage(
      { clientSetupConfirmed: confirmed, firstSource },
      '*'
    )
  }

  if (!frame) {
    frame = document.createElement('iframe')
    frame.hidden = true
    frame.title = 'Session analytics'
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    frame.src = '/session-metrics.html'
    frame.addEventListener(
      'load',
      () => {
        loaded = true
      },
      { once: true }
    )
    document.body.append(frame)
  }

  if (loaded) send()
  else frame.addEventListener('load', send, { once: true })
}

module.exports = trackSessionStart
