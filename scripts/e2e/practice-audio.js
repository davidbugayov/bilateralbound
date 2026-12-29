'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function test() {
  const browser = await puppeteer.launch({
    args: ['--autoplay-policy=no-user-gesture-required']
  })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const loads = new Set()
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (path.startsWith('/api/practice/audio/')) loads.add(path)
    })
    await page.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true
    })
    await page.evaluateOnNewDocument(() => {
      const connect = window.AudioNode.prototype.connect
      window.decoded = 0
      window.level = () => {
        if (!window.meter) return 0
        const samples = new Float32Array(window.meter.fftSize)
        window.meter.getFloatTimeDomainData(samples)
        return Math.max(...samples.map(Math.abs))
      }
      window.AudioNode.prototype.connect = function (destination, ...args) {
        if (destination === this.context.destination) {
          if (window.meter?.context !== this.context)
            window.meter = this.context.createAnalyser()
          window.meter.smoothingTimeConstant = 0
          connect.call(this, window.meter)
          if (this instanceof window.GainNode) window.outputGain = this.gain
        }
        return connect.call(this, destination, ...args)
      }
      const start = window.AudioBufferSourceNode.prototype.start
      window.AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.loop && this.buffer.duration > 47) window.decoded++
        return start.apply(this, args)
      }
    })
    await page.goto(base + '/breathing?lang=ru')
    await page.waitForSelector('#moreTime')
    assert.equal(loads.size, 0)
    const click = (selector) => page.click(selector)
    const audible = () =>
      page.waitForFunction(() => window.level() > 0.001, { timeout: 6000 })
    const quiet = () =>
      page.waitForFunction(() => window.level() === 0, { timeout: 3000 })
    const slider = (id, level) =>
      page.$eval(
        '#' + id + 'Volume',
        (input, v) => {
          input.value = v
          input.dispatchEvent(new Event('input'))
          input.dispatchEvent(new Event('change'))
        },
        level
      )
    const checkCue = async (count, hz) => {
      await page.waitForFunction(
        (value) => document.querySelector('#count').textContent === value,
        { timeout: 11000 },
        String(count)
      )
      await audible()
      await new Promise((resolve) => setTimeout(resolve, 220))
      const pitch = await page.evaluate(() => {
        const meter = window.meter
        const spectrum = new Float32Array(meter.frequencyBinCount)
        meter.getFloatFrequencyData(spectrum)
        return (
          (spectrum.indexOf(Math.max(...spectrum)) * meter.context.sampleRate) /
          meter.fftSize
        )
      })
      assert.ok(
        Math.abs(pitch - hz) < 30,
        'Expected ' + hz + ' Hz, got ' + pitch
      )
    }
    const silentEntry = async () => {
      await page.waitForSelector('#startBtn')
      await new Promise((resolve) => setTimeout(resolve, 600))
      assert.ok(
        await page.evaluate(
          () =>
            !window.meter &&
            !document.getElementById('recording').src &&
            !document.getElementById('enableCues')
        )
      )
    }
    await silentEntry()
    for (const technique of ['478', 'night', 'shavasana']) {
      await page.goto(
        base + '/breathing?lang=ru&technique=' + technique + '&go=1'
      )
      await silentEntry()
      await click('#practiceBack')
    }
    await page.goto(base + '/breathing?lang=ru')
    await page.waitForSelector('#meditations')
    await click('#meditations')
    await click('[data-course="grounding"]')
    await click('#sound')
    await slider('cues', 0)
    await click('#back')
    await click('#withHold')
    await click('#sound')
    assert.equal(await page.$eval('#cuesVolume', (n) => n.value), '45')
    await click('#back')
    await click('#startBtn')
    await checkCue(4, 659)
    await checkCue(2, 659)
    await click('#startBtn')
    await quiet()
    await click('#startBtn')
    await checkCue(2, 659)
    await checkCue(7, 587)
    await checkCue(1, 587)
    await checkCue(8, 554)
    await checkCue(1, 554)
    await checkCue(4, 659)
    await click('#stop')
    await quiet()
    console.log('PASS inhale, resume, hold, exhale and next cycle')
    await click('#sound')
    const tracks = await page.$$eval('[data-track]', (nodes) =>
      nodes.map((n) => n.dataset.track).filter(Boolean)
    )
    assert.equal(tracks.length, 8)
    for (const [index, track] of tracks.entries()) {
      await click('[data-track="' + track + '"]')
      await page.waitForFunction(
        (n) => window.decoded === n,
        { timeout: 12000 },
        index + 1
      )
      await audible()
      console.log('Audio detected', track)
    }
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + '/mixer.png' })
    await slider('background', 0)
    await quiet()
    await slider('cues', 40)
    await quiet()
    await slider('background', 55)
    await click('#back')
    await quiet()
    await page.reload()
    await click('#sound')
    assert.deepEqual(
      await page.$$eval('#panel input', (all) => all.map((n) => n.value)),
      ['55', '40']
    )
    await click('#back')
    await click('#startBtn')
    await audible()
    await click('#startBtn')
    await quiet()
    await click('#startBtn')
    await audible()
    await click('#stop')
    await quiet()
    await click('#sound')
    await click('[data-track="rain"]')
    await click('[data-track=""]')
    await click('#back')
    await quiet()
    await click('#rhythms')
    await click('#methods button:last-child')
    await page.$$eval('#panel input', (fields) =>
      fields.forEach((f, i) => {
        f.value = i % 2 ? 0 : 1
      })
    )
    await click('#panel button')
    await click('#sections button:nth-child(3)')
    await page.$eval('#panel input', (input) => {
      input.value = 1
      input.dispatchEvent(new Event('change'))
    })
    await click('#back')
    await click('#sound')
    await slider('cues', 0)
    await click('[data-track="music"]')
    await audible()
    await click('#back')
    await click('#startBtn')
    await page.waitForFunction(() => window.outputGain.value > 0.99)
    await page.waitForFunction(
      () => window.outputGain.value < 0.25 && window.outputGain.value > 0.01,
      { timeout: 6500 }
    )
    await page.waitForFunction(() => document.querySelector('#stop').hidden)
    await quiet()
    assert.deepEqual(
      loads,
      new Set(tracks.map((track) => '/api/practice/audio/' + track + '.mp3'))
    )
    assert.deepEqual(errors, [])
    console.log('PASS mixer, preview, pause, fade and finish', base)
  } finally {
    await browser.close()
  }
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
