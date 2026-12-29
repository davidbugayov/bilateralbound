void (function () {
  'use strict'

  if (document.getElementById('bb-sub-badge')) return

  const SESSION_ID = location.pathname.split('/').filter(Boolean).pop()
  let expiry

  // ── i18n helper ──
  function t(key, fallback) {
    try {
      const v =
        globalThis.i18n && globalThis.i18n.t ? globalThis.i18n.t(key) : null
      // i18n.t may return the key itself when translation is missing
      return v && v !== key ? v : fallback
    } catch (e) {
      return fallback
    }
  }

  const STRINGS = {
    activeText: function () {
      return t('subscriptionBadge.active', 'PRO')
    },
    activeTitle: function () {
      return t('subscriptionBadge.activeTitle', 'Active subscription')
    },
    inactiveText: function () {
      return t('subscriptionBadge.inactive', 'Support us')
    },
    inactiveTitle: function () {
      return t(
        'subscriptionBadge.inactiveTitle',
        'Support the project — 75⭐ / 30 days'
      )
    }
  }

  // ── Build badge DOM ──
  const badge = document.createElement('button')
  badge.id = 'bb-sub-badge'
  badge.className = 'sub-badge sub-badge--loading'
  badge.type = 'button'
  badge.setAttribute('aria-haspopup', 'dialog')

  const icon = document.createElement('span')
  icon.className = 'sub-badge__icon'
  icon.setAttribute('aria-hidden', 'true')

  const text = document.createElement('span')
  text.className = 'sub-badge__text'

  badge.appendChild(icon)
  badge.appendChild(text)

  // ── Insert into header ──
  function mount() {
    const header = document.querySelector('body > header')
    if (!header) return setTimeout(mount, 50)

    // Insert before settings button — badge sits to the left of it
    const settingsBtn = document.getElementById('settingsBtn')
    if (settingsBtn) {
      header.insertBefore(badge, settingsBtn)
    } else {
      header.appendChild(badge)
    }
  }

  function refresh() {
    const isActive = badge.classList.contains('sub-badge--active')
    icon.textContent = isActive ? '⭐' : '⚡'
    text.textContent = isActive ? STRINGS.activeText() : STRINGS.inactiveText()
    badge.setAttribute('aria-label', text.textContent)
    badge.title = isActive ? STRINGS.activeTitle() : STRINGS.inactiveTitle()
    // Badge always opens the benefits dialog (click handler below)
  }

  badge.addEventListener('click', () => {
    globalThis.showSubscriptionDialog({
      active: badge.classList.contains('sub-badge--active'),
      expiry
    })
  })

  // ── Read cookie by name ──
  function getCookie(name) {
    try {
      const m = document.cookie.match(
        new RegExp(
          '(?:^|; )' +
            name.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') +
            '=([^;]*)'
        )
      )
      return m ? decodeURIComponent(m[1]) : null
    } catch (_) {
      return null
    }
  }

  function setStatus(active, until) {
    expiry = until
    badge.classList.remove('sub-badge--loading')
    badge.classList.toggle('sub-badge--active', active)
    badge.classList.toggle('sub-badge--inactive', !active)
    refresh()
  }

  async function checkSubscription() {
    const until = Number(getCookie('sub_active'))
    if (until > Date.now()) return setStatus(true, until)
    let proof
    try {
      proof = localStorage.getItem('subscriptionProofId')
    } catch {
      // Storage may be disabled in an embedded browser.
    }
    async function lookup(id) {
      try {
        const response = await globalThis.csrfFetch(
          '/api/subscription/' + encodeURIComponent(id) + '/check',
          { method: 'POST', signal: globalThis.AbortSignal.timeout(10000) }
        )
        const data = await response.json()
        if (response.ok && data.active) return data.subscription
      } catch {
        // The current browser may still have access via its link cookie.
      }
    }
    const grant =
      (proof && proof !== SESSION_ID && (await lookup(proof))) ||
      (await lookup(SESSION_ID))
    if (grant) return setStatus(true, grant.expiresAt)
    try {
      const response = await fetch(
        '/api/link-access/' + encodeURIComponent(SESSION_ID) + '/check',
        { signal: globalThis.AbortSignal.timeout(10000) }
      )
      const state = await response.json()
      if (response.ok && state.unlocked)
        return setStatus(true, state.unlockedUntil)
    } catch {
      // Keep the manual status check available.
    }
    setStatus(false)
  }

  mount()
  refresh()
  checkSubscription()

  globalThis.addEventListener('i18nLanguageChanged', refresh)
  // Re-apply i18n when ready
  if (globalThis.i18n && typeof globalThis.i18n.ready === 'function') {
    globalThis.i18n.ready(function () {
      refresh()
    })
  }
})()
