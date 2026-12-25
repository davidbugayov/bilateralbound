'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch()
  try {
    const c = await browser.newPage()
    const v = await browser.newPage()
    const errors = []
    for (const p of [c, v]) {
      p.setDefaultTimeout(9000)
      p.on('pageerror', (e) => errors.push(e.message))
      await p.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
    }
    await c.setViewport({ width: 1400, height: 950 })
    await c.setRequestInterception(true)
    c.on('request', (req) => {
      if (
        /^\/api\/subscription\/[^/]+\/check$/.test(new URL(req.url()).pathname)
      )
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            active: true,
            subscription: { expiresAt: Date.now() + 60000 }
          })
        })
      return req.continue()
    })
    const connect = async () => {
      await c.bringToFront()
      await c.goto(base + '/?lang=en', { waitUntil: 'networkidle2' })
      await Promise.all([
        c.waitForNavigation({ waitUntil: 'domcontentloaded' }),
        c.click('#createSessionBtn')
      ])
      await c.waitForFunction(() => document.querySelector('#view')?.value)
      await v.bringToFront()
      await v.goto(await c.$eval('#view', (n) => n.value))
      await v.waitForSelector('#viewerSetup', { visible: true })
      await c.bringToFront()
      await c.waitForFunction(() => globalThis.__current?.viewerConnected)
    }
    await connect()
    await c.click('#deskProfiles summary')
    await c.waitForSelector('#deskName', { visible: true })
    await c.evaluate(() => {
      globalThis.setDirection('vertical', {
        speed: 67,
        soundEnabled: true,
        soundType: 'tick',
        radius: 20
      })
      for (const [id, value] of [
        ['autoStopPassesInput', 12],
        ['autoStopSecondsInput', 60],
        ['controllerVolumeSlider', 35]
      ]) {
        const input = document.getElementById(id)
        input.value = value
        input.dispatchEvent(new globalThis.Event('input'))
      }
      document.getElementById('controllerMonitorCheckbox').click()
    })
    await c.waitForFunction(
      () =>
        document.querySelector('#soundEnabledCheckbox').checked &&
        document.querySelector('#soundTypeSelect').value === 'tick'
    )
    await c.type('#deskName', 'Vertical')
    await c.click('#deskSave')
    await c.waitForSelector('#deskList button')
    await connect()
    await c.click('#controllerPresets summary')
    await c.waitForSelector('.saved-preset', { visible: true })
    await c.click('.saved-preset')
    await v.waitForFunction(
      () =>
        globalThis.audioManager.enabled &&
        globalThis.audioManager.soundType === 'tick' &&
        globalThis.physicsEngine.getState().speed === 67,
      { polling: 100 }
    )
    const state = await v.evaluate(() => globalThis.physicsEngine.getState())
    assert.equal(state.paused, true)
    assert.equal(state.radius, 20)
    assert.equal(Math.abs(state.dirY), 1)
    assert.deepEqual(
      await c.evaluate(() =>
        [
          'autoStopPassesInput',
          'autoStopSecondsInput',
          'controllerVolumeSlider'
        ].map((id) => document.getElementById(id).value)
      ),
      ['12', '60', '35']
    )
    assert.equal(
      await c.$eval('#controllerMonitorCheckbox', (node) => node.checked),
      true
    )
    await c.click('#deskProfiles summary')
    await c.click('#deskList button:last-child')
    assert.deepEqual(
      await c.evaluate(() =>
        JSON.parse(localStorage.getItem('bb_desk_profiles'))
      ),
      []
    )
    assert.deepEqual(errors, [])
    console.log(
      'Saved preset restored in another session, synchronized and removed'
    )
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
