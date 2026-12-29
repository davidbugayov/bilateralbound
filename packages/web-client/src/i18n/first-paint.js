'use strict'

// Earlier versions saved the language in localStorage only. Until the first
// cookie is written, the server can send a different language on this visit.
;(() => {
  const supported = document.currentScript.dataset.languages.split(',')
  if (supported.includes(new URLSearchParams(location.search).get('lang')))
    return
  const host = location.hostname
  const suffix = host.includes('emdrbilateral.ru')
    ? '-ru'
    : host.includes('emdrbilateral.online')
      ? '-online'
      : ''
  let saved
  try {
    saved = localStorage.getItem('emdr-language' + suffix)
  } catch {
    return
  }
  if (!supported.includes(saved) || saved === document.documentElement.lang)
    return
  const preload = document.createElement('link')
  preload.rel = 'preload'
  preload.as = 'fetch'
  preload.crossOrigin = 'anonymous'
  preload.href = '/locales/' + saved + '/common.json'
  const style = document.createElement('style')
  style.id = 'i18n-cloak'
  style.textContent = 'body { visibility: hidden !important }'
  document.head.append(style, preload)
  setTimeout(() => style.remove(), 3000)
})()
