'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const controller = await browser.newPage()
    const viewer = await browser.newPage()
    for (const page of [controller, viewer]) {
      await page.setViewport({
        width: 392,
        height: 718,
        hasTouch: true,
        isMobile: true
      })
      await page.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
    }
    await controller.bringToFront()
    await controller.goto(base + '/?lang=ru', { waitUntil: 'networkidle2' })
    await Promise.all([
      controller.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      controller.tap('#createSessionBtn')
    ])
    await controller.waitForFunction(
      () => document.querySelector('#view')?.value
    )
    await viewer.bringToFront()
    await viewer.goto(await controller.$eval('#view', (e) => e.value), {
      waitUntil: 'domcontentloaded'
    })
    await viewer.waitForSelector('#viewerSetup', { visible: true })
    await viewer.tap('#viewerSetup summary')
    const polling = { polling: 100, timeout: 10000 }
    await viewer.waitForSelector(
      '#viewerSetup:has(details[open]) #viewerSetupConfirm',
      {
        visible: true
      }
    )
    await controller.waitForFunction(
      () => !document.querySelector('#playPauseBtn').disabled,
      polling
    )
    await viewer.tap('#viewerSetupConfirm')
    await viewer.waitForSelector('#viewerSetupSuccess', { visible: true })
    await controller.waitForSelector('#viewerSetupConfirmed', { visible: true })
    await controller.bringToFront()
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [392, 718],
      [430, 932],
      [768, 1024]
    ]) {
      await controller.setViewport({
        width,
        height,
        hasTouch: true,
        isMobile: true
      })
      const result = await controller.evaluate(() => {
        const box = (selector) =>
          document.querySelector(selector).getBoundingClientRect()
        const preview = box('#preview'),
          start = box('#playPauseBtn')
        return {
          fits: document.documentElement.scrollWidth <= globalThis.innerWidth,
          preview:
            preview.width > 0 &&
            preview.top >= box('.controller-header').bottom &&
            preview.bottom <= start.top,
          controls:
            start.height >= 44 &&
            box('#speedRange').bottom <= globalThis.innerHeight &&
            box('.dir-btns').bottom <= globalThis.innerHeight,
          singleMenu:
            !document.querySelector('#presetsQuickPills') &&
            document.querySelector('#settingsModal #controllerPresets') !== null
        }
      })
      result.reachable = await controller.evaluate(async () => {
        const scroll = async (top) => {
          globalThis.scrollTo({ top, behavior: 'instant' })
          await new Promise((resolve) =>
            globalThis.requestAnimationFrame(() =>
              globalThis.requestAnimationFrame(resolve)
            )
          )
        }
        await scroll(document.documentElement.scrollHeight)
        const header = document
          .querySelector('.controller-header')
          .getBoundingClientRect()
        const reachable = ['#playPauseBtn', '.session-reset-btn'].every(
          (selector) => {
            const button = document.querySelector(selector)
            const r = button.getBoundingClientRect()
            return (
              r.top >= header.bottom &&
              r.bottom <= globalThis.innerHeight &&
              [0.15, 0.5, 0.85].every((f) =>
                button.contains(
                  document.elementFromPoint(
                    r.left + r.width * f,
                    r.top + r.height * f
                  )
                )
              )
            )
          }
        )
        await scroll(0)
        return reachable
      })
      console.log(width, height, result)
      for (const [key, value] of Object.entries(result))
        assert.ok(value, width + ' ' + key)
    }
    await controller.tap('#settingsBtn')
    await controller.tap('#controllerPresets summary')
    const preset = '#controllerPresets[open] [data-preset-id="activation"]'
    await controller.waitForSelector(preset, { visible: true })
    const ids = await controller.$$eval('[data-preset-id]', (buttons) =>
      buttons.map((button) => button.dataset.presetId)
    )
    assert.equal(new Set(ids).size, ids.length)
    for (const id of [
      'slowCalming',
      'fastIntensive',
      'standardProcessing',
      'infinityFlow',
      'diagonalProcessing',
      'verticalActivation'
    ])
      assert.ok(ids.includes(id), id)
    await controller.tap(preset)
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 80,
      polling
    )
    await controller.waitForFunction(
      () => !document.querySelector('#controllerPresets').open
    )
    await controller.tap('#smodalClose')
    await controller.tap('#playPauseBtn')
    await viewer.waitForFunction(
      () => !globalThis.physicsEngine.state.paused,
      polling
    )
    await controller.tap('#playPauseBtn')
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.state.paused,
      polling
    )
    console.log('Portrait controls and viewer playback passed')
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
