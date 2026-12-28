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
          speedAligned: [
            ...document.querySelectorAll('#speedControl .speed-step')
          ].every((button) => {
            const b = button.getBoundingClientRect()
            const icon = button.querySelector('svg').getBoundingClientRect()
            const range = box('#speedRange')
            return (
              b.width >= 44 &&
              b.height >= 44 &&
              Math.abs(b.left + b.width / 2 - icon.left - icon.width / 2) <
                0.6 &&
              Math.abs(b.top + b.height / 2 - icon.top - icon.height / 2) <
                0.6 &&
              Math.abs(b.top + b.height / 2 - range.top - range.height / 2) <
                0.6
            )
          }),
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
    await controller.setViewport({
      width: 320,
      height: 568,
      isMobile: true,
      hasTouch: true
    })
    await controller.$eval('#inviteMore', (node) =>
      node.scrollIntoView({ block: 'center', behavior: 'instant' })
    )
    await controller.tap('#inviteMore')
    await controller.waitForSelector('#inviteOptions[open]', polling)
    await controller.keyboard.press('Escape')
    await controller.evaluate(() =>
      globalThis.scrollTo({ top: 0, behavior: 'instant' })
    )
    await controller.focus('#speedRange')
    const originalSpeed = await controller.$eval(
      '#speedRange',
      (input) => input.valueAsNumber
    )
    await controller.keyboard.press('ArrowRight')
    await viewer.waitForFunction(
      (speed) => globalThis.physicsEngine.getState().speed === speed,
      polling,
      originalSpeed + 1
    )
    await controller.keyboard.press('ArrowLeft')
    await viewer.waitForFunction(
      (speed) => globalThis.physicsEngine.getState().speed === speed,
      polling,
      originalSpeed
    )
    for (const [selector, expected] of [
      ['last-child', originalSpeed + 1],
      ['first-of-type', originalSpeed]
    ]) {
      await controller.focus('#speedControl .speed-step:' + selector)
      await controller.keyboard.press('Space')
      await viewer.waitForFunction(
        (speed) =>
          globalThis.physicsEngine.state.paused &&
          globalThis.physicsEngine.getState().speed === speed,
        polling,
        expected
      )
    }
    await controller.tap('#settingsBtn')
    for (const key of ['Space', 'Escape']) {
      await controller.focus('#bb-sub-badge')
      await controller.keyboard.press('Enter')
      await controller.waitForSelector('.sub-dialog__close:focus', polling)
      await controller.keyboard.press(key)
      await controller.waitForSelector('.sub-dialog', {
        hidden: true,
        timeout: 3000
      })
      await controller.waitForSelector('#settingsModal', {
        visible: true,
        timeout: 2000
      })
      assert.ok(
        await viewer.evaluate(() => globalThis.physicsEngine.state.paused)
      )
    }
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
    await controller.evaluate(() => globalThis.i18n.changeLanguage('en'))
    await controller.waitForFunction(
      () =>
        document.querySelector('#viewerStatus.connected')?.textContent ===
          globalThis.i18n.t('controller.viewerConnected') &&
        document.querySelector('#playPauseBtn.playing')?.textContent ===
          globalThis.i18n.t('controller.stop'),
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
