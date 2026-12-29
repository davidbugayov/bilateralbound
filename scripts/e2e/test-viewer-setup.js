'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
const navigation = { waitUntil: 'domcontentloaded' }
const liveMetrika = process.env.BILATERAL_LIVE_METRIKA === '1'
const polling = { polling: 100, timeout: 10000 }

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const therapist = await browser.newPage()
    const receipts = []
    if (liveMetrika) {
      therapist.on('response', (response) => {
        const url = new URL(response.url())
        if (!['mc.yandex.ru', 'mc.yandex.com'].includes(url.hostname)) return
        const packet = [
          response.url(),
          response.request().postData() || ''
        ].join(' ')
        const decoded = packet.replaceAll(/(?:%[0-9A-F]{2})+/gi, (part) =>
          decodeURIComponent(part)
        )
        if (decoded.includes('session_started'))
          receipts.push({ status: response.status(), packet: decoded })
      })
    }
    await therapist.evaluateOnNewDocument((live) => {
      if (globalThis === globalThis.top) {
        localStorage.setItem('bb_cookie_consent', 'declined')
      } else if (
        !live &&
        globalThis.location.pathname === '/session-metrics.html'
      ) {
        globalThis.testGoals = []
        globalThis.ym = (...args) => globalThis.testGoals.push(args)
      }
    }, liveMetrika)
    await therapist.goto(base + '/?lang=en', navigation)
    await Promise.all([
      therapist.waitForNavigation(navigation),
      therapist.click('#createSessionBtn')
    ])
    await therapist.waitForFunction(
      () => document.getElementById('view')?.value,
      polling
    )
    const viewerUrl = await therapist.$eval('#view', (input) => input.value)
    const context = await browser.createBrowserContext()
    const viewer = await context.newPage()
    await viewer.setViewport({ width: 320, height: 640 })
    await viewer.goto(viewerUrl, navigation)
    await viewer.bringToFront()
    await viewer.waitForSelector('#viewerSetup', { visible: true })
    await therapist.waitForFunction(
      () => globalThis.__current.viewerScreenSize?.height === 640,
      polling
    )
    // A link preview can execute scripts without opening a session socket.
    const reader = await context.newPage()
    await reader.setViewport({ width: 400, height: 400 })
    await reader.evaluateOnNewDocument(() => {
      globalThis.WebSocket = class {
        constructor() {
          throw new Error('No socket in a link preview')
        }
      }
    })
    await reader.goto(viewerUrl, navigation)
    await reader.waitForFunction(() => globalThis.wsClient, polling)
    await reader.close()
    await viewer.bringToFront()
    assert.deepEqual(
      await therapist.evaluate(() => globalThis.__current.viewerScreenSize),
      { width: 320, height: 640 }
    )
    const backgroundAlpha = () =>
      document
        .querySelector('#viewerCanvas')
        .getContext('2d')
        .getImageData(1, 1, 1, 1).data[3]
    assert.equal(await viewer.evaluate(backgroundAlpha), 0)
    await viewer.waitForSelector('#viewerSetupConfirm', { visible: true })
    await therapist.waitForSelector('#setupPending', { visible: true })
    await viewer.waitForFunction(
      () => document.getElementById('viewerSetupSound').hidden,
      polling
    )

    await therapist.evaluate(() => {
      globalThis.setSoundEnabled(true)
    })
    await viewer.waitForSelector('#viewerSetupSound', { visible: true })
    await viewer.waitForSelector('#unmuteOverlay', { hidden: true })
    await viewer.click('#viewerSetup summary')
    await viewer.waitForSelector('#unmuteOverlay', { hidden: true })
    await viewer.evaluate(() => {
      const original = globalThis.audioManager.playTick.bind(
        globalThis.audioManager
      )
      globalThis.setupTestTicks = 0
      globalThis.audioManager.playTick = () => {
        globalThis.setupTestTicks++
        original()
      }
    })
    assert.equal(
      await viewer.$eval('#viewerSetupConfirm', (node) => node.disabled),
      true
    )
    await viewer.click('#viewerSetupSound')
    await viewer.waitForFunction(() => globalThis.setupTestTicks === 1, polling)
    await viewer.click('#viewerSetupConfirm')
    await viewer.waitForSelector('#viewerSetupSuccess', { visible: true })
    await therapist.waitForSelector('#viewerSetupConfirmed', { visible: true })
    assert.equal(
      await viewer.evaluate(() => globalThis.physicsEngine.state.paused),
      true
    )

    await therapist.$eval('#setupStatus', (node) => {
      node.open = true
    })
    await therapist.waitForFunction(
      () =>
        document.querySelectorAll('#setupChecklist li').length === 4 &&
        [...document.querySelectorAll('#setupChecklist li')].every((node) =>
          node.textContent.startsWith('✓')
        ),
      polling
    )
    await therapist.evaluate(() => globalThis.setSoundType('tick'))
    await therapist.waitForSelector('#setupPending', { visible: true })
    await viewer.waitForFunction(
      () =>
        globalThis.audioManager.soundType === 'tick' &&
        document.querySelector('#viewerSetupConfirm').disabled &&
        !document.querySelector('#viewerSetupSound').disabled,
      polling
    )
    await viewer.click('#viewerSetupSound')
    await viewer.click('#viewerSetupConfirm')
    await therapist.waitForSelector('#viewerSetupConfirmed', { visible: true })
    await therapist.evaluate(() =>
      globalThis.setDirection('horizontal', { radius: 20, soundEnabled: false })
    )
    await therapist.waitForSelector('#setupPending', { visible: true })
    await viewer.waitForSelector('#viewerSetupSound', { hidden: true })
    await viewer.click('#viewerSetupConfirm')
    await therapist.waitForSelector('#viewerSetupConfirmed', { visible: true })
    await therapist.evaluate(() =>
      globalThis.setDirection('horizontal', { radius: 40 })
    )
    await therapist.waitForSelector('#setupPending', { visible: true })
    await viewer.waitForFunction(
      () => !document.querySelector('#viewerSetupConfirm').disabled,
      polling
    )
    await viewer.click('#viewerSetupConfirm')
    await therapist.waitForSelector('#viewerSetupConfirmed', { visible: true })
    await therapist.evaluate(() => {
      globalThis.addEventListener('bb_metrika_session_started', (event) => {
        globalThis.testSetupConfirmed = event.detail.clientSetupConfirmed
      })
    })
    await therapist.evaluate((live) => {
      localStorage.setItem('bb_cookie_consent', 'accepted')
      if (!live)
        sessionStorage.setItem(
          'bb_home_visit',
          JSON.stringify({
            controller: globalThis.location.pathname,
            group: 'oAgoogle',
            until: Date.now() + 60000
          })
        )
    }, liveMetrika)
    await therapist.bringToFront()
    await therapist.click('#playPauseBtn')
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.state.paused === false,
      polling
    )
    await viewer.waitForSelector('#viewerSetup', { hidden: true })
    assert.equal(
      await therapist.evaluate(() => globalThis.testSetupConfirmed),
      true
    )
    await therapist.click('#playPauseBtn')
    await viewer.waitForFunction(
      () => globalThis.physicsEngine.state.paused === true,
      polling
    )
    await viewer.waitForSelector('#viewerSetup', { hidden: true })
    await viewer.bringToFront()
    assert.equal(await viewer.evaluate(backgroundAlpha), 0)
    await viewer.close()
    await therapist.waitForSelector('#viewerSetupConfirmed', { hidden: true })

    const nextViewer = await (await browser.createBrowserContext()).newPage()
    await nextViewer.goto(viewerUrl, navigation)
    await nextViewer.waitForSelector('#viewerSetup', { visible: true })
    await therapist.evaluate(() => globalThis.setSoundEnabled(true))
    await nextViewer.waitForSelector('#viewerSetupSound', { visible: true })
    await nextViewer.waitForSelector('#unmuteOverlay', { hidden: true })
    await nextViewer.click('#viewerSetupSkip')
    await nextViewer.waitForSelector('#viewerSetup', { hidden: true })
    await nextViewer.waitForFunction(
      () =>
        globalThis.audioActivated ||
        document.querySelector('#unmuteBtn').offsetWidth > 0,
      polling
    )
    await therapist.waitForSelector('#setupPending', { visible: true })
    await therapist.waitForFunction(
      () => !document.getElementById('playPauseBtn').disabled,
      polling
    )
    await therapist.bringToFront()
    if (!liveMetrika)
      await therapist.evaluate(() => sessionStorage.removeItem('bb_home_visit'))
    await therapist.click('#playPauseBtn')
    await nextViewer.waitForFunction(
      () => globalThis.physicsEngine.state.paused === false,
      polling
    )
    assert.equal(
      await therapist.evaluate(() => globalThis.testSetupConfirmed),
      false
    )
    await therapist.waitForSelector('#setupStatus', { hidden: true })
    const metricsFrame = therapist
      .frames()
      .find(
        (frame) => new URL(frame.url()).pathname === '/session-metrics.html'
      )
    assert.ok(metricsFrame, 'Analytics frame is available after consent')
    assert.deepEqual(
      await metricsFrame.evaluate(() => {
        let parentAccessible = true
        try {
          void globalThis.parent.document
        } catch {
          parentAccessible = false
        }
        return { referrer: document.referrer, parentAccessible }
      }),
      { referrer: '', parentAccessible: false }
    )
    if (liveMetrika) {
      for (let i = 0; i < 30 && receipts.length < 2; i++) {
        await new Promise((resolve) => setTimeout(resolve, 350))
      }
      for (const value of ['true', 'false']) {
        assert.ok(
          receipts.some(
            ({ status, packet }) =>
              status >= 200 &&
              status < 300 &&
              packet.includes(`"clientSetupConfirmed":"${value}"`) &&
              packet.includes('"site":"' + new URL(base).hostname + '"') &&
              !packet.includes(new URL(viewerUrl).pathname) &&
              !packet.includes(new URL(therapist.url()).pathname)
          ),
          `Metrika collector did not acknowledge the sanitized ${value} payload. Goal responses: ${receipts.length}`
        )
      }
      console.log(
        'Metrika collector acknowledged both values without the controller URL'
      )
    } else {
      await metricsFrame.waitForFunction(
        () => globalThis.testGoals.length === 2,
        polling
      )
      assert.deepEqual(
        await metricsFrame.evaluate(() => globalThis.testGoals),
        [
          [
            104698530,
            'reachGoal',
            'session_started',
            {
              clientSetupConfirmed: 'true',
              site: new URL(base).hostname,
              firstSource: 'google',
              startKind: 'first_on_page'
            }
          ],
          [
            104698530,
            'reachGoal',
            'session_started',
            {
              clientSetupConfirmed: 'false',
              site: new URL(base).hostname,
              firstSource: 'unknown',
              startKind: 'repeat_on_page'
            }
          ]
        ]
      )
    }
    console.log(
      'Viewer setup: mobile layout, optional sound, confirmation, reset and start without confirmation passed'
    )
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
