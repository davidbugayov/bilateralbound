void (function () {
  'use strict'

  const launch = new URLSearchParams(globalThis.location.search)
  if (
    launch.get('tgWebAppStartParam') === 'breathing' &&
    !launch.has('client')
  ) {
    globalThis.location.replace('/breathing?mini=1' + globalThis.location.hash)
    return
  }

  globalThis.telegramReady?.then(() => {
    const tg = globalThis.Telegram?.WebApp
    if (!tg) return
    if (tg.isVersionAtLeast('6.1')) {
      tg.BackButton.onClick(() => tg.close())
      tg.BackButton.show()
    }
    tg.ready()
  })

  let isCreatingSession = false

  /**
   * Create new EMDR session
   */
  async function createSession() {
    const btn = document.getElementById('createSessionBtn')
    if (btn.disabled) {
      console.log('⚠️ Session creation already in progress...')
      return
    }
    isCreatingSession = true
    try {
      btn.innerHTML = globalThis.i18n?.t('session.loading') || '⏳ Loading...'
      btn.disabled = true
      btn.innerHTML =
        globalThis.i18n?.t('session.creating') || '🔄 Creating session...'

      console.log('🔄 Creating session...')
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
          theme: document.body.classList.contains('light-theme')
            ? 'light'
            : 'dark'
        })
      })

      if (!response.ok) {
        const errorText = await response.text()
        console.error('❌ Response error:', errorText)
        alert(
          'HTTP ' +
            response.status +
            ': ' +
            (errorText ||
              globalThis.i18n?.t('session.createError') ||
              'Failed to create session')
        )
        return
      }

      const contentType = response.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        const text = await response.text()
        console.error('❌ Response not JSON:', text.substring(0, 200))
        alert(
          globalThis.i18n?.t('session.jsonError') ||
            'Server returned non-JSON response'
        )
        return
      }

      const data = await response.json()
      console.log('✅ Session data:', data)
      const sessionId = data.sessionId

      if (!sessionId) {
        console.error('Session created but ID not received')
        alert(
          globalThis.i18n?.t('session.noId') ||
            'Session created but ID not received.'
        )
        return
      }

      const connectResponse = await globalThis.csrfFetch(
        '/api/session/' + sessionId + '/controller/connect',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        }
      )

      if (!connectResponse.ok) {
        const connectError = await connectResponse.text()
        console.error('Controller connect error:', connectError)
        alert(
          (globalThis.i18n?.t('session.controllerError') ||
            'Error connecting controller: ') + connectError
        )
        return
      }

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
      window.location.href = '/c/' + sessionId
    } finally {
      isCreatingSession = false
      resetCreateSessionButton()
    }
  }

  /**
   * Reset create session button state
   */
  function resetCreateSessionButton() {
    const btn = document.getElementById('createSessionBtn')
    if (!btn || isCreatingSession) return
    const wasDisabled = btn.disabled
    btn.disabled = false
    if (wasDisabled && globalThis.i18n?.applyTranslations) {
      globalThis.i18n.applyTranslations()
    }
  }

  /**
   * Validate client ID format
   */
  function validateClientId(clientId) {
    return /^[A-Za-z0-9_-]{3,32}$/.test(clientId)
  }

  /**
   * Update validation message display
   */
  function updateValidationMessage(message, isError) {
    const msgElement = document.getElementById('linkValidationMessage')
    if (msgElement) {
      msgElement.removeAttribute('data-i18n')
      msgElement.textContent = message
      msgElement.classList.toggle('hub-validation--error', isError)
    }
  }

  /**
   * Setup auto-select on click/focus for URL inputs
   */
  function setupUrlInputClick(input) {
    if (input && !input.dataset.autoSelect) {
      input.dataset.autoSelect = 'true'
      input.addEventListener('click', function () {
        input.select()
      })
      input.addEventListener('focus', function () {
        input.select()
      })
    }
  }

  function validatePurchaseId(input, clientId) {
    if (!clientId) {
      updateValidationMessage(
        globalThis.i18n?.t('links.validationEmpty') ||
          '❌ Please enter a client ID',
        true
      )
      input.focus()
      return false
    }
    if (!validateClientId(clientId)) {
      updateValidationMessage(
        globalThis.i18n?.t('links.validationFormat') ||
          '❌ Invalid format. Use only latin letters, numbers, _ or - (3-32 characters)',
        true
      )
      input.focus()
      return false
    }

    return true
  }

  /**
   * Generate permanent links for client
   */
  async function generatePermanentLinks() {
    const input = document.getElementById('customClientId')
    const btn = document.getElementById('generateLinksBtn')
    const container = document.getElementById('generatedLinksContainer')
    const viewerUrlInput = document.getElementById('generatedViewerUrl')
    const controllerUrlInput = document.getElementById('generatedControllerUrl')

    if (!input || !btn || btn.disabled) return
    const clientId = input.value.trim()

    if (!validatePurchaseId(input, clientId)) return

    input.readOnly = true
    const originalBtnText = btn.innerHTML
    try {
      btn.innerHTML = globalThis.i18n?.t('links.creating') || '⏳ Creating...'
      btn.disabled = true
      updateValidationMessage(
        globalThis.i18n?.t('links.creatingLinks') ||
          'Creating permanent links...',
        false
      )

      // Send proofCustomId if we have a linked subscription — allows auto-linking new IDs
      const proofCustomId = localStorage.getItem('subscriptionProofId') || null
      const body = proofCustomId ? JSON.stringify({ proofCustomId }) : '{}'
      const response = await globalThis.csrfFetch(
        '/api/session/' + clientId + '/reserve',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: globalThis.AbortSignal.timeout(15000),
          body: body
        }
      )

      if (!response.ok) {
        const errorData = await response.json().catch(function () {
          return {
            error: globalThis.i18n?.t('links.errorUnknown') || 'Unknown error'
          }
        })

        // Subscription required (402) — show inline support prompt
        if (response.status === 402) {
          const prompt = document.getElementById('subscribePrompt')
          if (prompt) prompt.style.display = 'flex'
          if (container) container.style.display = 'none'
          updateValidationMessage('', false)
          return
        }

        if (errorData.i18nKey) {
          throw new Error(
            globalThis.i18n?.t(errorData.i18nKey) ||
              errorData.error ||
              'HTTP ' + response.status
          )
        }
        throw new Error(errorData.error || 'HTTP ' + response.status)
      }

      const data = await response.json()
      if (viewerUrlInput) viewerUrlInput.value = data.viewerUrl
      if (controllerUrlInput) controllerUrlInput.value = data.controllerUrl
      if (container) container.style.display = 'block'
      try {
        globalThis.dispatchEvent(
          new CustomEvent('bb_metrika_permanent_link_created')
        )
      } catch (_) {
        /* noop */
      }

      // Hide subscription prompt if previously shown
      const prompt = document.getElementById('subscribePrompt')
      if (prompt) prompt.style.display = 'none'

      setupUrlInputClick(viewerUrlInput)
      setupUrlInputClick(controllerUrlInput)

      updateValidationMessage(
        globalThis.i18n?.t('links.createdSuccess') ||
          '✅ Links created successfully!',
        false
      )

      if (window.showSuccessNotification) {
        window.showSuccessNotification(
          globalThis.i18n?.t('links.createdNotification') ||
            '🎉 Permanent links created!'
        )
      }

      setTimeout(() => {
        container.scrollIntoView({
          behavior: globalThis.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
          block: 'nearest'
        })
      }, 100)
    } catch (error) {
      const message =
        error.name === 'TimeoutError' || error.name === 'TypeError'
          ? globalThis.i18n.t('paywall.errorNetwork')
          : error.message
      updateValidationMessage(message, true)
    } finally {
      input.readOnly = false
      btn.innerHTML = originalBtnText
      btn.disabled = false
    }
  }

  /**
   * Load existing session by ID
   */
  async function loadSession() {
    const input = document.getElementById('existingSessionId')
    const btn = document.getElementById('loadSessionBtn')
    const messageEl = document.getElementById('loadSessionMessage')
    const container = document.getElementById('restoredLinksContainer')
    const viewerUrlInput = document.getElementById('restoredViewerUrl')
    const controllerUrlInput = document.getElementById('restoredControllerUrl')

    if (
      !input ||
      !btn ||
      !messageEl ||
      !container ||
      !viewerUrlInput ||
      !controllerUrlInput
    ) {
      console.error('Session restore elements not found')
      return
    }

    if (btn.disabled) return
    const sessionId = input.value.trim()
    container.style.display = 'none'

    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(sessionId)) {
      messageEl.textContent = sessionId
        ? globalThis.i18n.t('restore.notFound')
        : globalThis.i18n?.t('messages.enterSessionId') ||
          '❌ Please enter a session ID.'
      messageEl.style.color = 'var(--error)'
      input.focus()
      return
    }

    input.readOnly = true
    const originalBtnText = btn.innerHTML
    try {
      btn.innerHTML = globalThis.i18n?.t('restore.loading') || '⏳ Loading...'
      btn.disabled = true
      messageEl.textContent =
        globalThis.i18n?.t('messages.checkingSession') || 'Checking session...'
      messageEl.style.color = 'var(--hint)'

      const response = await fetch(
        '/api/session/' + encodeURIComponent(sessionId) + '/state',
        { signal: globalThis.AbortSignal.timeout(10000) }
      )
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(
            globalThis.i18n?.t('restore.notFound') ||
              'Session with this ID not found.'
          )
        }
        throw new Error(
          (globalThis.i18n?.t('restore.serverError') || 'Server error: ') +
            response.status
        )
      }

      await response.json()
      messageEl.textContent = ''

      const baseUrl = window.location.protocol + '//' + window.location.host
      viewerUrlInput.value = baseUrl + '/s/' + sessionId
      controllerUrlInput.value = baseUrl + '/c/' + sessionId
      // eslint-disable-next-line require-atomic-updates
      container.style.display = 'block'

      setupUrlInputClick(viewerUrlInput)
      setupUrlInputClick(controllerUrlInput)

      if (window.showSuccessNotification) {
        window.showSuccessNotification(
          globalThis.i18n?.t('notifications.sessionFound') ||
            '🎉 Session found!'
        )
      }

      setTimeout(() => {
        container.scrollIntoView({
          behavior: globalThis.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
          block: 'nearest'
        })
      }, 100)
    } catch (error) {
      console.error('❌ Session load error:', error)
      messageEl.textContent =
        error.name === 'TimeoutError' || error.name === 'TypeError'
          ? globalThis.i18n.t('paywall.errorNetwork')
          : error.message
      messageEl.style.color = 'var(--error)'
    } finally {
      input.readOnly = false
      btn.innerHTML = originalBtnText
      btn.disabled = false
    }
  }

  /**
   * Initialize theme toggle
   */
  function initThemeToggle() {
    const themeToggleBtn = document.getElementById('themeToggleBtn')
    if (themeToggleBtn && window.themeManager) {
      const newBtn = themeToggleBtn.cloneNode(true)
      themeToggleBtn.parentNode.replaceChild(newBtn, themeToggleBtn)
      newBtn.addEventListener('click', function () {
        window.themeManager.toggleTheme()
      })
      return true
    }
    return false
  }

  /**
   * Handle subscribe button click.
   * Opens Telegram bot synchronously (to avoid popup blocker), then checks
   * subscription status in background.
   */
  function handleSubscribeClick(e) {
    if (e) e.preventDefault()
    try {
      globalThis.dispatchEvent(new CustomEvent('bb_metrika_subscribe_clicked'))
    } catch (_) {
      /* noop */
    }
    const input = document.getElementById('customClientId')
    if (!input) return
    const customId = input.value.trim()
    if (validatePurchaseId(input, customId)) openSubscriptionBot(customId)
  }

  function openSubscriptionBot(customId) {
    const botLink =
      globalThis.__config?.telegramBotLink || 'https://t.me/emdrbilateral_bot'
    const siteLang = globalThis.i18n?.currentLanguage || 'en'
    const group = globalThis.bbVisitHeaders?.()['X-BB-Group']
    const base = customId + '__lang_' + siteLang + '_client'
    const tagged = group ? base + '_' + group : base
    const payload = encodeURIComponent(tagged.length <= 64 ? tagged : base)
    globalThis.bbMeasure?.('checkout')
    openTelegramBot(botLink + '?start=' + payload)

    byId('subCustomId').value = customId
    checkSubscriptionStatus(true)
  }

  /**
   * Open Telegram link in a new tab.
   * Must be called synchronously from a user click handler (no async/await before it).
   */
  function openTelegramBot(url) {
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const byId = (id) => document.getElementById(id)
  let checkTimer
  let checkVersion = 0

  function clearStatus() {
    clearTimeout(checkTimer)
    checkTimer = null
    checkVersion++
    for (const id of ['subStatus', 'subActivationInline', 'subActiveInfo'])
      byId(id).style.display = 'none'
    byId('supporterPlanCard').hidden = false
    byId('subCheckBtn').disabled = false
    byId('subCustomId').removeAttribute('aria-invalid')
    showMessage('')
  }

  function showMessage(key, error = false, checkout = false) {
    const message = key ? globalThis.i18n.t(key) : ''
    for (const id of [
      'subStatusMessage',
      'subStatusMessageTop',
      'subscribePromptStatus'
    ]) {
      const field = byId(id)
      field.textContent = id === 'subStatusMessage' || checkout ? message : ''
      field.classList.toggle('hub-validation--error', error)
    }
  }

  function displayAccess(id, data, checkout) {
    if (!data.active) {
      if (localStorage.getItem('subscriptionProofId') === id)
        localStorage.removeItem('subscriptionProofId')
      byId('subStatus').style.display = 'flex'
      byId('subStatusIcon').textContent = '○'
      byId('subStatusText').textContent = globalThis.i18n.t(
        'subscription.required'
      )
      byId('subActivationInline').style.display = 'block'
      return
    }
    localStorage.setItem('subscriptionProofId', id)
    byId('subscribePrompt').style.display = 'none'
    byId('supporterPlanCard').hidden = true
    byId('subActiveInfo').style.display = 'block'
    const expiry = byId('subActiveExpiry')
    const date = new Date(data.subscription?.expiresAt || NaN)
    expiry.parentElement.hidden = Number.isNaN(date.getTime())
    expiry.textContent = expiry.parentElement.hidden
      ? ''
      : date.toLocaleDateString(globalThis.i18n.currentLanguage, {
          dateStyle: 'long'
        })
    if (checkout) {
      showMessage('subscription.pollingSuccess')
      if (byId('customClientId').value.trim() === id)
        updateValidationMessage(
          globalThis.i18n.t('subscription.alreadyActive'),
          false
        )
    }
  }

  // A new check or ID edit invalidates responses already in flight.
  function checkSubscriptionStatus(checkout = false) {
    clearStatus()
    const input = byId('subCustomId')
    const id = input.value.trim()
    if (!validateClientId(id)) {
      showMessage(id ? 'links.validationFormat' : 'links.validationEmpty', true)
      input.setAttribute('aria-invalid', 'true')
      input.focus()
      return
    }
    const version = checkVersion
    const deadline = Date.now() + 120000
    byId('subCheckBtn').disabled = !checkout
    showMessage(
      checkout ? 'subscription.polling' : 'subscription.checking',
      false,
      checkout
    )
    async function check() {
      if (version !== checkVersion) return
      try {
        const response = await globalThis.csrfFetch(
          '/api/subscription/' + encodeURIComponent(id) + '/check',
          { method: 'POST', signal: globalThis.AbortSignal.timeout(10000) }
        )
        if (!response.ok) throw new Error('Subscription check failed')
        const data = await response.json()
        if (version !== checkVersion) return
        if (typeof data.active !== 'boolean')
          throw new Error('Invalid subscription status')
        if (data.active || !checkout) {
          checkTimer = null
          showMessage('')
          displayAccess(id, data, checkout)
          return
        }
      } catch {
        if (version !== checkVersion) return
        if (!checkout || Date.now() >= deadline) {
          showMessage('paywall.errorNetwork', true, checkout)
          return
        }
      } finally {
        if (version === checkVersion) byId('subCheckBtn').disabled = false
      }
      if (Date.now() >= deadline)
        showMessage('subscription.pollingTimeout', true, true)
      else checkTimer = setTimeout(check, 3000)
    }
    if (checkout) checkTimer = setTimeout(check, 3000)
    else return check()
  }

  function initSubscriptionUI() {
    for (const id of ['subscribeBtn', 'subscribeBtnTop'])
      byId(id).addEventListener('click', handleSubscribeClick)
    const input = byId('subCustomId')
    input.addEventListener('input', clearStatus)
    byId('subCheckBtn').addEventListener('click', () =>
      checkSubscriptionStatus()
    )
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !byId('subCheckBtn').disabled)
        checkSubscriptionStatus()
    })
    byId('subActivateBtnInline').addEventListener('click', () => {
      const id = input.value.trim()
      if (validateClientId(id)) openSubscriptionBot(id)
      else checkSubscriptionStatus()
    })
    const returned = new URLSearchParams(location.search).get('client')
    const saved = localStorage.getItem('subscriptionProofId')
    if (returned && validateClientId(returned)) {
      input.value = returned
      byId('customClientId').value = returned
      if (!location.hash) byId('subscription').scrollIntoView()
      checkSubscriptionStatus()
    } else if (saved && validateClientId(saved)) {
      input.value = saved
      checkSubscriptionStatus()
    }
  }

  /**
   * Initialize main page functionality
   */
  function init() {
    resetCreateSessionButton()

    // Data-action button handlers
    document.querySelectorAll('[data-action]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const action = this.getAttribute('data-action')
        if (action === 'create-session') createSession()
        else if (action === 'generate-links') generatePermanentLinks()
        else if (action === 'load-session') loadSession()
        else if (action === 'copy') {
          const input = this.closest(
            '.hub-link-full, .link-group__input-wrapper, .input-group'
          )?.querySelector('input')
          if (input) {
            input.select()
            if (!document.execCommand('copy')) return
            if (window.showSuccessNotification) {
              window.showSuccessNotification(
                globalThis.i18n?.t('links.copied') || 'Link copied!'
              )
            }
          }
        }
      })
    })

    // Real-time client ID validation
    const clientIdInput = document.getElementById('customClientId')
    if (clientIdInput) {
      clientIdInput.addEventListener('input', function (e) {
        byId('generatedLinksContainer').style.display = 'none'
        byId('subscribePrompt').style.display = 'none'
        if (checkTimer) clearStatus()
        const value = (e.target?.value || '').trim()
        if (!value) {
          updateValidationMessage(globalThis.i18n.t('links.examples'), false)
        } else if (validateClientId(value)) {
          updateValidationMessage(
            globalThis.i18n?.t('validation.clientIdValid') ||
              '✅ Client ID is valid',
            false
          )
        } else {
          updateValidationMessage(
            globalThis.i18n?.t('validation.invalidClientId') ||
              '⚠️ Use latin letters, numbers, _ or - (3-32 characters)',
            true
          )
        }
      })
      clientIdInput.addEventListener('keypress', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault()
          generatePermanentLinks()
        }
      })
    }

    byId('existingSessionId').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) loadSession()
    })
    byId('existingSessionId').addEventListener('input', () => {
      byId('restoredLinksContainer').style.display = 'none'
      byId('loadSessionMessage').textContent = ''
    })
    // Initialize subscription UI
    initSubscriptionUI()
    // Export for global access
    window.subscriptionManagement = {
      checkStatus: checkSubscriptionStatus
    }

    // Theme toggle initialization with retry
    if (!initThemeToggle()) {
      setTimeout(initThemeToggle, 100)
    }

    // Visibility change handler
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) resetCreateSessionButton()
    })
    window.addEventListener('focus', resetCreateSessionButton)

    // Language change handlers
    function updateLocalizedLinks() {
      const lang = encodeURIComponent(document.documentElement.lang)
      byId('subActiveBotLink').search = '?start=__lang_' + lang + '_status'
      const bot = document.querySelector('.practice-bot')
      if (bot) bot.search = '?start=breathe__lang_' + lang
      for (const page of [
        'about',
        'breathing',
        'meditation',
        'privacy',
        'offer'
      ]) {
        document
          .querySelectorAll(
            'a[href="/' + page + '"], a[href^="/' + page + '?lang="]'
          )
          .forEach((link) => {
            const defaultLang = location.hostname.endsWith('.ru') ? 'ru' : 'en'
            link.setAttribute(
              'href',
              '/' + page + (lang === defaultLang ? '' : '?lang=' + lang)
            )
          })
      }
    }
    updateLocalizedLinks()
    globalThis.addEventListener('i18nLanguageChanged', () => {
      resetCreateSessionButton()
      updateLocalizedLinks()
    })
    globalThis.addEventListener('pageshow', function (e) {
      if (e.persisted && globalThis.i18n?.applyTranslations) {
        globalThis.i18n.applyTranslations()
      }
      resetCreateSessionButton()
    })
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }

  // Export for global access
  window.mainPage = {
    createSession: createSession,
    generatePermanentLinks: generatePermanentLinks,
    loadSession: loadSession
  }
})()
