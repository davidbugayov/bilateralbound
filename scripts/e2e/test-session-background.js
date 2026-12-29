'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const c = await browser.newPage()
    const v = await (await browser.createBrowserContext()).newPage()
    for (const page of [c, v])
      await page.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
    await c.setViewport({ width: 1366, height: 820 })
    await v.setViewport({ width: 390, height: 740, isMobile: true })
    const polling = { polling: 100, timeout: 6000 }
    const expectBackground = async (scene, paused) => {
      for (const page of [v, c]) {
        await page.waitForFunction(
          (scene, paused) => {
            const engine =
              globalThis.__previewPhysics || globalThis.physicsEngine
            const canvas = document.querySelector('#viewerCanvas, #preview')
            if (!engine || !canvas || engine.state.paused !== paused)
              return false
            const pixel = canvas.getContext('2d').getImageData(1, 1, 1, 1).data
            if (!scene)
              return (
                !canvas.dataset.scene &&
                Array.from(pixel).join(',') === '10,37,64,255'
              )
            return (
              canvas.dataset.scene === scene &&
              globalThis
                .getComputedStyle(canvas)
                .backgroundImage.includes('night-sky.svg') &&
              pixel[3] === 0
            )
          },
          polling,
          scene,
          paused
        )
      }
      console.log(scene || 'solid', paused ? 'paused' : 'playing')
    }
    await c.evaluateOnNewDocument(() => {
      if (!globalThis.location.pathname.startsWith('/c/')) return
      globalThis.firstTheme = new Promise((resolve) => {
        function capture() {
          if (!document.body) return globalThis.requestAnimationFrame(capture)
          resolve(document.body.classList.contains('light-theme'))
        }
        globalThis.requestAnimationFrame(capture)
      })
    })
    await c.goto(base + '/?lang=ru')
    await Promise.all([c.waitForNavigation(), c.click('#createSessionBtn')])
    await c.waitForFunction(() => document.querySelector('#view')?.value)
    assert.equal(await c.evaluate(() => globalThis.firstTheme), false)
    await v.goto(await c.$eval('#view', (e) => e.value))
    await c.waitForFunction(
      () => !document.querySelector('#playPauseBtn').disabled,
      polling
    )
    await expectBackground('night', true)
    assert.deepEqual(
      await c.$$eval('#bgColorControl [data-scene]', (buttons) =>
        buttons.map((b) => b.textContent)
      ),
      ['Ночь', 'Рассвет']
    )
    await c.click('#playPauseBtn')
    await expectBackground('night', false)
    await c.click('#bgColorControl [data-scene="morning"]')
    await expectBackground('morning', false)
    await c.click('#playPauseBtn')
    await expectBackground('morning', true)
    await c.bringToFront()
    await c.click('#settingsBtn')
    const checkSettings = async (page) => {
      assert.ok(
        await page.evaluate(async () => {
          const dialog = document.querySelector('.smodal__dialog')
          await Promise.all(
            dialog.getAnimations().map((animation) => animation.finished)
          )
          const toggle = document
            .querySelector('#themeToggleBtn')
            .getBoundingClientRect()
          const close = document
            .querySelector('#smodalClose')
            .getBoundingClientRect()
          return (
            close.width >= 44 &&
            close.height >= 44 &&
            (toggle.right <= close.left || close.bottom <= toggle.top)
          )
        })
      )
    }
    await checkSettings(c)
    await c.click('#themeToggleBtn')
    await c.waitForSelector(
      'body.light-theme #themeToggleBtn[aria-checked="true"]',
      polling
    )
    await c.click('#smodalClose')
    await expectBackground('morning', true)
    await c.click('#playPauseBtn')
    await expectBackground('morning', false)
    await c.click('#playPauseBtn')
    await expectBackground('morning', true)
    await v.reload()
    await expectBackground('morning', true)
    await c.click('#bgColorControl [data-color="#0a2540"]')
    await expectBackground(null, true)
    await c.click('#playPauseBtn')
    await expectBackground(null, false)
    await c.click('#bgColorControl [data-scene="night"]')
    await expectBackground('night', false)
    await c.click('#playPauseBtn')
    await expectBackground('night', true)
    await c.bringToFront()
    await c.click('#openPreviewFullscreenBtn')
    await c.click('#fsScenes [data-scene="morning"]')
    await c.waitForSelector(
      '#previewFullscreenCanvas[data-scene="morning"]',
      polling
    )
    await v.waitForSelector('#viewerCanvas[data-scene="morning"]', polling)
    await c.click('#exitPreviewFullscreenBtn')
    await expectBackground('morning', true)
    assert.equal(
      await c.evaluate(() => localStorage.getItem('bb_theme')),
      'light'
    )
    assert.equal(
      await c.$eval('#fsScenes [data-scene="morning"]', (button) =>
        button.getAttribute('aria-pressed')
      ),
      'true'
    )
    await c.setCacheEnabled(false)
    await c.setRequestInterception(true)
    c.on('request', (request) => {
      if (request.url().includes('/dist/controller.bundle.js'))
        setTimeout(() => request.continue(), 500)
      else request.continue()
    })
    await c.reload()
    assert.equal(await c.evaluate(() => globalThis.firstTheme), true)
    await expectBackground('morning', true)
    const fresh = await browser.newPage()
    await fresh.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true
    })
    await fresh.goto(base + '/?lang=ru')
    await Promise.all([
      fresh.waitForNavigation(),
      fresh.tap('#createSessionBtn')
    ])
    await fresh.waitForSelector(
      'body.light-theme #preview[data-scene="morning"]',
      polling
    )
    await fresh.tap('#settingsBtn')
    await checkSettings(fresh)
    await fresh.locator('#themeToggleBtn').setTimeout(5000).click()
    await fresh.waitForSelector(
      'body.dark-theme #themeToggleBtn[aria-checked="false"]',
      polling
    )
    await fresh.reload()
    await fresh.waitForSelector(
      'body.dark-theme #preview[data-scene="morning"]',
      polling
    )
    await c.waitForSelector('body.dark-theme', polling)
    await expectBackground('morning', true)
    const createInLightTheme = async () => {
      await fresh.goto(base + '/?lang=ru')
      if (!(await fresh.$('body.light-theme')))
        await fresh.locator('#themeToggleBtn').setTimeout(5000).click()
      await fresh.waitForSelector('body.light-theme', polling)
      await Promise.all([
        fresh.waitForNavigation(),
        fresh.tap('#createSessionBtn')
      ])
    }
    await fresh.evaluate(() => localStorage.removeItem('bb_session_background'))
    await createInLightTheme()
    await fresh.waitForSelector('#preview[data-scene="morning"]', polling)
    await fresh.waitForSelector(
      '#bgColorControl [data-scene="morning"][aria-pressed="true"]',
      polling
    )
    const client = await (await browser.createBrowserContext()).newPage()
    await fresh.waitForFunction(
      () => document.querySelector('#view')?.value,
      polling
    )
    await client.goto(await fresh.$eval('#view', (input) => input.value))
    await client.waitForSelector('#viewerCanvas[data-scene="morning"]', polling)
    await fresh.bringToFront()
    await fresh.evaluate(() =>
      localStorage.setItem('bb_session_background', '#0a2540')
    )
    await createInLightTheme()
    await fresh.waitForFunction(
      () =>
        Array.from(
          document
            .querySelector('#preview')
            .getContext('2d')
            .getImageData(1, 1, 1, 1).data
        ).join(',') === '10,37,64,255',
      polling
    )
    await client.waitForSelector('#viewerCanvas[data-scene="morning"]', polling)
    console.log(
      'Theme, automatic morning, explicit background and reload passed'
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
