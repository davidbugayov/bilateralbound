'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const { setTimeout: delay } = require('node:timers/promises')
const base = process.argv[2] || 'http://localhost:3000'
const polling = { polling: 100, timeout: 20000 }

async function run() {
  const browser = await puppeteer.launch()
  try {
    async function page(mobile = false) {
      const p = await browser.newPage()
      await p.setViewport(
        mobile
          ? { width: 390, height: 844, isMobile: true, hasTouch: true }
          : { width: 1440, height: 900 }
      )
      await p.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
      return p
    }
    const c = await page()
    const v = await page(true)
    await c.bringToFront()
    await c.goto(base + '/?lang=en')
    await Promise.all([c.waitForNavigation(), c.click('#createSessionBtn')])
    await c.waitForFunction(
      () => document.querySelector('#view')?.value,
      polling
    )
    const url = await c.$eval('#view', (e) => e.value)
    assert.equal(new URL(url).origin, new URL(base).origin)
    await v.goto(url)
    const paired = () =>
      Promise.all([
        c.waitForFunction(() => globalThis.__current?.viewerConnected, polling),
        v.waitForFunction(
          () =>
            globalThis.__current?.controllerConnected &&
            globalThis.wsClient?.client.isConnected,
          polling
        )
      ])
    await paired()
    const other = await page(true)
    await other.goto(url)
    await other.waitForFunction(
      () => globalThis.__current?.controllerConnected,
      polling
    )
    await other.close()
    await delay(700)
    assert.ok(await c.evaluate(() => globalThis.__current.viewerConnected))
    console.log('Duplicate viewer closed, pair intact')
    await v.bringToFront()
    const cdp = await v.createCDPSession()
    await c.bringToFront()
    await v.waitForFunction(() => document.hidden, polling)
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    await delay(1000)
    await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    await v.evaluate(() =>
      globalThis.wsClient.client.ws?.close(4000, 'mobile background test')
    )
    await c.waitForFunction(
      () => !globalThis.__current.viewerConnected,
      polling
    )
    await v.bringToFront()
    await paired()
    await c.bringToFront()
    await c.waitForFunction(
      () => !document.querySelector('#playPauseBtn').disabled,
      polling
    )
    await c.click('#playPauseBtn')
    await v.waitForFunction(
      () => globalThis.physicsEngine?.getState().paused === false,
      polling
    )
    await c.click('#playPauseBtn')
    await v.waitForFunction(
      () => globalThis.physicsEngine.getState().paused === true,
      polling
    )
    console.log('Mobile recovery and play/pause passed', base)
    if (process.argv.includes('--retry-test')) {
      await v.bringToFront()
      await v.evaluate(() => {
        const client = globalThis.wsClient.client
        client.config.maxReconnectAttempts = 3
        client.config.reconnectInterval = 100
        client._stats.reconnectCount = 0
        globalThis.attempts = 0
        globalThis.WebSocket = class extends WebSocket {
          constructor(...args) {
            super(...args)
            globalThis.attempts++
            this.addEventListener('open', () => this.close(4000, 'retry test'))
          }
        }
        client.ws.close(4000, 'retry test')
      })
      await v.waitForFunction(() => globalThis.attempts >= 3, polling)
      await delay(1200)
      assert.deepEqual(
        await v.evaluate(() => [
          globalThis.attempts,
          globalThis.wsClient.client.reconnectTimer
        ]),
        [3, null]
      )
      console.log('Stopped after three retries')
    }
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
