'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.setDefaultTimeout(5000)
    page.on('pageerror', (err) => errors.push(err.message))
    await page.setBypassServiceWorker(true)
    await page.setViewport({ width: 320, height: 610 })
    await page.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: 'reduce' }
    ])
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('bb_cookie_consent', 'declined')
      globalThis.open = (url) => {
        globalThis.checkoutUrl = url
      }
    })
    const input = (key, value) =>
      page.$eval(
        '#' + key,
        (el, v) => {
          el.value = v
          el.dispatchEvent(new Event('input', { bubbles: true }))
        },
        value
      )
    const visible = (id) => page.waitForSelector('#' + id, { visible: true })
    const hidden = (id) => page.waitForSelector('#' + id, { hidden: true })
    const needsSubscription = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#subStatusMessage').textContent ===
          globalThis.i18n.t('subscription.requiredMessage')
      )
    await page.goto(base + '/?lang=ru#subscription', {
      waitUntil: 'networkidle2'
    })
    await page.evaluate(() => {
      const request = globalThis.csrfFetch
      globalThis.csrfFetch = (url, options) => {
        if (url.includes('/old_demo/'))
          return new Promise((resolve) => {
            globalThis.completeOldCheck = () =>
              resolve(Response.json({ active: true }))
          })
        if (url.includes('/broken_demo/'))
          return Promise.resolve(Response.json({}, { status: 503 }))
        return request(url, options)
      }
    })
    assert.equal(
      await page.$$eval(
        '.premium-hub__grid input:not(details input)',
        (els) => els.length
      ),
      1
    )
    await page.click('#supporterPlanCard summary')
    await visible('subscribeBtnTop')
    assert.equal(
      await page.$$eval(
        '#supporterPlanCard details[open] li',
        (els) => els.length
      ),
      3
    )
    await page.click('#supporterPlanCard summary')
    await input('customClientId', 'old_demo')
    await page.click('#subCheckBtn')
    await input('customClientId', 'other_demo')
    await page.click('#subCheckBtn')
    await needsSubscription()
    await page.evaluate(() => globalThis.completeOldCheck())
    await hidden('subActiveInfo')
    assert.equal(
      await page.evaluate(() => localStorage.getItem('subscriptionProofId')),
      null
    )
    await input('customClientId', 'broken_demo')
    await hidden('subStatusMessage')
    await page.click('#subCheckBtn')
    await page.waitForFunction(
      () =>
        document.querySelector('#subStatusMessage').textContent ===
        globalThis.i18n.t('paywall.errorNetwork')
    )
    await input('customClientId', '?')
    await page.click('#subCheckBtn')
    assert.equal(
      await page.$eval('#customClientId', (el) =>
        el.getAttribute('aria-invalid')
      ),
      'true'
    )
    await input('customClientId', 'new_demo')
    await page.click('#generateLinksBtn')
    await needsSubscription()
    await page.click('#subscribeBtnTop')
    const link = await page.evaluate(() => globalThis.checkoutUrl)
    assert.match(
      new URL(link).searchParams.get('start'),
      /^new_demo__lang_ru_client/
    )
    await input('customClientId', 'other_demo')
    await hidden('subStatusMessage')
    await page.evaluate(() =>
      localStorage.setItem('subscriptionProofId', 'saved_demo')
    )
    await page.goto(base + '/?lang=ru&client=returned_demo#subscription')
    await needsSubscription()
    assert.equal(
      await page.$eval('#customClientId', (el) => el.value),
      'returned_demo'
    )
    assert.equal(
      await page.evaluate(() => localStorage.getItem('subscriptionProofId')),
      'saved_demo'
    )
    await page.click('#restoreDetails summary')
    await input('existingSessionId', '../invalid')
    await page.focus('#existingSessionId')
    await page.keyboard.press('Enter')
    await hidden('restoredLinksContainer')
    assert.ok(await page.$eval('#loadSessionMessage', (el) => el.textContent))
    for (const path of ['/privacy', '/offer']) {
      await page.goto(base + path + '?lang=ru')
      await page.click('.contents summary')
      await page.click('.contents a[href="#section-3"]')
      await page.waitForFunction(
        () =>
          globalThis.location.hash === '#section-3' &&
          !document.querySelector('.contents').open
      )
      assert.ok(
        await page.$eval(
          '#section-3',
          (el) => el.getBoundingClientRect().top < globalThis.innerHeight
        )
      )
    }
    assert.deepEqual(errors, [])
    console.log(
      'Mobile subscription feedback, stale response, checkout, return, restore and section links passed'
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
