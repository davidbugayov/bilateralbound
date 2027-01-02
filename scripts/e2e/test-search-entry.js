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
    await page.setBypassServiceWorker(true)
    await page.setRequestInterception(true)
    let releaseDictionary
    const firstSelection = new Promise((resolve) => {
      releaseDictionary = resolve
    })
    page.on('request', async (request) => {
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
      if (url.pathname === '/locales/es/common.json') await firstSelection
      return request.continue()
    })
    await page.goto(base + '/?lang=es', { referer: 'https://www.google.com/' })
    for (const lang of ['de', 'ru', 'es']) {
      await page.locator('#languageSelectorBtn').click()
      await page.waitForSelector('#languageDropdown:not([hidden])')
      await page.locator('.language-option[data-lang="' + lang + '"]').click()
      releaseDictionary()
      await page.waitForFunction(
        (l) =>
          document.documentElement.lang === l &&
          document.querySelector('a[href^="/about"]').search ===
            (l === 'ru' && globalThis.location.hostname.endsWith('.ru')
              ? ''
              : '?lang=' + l) &&
          document.querySelector('[data-answer-links]').pathname ===
            '/emdr-faq/' + l,
        {},
        lang
      )
      const international = lang === 'ru' && !base.endsWith('.ru')
      const expected =
        lang === 'ru' && !international
          ? 'https://emdrbilateral.ru/'
          : 'https://emdrbilateral.online/?lang=' + lang
      assert.equal(
        await page.$eval('link[rel="canonical"]', (el) => el.href),
        expected
      )
      assert.equal(
        await page.$eval('meta[property="og:url"]', (el) => el.content),
        expected
      )
      assert.equal(
        Boolean(await page.$('#viewerPhrases:not([hidden])')),
        international
      )
      if (lang === 'ru') {
        const locale = require('../../packages/web-client/public/locales/ru/common.json')
        assert.equal(
          await page.title(),
          (international ? locale.internationalHome : locale).home.pageTitle
        )
        if (international) {
          await page.locator('#viewerPhrases summary').click()
          assert.equal(
            await page.$$eval('#viewerPhrases p[lang]', (rows) => rows.length),
            8
          )
        }
      }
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
      await page.locator('.cookie-consent__btn--decline').click()
      assert.equal(tags.length, 0)
      await page.evaluate(() => localStorage.removeItem('bb_cookie_consent'))
      const path = base.endsWith('.ru')
        ? '/dpdg-sharik'
        : '/estimulacion-bilateral-online'
      await page.goto(base + path, { referer: 'https://www.google.com/' })
      await page.waitForSelector('.cookie-consent__btn--accept')
      assert.equal(tags.length, 0)
      const tag = page.waitForResponse((response) =>
        response.url().startsWith('https://mc.yandex.ru/metrika/tag.js?')
      )
      await page.locator('.cookie-consent__btn--accept').click()
      await page.waitForFunction(() => window.ym?.a?.[0]?.[1] === 'init')
      await tag
      assert.deepEqual(tags, ['104698530'])
      assert.equal(
        await page.evaluate(() => document.referrer),
        'https://www.google.com/'
      )
      console.log(
        'Search referrer preserved, consent gates counter, analytics requests intercepted'
      )
    }
    console.log('Mobile ES → DE → RU → ES passed', base)
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
