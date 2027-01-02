'use strict'
const { guides } = require('./englishGuides')
const trial = require('../services/trial')
const copy = require('../../../web-client/src/i18n/discovery.json')
const faq = require('../../../web-client/src/i18n/answer-guides.json')
const { siteUrl } = require('../services/bot-translations')
const analytics = require('../services/guideAnalytics')
const slugs = [
  'bilateral-audio',
  'light-bar',
  'client-link',
  'free-session',
  'compare',
  'author'
]
const providers = [
  ['BilateralBound', '/'],
  ['bilateralstimulation.io', 'https://www.bilateralstimulation.io/'],
  ['EMDR Mobile', 'https://emdrmobile.com/bls/'],
  ['CloudEMDR', 'https://cloudemdr.com/remote']
]
const path = (l, i) => '/emdr/' + l + '/' + slugs[i]
const url = (l, i) => new URL(path(l, i), siteUrl(l)).href
const languages = Object.keys(copy)
const esc = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
function links(l, exclude) {
  return (
    '<nav>' +
    copy[l].topics
      .map((t, i) =>
        i === exclude ? '' : `<p><a href="${url(l, i)}">${esc(t.title)}</a></p>`
      )
      .join('') +
    '</nav>'
  )
}
function setupGuide(lang, topic) {
  const guide = guides.find(
    (g) => (g.lang || 'en') === lang && g.topics?.includes(topic)
  )
  return guide ? `<p><a href="/${guide.slug}">${esc(guide.label)}</a></p>` : ''
}
function listing(ru, markdown) {
  return languages
    .filter((l) => (l === 'ru') === ru)
    .flatMap((l) =>
      copy[l].topics.map((t, i) =>
        markdown
          ? `- [${t.title}](${url(l, i)})`
          : `<url><loc>${url(l, i)}</loc></url>`
      )
    )
    .join('\n')
}
function register(app) {
  for (const l of languages)
    copy[l].topics.forEach((topic, i) => {
      app.get(path(l, i), (req, res) => {
        const canonical = url(l, i)
        if (
          ['emdrbilateral.ru', 'emdrbilateral.online'].includes(req.hostname) &&
          req.hostname !== new URL(canonical).hostname
        )
          return res.redirect(301, canonical)
        const home = '/?lang=' + l
        const developer = {
          '@type': 'Person',
          name: 'David Bugaev',
          url: 'https://github.com/davidbugayov'
        }
        const meta = {
          '@context': 'https://schema.org',
          '@type': topic.contact ? 'ProfilePage' : 'WebPage',
          name: topic.title,
          url: canonical,
          inLanguage: l,
          ...(topic.contact
            ? { mainEntity: developer }
            : {
                publisher: { '@type': 'Organization', name: 'BilateralBound' }
              })
        }
        res.send(`<!doctype html><html lang="${l}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(topic.title)} | BilateralBound</title><meta name="description" content="${esc(topic.lead)}">
<link rel="canonical" href="${canonical}">
${[...languages, 'x-default'].map((lang) => `<link rel="alternate" hreflang="${lang}" href="${url(lang === 'x-default' ? 'en' : lang, i)}">`).join('\n')}
<link rel="stylesheet" href="/css/legal-page.css?v=${require('../../package.json').version}"><script type="application/ld+json">${JSON.stringify(meta).replaceAll('<', '\\u003c')}</script>
${analytics(l)}${trial.assets()}</head><body><main class="container">
<a href="${home}">BilateralBound</a>
<h1>${esc(topic.title)}</h1>
${topic.contact ? `<h2><a href="${developer.url}">${developer.name}</a></h2>` : ''}
<p>${esc(topic.lead)}</p>
${trial.preview(l, i === 0 ? 'audio' : 'guide')}
${topic.detail ? `<p>${esc(topic.detail)}</p><h2>${esc(faq[l][4])}</h2><p>${esc(faq[l][5])}</p>` : ''}
${setupGuide(l, slugs[i])}
${topic.options ? providers.map(([name, href], j) => `<h2><a href="${j ? href : home}">${name}</a></h2><p>${esc(topic.options[j])}</p>`).join('') : ''}
${topic.contact ? `<p><a href="mailto:davidbugayov@ya.ru">${esc(topic.contact)}</a></p>` : ''}
<p><a class="start" href="${home}#createSessionBtn">${trial.words[l].create} →</a></p>
<hr><p><a href="/emdr-faq/${l}">${esc(faq[l][0])}</a></p>${links(l, i)}
<footer>${languages.map((lang) => `<a lang="${lang}" href="${url(lang, i)}">${lang.toUpperCase()}</a>`).join(' · ')}</footer>
</main></body></html>`)
      })
    })
}
module.exports = {
  register,
  links,
  listing,
  paths: languages.flatMap((l) => slugs.map((_, i) => path(l, i)))
}
