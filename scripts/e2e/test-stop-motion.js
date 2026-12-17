'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

function recordFrames() {
  const engine = globalThis.__previewPhysics || globalThis.physicsEngine
  const renderer = globalThis.__previewRenderer || engine.renderer
  const draw = renderer.renderBall.bind(renderer)
  globalThis.framesOnStop = []
  renderer.renderBall = (ball) => {
    const { paused, seekingCenter } = engine.state
    globalThis.framesOnStop.push({
      time: performance.timeOrigin + performance.now(),
      distance: Math.hypot(
        engine.ball.x - engine.centerX,
        engine.ball.y - engine.centerY
      ),
      paused,
      seekingCenter
    })
    draw(ball)
  }
}

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const c = await browser.newPage()
    const v = await (await browser.createBrowserContext()).newPage()
    for (const page of [c, v]) {
      await page.evaluateOnNewDocument(() =>
        localStorage.setItem('bb_cookie_consent', 'declined')
      )
      await page.setViewport({ width: 1280, height: 800 })
    }
    await c.goto(base + '/?lang=ru')
    await Promise.all([c.waitForNavigation(), c.click('#createSessionBtn')])
    await c.waitForFunction(() => document.querySelector('#view')?.value)
    await v.goto(await c.$eval('#view', (e) => e.value))
    await v.waitForSelector('#viewerSetup', { visible: true })
    await c.waitForFunction(
      () => !document.querySelector('#playPauseBtn').disabled
    )
    await c.click('.dir-btn[data-mode="vertical"]')
    await c.$eval('#speedRange', (e) => {
      e.value = 31
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const polling = { polling: 50, timeout: 8000 }
    await v.waitForFunction(
      () => globalThis.physicsEngine.getState().speed === 31,
      polling
    )
    await Promise.all([c.evaluate(recordFrames), v.evaluate(recordFrames)])
    await c.click('#playPauseBtn')
    await v.waitForFunction(() => {
      const e = globalThis.physicsEngine
      return !e.state.paused && Math.abs(e.ball.y - e.centerY) > 220
    }, polling)
    await c.click('#playPauseBtn')
    await Promise.all(
      [c, v].map((page) =>
        page.waitForFunction(() => {
          const e = globalThis.__previewPhysics || globalThis.physicsEngine
          return (
            e.state.paused &&
            !e.state.seekingCenter &&
            Math.hypot(e.ball.x - e.centerX, e.ball.y - e.centerY) < 2
          )
        }, polling)
      )
    )
    const intervalsByScreen = []
    const pauseTimes = []
    for (const page of [c, v]) {
      const frames = await page.evaluate(() => globalThis.framesOnStop)
      const moving = frames.findIndex((f) => !f.paused)
      const start = frames.findIndex((f, i) => i > moving && f.paused)
      assert.ok(moving >= 0 && start > 0)
      pauseTimes.push(frames[start].time)
      const stop = frames
        .slice(start - 1)
        .filter((f, i) => i === 0 || f.seekingCenter)
      const intervals = stop.slice(1).map((f, i) => f.time - stop[i].time)
      console.log(
        page === c ? 'Controller' : 'Viewer',
        stop.length,
        'frames',
        stop
          .slice(0, 8)
          .map((f) => [
            Math.round(f.time - stop[0].time),
            Math.round(f.distance)
          ])
      )
      assert.ok(intervals.length >= 4, 'Expected animated return to center')
      intervals.sort((a, b) => a - b)
      intervalsByScreen.push(intervals[Math.floor(intervals.length / 2)])
    }
    console.log(
      'Pause skew (ms)',
      Math.round(Math.abs(pauseTimes[1] - pauseTimes[0]))
    )
    for (const interval of intervalsByScreen)
      assert.ok(interval < 50, 'Slow median frame interval: ' + interval)
  } finally {
    await browser.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
