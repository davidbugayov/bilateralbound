'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const c = await browser.newPage()
    const errors = []
    c.setDefaultTimeout(9000)
    c.on('pageerror', (err) => errors.push(err.message))
    await c.evaluateOnNewDocument(
      () =>
        globalThis.location.protocol.startsWith('http') &&
        globalThis === globalThis.top &&
        localStorage.setItem('bb_cookie_consent', 'declined')
    )
    await c.setViewport({
      width: 360,
      height: 800,
      isMobile: true,
      hasTouch: true
    })
    await c.goto(base + '/?lang=es')
    await Promise.all([c.waitForNavigation(), c.tap('#createSessionBtn')])
    await c.waitForFunction(() => document.querySelector('#view')?.value)
    const link = await c.$eval('#view', (e) => e.value)
    await c.waitForSelector('#tryViewer', { visible: true })
    assert.ok(
      await c.$eval('#tryViewer', (e) => e.innerText.includes('pestaña'))
    )
    const popup = browser.waitForTarget(
      (t) => t.url() === link + '?preview=1',
      { timeout: 9000 }
    )
    await c.click('#tryViewer')
    const v = await (await popup).page()
    await v.waitForSelector('#viewerSetup', { visible: true, timeout: 9000 })
    assert.equal(await v.evaluate(() => globalThis.opener === null), true)
    await c.bringToFront()
    await c.waitForFunction(
      () =>
        globalThis.__current.viewerConnected &&
        globalThis.__current.viewerScreenSize?.width > 0 &&
        !document.querySelector('#playPauseBtn').disabled
    )
    await c.waitForSelector('#endSelfView', { visible: true })
    assert.ok(await c.$eval('#deskInvite', (e) => e.hidden))
    assert.equal(await c.$eval('#view', (e) => e.value), link)
    assert.equal(
      await c.evaluate(
        () => document.documentElement.scrollWidth <= globalThis.innerWidth
      ),
      true
    )
    await c.click('#playPauseBtn')
    await v.bringToFront()
    await v.waitForFunction(
      () => globalThis.physicsEngine.state.paused === false,
      { timeout: 8000, polling: 100 }
    )
    await v.waitForSelector('#viewerSetup', { hidden: true })
    await c.bringToFront()
    await c.waitForFunction(
      () => performance.now() > globalThis.__ignoreServerPausedUntilTs
    )
    await c.click('#playPauseBtn')
    await v.waitForFunction(
      () => globalThis.physicsEngine.state.paused === true,
      { timeout: 8000, polling: 100 }
    )
    await c.click('#endSelfView')
    await c.waitForFunction(
      () =>
        !globalThis.__current.viewerConnected &&
        document
          .querySelector('#viewerStatus')
          .classList.contains('disconnected')
    )
    assert.ok(v.isClosed())
    await c.waitForSelector('#inviteShare', { visible: true })
    const other = await (await browser.createBrowserContext()).newPage()
    await other.goto(link)
    await c.bringToFront()
    await c.waitForFunction(
      () =>
        globalThis.__current.viewerConnected &&
        globalThis.__current.viewerScreenSize?.width > 0 &&
        !document.querySelector('#playPauseBtn').disabled
    )
    assert.ok(await c.$eval('#tryViewer', (e) => e.hidden))
    await c.waitForSelector('#inviteShare', { hidden: true })
    await c.waitForSelector('#inviteMore', { visible: true })
    await c.click('#playPauseBtn')
    await other.waitForFunction(
      () => globalThis.physicsEngine.state.paused === false,
      { timeout: 8000, polling: 100 }
    )
    assert.deepEqual(errors, [])
    console.log(
      'Mobile self-view, play, pause, close and subsequent client connection passed'
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
