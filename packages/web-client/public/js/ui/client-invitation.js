void (function () {
  'use strict'

  const details = document.getElementById('inviteDetails')
  const message = document.getElementById('inviteMessage')
  const button = document.getElementById('copyInvitation')
  const viewer = document.getElementById('view')
  if (!details || !message || !button || !viewer) return

  let copied = false
  function reportCopy() {
    try {
      if (
        copied ||
        !['emdrbilateral.online', 'emdrbilateral.ru'].includes(
          location.hostname
        ) ||
        localStorage.getItem('bb_cookie_consent') !== 'accepted'
      )
        return
      const visit = JSON.parse(sessionStorage.getItem('bb_home_visit'))
      if (!visit?.id || !(visit.until > Date.now())) return
      copied = true
      globalThis
        .csrfFetch('/api/audience/copied', {
          method: 'POST',
          headers: { 'X-BB-Visit': visit.id },
          keepalive: true
        })
        .then((response) => {
          copied = response.ok
        })
        .catch(() => {
          copied = false
        })
    } catch {
      copied = false
    }
  }
  globalThis.addEventListener('bb_viewer_link_copied', reportCopy)

  const preview = document.getElementById('tryViewer')
  const notice = document.getElementById('selfViewNotice')
  const status = document.getElementById('viewerStatus')
  let tab
  function updatePreview() {
    const active = Boolean(tab && !tab.closed)
    notice.hidden = !active
    preview.hidden = active || status.classList.contains('connected')
  }
  new globalThis.MutationObserver(updatePreview).observe(status, {
    attributes: true,
    attributeFilter: ['class']
  })
  globalThis.addEventListener('focus', updatePreview)
  updatePreview()
  preview.addEventListener('click', () => {
    if (globalThis.__current?.viewerConnected || (tab && !tab.closed)) return
    const url = new URL(viewer.value, location.origin)
    if (
      url.origin !== location.origin ||
      !/^\/s\/[a-zA-Z0-9_-]+$/.test(url.pathname)
    )
      return
    url.searchParams.set('preview', '1')
    tab = globalThis.open('about:blank', '_blank')
    if (!tab) {
      globalThis.alert(globalThis.i18n.t('controller.allowPopup'))
      return
    }
    tab.opener = null
    tab.location.replace(url.href)
    updatePreview()
  })
  document.getElementById('endSelfView').addEventListener('click', () => {
    tab?.close()
    updatePreview()
  })

  let resetTimer
  function refresh() {
    const text = globalThis.i18n?.t('controller.inviteText')
    const link = viewer.value
    const prefix = location.origin + '/s/'
    const valid =
      link.startsWith(prefix) &&
      /^[a-zA-Z0-9_-]+$/.test(link.slice(prefix.length))
    const value =
      valid && text && text !== 'controller.inviteText'
        ? text + '\n\n' + link
        : ''
    if (message.value !== value) message.value = value
  }

  const dialog = document.getElementById('inviteDialog')
  const canvas = document.getElementById('inviteCode')
  document.getElementById('inviteQR').addEventListener('click', () => {
    refresh()
    if (!message.value) return
    if (!globalThis.drawInviteCode || !dialog.showModal) {
      details.open = true
      return
    }
    globalThis.drawInviteCode(canvas, viewer.value)
    dialog.showModal()
  })
  dialog.addEventListener('close', () => {
    canvas.width = 0
  })
  document.getElementById('inviteShare').addEventListener('click', async () => {
    refresh()
    if (!message.value) return
    if (!navigator.share) return button.click()
    try {
      await navigator.share({
        text: globalThis.i18n.t('controller.inviteText'),
        url: viewer.value
      })
    } catch (error) {
      if (error.name !== 'AbortError') button.click()
    }
  })

  details.addEventListener('toggle', refresh)
  globalThis.addEventListener('i18nReady', refresh)
  globalThis.addEventListener('i18nLanguageChanged', refresh)
  button.addEventListener('click', async () => {
    refresh()
    if (!message.value) return
    try {
      await navigator.clipboard.writeText(message.value)
      reportCopy()
      button.textContent = globalThis.i18n.t('controller.inviteCopied')
    } catch {
      details.open = true
      message.focus()
      message.select()
      button.textContent = globalThis.i18n.t('controller.inviteManual')
    }
    clearTimeout(resetTimer)
    resetTimer = setTimeout(() => {
      button.textContent = globalThis.i18n.t('controller.inviteCopy')
    }, 2500)
  })
})()
