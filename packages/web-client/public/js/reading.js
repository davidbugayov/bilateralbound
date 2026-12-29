'use strict'
;(() => {
  const title = document.querySelector('main h1')
  const sections = [...document.querySelectorAll('main h2[data-i18n]')]
  function localizeHome() {
    const lang = document.documentElement.lang
    const defaultLang = location.hostname.endsWith('.ru') ? 'ru' : 'en'
    for (const link of document.querySelectorAll(
      'main a[href="/"],main a[href^="/?lang="]'
    )) {
      link.search =
        lang === defaultLang ? '' : '?lang=' + encodeURIComponent(lang)
    }
  }
  localizeHome()
  globalThis.addEventListener('i18nLanguageChanged', localizeHome)
  if (!title || sections.length < 4) return
  const toc = document.createElement('details')
  toc.className = 'contents'
  const summary = document.createElement('summary')
  const list = document.createElement('nav')
  toc.append(summary, list)
  const links = sections.map((heading, index) => {
    const anchor = document.createElement('a')
    if (!heading.id) heading.id = 'section-' + (index + 1)
    heading.tabIndex = -1
    anchor.href = '#' + heading.id
    list.append(anchor)
    return anchor
  })
  const names = {
    ru: 'Содержание',
    en: 'Contents',
    es: 'Contenido',
    de: 'Inhalt',
    fr: 'Sommaire',
    pt: 'Conteúdo',
    ja: '目次',
    zh: '目录'
  }
  function refresh() {
    summary.textContent = names[document.documentElement.lang] || names.en
    list.setAttribute('aria-label', summary.textContent)
    links.forEach((link, index) => {
      link.textContent = sections[index].textContent.trim()
    })
  }
  refresh()
  globalThis.i18n?.ready(refresh)
  globalThis.addEventListener('i18nLanguageChanged', refresh)
  toc.addEventListener('toggle', () => {
    if (toc.open) refresh()
  })
  list.addEventListener('click', () => {
    toc.open = false
  })
  const meta = title.nextElementSibling
  ;(meta?.matches('.meta') ? meta : title).after(toc)
})()
