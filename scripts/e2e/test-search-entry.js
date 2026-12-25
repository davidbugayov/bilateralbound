'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'https://dev.emdrbilateral.online'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    await page.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true
    })
    const tags = []
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (
        url.hostname === 'mc.yandex.ru' &&
        url.pathname === '/metrika/tag.js'
      ) {
        tags.push(url.searchParams.get('id'))
        return request.respond({
          contentType: 'application/javascript',
          body: ''
        })
      }
      if (url.origin !== base || request.method() !== 'GET')
        return request.abort()
      return request.continue()
    })
    await page.goto(base + '/?lang=es', { referer: 'https://www.google.com/' })
    for (const lang of ['de', 'es']) {
      await page.click('#languageSelectorBtn')
      await page.click('.language-option[data-lang="' + lang + '"]')
      await page.waitForFunction(
        (l) =>
          document.documentElement.lang === l &&
          document.querySelector('a[href^="/about"]').search === '?lang=' + l &&
          document.querySelector('[data-answer-links]').pathname ===
            '/emdr-faq/' + l,
        {},
        lang
      )
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      )
    }
    assert.equal(tags.length, 0)
    if (
      ['https://emdrbilateral.online', 'https://emdrbilateral.ru'].includes(
        base
      )
    ) {
      await page.waitForSelector('.cookie-consent__btn--decline')
      await page.click('.cookie-consent__btn--decline')
      assert.equal(tags.length, 0)
      await page.evaluate(() => localStorage.removeItem('bb_cookie_consent'))
      const path = base.endsWith('.ru')
        ? '/dpdg-sharik'
        : '/estimulacion-bilateral-online'
      await page.goto(base + path, { referer: 'https://www.google.com/' })
      await page.waitForSelector('.cookie-consent__btn--accept')
      assert.equal(tags.length, 0)
      await page.click('.cookie-consent__btn--accept')
      await page.waitForFunction(() => window.ym?.a?.[0]?.[1] === 'init')
      await page.waitForNetworkIdle()
      assert.deepEqual(tags, ['104698530'])
      assert.equal(
        await page.evaluate(() => document.referrer),
        'https://www.google.com/'
      )
      console.log(
        'Search referrer preserved, consent gates counter, analytics requests intercepted'
      )
    }
    console.log('Mobile ES → DE → ES passed', base)
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
