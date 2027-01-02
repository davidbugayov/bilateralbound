'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const copy = require('../../packages/web-client/src/i18n/discovery.json')
const base = process.argv[2] || 'http://localhost:3187'
const prod = /^https:\/\/emdrbilateral\./.test(base)
const ru = base.endsWith('.ru')
async function get(path) {
  const response = await fetch(base + path, { redirect: 'error' })
  assert.equal(response.status, 200, path)
  return response.text()
}
async function run() {
  const map = await get('/sitemap.xml'),
    directory = await get('/llms.txt')
  const targets = new Set()
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    await page.setBypassServiceWorker(true)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (req) => {
      if (req.url() === base + '/api/session')
        errors.push('demo created a session')
    })
    for (const [lang, words] of Object.entries(copy)) {
      if (prod && ru !== (lang === 'ru')) continue
      const faq = await get('/emdr-faq/' + lang)
      const links = [
        ...faq.matchAll(
          /href="https:\/\/emdrbilateral\.(?:ru|online)(\/emdr\/[a-z]+\/[a-z-]+)"/g
        )
      ].map((m) => m[1])
      assert.equal(links.length, 6)
      for (const [i, path] of links.entries()) {
        const html = await get(path)
        const url =
          'https://emdrbilateral.' + (lang === 'ru' ? 'ru' : 'online') + path
        assert.ok(html.includes('rel="canonical" href="' + url + '"'), url)
        assert.equal(html.match(/hreflang=/g).length, 9)
        assert.ok(html.includes('<h1>' + words.topics[i].title + '</h1>'))
        const related = {
          en: 'bilateral-stimulation-online',
          es: 'estimulacion-bilateral-online',
          ru: 'dpdg-sharik'
        }[lang]
        if (related && /\/(client-link|free-session)$/.test(path)) {
          assert.ok(html.includes(`<a href="/${related}">`), path)
          if (!targets.has(related)) {
            const target = await get('/' + related)
            assert.ok(target.includes(`<html lang="${lang}">`))
            assert.ok(
              target.includes(
                `rel="canonical" href="${new URL('/' + related, url).href}"`
              )
            )
            assert.ok(target.includes('data-guide-consent'))
            targets.add(related)
          }
        }
        if (ru === (lang === 'ru'))
          assert.ok(map.includes(url) && directory.includes(url))
      }
      await page.goto(base + '/?lang=' + lang)
      const locale = require(
        '../../packages/web-client/public/locales/' + lang + '/common.json'
      )
      assert.equal(await page.title(), locale.home.pageTitle)
      assert.equal(
        await page.$eval('h1', (el) => el.textContent.trim()),
        locale.home.title
      )
      assert.equal(
        await page.$eval('meta[name="description"]', (el) => el.content),
        locale.home.metaDescription
      )
      assert.deepEqual(
        await page.$$eval('.hero-actions button', (buttons) =>
          buttons.map((btn) => btn.textContent.trim())
        ),
        [locale.home.createSession]
      )
      assert.deepEqual(
        await page.$$eval('.hero-steps li', (items) =>
          items.map((item) => item.textContent.trim())
        ),
        Object.values(locale.steps)
      )
      assert.equal(
        await page.$('.hero-actions details, .hero-actions input'),
        null
      )
      assert.equal(
        await page.$('.trial-home, .trial-open, .trial, #trial-labels'),
        null,
        lang
      )
      for (const width of [360, 1280]) {
        await page.setViewport({ width, height: 820 })
        const motion = await page.$eval('.demo-scene i', (ball) => {
          const track = ball.parentElement.getBoundingClientRect()
          const animation = ball.getAnimations()[0]
          const running = animation.playState === 'running'
          const { duration, delay } = animation.effect.getTiming()
          const positions = [2, 3, 4].map((step) => {
            animation.currentTime = delay + step * duration
            const dot = ball.getBoundingClientRect()
            return (dot.left + dot.width / 2 - track.left) / track.width
          })
          return { running, positions }
        })
        const [start, end, back] = motion.positions
        assert.ok(
          motion.running && start < 0.15 && end > 0.85 && back < 0.15,
          lang
        )
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          ),
          lang
        )
      }
      console.log(lang, '6 pages + demo OK')
    }
    await page.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: 'reduce' }
    ])
    await page.waitForFunction(
      () => {
        const ball = document.querySelector('.demo-scene i')
        const dot = ball.getBoundingClientRect()
        const track = ball.parentElement.getBoundingClientRect()
        return (
          !ball.getAnimations().length &&
          Math.abs(dot.left + dot.right - track.left - track.right) < 2
        )
      },
      { timeout: 3000 }
    )
    await page.focus('#languageSelectorBtn')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    assert.ok(await page.$('[role="option"]:focus'))
    await page.keyboard.press('ArrowUp')
    assert.ok(await page.$('[aria-selected="true"]:focus'))
    await page.keyboard.press('Escape')
    assert.ok(await page.$('#languageSelectorBtn:focus[aria-expanded="false"]'))
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Tab')
    assert.ok(await page.$('#languageDropdown[hidden]'))
    assert.ok(await page.$('#createSessionBtn:focus'))
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
