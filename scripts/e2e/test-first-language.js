'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
const ru = new URL(base).hostname.endsWith('.ru')
const key =
  'emdr-language' +
  (ru ? '-ru' : base.includes('emdrbilateral.online') ? '-online' : '')

async function prepare(page) {
  await page.setCacheEnabled(false)
  await page.setBypassServiceWorker(true)
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    const resume = () => req.continue().catch(() => {})
    if (
      /\/locales\/|\/i18n\/i18n.js|\/(viewer|controller)\.bundle/.test(
        req.url()
      )
    )
      setTimeout(resume, 400)
    else resume()
  })
  await page.evaluateOnNewDocument(() => {
    if (window !== window.top || !window.location.protocol.startsWith('http'))
      return
    localStorage.setItem('bb_cookie_consent', 'declined')
    globalThis.samples = []
    function sample() {
      if (
        document.body &&
        window.getComputedStyle(document.body).visibility !== 'hidden'
      ) {
        const labels = Array.from(
          document.querySelectorAll(
            'h1,#currentLanguageLabel,#createSessionBtn,#session-heading,#sessionTimestamp,#viewerStatus,#playPauseBtn,.fullscreen-btn,#viewerSetupConfirm,#statusContainer'
          ),
          (el) => el.innerText.trim()
        )
          .join(' ')
          .trim()
        if (labels && globalThis.samples.at(-1) !== labels)
          globalThis.samples.push(labels)
      }
      window.requestAnimationFrame(sample)
    }
    window.requestAnimationFrame(sample)
  })
}

async function verifyRussian(page, expected, response) {
  if (response) assert.match(await response.text(), /<html lang="ru"/)
  await page.bringToFront()
  await page.waitForFunction(
    () => globalThis.i18n?.isReady && globalThis.samples.length > 0
  )
  const samples = await page.evaluate(
    () =>
      new Promise((resolve) =>
        window.requestAnimationFrame(() => resolve(globalThis.samples))
      )
  )
  assert.match(samples.join(' '), expected)
  for (const sample of samples) {
    assert.doesNotMatch(
      sample,
      /English|Create|Session|Start|Waiting|Fullscreen|controller\.|viewer\.|EMDR online/i
    )
  }
}

async function run() {
  const browser = await puppeteer.launch()
  try {
    const controller = await browser.newPage()
    const viewer = await (await browser.createBrowserContext()).newPage()
    await controller.setViewport({
      width: 360,
      height: 740,
      isMobile: true,
      hasTouch: true
    })
    await prepare(controller)
    await prepare(viewer)
    const home = await controller.goto(base)
    assert.ok(
      (await home.text()).includes('<html lang="' + (ru ? 'ru' : 'en') + '"')
    )
    await controller.evaluate(
      (storageKey) => localStorage.setItem(storageKey, 'ru'),
      key
    )
    await controller.reload()
    await verifyRussian(controller, /Русский/)
    await controller.goto(base + '/?lang=en')
    await controller.waitForSelector('html[lang="en"].i18n-ready')
    await controller.$eval('.language-option[data-lang="ru"]', (el) =>
      el.click()
    )
    await controller.waitForSelector('html[lang="ru"]')
    await verifyRussian(controller, /ДПДГ/, await controller.goto(base))
    const [opened] = await Promise.all([
      controller.waitForNavigation(),
      controller.click('#createSessionBtn')
    ])
    await verifyRussian(controller, /Сессия:/, opened)
    await controller.waitForFunction(
      () => document.getElementById('view')?.value
    )
    const url = await controller.$eval('#view', (el) => el.value)
    await viewer.bringToFront()
    await viewer.goto(base + '/?lang=en')
    const joined = await viewer.goto(url)
    await viewer.waitForSelector('#viewerSetupConfirm', { visible: true })
    await verifyRussian(viewer, /Полноэкранный/, joined)
    for (const language of ['en', 'ru']) {
      await controller.$eval(
        '.smodal__lang-btn[data-lang="' + language + '"]',
        (el) => el.click()
      )
      await viewer.waitForSelector('html[lang="' + language + '"]', {
        timeout: 8000
      })
    }
    assert.equal(
      await viewer.evaluate(
        (storageKey) => localStorage.getItem(storageKey),
        key
      ),
      'en'
    )
    console.log(
      'PASS first language, saved preference, new session, viewer and live changes',
      base
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
