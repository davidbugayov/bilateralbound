void (function () {
  'use strict'

  const details = document.getElementById('inviteDetails')
  const message = document.getElementById('inviteMessage')
  const button = document.getElementById('copyInvitation')
  const viewer = document.getElementById('view')
  if (!details || !message || !button || !viewer) return

  const sent = new Set()
  function reportAction(metric) {
    try {
      if (
        sent.has(metric) ||
        !['emdrbilateral.online', 'emdrbilateral.ru'].includes(
          location.hostname
        ) ||
        localStorage.getItem('bb_cookie_consent') !== 'accepted'
      )
        return
      const visit = JSON.parse(sessionStorage.getItem('bb_home_visit'))
      if (
        !visit?.id ||
        visit.controller !== location.pathname ||
        !(visit.until > Date.now())
      )
        return
      sent.add(metric)
      globalThis
        .csrfFetch(
          metric === 'copied' ? '/api/audience/copied' : '/api/audience/metric',
          {
            method: 'POST',
            headers: { 'X-BB-Visit': visit.id, 'X-BB-Metric': metric },
            keepalive: true
          }
        )
        .then((response) => {
          if (!response.ok) sent.delete(metric)
        })
        .catch(() => {
          sent.delete(metric)
        })
    } catch {
      sent.delete(metric)
    }
  }
  globalThis.addEventListener('bb_viewer_link_copied', () =>
    reportAction('copied')
  )

  const preview = document.getElementById('tryViewer')
  const notice = document.getElementById('selfViewNotice')
  const status = document.getElementById('viewerStatus')
  const options = document.getElementById('inviteOptions')
  const share = document.getElementById('inviteShare')
  const more = document.getElementById('inviteMore')
  more.addEventListener('click', () => options.showModal())
  options.addEventListener('click', (event) => {
    if (event.target !== options) return
    const box = options.getBoundingClientRect()
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      options.close()
  })

  let tab
  function updatePreview() {
    const active = Boolean(tab && !tab.closed)
    notice.hidden = !active
    document.getElementById('deskInvite').hidden = active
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

  const manual = document.getElementById('manualCopy')
  options.addEventListener('close', () => {
    manual.hidden = true
    manual.value = ''
  })
  let defaultText
  function refresh() {
    const text = globalThis.i18n?.t('controller.inviteText')
    if (text && text !== 'controller.inviteText' && text !== defaultText) {
      defaultText = text
      message.value = text
    }
    const prefix = location.origin + '/s/'
    return (
      viewer.value.startsWith(prefix) &&
      /^[a-zA-Z0-9_-]+$/.test(viewer.value.slice(prefix.length))
    )
  }

  const dialog = document.getElementById('inviteDialog')
  const canvas = document.getElementById('inviteCode')
  function showQR() {
    if (!refresh()) return
    if (!globalThis.drawInviteCode || !dialog.showModal) {
      if (!options.open) options.showModal()
      details.open = true
      return
    }
    globalThis.drawInviteCode(canvas, viewer.value)
    dialog.showModal()
    reportAction('qrShown')
  }
  document.getElementById('inviteQR').addEventListener('click', showQR)
  document.getElementById('inviteQuickQR').addEventListener('click', showQR)
  dialog.addEventListener('close', () => {
    canvas.width = 0
  })
  share.addEventListener('click', async () => {
    if (!refresh()) return
    if (!navigator.share) return copyText(share)
    try {
      await navigator.share({
        text: message.value.trim(),
        url: viewer.value
      })
      reportAction('shared')
    } catch (error) {
      if (error.name !== 'AbortError') await copyText(share)
    }
  })

  details.addEventListener('toggle', refresh)
  globalThis.addEventListener('i18nReady', refresh)
  globalThis.addEventListener('i18nLanguageChanged', refresh)
  const linkButton = document.getElementById('copyLink')
  const quickCopy = document.getElementById('copyClientLink')
  viewer.addEventListener('click', () => viewer.select())
  quickCopy.addEventListener('click', () => copyText(quickCopy))
  linkButton.addEventListener('click', () => copyText(linkButton))
  button.addEventListener('click', () => copyText(button))
  const resets = new Map()
  function feedback(target, key) {
    const label = target === quickCopy ? target.querySelector('span') : target
    label.textContent = globalThis.i18n.t(key)
    if (target === quickCopy) target.classList.add('copied')
    clearTimeout(resets.get(target))
    resets.set(
      target,
      setTimeout(() => {
        label.textContent = globalThis.i18n.t(label.dataset.i18n)
        if (target === quickCopy) target.classList.remove('copied')
      }, 2500)
    )
  }

  function selectManually(value, target) {
    if (!options.open) options.showModal()
    manual.value = value
    manual.hidden = false
    manual.focus()
    manual.select()
    feedback(target, 'controller.inviteManual')
  }

  async function copyText(target) {
    if (!refresh()) return
    const linkOnly = target === linkButton || target === quickCopy
    const value = linkOnly
      ? viewer.value
      : [message.value.trim(), viewer.value].filter(Boolean).join('\n\n')
    try {
      await navigator.clipboard.writeText(value)
      reportAction('copied')
      feedback(
        target,
        linkOnly ? 'controller.linkCopied' : 'controller.inviteCopied'
      )
    } catch {
      selectManually(value, linkOnly ? linkButton : button)
    }
  }
})()
