'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
const navigation = { waitUntil: 'domcontentloaded' }
const polling = { polling: 100, timeout: 10000 }

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const therapist = await browser.newPage()
    await therapist.evaluateOnNewDocument(() => {
      localStorage.setItem('bb_cookie_consent', 'declined')
    })
    await therapist.goto(base + '/?lang=en', navigation)
    await Promise.all([
      therapist.waitForNavigation(navigation),
      therapist.click('#createSessionBtn')
    ])
    await therapist.waitForFunction(() => document.getElementById('view')?.value, polling)
    const viewerUrl = await therapist.$eval('#view', (input) => input.value)
    const context = await browser.createBrowserContext()
    const viewer = await context.newPage()
    await viewer.setViewport({ width: 320, height: 640 })
    await viewer.goto(viewerUrl, navigation)
    await viewer.bringToFront()
    await viewer.waitForSelector('#viewerSetup', { visible: true })
    await viewer.click('#viewerSetup summary')
    await viewer.waitForFunction(() => document.getElementById('viewerSetupSound').hidden, polling)

    await therapist.evaluate(() => {
      globalThis.setSoundEnabled(true)
    })
    await viewer.waitForSelector('#viewerSetupSound', { visible: true })
    await viewer.evaluate(() => {
      const original = globalThis.audioManager.playTick.bind(globalThis.audioManager)
      globalThis.setupTestTicks = 0
      globalThis.audioManager.playTick = () => {
        globalThis.setupTestTicks++
        original()
      }
    })
    await viewer.click('#viewerSetupSound')
    await viewer.waitForFunction(() => globalThis.setupTestTicks === 1, polling)
    await viewer.click('#viewerSetupConfirm')
    await viewer.waitForSelector('#viewerSetupSuccess', { visible: true })
    await therapist.waitForSelector('#viewerSetupConfirmed', { visible: true })
    assert.equal(await viewer.evaluate(() => globalThis.physicsEngine.state.paused), true)

    await therapist.evaluate(() => {
      globalThis.addEventListener('bb_metrika_session_started', (event) => {
        globalThis.testSetupConfirmed = event.detail.clientSetupConfirmed
      })
    })
    await therapist.bringToFront()
    await therapist.click('#playPauseBtn')
    await viewer.waitForFunction(() => globalThis.physicsEngine.state.paused === false, polling)
    await viewer.waitForSelector('#viewerSetup', { hidden: true })
    assert.equal(await therapist.evaluate(() => globalThis.testSetupConfirmed), true)
    await therapist.click('#playPauseBtn')
    await viewer.waitForFunction(() => globalThis.physicsEngine.state.paused === true, polling)
    await viewer.waitForSelector('#viewerSetup', { hidden: true })
    await viewer.close()
    await therapist.waitForSelector('#viewerSetupConfirmed', { hidden: true })

    const nextViewer = await context.newPage()
    await nextViewer.goto(viewerUrl, navigation)
    await nextViewer.waitForSelector('#viewerSetup', { visible: true })
    await therapist.waitForFunction(() => !document.getElementById('playPauseBtn').disabled, polling)
    await therapist.bringToFront()
    await therapist.click('#playPauseBtn')
    await nextViewer.waitForFunction(() => globalThis.physicsEngine.state.paused === false, polling)
    assert.equal(await therapist.evaluate(() => globalThis.testSetupConfirmed), false)
    console.log('Viewer setup: mobile layout, optional sound, confirmation, reset and start without confirmation passed')
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
