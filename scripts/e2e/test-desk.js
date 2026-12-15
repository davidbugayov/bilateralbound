'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const polling = { polling: 100, timeout: 6000 }

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const c = await browser.newPage()
    const v = await browser.newPage()
    for (const page of [c, v]) {
      page.on('pageerror', (err) => console.error(err.message))
      page.on('response', (res) => {
        if (res.status() >= 400 && res.url().includes('/api/'))
          console.warn(res.status(), res.url().split('/').pop())
      })
      await page.evaluateOnNewDocument(
        () =>
          globalThis.location.protocol.startsWith('http') &&
          localStorage.setItem('bb_cookie_consent', 'declined')
      )
    }
    const resize = (width, height) =>
      c.setViewport({ width, height, isMobile: true, hasTouch: true })
    await resize(392, 718)
    await c.bringToFront()
    await c.goto(base + '/?lang=en', { waitUntil: 'networkidle2' })
    await Promise.all([
      c.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      c.tap('#createSessionBtn')
    ])
    await c.waitForFunction(() => document.querySelector('#view')?.value)
    await v.bringToFront()
    const ready = v.waitForResponse(
      (r) => r.url().endsWith('/viewer/presence') && r.status() === 204,
      { timeout: 10000 }
    )
    await v.goto(await c.$eval('#view', (e) => e.value), {
      waitUntil: 'domcontentloaded'
    })
    await v.waitForSelector('#viewerSetup', { visible: true })
    await ready
    await c.waitForFunction(
      () => !document.querySelector('#playPauseBtn').disabled,
      polling
    )
    await c.bringToFront()
    await c.waitForSelector('#linkFold[aria-expanded=false]', {
      visible: true,
      timeout: 5000
    })
    await c.waitForFunction(
      () => document.querySelector('#liveStatus').classList.contains('warning'),
      polling
    )
    for (const [w, h] of [
      [392, 718],
      [775, 308],
      [568, 320],
      [320, 568]
    ]) {
      await resize(w, h)
      await wait(350)
      if (process.env.DESK_SHOTS)
        await c.screenshot({ path: '/tmp/desk-' + w + '.png' })
      const result = await c.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect()
        return {
          width: document.documentElement.scrollWidth,
          height: globalThis.innerHeight,
          start: box('#playPauseBtn').bottom,
          preview: box('#preview').width,
          dir: box('.dir-btns').bottom,
          speed: box('#speedRange').bottom
        }
      })
      console.log(w, result)
      assert.ok(
        result.width <= w &&
          result.preview > 0 &&
          result.start <= h &&
          result.speed <= h &&
          result.dir <= h
      )
    }
    await c.tap('#deskTabs button:last-child')
    await c.waitForSelector('#deskProfiles summary', {
      visible: true,
      timeout: 3000
    })
    await c.evaluate(() =>
      globalThis.scrollTo(0, document.documentElement.scrollHeight)
    )
    await c.waitForSelector('#miniPreview.docked', {
      visible: true,
      timeout: 3000
    })
    if (process.env.DESK_SHOTS)
      await c.screenshot({ path: '/tmp/desk-mini.png' })
    await c.tap('#playPauseBtn')
    await v.bringToFront()
    await v.waitForSelector('#requestPause', { visible: true, timeout: 5000 })
    await v.waitForFunction(
      () =>
        !globalThis.physicsEngine.state.paused &&
        document.querySelector('#viewerSetup').hidden,
      polling
    )
    await v.locator('#requestPause').click()
    await c.waitForFunction(
      () => document.querySelector('#pauseRequested').offsetHeight > 0,
      polling
    )
    assert.equal(
      await v.evaluate(() => globalThis.physicsEngine.state.paused),
      false
    )
    await c.bringToFront()
    await c.tap('#playPauseBtn')
    await v.waitForFunction(
      () => document.querySelector('#requestPause').hidden,
      polling
    )
    await c.waitForSelector('#pauseRequested', { hidden: true, timeout: 5000 })
    await c.evaluate(() => globalThis.scrollTo(0, 0))
    await c.tap('#deskTabs button:first-child')
    await c.evaluate(() => globalThis.components.speed.setSpeed(77))
    await c.waitForFunction(
      () => document.querySelector('.speed-value').textContent.includes('77%'),
      polling
    )
    await v.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 77,
      polling
    )
    await c.tap('#speedControl .speed-step:last-child')
    await v.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 78,
      polling
    )
    await c.tap('#speedControl .speed-step:first-of-type')
    await v.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 77,
      polling
    )
    await v.bringToFront()
    await v.click('.fullscreen-btn')
    await c.waitForFunction(
      () =>
        document
          .querySelector('#liveStatus')
          .textContent.includes('Full screen'),
      polling
    )
    await v.evaluate(() => document.exitFullscreen())
    await c.waitForFunction(
      () =>
        !document
          .querySelector('#liveStatus')
          .textContent.includes('Full screen'),
      polling
    )
    await v.close()
    await c.bringToFront()
    await c.waitForFunction(
      () =>
        document.querySelector('#viewerStatus.disconnected') &&
        document.querySelector('#linkFold').getAttribute('aria-expanded') ===
          'true',
      polling
    )
    await c.waitForSelector('#view', { visible: true, timeout: 5000 })
    console.log('Desk and pause requests passed')
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
