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
        if (ru === (lang === 'ru'))
          assert.ok(map.includes(url) && directory.includes(url))
      }
      await page.goto(base + '/?lang=' + lang)
      await page.waitForFunction(
        (label) =>
          document.querySelector('#dotDemo summary')?.textContent.trim() ===
          label,
        { timeout: 6000 },
        words.demo[0]
      )
      for (const width of [360, 1280]) {
        await page.setViewport({ width, height: 820 })
        await page.evaluate(() => {
          if (!document.querySelector('#dotDemo').open)
            document.querySelector('#dotDemo summary').click()
        })
        await page.focus('#demoSpeed')
        await page.keyboard.press('End')
        assert.equal(
          await page.$eval('#dotDemo output', (el) => el.value),
          '2×'
        )
        await page.evaluate(() =>
          document.querySelector('#dotDemo button').click()
        )
        await page.waitForFunction(
          () =>
            document.querySelector('#dotDemo i').getAnimations()[0]
              ?.playState === 'running' &&
            document.querySelector('#dotDemo i').getAnimations()[0]
              .currentTime > 860,
          { timeout: 3000 }
        )
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          ),
          lang
        )
        await page.evaluate(() =>
          document.querySelector('#dotDemo button').click()
        )
        assert.equal(
          await page.$eval('#dotDemo button', (el) => el.textContent),
          words.demo[1]
        )
        assert.equal(
          await page.$eval(
            '#dotDemo i',
            (el) => el.getAnimations()[0].playState
          ),
          'paused'
        )
      }
      console.log(lang, '6 pages + demo OK')
    }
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
