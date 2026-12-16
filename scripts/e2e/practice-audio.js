'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'

async function test() {
  const browser = await puppeteer.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    let loads = 0
    page.on('request', (req) => {
      if (req.url().includes('/sounds/breathing/')) loads++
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
          window.meter ??= this.context.createAnalyser()
          connect.call(this, window.meter)
          if (this instanceof window.GainNode) window.outputGain = this.gain
        }
        return connect.call(this, destination, ...args)
      }
      const start = window.AudioBufferSourceNode.prototype.start
      window.AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.loop && this.buffer.duration > 47) window.decoded++
        if (!this.loop && this.buffer.duration < 2)
          window.spoken = window.outputGain.value
        return start.apply(this, args)
      }
      Object.defineProperty(window, 'speechSynthesis', { value: undefined })
    })
    await page.goto(base + '/breathing?lang=ru')
    await page.waitForSelector('#moreTime')
    assert.equal(loads, 0)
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
    const pitch = async () => {
      // Fill the analyser window after an onset or a resume.
      await new Promise((resolve) => setTimeout(resolve, 120))
      return page.evaluate(() => {
        const samples = new Float32Array(window.meter.fftSize)
        window.meter.getFloatTimeDomainData(samples)
        let crossings = 0
        for (let i = 1; i < samples.length; i++) {
          if (samples[i - 1] < 0 && samples[i] >= 0) crossings++
        }
        return (crossings * window.meter.context.sampleRate) / samples.length
      })
    }
    const count = (n) =>
      page.waitForFunction(
        (value) => document.querySelector('#count').textContent === value,
        { timeout: 11000 },
        String(n)
      )
    await click('#startBtn')
    await audible()
    const low = await pitch()
    assert.ok(low > 175 && low < 290, 'Initial frequency: ' + low)
    await count(2)
    assert.ok((await pitch()) > low + 60)
    await click('#startBtn')
    await quiet()
    await click('#startBtn')
    await audible()
    assert.ok((await pitch()) > low + 60)
    await count(7)
    await quiet()
    await count(8)
    await audible()
    const high = await pitch()
    assert.ok(high > 375)
    await count(4)
    assert.ok((await pitch()) < high - 60)
    await click('#stop')
    await quiet()
    console.log('PASS rising inhale, resume, hold and falling exhale')
    await click('#sections button:nth-child(3)')
    await click('#panel input[type=checkbox]')
    await audible()
    assert.ok(
      Math.abs((await page.evaluate(() => window.spoken)) - 0.8) < 0.001
    )
    await click('#panel input[type=checkbox]')
    await click('#back')
    await quiet()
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
    await audible()
    await quiet()
    await slider('speech', 30)
    await page.waitForFunction(() => window.spoken > 0, { timeout: 6500 })
    await audible()
    assert.ok(
      Math.abs((await page.evaluate(() => window.spoken)) - 0.3) < 0.001
    )
    await slider('background', 55)
    await click('#back')
    await quiet()
    await page.reload()
    await click('#sound')
    assert.deepEqual(
      await page.$$eval('#panel input', (all) => all.map((n) => n.value)),
      ['55', '40', '30']
    )
    await click('#back')
    await click('#startBtn')
    await audible()
    await page.waitForFunction(() => window.spoken > 0)
    await click('#sound')
    await page.evaluate(() => {
      window.spoken = 0
    })
    await slider('speech', 45)
    await new Promise((resolve) => setTimeout(resolve, 350))
    assert.equal(await page.evaluate(() => window.spoken), 0)
    await click('#back')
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
    await slider('speech', 0)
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
    const recordings = await page.evaluate(async () => {
      const ctx = new window.OfflineAudioContext(1, 24000, 24000)
      const langs = Object.keys(
        JSON.parse(document.querySelector('#breath-copy').textContent).languages
      )
      const checked = []
      for (const language of langs) {
        const clips = await Promise.all(
          ['inhale', 'hold', 'exhale'].map(async (phase) => {
            const url =
              '/sounds/breathing/voice/' + language + '/' + phase + '.mp3?v=1'
            const res = await window.fetch(url)
            if (!res.ok) throw Error(url + ' HTTP ' + res.status)
            const clip = await ctx.decodeAudioData(await res.arrayBuffer())
            if (
              clip.duration <= 0.25 ||
              clip.duration >= 2 ||
              !clip.getChannelData(0).some((v) => Math.abs(v) > 0.01)
            )
              throw Error('Invalid recording ' + url)
            return url
          })
        )
        checked.push(...clips)
      }
      return checked
    })
    assert.equal(new Set(recordings).size, 24)
    console.log('Decoded 24 voice prompts')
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
