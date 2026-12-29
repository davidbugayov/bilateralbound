/* global Event, MutationObserver */
'use strict'
/**
 * Settings modal — tab switching, mirror syncing, language buttons, volume slider.
 * Extracted from session-controller.html to reduce inline script weight.
 */
;(function () {
  const modal = document.getElementById('settingsModal')
  const openBtn = document.getElementById('settingsBtn')
  const closeBtn = document.getElementById('smodalClose')
  const overlay = document.getElementById('smodalOverlay')
  const tabs = modal.querySelectorAll('.smodal__tab')
  const panels = modal.querySelectorAll('.smodal__panel')
  const langBtns = modal.querySelectorAll('.smodal__lang-btn')

  const compact = globalThis.matchMedia(
    '(max-width:900px) and (orientation:portrait),(max-width:900px) and (max-height:500px)'
  )
  const presets = document.getElementById('controllerPresets')
  const heading = document.getElementById('session-heading')
  const content = modal.querySelector('.smodal__content')
  function positionControls() {
    const badge = document.getElementById('bb-sub-badge')
    presets.open = false
    if (compact.matches) {
      content.prepend(presets)
      if (badge) content.append(badge)
      openBtn.before(heading)
    } else {
      document.getElementById('sessionInfo').before(heading)
      openBtn.before(presets)
      if (badge) openBtn.before(badge)
    }
  }
  compact.addEventListener('change', positionControls)
  document.addEventListener('DOMContentLoaded', positionControls, {
    once: true
  })

  function openModal(tabId) {
    modal.removeAttribute('hidden')
    document.body.style.overflow = 'hidden'
    if (tabId) switchTab(tabId)
    closeBtn.focus()
    document.addEventListener('keydown', trapFocus)
  }

  function closeModal() {
    modal.setAttribute('hidden', '')
    document.body.style.overflow = ''
    document.removeEventListener('keydown', trapFocus)
    openBtn.focus()
  }

  function trapFocus(e) {
    if (document.body.classList.contains('sub-dialog-open')) return
    if (e.key !== 'Tab' || modal.hasAttribute('hidden')) return
    const focusable = Array.from(
      modal.querySelectorAll(
        'button, [href], input, select, textarea, summary, [tabindex]'
      )
    ).filter((el) => el.tabIndex >= 0 && !el.disabled && el.checkVisibility())
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  function switchTab(id) {
    tabs.forEach(function (t) {
      const active = t.dataset.tab === id
      t.classList.toggle('active', active)
      t.setAttribute('aria-selected', String(active))
      t.tabIndex = active ? 0 : -1
    })
    panels.forEach(function (p) {
      p.classList.toggle('smodal__panel--hidden', p.id !== 'smodal-panel-' + id)
    })
  }

  openBtn.addEventListener('click', function () {
    openModal()
  })
  closeBtn.addEventListener('click', closeModal)
  overlay.addEventListener('click', closeModal)

  switchTab(modal.querySelector('.smodal__tab.active').dataset.tab)
  tabs.forEach(function (t, index) {
    t.addEventListener('keydown', function (e) {
      const next = {
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowUp: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length,
        ArrowDown: (index + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1
      }[e.key]
      if (!Number.isInteger(next)) return
      e.preventDefault()
      switchTab(tabs[next].dataset.tab)
      tabs[next].focus()
    })
    t.addEventListener('click', function () {
      switchTab(t.dataset.tab)
    })
  })

  document.addEventListener('keydown', function (e) {
    if (document.body.classList.contains('sub-dialog-open')) return
    if (e.key === 'Escape' && !modal.hasAttribute('hidden')) closeModal()
  })

  function updateLangActive() {
    const current = document.documentElement.lang
    langBtns.forEach((button) => {
      const active = button.dataset.lang === current
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    })
  }

  for (const button of langBtns) {
    button.addEventListener('click', async () => {
      const lang = button.dataset.lang
      if (!(await globalThis.i18n.changeLanguage(lang))) return
      const url = new URL(location.href)
      url.searchParams.set('lang', lang)
      history.replaceState({}, '', url)
    })
  }

  globalThis.addEventListener('i18nLanguageChanged', updateLangActive)
  globalThis.addEventListener('i18nReady', updateLangActive)
  updateLangActive()

  // Expose openModal for external callers
  globalThis.openSettingsModal = openModal

  // Mirror controls: sync modal ↔ left-col
  function setupMirrors() {
    document.querySelectorAll('[data-mirror]').forEach(function (el) {
      const src = document.getElementById(el.dataset.mirror)
      if (!src) return
      if (el.type === 'checkbox') el.checked = src.checked
      else el.value = src.value
      el.addEventListener('input', function () {
        if (el.type === 'checkbox') src.checked = el.checked
        else src.value = el.value
        src.dispatchEvent(new Event('input', { bubbles: true }))
        src.dispatchEvent(new Event('change', { bubbles: true }))
      })
      src.addEventListener('change', function () {
        if (src.type === 'checkbox') el.checked = src.checked
        else el.value = src.value
      })
      src.addEventListener('input', function () {
        if (src.type === 'checkbox') el.checked = src.checked
        else el.value = src.value
      })
    })
    document.querySelectorAll('[data-mirror-display]').forEach(function (span) {
      const src = document.getElementById(span.dataset.mirrorDisplay)
      if (!src) return
      new MutationObserver(function () {
        span.textContent = src.textContent
      }).observe(src, { childList: true, subtree: true, characterData: true })
      span.textContent = src.textContent
    })
  }
  setupMirrors()

  // Volume slider gradient fill
  function updateSliderFill(slider) {
    const pct = ((slider.value - slider.min) / (slider.max - slider.min)) * 100
    slider.style.setProperty('--pct', pct + '%')
  }
  const volSlider = document.getElementById('controllerVolumeSlider')
  if (volSlider) {
    updateSliderFill(volSlider)
    volSlider.addEventListener('input', function () {
      updateSliderFill(volSlider)
    })
  }
})()
