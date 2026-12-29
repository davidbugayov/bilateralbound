'use strict'
;(() => {
  const id = location.pathname.split('/').filter(Boolean).pop()
  const endpoint = '/api/link-access/' + encodeURIComponent(id)

  async function verify() {
    const post = (url, body) =>
      globalThis.csrfFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: globalThis.AbortSignal.timeout(10000)
      })
    const response = await post(
      '/api/subscription/' + encodeURIComponent(id) + '/check',
      {}
    )
    if (!response.ok) throw new Error('Subscription check failed')
    if ((await response.json()).active) return true
    const state = await fetch(endpoint + '/check', {
      signal: globalThis.AbortSignal.timeout(10000)
    })
    if (!state.ok) throw new Error('Link check failed')
    if ((await state.json()).unlocked) return true
    await globalThis.telegramReady
    const initData = globalThis.Telegram?.WebApp?.initData
    if (!initData) return false
    const unlock = await post(endpoint + '/unlock', { initData })
    if ([402, 403].includes(unlock.status)) return false
    if (!unlock.ok) throw new Error('Unlock failed')
    return (await unlock.json()).success === true
  }

  globalThis.showSubscriptionDialog = ({
    locked = false,
    active = false,
    expiry
  } = {}) => {
    if (document.querySelector('.sub-dialog[open]')) return
    const dialog = document.createElement('dialog')
    dialog.className = 'sub-dialog'
    dialog.setAttribute('aria-labelledby', 'subDialogTitle')
    if (locked) {
      dialog.id = 'bb-paywall-overlay'
      dialog.addEventListener('cancel', (e) => e.preventDefault())
    }
    const add = (tag, key, fallback) => {
      const el = document.createElement(tag)
      if (key) {
        el.dataset.i18n = key
        const value = globalThis.i18n?.t(key)
        el.textContent = value && value !== key ? value : fallback
      }
      dialog.append(el)
      return el
    }
    if (!locked) {
      const close = add('button')
      close.className = 'sub-dialog__close'
      close.setAttribute(
        'aria-label',
        globalThis.i18n?.t('subscriptionBadge.dialogClose') || 'Close'
      )
      close.textContent = '×'
      close.onclick = () => dialog.close()
      dialog.addEventListener('click', (e) => {
        if (e.target !== dialog) return
        const rect = dialog.getBoundingClientRect()
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          dialog.close()
      })
    }
    add('strong', 'subscription.planName', 'Supporter')
    const title = locked
      ? add('h2', 'paywall.heading', 'Free access has expired')
      : active
        ? add('h2', 'subscriptionBadge.activeTitle', 'Active subscription')
        : add('h2', 'links.heading', 'Permanent links for clients')
    title.id = 'subDialogTitle'
    const language = () =>
      globalThis.i18n?.currentLanguage || document.documentElement.lang || 'en'
    const lang = language()
    const bot =
      globalThis.__config?.telegramBotLink || 'https://t.me/emdrbilateral_bot'
    const link = (key, label) => {
      const el = add('a', key, label)
      el.target = '_blank'
      el.rel = 'noopener noreferrer'
      return el
    }
    if (active) {
      if (expiry && Number.isFinite(new Date(expiry).getTime())) {
        add('p').textContent =
          globalThis.i18n.t('subscription.expiresAt') +
          ' ' +
          new Date(expiry).toLocaleDateString(lang, { dateStyle: 'long' })
      }
      add('p', 'links.description', 'Reuse the same link for appointments.')
      link('subscription.manageInBot', 'Manage in Telegram')
    } else {
      if (!locked)
        add('p', 'links.description', 'Reuse the same link for appointments.')
      add('div', 'subscription.price', '75 ⭐ / 30 days')
      add('p', 'subscription.ctaNote', 'One payment via Telegram.')
      if ((id + '__lang_' + lang + '_client').length > 64) {
        add(
          'p',
          'subscription.commandHint',
          'Send this command to the bot, then return to check access.'
        )
        add('code')
      } else {
        add(
          'p',
          'subscription.sessionHint',
          'The bot receives this session ID. Press Start and return here to check access.'
        )
      }
      link('subscription.openBot', 'Continue in Telegram')
      const check = add('button', 'subscription.checkStatus', 'Check status')
      const status = add('p')
      status.setAttribute('role', 'status')
      check.onclick = async () => {
        check.disabled = true
        status.textContent = globalThis.i18n.t('subscription.checking')
        try {
          const granted = await verify()
          if (!dialog.open) return
          status.textContent = globalThis.i18n.t(
            granted ? 'paywall.successUnlocked' : 'subscription.pendingAccess'
          )
          if (granted) location.reload()
        } catch {
          status.textContent = globalThis.i18n.t('paywall.errorNetwork')
        } finally {
          check.disabled = false
        }
      }
    }
    const back = locked && add('a', 'paywall.backToHome', 'Back to home')
    function localizeLinks() {
      const code = language()
      const command = dialog.querySelector('code')
      const payload =
        (active ? '' : id) + '__lang_' + code + (active ? '_status' : '_client')
      if (command) command.textContent = '/start ' + payload
      dialog.querySelector('a[target]').href = command
        ? bot
        : bot + '?start=' + encodeURIComponent(payload)
      if (back) back.href = '/?lang=' + encodeURIComponent(code)
    }
    localizeLinks()
    globalThis.addEventListener('i18nLanguageChanged', localizeLinks)
    dialog.addEventListener('close', () => {
      globalThis.removeEventListener('i18nLanguageChanged', localizeLinks)
      dialog.remove()
      document.body.classList.remove('sub-dialog-open')
    })
    document.body.append(dialog)
    document.body.classList.add('sub-dialog-open')
    dialog.showModal()
  }
})()
