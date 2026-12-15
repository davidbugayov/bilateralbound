'use strict'

const assert = require('node:assert/strict')
const {
  siteUrl,
  SUPPORTED_LANGUAGES
} = require('../../packages/server-core/src/services/bot-translations')

const base = process.argv[2] || 'http://localhost:3000'

async function verifyHome(lang) {
  const response = await fetch(base + '/?lang=' + lang)
  assert.equal(response.status, 200, lang)
  const html = await response.text()
  assert.match(html, new RegExp('<html lang="' + lang + '"'))
  assert.match(html, /<title[^>]*>[^<]+<\/title>/)

  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
  assert.equal(canonical, siteUrl(lang))
  const links = [
    ...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)
  ]
  assert.equal(links.length, 9)
  for (const [, alternate, url] of links) {
    assert.equal(url, siteUrl(alternate === 'x-default' ? 'en' : alternate))
  }

  const metadata = html.match(
    /<meta\s+name="description"[^>]+content="([^"]+)"/
  )?.[1]
  assert.ok(metadata, 'Missing description: ' + lang)
  const json = [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]+?)<\/script>/g
    )
  ].flatMap(([, body]) => JSON.parse(body))
  const app = json.find((entry) => entry['@type'] === 'WebApplication')
  assert.equal(app.url, canonical)
  assert.ok(app.description)
  assert.equal(html.match(/<h1\b/g)?.length, 1)
  assert.equal(html.match(/<summary data-i18n="(?:faq|emdr)\./g)?.length, 3)
  assert.ok(html.includes('href="/about"'))
  assert.ok(html.includes('href="/privacy"'))
  assert.ok(html.includes('href="/offer"'))
  if (lang === 'en') {
    const {
      home,
      faq
    } = require('../../packages/web-client/public/locales/en/common.json')
    assert.equal(
      html.match(/<title[^>]*>([^<]+)<\/title>/)?.[1],
      home.pageTitle
    )
    assert.equal(metadata, home.metaDescription)
    assert.equal(app.description, metadata)
    assert.equal(app.alternateName, home.title)
    assert.ok(html.includes('>' + home.title + '</h1>'))
    assert.ok(html.includes(home.subtitle))
    assert.ok(html.includes(faq.a7))
    for (const tag of ['og', 'twitter']) {
      for (const [field, value] of [
        ['title', home.pageTitle],
        ['description', metadata]
      ]) {
        const pattern = new RegExp(
          tag + ':' + field + '"[^>]+content="([^"]+)"'
        )
        assert.equal(html.match(pattern)?.[1], value)
      }
    }
  }
  assert.ok(
    !json.some((entry) =>
      ['FAQPage', 'MedicalWebPage'].includes(entry['@type'])
    )
  )
  assert.equal(
    new URL(siteUrl(lang, 'client-a')).searchParams.get('client'),
    'client-a'
  )
  console.log(
    lang +
      ' — canonical, alternates, snippet, structured data and Telegram return link'
  )
}

async function verifyGuides() {
  const xml = await (await fetch(base + '/sitemap.xml')).text()
  assert.ok(!xml.includes('<lastmod>'))
  assert.ok(
    xml.includes('hreflang="x-default" href="https://emdrbilateral.online/"')
  )
  if (new URL(base).hostname.endsWith('.ru')) return
  const domain = 'https://emdrbilateral.online'
  const home = await (await fetch(base + '/?lang=en')).text()
  const headings = new Set()
  for (const path of [
    '/emdr-ball',
    '/emdr-light-bar',
    '/bilateral-stimulation-online'
  ]) {
    assert.ok(home.includes('href="' + path + '"'))
    assert.ok(xml.includes('<loc>' + domain + path + '</loc>'))
    const res = await fetch(base + path)
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.ok(html.includes('rel="canonical" href="' + domain + path + '"'))
    assert.ok(html.includes('href="/?lang=en#createSessionBtn"'))
    assert.match(html, /<meta name="description" content="[^"]+"/)
    headings.add(html.match(/<h1>([^<]+)<\/h1>/)[1])
  }
  assert.equal(headings.size, 3)
  console.log('English guide pages, links and sitemap passed')
}
Promise.all([...SUPPORTED_LANGUAGES.map(verifyHome), verifyGuides()]).catch(
  (error) => {
    console.error(error)
    process.exitCode = 1
  }
)
