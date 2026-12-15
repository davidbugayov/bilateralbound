(function () {
  'use strict'

  const details = document.getElementById('inviteDetails')
  const message = document.getElementById('inviteMessage')
  const button = document.getElementById('copyInvitation')
  const viewer = document.getElementById('view')
  if (!details || !message || !button || !viewer) return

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

  details.addEventListener('toggle', refresh)
  globalThis.addEventListener('i18nReady', refresh)
  globalThis.addEventListener('i18nLanguageChanged', refresh)
  button.addEventListener('click', async () => {
    refresh()
    if (!message.value) return
    try {
      await navigator.clipboard.writeText(message.value)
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
