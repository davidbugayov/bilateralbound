'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const labels = require('../../packages/web-client/src/i18n/trial.json')
const base = process.argv[2] || 'http://localhost:3000'
const prod = /^https:\/\/emdrbilateral\./.test(base)
const ru = base.endsWith('.ru')
async function run() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    const errors = [],
      sessions = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('dialog', async (dialog) => {
      errors.push(dialog.message())
      await dialog.dismiss()
    })
    page.on('request', (req) => {
      if (req.url() === base + '/api/session' && req.method() === 'POST')
        sessions.push(JSON.parse(req.postData()).language)
    })
    await page.evaluateOnNewDocument(() => {
      if (
        globalThis.top !== globalThis.self ||
        !globalThis.location.protocol.startsWith('http')
      )
        return
      localStorage.setItem('bb_cookie_consent', 'declined')
      globalThis.pans = []
      const original = globalThis.AudioContext.prototype.createStereoPanner
      globalThis.AudioContext.prototype.createStereoPanner = function () {
        const pan = original.call(this)
        queueMicrotask(() => globalThis.pans.push(pan.pan.value))
        return pan
      }
    })
    for (const [lang, t] of Object.entries(labels)) {
      if (prod && ru !== (lang === 'ru')) continue
      await page.setViewport({
        width: 320,
        height: 640,
        isMobile: true,
        hasTouch: true
      })
      for (const path of [
        '/?lang=' + lang,
        '/emdr-faq/' + lang,
        '/emdr/' + lang + '/bilateral-audio'
      ]) {
        await page.goto(base + path, { waitUntil: 'domcontentloaded' })
        if (!path.endsWith('bilateral-audio')) {
          await page.waitForSelector('.trial-open', { visible: true })
          assert.equal(
            await page.$eval('.trial-open', (el) => el.textContent),
            t.open
          )
          await page.click('.trial-open')
        }
        await page.waitForSelector('.trial-play', { visible: true })
        assert.ok(
          await page.evaluate(() =>
            [document.documentElement, document.querySelector('.trial')].every(
              (el) => el.scrollWidth <= el.clientWidth + 1
            )
          ),
          path
        )
        assert.equal(
          await page.$eval('.trial-play', (el) => el.textContent),
          t.play
        )
        if (path.endsWith('bilateral-audio')) {
          await page.click('.trial-play')
          await page.waitForFunction(() => globalThis.pans.length >= 2, {
            timeout: 5000
          })
          assert.deepEqual(
            await page.evaluate(() => globalThis.pans.slice(0, 2)),
            [-1, 1]
          )
          await page.click('.trial-play')
        } else {
          await page.select('.trial select', t.vertical)
          const position = () =>
            page.$eval('.trial-track i', (dot) => [
              dot.style.left,
              dot.style.top
            ])
          assert.deepEqual(await position(), ['50%', '0%'])
          await page.click('.trial-play')
          await page.waitForFunction(
            () => {
              const { left, top } =
                document.querySelector('.trial-track i').style
              return left === '50%' && parseFloat(top) > 5
            },
            { timeout: 4000 }
          )
          await page.click('.trial-play')
          const paused = await position()
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                globalThis.requestAnimationFrame(() =>
                  globalThis.requestAnimationFrame(() => resolve())
                )
              )
          )
          assert.deepEqual(await position(), paused)
          await page.click('.trial-close')
          await page.waitForFunction(
            () => !document.querySelector('.trial').open
          )
        }
      }
      console.log(lang, 'mobile home, FAQ, alternating stereo OK')
    }
    assert.equal(sessions.length, 0)
    const routes = prod
      ? ru
        ? [['/dpdg-sharik', 'ru']]
        : [['/pelota-emdr', 'es']]
      : [
          ['/dpdg-sharik', 'ru'],
          ['/pelota-emdr', 'es'],
          ['/emdr-ball', 'en'],
          ['/emdr-faq/fr', 'fr'],
          ['/emdr/de/bilateral-audio', 'de'],
          ['/?lang=ja', 'ja']
        ]
    for (const [path, lang] of routes) {
      await page.goto(base + path)
      const home = path.startsWith('/?')
      if (home) await page.click('.trial-open')
      const selector = home ? '.trial-create' : 'a.start'
      await Promise.all([
        page.waitForNavigation({ timeout: 15000 }),
        page.click(selector)
      ])
      assert.match(new URL(page.url()).pathname, /^\/c\//)
      await page.waitForFunction(() => document.querySelector('#view')?.value)
      assert.equal(
        await page.evaluate(() => document.documentElement.lang),
        lang
      )
      console.log(path, 'direct controller OK')
    }
    assert.deepEqual(
      sessions,
      routes.map(([, lang]) => lang)
    )
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
