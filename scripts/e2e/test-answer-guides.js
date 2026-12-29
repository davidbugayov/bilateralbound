'use strict'
const assert = require('node:assert/strict')
const copy = require('../../packages/web-client/src/i18n/answer-guides.json')
const base = process.argv[2] || 'http://localhost:3000'
async function get(path) {
  const res = await fetch(base + path, { redirect: 'error' })
  assert.equal(res.status, 200, path)
  return res.text()
}
async function run() {
  const [xml, directory] = await Promise.all([
    get('/sitemap.xml'),
    get('/llms.txt')
  ])
  for (const [lang, words] of Object.entries(copy)) {
    const ru = lang === 'ru'
    const path = '/emdr-faq/' + lang
    const url = 'https://emdrbilateral.' + (ru ? 'ru' : 'online') + path
    const localDomain = base.endsWith('.ru') === ru
    assert.equal(xml.includes('<loc>' + url + '</loc>'), localDomain)
    assert.equal(directory.includes('(' + url + ')'), localDomain)
    if (!localDomain && /^https:\/\/emdrbilateral\./.test(base)) continue
    const home = await get('/?lang=' + lang)
    assert.ok(home.includes('href="' + url + '">' + words[0] + '</a>'), lang)
    const html = await get(path)
    assert.ok(html.includes('<html lang="' + lang + '">'))
    assert.ok(html.includes('rel="canonical" href="' + url + '"'))
    assert.equal(html.match(/hreflang=/g).length, 9)
    const schema = JSON.parse(
      html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]
    )
    assert.equal(schema['@type'], 'FAQPage')
    assert.equal(schema.inLanguage, lang)
    assert.equal(schema.mainEntity.length, lang === 'es' ? 5 : 3)
    for (const q of schema.mainEntity) {
      assert.ok(html.includes('>' + q.name + '</h'))
      assert.ok(html.includes('<p>' + q.acceptedAnswer.text + '</p>'))
    }
    assert.ok(html.includes('#createSessionBtn'))
    if (['en', 'es', 'ru'].includes(lang))
      assert.ok(html.includes('class="practice-guides"'))
    assert.ok(html.includes('data-guide-consent'))
    console.log(lang, 'FAQ OK')
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
