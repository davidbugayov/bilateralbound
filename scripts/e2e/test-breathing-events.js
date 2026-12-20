'use strict'
const puppeteer = require('puppeteer')
const assert = require('node:assert/strict')
const base = process.argv[2] || 'http://localhost:3000'
async function test() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    for (const domain of ['emdrbilateral.ru', 'emdrbilateral.online']) {
      for (const feature of ['breathing', 'meditation']) {
        const page = await browser.newPage()
        await page.setRequestInterception(true)
        page.on('request', async (req) => {
          const url = new URL(req.url())
          if (url.hostname !== domain) return req.abort()
          const res = await fetch(base + url.pathname + url.search)
          await req.respond({
            status: res.status,
            contentType: res.headers.get('content-type'),
            body: Buffer.from(await res.arrayBuffer())
          })
        })
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('bb_cookie_consent', 'accepted')
          globalThis.calls = []
          globalThis.ym = (...args) => globalThis.calls.push(args)
        })
        if (feature === 'meditation') {
          await page.setViewport({ width: 320, height: 680 })
          await page.goto('https://' + domain + '/meditation?lang=ru', {
            waitUntil: 'domcontentloaded'
          })
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= 320
            )
          )
          await Promise.all([
            page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
            page.click('#grounding a')
          ])
        } else
          await page.goto('https://' + domain + '/breathing', {
            waitUntil: 'domcontentloaded'
          })
        await page.waitForFunction(
          () => document.getElementById('startBtn').onclick !== null
        )
        assert.equal(
          await page.$eval('#practice', (el) =>
            el.classList.contains('meditating')
          ),
          feature === 'meditation'
        )
        await page.evaluate(() => {
          const click = (id) => document.getElementById(id).click()
          click('startBtn')
          click('startBtn')
          click('startBtn')
          click('stop')
          click('startBtn')
          const now = performance.now()
          performance.now = () => now + 3600000
          // Narrated practice follows the audio clock instead of performance.now().
          Object.defineProperty(
            globalThis.HTMLMediaElement.prototype,
            'currentTime',
            { configurable: true, get: () => 3600, set: () => {} }
          )
        })
        await page.waitForFunction(
          () => globalThis.calls.some((c) => c[3]?.action === 'completed'),
          { timeout: 3000 }
        )
        const calls = await page.evaluate(() => globalThis.calls)
        assert.equal(calls.filter((c) => c[1] === 'hit').length, 1)
        assert.deepEqual(
          calls.filter((c) => c[2] === 'feature_used').map((c) => c[3]),
          ['opened', 'started', 'started', 'completed'].map((action) => ({
            feature,
            action,
            site: domain
          }))
        )
        await page.evaluate(() => {
          globalThis.CookieConsent.decline()
          document.getElementById('startBtn').click()
        })
        assert.equal(
          await page.evaluate(
            () => globalThis.calls.filter((c) => c[2] === 'feature_used').length
          ),
          4
        )
        assert.equal(
          calls.filter((c) => c[2] === 'breathing_started').length,
          feature === 'meditation' ? 0 : 2
        )
        console.log(domain, feature, 'events OK (mock counter)')
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
