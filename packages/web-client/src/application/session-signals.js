'use strict'

async function postSignal(sessionId, path, body) {
  try {
    const response = await globalThis.csrfFetch(
      '/api/session/' + encodeURIComponent(sessionId) + '/' + path,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Token': globalThis.__WS_TOKEN__
        },
        body: JSON.stringify(body),
        keepalive: true
      }
    )
    return response.ok
  } catch {
    return false
  }
}

function viewerSignals(client, sessionId, engine) {
  const button = document.getElementById('requestPause')
  let unstable = false
  let last = ''
  let pending = Promise.resolve()
  let requested = false
  function report(pause = false, retry = true) {
    const status = {
      hidden: document.hidden,
      fullscreen: Boolean(
        document.fullscreenElement || document.webkitFullscreenElement
      ),
      unstable,
      pause
    }
    const key = JSON.stringify(status)
    if (!client.isConnected || !globalThis.__current?.controllerConnected)
      return Promise.resolve(false)
    if (!pause && key === last) return pending
    if (!pause) last = key
    pending = pending
      .then(() => postSignal(sessionId, 'viewer/presence', status))
      .then((ok) => {
        if (!ok && last === key) {
          last = ''
          if (retry && !pause && client.isConnected)
            setTimeout(() => {
              if (!last && client.isConnected) void report(false, false)
            }, 1500)
        }
        return ok
      })
    return pending
  }
  const update = () => {
    const active =
      client.isConnected &&
      globalThis.__current?.controllerConnected &&
      !engine.state.paused
    button.hidden = !active
    if (!active) {
      requested = false
      button.disabled = false
      button.textContent = globalThis.i18n?.t('desk.ask') || 'Request pause'
    }
    if (!globalThis.__current?.controllerConnected) last = ''
    else void report()
  }
  button.addEventListener('click', async () => {
    if (requested || engine.state.paused) return
    requested = true
    button.disabled = true
    const ok = await report(true)
    if (!requested) return
    button.textContent =
      globalThis.i18n?.t(ok ? 'desk.sent' : 'desk.retry') ||
      (ok ? 'Request sent' : 'Retry')
    if (!ok) {
      button.disabled = false
      requested = false
    }
  })
  for (const name of [
    'visibilitychange',
    'fullscreenchange',
    'webkitfullscreenchange'
  ]) {
    document.addEventListener(name, () => {
      void report()
    })
  }
  client.on('open', () => {
    unstable = false
    last = ''
  })
  client.on('link_quality', (poor) => {
    unstable = poor
    void report()
  })
  for (const name of [
    'initial_state',
    'state_update',
    'controller_connected',
    'controller_status',
    'controller_disconnected',
    'close'
  ]) {
    client.on(name, () => globalThis.queueMicrotask(update))
  }
  client.on('close', () => {
    last = ''
  })
  client.on('controller_connected', () => {
    last = ''
  })
  return update
}

function countBrowserStart(client, sessionId) {
  if (globalThis.navigator?.webdriver) return
  let counted = false
  client.on('state_update', (state) => {
    if (
      counted ||
      document.getElementById('selfViewNotice')?.hidden === false ||
      state.paused !== false ||
      !globalThis.__current?.viewerConnected
    )
      return
    try {
      if (localStorage.getItem('bb_cookie_consent') !== 'accepted') return
      counted = true
      const returning = localStorage.getItem('bb_had_start') === '1'
      void postSignal(sessionId, 'start-kind', { returning }).then((ok) => {
        if (!ok) {
          counted = false
          return
        }
        try {
          if (localStorage.getItem('bb_cookie_consent') === 'accepted')
            localStorage.setItem('bb_had_start', '1')
        } catch {
          return
        }
      })
    } catch {
      return
    }
  })
  globalThis.addEventListener('bb_cookie_consent_declined', () => {
    try {
      localStorage.removeItem('bb_had_start')
    } catch {
      return
    }
  })
}

module.exports = { viewerSignals, countBrowserStart }
