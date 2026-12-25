'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
async function test() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('response', (r) => {
      if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname)
    })
    await page.setViewport({ width: 390, height: 844, isMobile: true })
    await page.goto(base + '/breathing?lang=ru&technique=grounding', {
      waitUntil: 'domcontentloaded'
    })
    await page.click('#offlineTitle')
    await page.waitForFunction(() =>
      document.querySelector('#shellStatus').textContent.startsWith('✓')
    )
    await page.click('#addStep')
    await page.click('#female')
    await page.click('#addStep')
    await page.click('#downloadSequence')
    await page.waitForFunction(
      () => document.querySelectorAll('#downloaded li').length === 2
    )
    console.log('Downloaded two voices')
    await page.click('#autoDownload')
    await page.click('#favorite')
    await page.click('#durations button:nth-child(1)')
    await page.waitForFunction(
      () => document.querySelectorAll('#downloaded li').length === 3
    )
    await page.click('#autoDownload')
    await page.click('#durations button:nth-child(4)')
    await page.click('#downloadPractice')
    await page.waitForFunction(
      () => document.querySelectorAll('#downloaded li').length === 4
    )
    assert.equal(
      await page.evaluate(async () => {
        const db = await new Promise((resolve) => {
          const r = window.indexedDB.open('practice-v1')
          r.onsuccess = () => resolve(r.result)
        })
        const key = await new Promise((resolve) => {
          const r = db.transaction('device').objectStore('device').get('key')
          r.onsuccess = () => resolve(r.result)
        })
        db.close()
        return key.privateKey.extractable
      }),
      false
    )
    await page.setCacheEnabled(false)
    const worker = await browser.waitForTarget(
      (t) => t.type() === 'service_worker'
    )
    const session = await worker.createCDPSession()
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    })
    await page.setOfflineMode(true)
    await page.goto(base + '/breathing', { waitUntil: 'domcontentloaded' })
    await page.click('#offlineTitle')
    await page.waitForSelector('#downloaded li')
    await page.click('#playSequence')
    await page.waitForFunction(
      () => document.getElementById('recording').currentTime > 0.1
    )
    await page.$eval('#recording', (node) => {
      node.currentTime = node.duration - 0.1
    })
    await page.waitForFunction(
      () =>
        document.querySelector('#female').getAttribute('aria-pressed') ===
          'true' &&
        document.getElementById('recording').currentTime > 0.2 &&
        document.getElementById('recording').currentTime < 10
    )
    await page.click('#stop')
    await page.click('#library')
    await page.click('#downloaded button')
    await page.waitForFunction(
      () => document.querySelectorAll('#downloaded li').length === 3
    )
    await page.click('#withHold')
    await page.click('#startBtn')
    await page.waitForFunction(
      () => document.getElementById('phase').textContent === 'Вдох'
    )
    await page.click('#stop')
    assert.deepEqual(errors, [])
    console.log('Offline launch, sequence, removal and breathing passed')
  } finally {
    await browser.close()
  }
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
