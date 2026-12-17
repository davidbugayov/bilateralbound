'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')

async function run() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    const base = process.argv[2] || 'http://localhost:3000'
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('bb_cookie_consent', 'declined')
      localStorage.setItem('bb_theme', 'light')
    })
    await page.goto(base + '/?lang=ru')
    await Promise.all([
      page.waitForNavigation(),
      page.click('#createSessionBtn')
    ])
    const url = page.url()
    const banner = '#errorStatesContainer .bb-hint--error'
    const emit = (event) =>
      page.evaluate((name) => globalThis.wsClient.client._emit(name), event)
    await page.waitForFunction(() => globalThis.wsClient?.isConnected)
    for (const width of [320, 392, 1220]) {
      await page.setViewport({ width, height: 720 })
      await emit('maxReconnectAttemptsReached')
      await emit('maxReconnectAttemptsReached')
      await page.waitForSelector(banner, { visible: true })
      assert.equal((await page.$$(banner)).length, 1)
      const details = await page.$eval(banner, (el) => {
        const rect = el.getBoundingClientRect()
        const close = el
          .querySelector('.bb-hint__close')
          .getBoundingClientRect()
        return {
          fits:
            rect.left >= 0 &&
            rect.right <= globalThis.innerWidth &&
            el.scrollWidth <= el.clientWidth,
          topRight:
            close.top - rect.top < 20 &&
            rect.right - close.right < 20 &&
            close.width >= 44 &&
            close.height >= 44,
          title: el.querySelector('.bb-hint__title').textContent,
          message: el.querySelector('.bb-hint__message').textContent,
          action: el.querySelector('.bb-hint__cta').textContent
        }
      })
      console.log(width, details)
      assert.ok(details.fits && details.topRight)
      assert.notEqual(details.title, details.message)
      assert.equal(details.action, 'Повторить')
      await page.click(banner + ' .bb-hint__close')
      await page.waitForSelector(banner, { hidden: true })
    }
    await emit('maxReconnectAttemptsReached')
    await Promise.all([
      page.waitForNavigation(),
      page.click(banner + ' .bb-hint__cta')
    ])
    assert.equal(page.url(), url)
    await page.waitForFunction(() => globalThis.wsClient?.isConnected)
    await emit('session_lost')
    assert.equal(
      await page.$eval(banner + ' .bb-hint__cta', (el) => el.textContent),
      'Создать новую сессию'
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
