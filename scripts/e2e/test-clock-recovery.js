'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const controller = await browser.newPage()
    const viewer = await (await browser.createBrowserContext()).newPage()
    for (const page of [controller, viewer]) {
      await page.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
    }
    await viewer.evaluateOnNewDocument(() => {
      const send = globalThis.WebSocket.prototype.send
      let remaining = 6
      globalThis.WebSocket.prototype.send = function (data) {
        if (JSON.parse(data).type === 'heartbeat' && remaining > 0) {
          remaining--
          setTimeout(() => {
            if (this.readyState === 1) send.call(this, data)
          }, 290)
          return
        }
        send.call(this, data)
      }
    })
    await controller.goto(base + '/?lang=ru')
    await Promise.all([
      controller.waitForNavigation(),
      controller.click('#createSessionBtn')
    ])
    await controller.waitForFunction(
      () => document.querySelector('#view')?.value
    )
    await viewer.goto(await controller.$eval('#view', (el) => el.value))
    await viewer.waitForFunction(
      () => {
        const clock = globalThis.wsClient?.client.clock
        return clock?.samples.length >= 8 && !clock.needsCalibration()
      },
      { timeout: 8000, polling: 50 }
    )
    const clocks = await Promise.all(
      [controller, viewer].map((page) =>
        page.evaluate(() => globalThis.wsClient.client.clock)
      )
    )
    const delayed = clocks[1].samples.filter((sample) => sample.rtt >= 280)
    const skew = Math.abs(clocks[0].offset - clocks[1].offset)
    console.log('Delayed probes', delayed.length, 'clock skew (ms)', skew)
    assert.ok(delayed.length >= 4)
    assert.ok(skew < 25)
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
