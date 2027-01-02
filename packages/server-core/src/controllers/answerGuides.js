'use strict'
const homeUrls = require('../services/homeUrls')
const trial = require('../services/trial')

const copy = require('../../../web-client/src/i18n/answer-guides.json')
const guideAnalytics = require('../services/guideAnalytics')
const practiceGuides = require('../services/practiceGuides')
const { siteUrl } = require('../services/bot-translations')

const url = (lang) => new URL('/emdr-faq/' + lang, siteUrl(lang)).href
const languages = Object.keys(copy)
const forSite = (ru) => languages.filter((lang) => (lang === 'ru') === ru)

function register(app) {
  for (const lang of languages) {
    app.get('/emdr-faq/' + lang, (req, res) => {
      if (
        ['emdrbilateral.ru', 'emdrbilateral.online'].includes(req.hostname) &&
        req.hostname !== new URL(url(lang)).hostname
      )
        return res.redirect(301, url(lang))
      const words = copy[lang]
      const questions = (lang === 'es' ? [0, 2, 4, 8, 10] : [0, 2, 4]).map(
        (i) => ({
          '@type': 'Question',
          name: words[i],
          acceptedAnswer: { '@type': 'Answer', text: words[i + 1] }
        })
      )
      const homePath = '/?lang=' + lang
      const schema = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        url: url(lang),
        inLanguage: lang,
        author: {
          '@type': 'Organization',
          name: 'BilateralBound',
          url: siteUrl(lang)
        },
        mainEntity: questions
      }
      res.send(`<!doctype html><html lang="${lang}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${words[0]} | BilateralBound</title><meta name="description" content="${words[1]}">
<link rel="canonical" href="${url(lang)}">
${[...languages, 'x-default'].map((l) => `<link rel="alternate" hreflang="${l}" href="${url(l === 'x-default' ? 'en' : l)}">`).join('\n')}
<link rel="stylesheet" href="/css/legal-page.css?v=${require('../../package.json').version}">
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>
${guideAnalytics(lang)}${trial.assets()}</head><body><main class="container">
<a href="${homePath}">BilateralBound</a>
${questions.map((q, i) => `<h${i ? 2 : 1}>${q.name}</h${i ? 2 : 1}><p>${q.acceptedAnswer.text}</p>`).join('\n')}
${trial.preview(lang)}<p><a class="start" href="${homePath}#createSessionBtn">${trial.words[lang].create} →</a></p>
<hr><p>${words[7]} — <a href="https://pubmed.ncbi.nlm.nih.gov/23266601/">Lee &amp; Cuijpers (2013)</a></p>
${require('./discovery').links(lang)}
${require('./englishGuides').links(null, lang)}
<section>${practiceGuides.links(lang, '/breathing')}${practiceGuides.links(lang, '/meditation')}</section>
<footer>© BilateralBound · ${languages.map((l) => `<a lang="${l}" href="${url(l)}">${l.toUpperCase()}</a>`).join(' · ')}</footer>
</main></body></html>`)
    })
  }
}
function home(html) {
  const lang = html.match(/<html lang="([a-z]+)"/)?.[1]
  if (!Object.hasOwn(copy, lang)) return html
  const links = Object.fromEntries(
    languages.map((l) => [l, [url(l), copy[l][0]]])
  )
  const data = JSON.stringify(links)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
  const names = {
    en: 'English',
    ru: 'Русский',
    'ru-RU': 'Русский (Россия)',
    es: 'Español',
    fr: 'Français',
    de: 'Deutsch',
    pt: 'Português',
    ja: '日本語',
    zh: '中文'
  }
  const locales = Object.keys(names)
    .map(
      (l) =>
        `<a class="footer-contact__link" lang="${l}" href="${homeUrls[l]}">${names[l]}</a>`
    )
    .join('')
  return html
    .replace(
      '<!-- Answer guide -->',
      `<a data-answer-links="${data}" href="${url(lang)}">${copy[lang][0]}</a>`
    )
    .replace(
      '<!-- Language links -->',
      `<div class="footer-languages">${locales}</div>`
    )
}
module.exports = {
  register,
  home,
  sitemap: (ru) =>
    forSite(ru)
      .map((l) => `<url><loc>${url(l)}</loc></url>`)
      .join('\n'),
  directory: (ru) =>
    forSite(ru)
      .map((l) => `- [${copy[l][0]}](${url(l)})`)
      .join('\n')
}
