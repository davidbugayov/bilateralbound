'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
const polling = { polling: 100, timeout: 8000 }

async function pressSpace(page, selector) {
  await page.focus(selector)
  await page.keyboard.press('Space')
}

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  const errors = []
  try {
    const controller = await browser.newPage()
    const viewer = await (await browser.createBrowserContext()).newPage()
    for (const page of [controller, viewer]) {
      page.on('pageerror', (error) => errors.push(error.message))
      await page.setViewport({
        width: 360,
        height: 708,
        isMobile: true,
        hasTouch: true
      })
      await page.evaluateOnNewDocument(() => {
        if (globalThis.location.protocol.startsWith('http')) {
          localStorage.setItem('bb_cookie_consent', 'declined')
        }
      })
    }
    await controller.bringToFront()
    await controller.goto(base + '/?lang=ru', { waitUntil: 'networkidle2' })
    await Promise.all([
      controller.waitForNavigation(),
      controller.tap('#createSessionBtn')
    ])
    await controller.waitForFunction(
      () => document.querySelector('#view')?.value
    )
    await viewer.bringToFront()
    await viewer.goto(await controller.$eval('#view', (input) => input.value))
    await viewer.waitForSelector('#viewerSetupConfirm', {
      visible: true,
      ...polling
    })
    await pressSpace(viewer, '#viewerSetupConfirm')
    await viewer.waitForSelector('#viewerSetupSuccess', {
      visible: true,
      ...polling
    })
    assert.equal(
      await viewer.evaluate(() => globalThis.physicsEngine.state.paused),
      true
    )
    await viewer.keyboard.press('Escape')
    assert.equal(
      await viewer.evaluate(() => Boolean(document.fullscreenElement)),
      false
    )
    await controller.bringToFront()
    await controller.waitForSelector(
      '.dir-btn.active[data-mode="horizontal"]',
      { visible: true, ...polling }
    )
    assert.doesNotMatch(
      await controller.$eval(
        '#currentDirectionDisplay',
        (el) => el.textContent
      ),
      /controller\.|^$/
    )
    await controller.waitForFunction(() => {
      const expected = globalThis.i18n?.t('controller.horizontalFull')
      return (
        globalThis.i18n?.isReady &&
        expected !== 'controller.horizontalFull' &&
        expected.endsWith(
          document.getElementById('currentDirectionDisplay').textContent
        )
      )
    }, polling)
    await pressSpace(controller, '.dir-btn[data-mode="vertical"]')
    await controller.waitForSelector(
      '[data-mode="vertical"][aria-pressed="true"]',
      polling
    )
    assert.equal(
      await controller.evaluate(() => globalThis.__previewPhysics.state.paused),
      true
    )
    await controller.evaluate(() => globalThis.setSoundEnabled(true))
    await viewer.bringToFront()
    await viewer.waitForSelector('#viewerSetupSound', {
      visible: true,
      ...polling
    })
    await viewer.tap('#viewerSetupSound')
    await viewer.waitForSelector('#viewerVolumeSlider', {
      visible: true,
      ...polling
    })
    const slider = await viewer.$eval('#viewerVolumeSlider', (el) => {
      const r = el.getBoundingClientRect()
      return { x: r.x + r.width * 0.8, y: r.y + r.height / 2 }
    })
    await viewer.touchscreen.tap(slider.x, slider.y)
    await viewer.waitForFunction(
      () => globalThis.audioManager.volume > 0.65,
      polling
    )
    await viewer.tap('#viewerSetup summary')
    await viewer.setViewport({
      width: 740,
      height: 320,
      isMobile: true,
      hasTouch: true
    })
    await viewer.waitForFunction(() => {
      const panel = document.querySelector('#viewerSetup')
      const box = panel.getBoundingClientRect()
      return (
        panel.scrollHeight <= panel.clientHeight &&
        box.left >=
          globalThis.innerWidth / 2 + globalThis.physicsEngine.getState().radius
      )
    }, polling)
    await controller.bringToFront()
    await controller.evaluate(() => globalThis.components.speed.setSpeed(87))
    await controller.tap('#openPreviewFullscreenBtn')
    await controller.tap('#fsSettings')
    await controller.waitForSelector('#fsSpeed', { visible: true, ...polling })
    assert.equal(await controller.$eval('#fsSpeed', (el) => el.value), '87')
    await controller.focus('#fsSpeed')
    await controller.keyboard.press('ArrowRight')
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 88,
      polling
    )
    for (const [index, radius] of [
      [3, 80],
      [4, 100],
      [2, 40]
    ]) {
      await controller.tap('#fsSize' + index)
      await viewer.waitForFunction(
        (expected) => globalThis.physicsEngine.getState().radius === expected,
        polling,
        radius
      )
      assert.equal(
        await controller.$eval('#sizeControl [aria-pressed="true"]', (el) =>
          Number(el.dataset.size)
        ),
        radius
      )
    }
    await controller.tap('#fsPlayPauseBtn')
    await viewer.waitForSelector('#requestPause', { visible: true, ...polling })
    await viewer.bringToFront()
    await pressSpace(viewer, '#requestPause')
    await controller.waitForFunction(
      () => !document.querySelector('#fsPauseRequested').hidden,
      polling
    )
    assert.equal(
      await viewer.evaluate(() => globalThis.physicsEngine.state.paused),
      false
    )
    await controller.bringToFront()
    await controller.focus('#fsSpeed')
    await controller.keyboard.press('Escape')
    await controller.waitForSelector('#previewOverlay', {
      hidden: true,
      ...polling
    })
    assert.equal(
      await controller.evaluate(() => globalThis.__previewPhysics.state.paused),
      false
    )
    assert.equal(
      await controller.evaluate(() => document.activeElement.id),
      'openPreviewFullscreenBtn'
    )
    await controller.tap('#openPreviewFullscreenBtn')
    await controller.tap('#fsPlayPauseBtn')
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.state.paused,
      polling
    )
    await controller.waitForFunction(
      () => document.querySelector('#fsPauseRequested').hidden,
      polling
    )
    assert.deepEqual(errors, [])
    console.log(
      'Keyboard, viewer audio, landscape setup and fullscreen controls passed'
    )
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
