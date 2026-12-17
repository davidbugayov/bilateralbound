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
    // A sandboxed frame has an opaque origin.
    frame.contentWindow.postMessage({ clientSetupConfirmed: confirmed }, '*')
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
