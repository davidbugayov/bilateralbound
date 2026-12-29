'use strict'
const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const base = process.argv[2] || 'http://localhost:3000'
async function test() {
  const browser = await puppeteer.launch()
  try {
    const p = await browser.newPage()
    const errors = []
    let lastVoice
    p.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (path.startsWith('/api/practice/audio/') && path.endsWith('.m4a'))
        lastVoice = path
    })
    p.on('pageerror', (e) => errors.push(e.message))
    const shot = async (name) => {
      if (process.env.SHOTS)
        await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
    }
    const go = async (query) => {
      await p.goto(base + '/breathing?' + query, {
        waitUntil: 'domcontentloaded'
      })
      await p.waitForSelector('#sections button', { timeout: 5000 })
    }
    const click = (s) =>
      p.evaluate((selector) => document.querySelector(selector).click(), s)
    for (const lang of ['en', 'ja', 'fr', 'es', 'de', 'pt', 'zh', 'ru']) {
      await go('lang=' + lang)
      assert.equal(await p.evaluate(() => document.documentElement.lang), lang)
      const copy = require(
        '../../packages/web-client/public/locales/' + lang + '/common.json'
      )
      assert.equal(
        await p.$eval('#startBtn', (b) => b.textContent),
        copy.breathing.start
      )
      assert.equal(
        await p.$eval('.home-link', (a) => a.search),
        '?lang=' + lang
      )
      assert.equal(
        await p.$eval(
          '.instructions a[data-i18n="breathing.telegram"]',
          (a) => a.search
        ),
        '?startapp=breathing'
      )
      await click('#sections button:nth-child(3)')
      assert.equal(
        await p.$eval('#heading', (n) => n.textContent),
        copy.breathing.settings
      )
      assert.equal(
        await p.$$eval('#panel select:last-of-type', (all) => all.at(-1).value),
        lang
      )
      await click('#back')
      for (const width of [320, 390, 1280]) {
        await p.setViewport({ width, height: width === 320 ? 568 : 844 })
        assert.ok(
          await p.evaluate(
            () =>
              document.querySelector('#actions').getBoundingClientRect()
                .bottom <= window.innerHeight &&
              document.body.scrollWidth <= window.innerWidth &&
              !document.querySelector('main').textContent.includes('undefined')
          ),
          lang + width
        )
      }
      assert.deepEqual(
        await p.$$eval('#scenarios small', (nodes) =>
          nodes.map((n) => n.textContent.trim().slice(-4))
        ),
        ['1:16', '2:00', '1:04']
      )
      assert.deepEqual(
        await p.$$eval('#scenarios button', (nodes) =>
          nodes.map((n) => n.firstChild.textContent)
        ),
        [copy.breathing.sleep, copy.breathing.calm, copy.breathing.focus]
      )
      console.log(lang, 'OK')
    }
    await shot('desktop')
    await p.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true
    })
    await go('lang=ru')
    await shot('home')
    assert.equal(
      await p.$eval('#durations [aria-pressed=true]', (n) => n.textContent),
      '1:16'
    )
    await p.click('#rhythms')
    await p.click('#methods button:nth-child(2)')
    assert.equal(await p.$eval('#phase', (n) => n.textContent), 'Квадрат')
    assert.ok(await p.$eval('#methods', (n) => n.hidden))
    await p.click('#withHold')
    assert.ok(await p.$eval('#shortcuts', (n) => n.hidden))
    await click('#favorite')
    await p.click('#rhythms')
    await p.click('#breaths')
    await click('#favorite')
    await p.click('#meditations')
    await p.click('[data-course="shavasana"]')
    assert.ok(await p.$eval('#courses', (n) => n.hidden))
    await click('#favorite')
    await go('lang=ru')
    assert.ok(await p.$eval('#courses', (n) => n.hidden))
    for (const [width, height] of [
      [320, 568],
      [740, 375],
      [1280, 900],
      [390, 844]
    ]) {
      await p.setViewport({ width, height, isMobile: true, hasTouch: true })
      assert.ok(
        await p.evaluate(
          () =>
            document.body.scrollWidth <= window.innerWidth &&
            document.querySelector('#shortcuts').getBoundingClientRect()
              .bottom <=
              document.querySelector('#guide').getBoundingClientRect().top &&
            document.querySelector('#actions').getBoundingClientRect().bottom <=
              window.innerHeight
        )
      )
    }
    await p.click('#meditations')
    assert.ok(await p.$eval('#courses', (n) => !n.hidden))
    await p.click('#meditations')
    assert.ok(await p.$eval('#courses', (n) => n.hidden))
    assert.match(
      await p.$eval('#favoritesList [aria-current]', (n) => n.textContent),
      /Шавасана/
    )
    const extra = '#favoritesList button:nth-child(3)'
    assert.ok(await p.$eval(extra, (n) => n.hidden))
    await p.click('#moreFavorites')
    await p.click(extra)
    assert.ok(await p.$eval('#shortcuts', (n) => n.hidden))
    assert.equal(await p.$eval('#count', (n) => n.textContent), '1:16')
    await click('#practiceBack')
    await click('#favorite')
    await p.click('#rhythms')
    await p.click('#breaths')
    await click('#favorite')
    await p.click('#favoritesList button')
    await click('#practiceBack')
    await click('#favorite')
    assert.ok(await p.$eval('#shortcuts', (n) => n.hidden))
    await click('#withHold')
    const time = () => p.$eval('#count', (n) => n.textContent)
    assert.equal(await time(), '1:16')
    await p.click('#rhythms')
    await p.click('#breaths')
    assert.equal(await time(), '3:04')
    assert.equal(await p.$eval('#rhythm', (n) => n.value), 'moderate')
    await p.select('#rhythm', 'fast')
    await click('#durations button:nth-child(2)')
    assert.equal(await time(), '2:00')
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#phase').textContent === 'Вдох'
    )
    assert.ok(await p.$eval('#orb', (n) => n.getBoundingClientRect().width > 0))
    await shot('belly')
    await click('#startBtn')
    assert.equal(await p.$eval('#phase', (n) => n.textContent), 'Пауза')
    await click('#stop')
    await click('#withHold')
    await p.click('#repeatPractice')
    assert.equal(await time(), '2:00')
    assert.ok(await p.$eval('#repeatPractice', (n) => n.hidden))
    await click('#practiceBack')
    await p.click('#meditations')
    await p.click('[data-course="shavasana"]')
    assert.ok(await p.$eval('#courses', (n) => n.hidden))
    assert.deepEqual(
      await p.$$eval('#voices button', (nodes) => nodes.map((n) => n.id)),
      ['male', 'female']
    )
    assert.equal(
      await p.$eval('#male', (n) => n.getAttribute('aria-pressed')),
      'true'
    )
    await click('#female')
    assert.equal(await time(), '20:00')
    assert.ok(await p.$eval('#voice', (v) => v.checked))
    assert.ok(await p.$eval('#recording', (a) => !a.src))
    await click('#durations button:first-child')
    assert.equal(await time(), '3:00')
    await click('#startBtn')
    await p.waitForFunction(
      () =>
        document.getElementById('summary').textContent === '' &&
        document.getElementById('length').textContent === '3:00' &&
        document.getElementById('recording').currentTime > 0
    )
    assert.ok(
      await p.$eval('#recording', (a) => Math.abs(a.duration - 180) < 0.1)
    )
    await click('#startBtn')
    assert.ok(await p.$eval('#recording', (a) => a.paused))
    const offset = await p.$eval('#recording', (a) => a.currentTime)
    await click('#startBtn')
    await p.waitForFunction(
      (t) => document.getElementById('recording').currentTime > t,
      {},
      offset
    )
    await click('#stop')
    assert.ok(await p.$eval('#recording', (a) => a.paused && !a.src))
    assert.equal(await p.$('[data-course="shavasanaGuide"]'), null)
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    await p.waitForSelector('#female[aria-pressed=true]')
    await click('#male')
    for (const id of ['shavasana', 'grounding', 'listening', 'night']) {
      await p.click('#meditations')
      await p.click('[data-course="' + id + '"]')
      assert.equal(
        await p.$eval('#male', (n) => n.getAttribute('aria-pressed')),
        'true'
      )
      await click('#startBtn')
      await p.waitForFunction(
        () => document.getElementById('recording').currentTime > 0
      )
      const src = await p.$eval('#recording', (a) => a.src)
      assert.ok(
        src.startsWith('blob:') && lastVoice.includes('/' + id + '-male-')
      )
      await click('#stop')
    }
    await click('#female')
    await click('#withHold')
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    assert.ok(
      await p.$eval('#lake', (n) => n.getBoundingClientRect().width > 0)
    )
    assert.equal(await time(), '1:16')
    await click('#durations button:nth-child(2)')
    assert.equal(await time(), '3:10')
    await click('#durations button:nth-child(4)')
    await click('#moreTime')
    assert.equal(
      await p.$eval('#timePreview', (n) => n.textContent),
      'Циклы: 32 · 10:08'
    )
    await click('#fitTime')
    assert.equal(
      await p.$eval('#timePreview', (n) => n.textContent),
      'Циклы: 31 · 9:49'
    )
    await click('.timer-actions button')
    assert.equal(await time(), '9:49')
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    assert.equal(await time(), '9:49')
    await click('#moreTime')
    assert.ok(await p.$eval('#fitTime', (n) => n.checked))
    await click('#fitTime')
    await shot('wheel')
    await p.keyboard.press('ArrowDown')
    await click('.timer-actions button')
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    assert.equal(await time(), '11:05')
    await click('#moreTime')
    await p.keyboard.press('End')
    await click('#back')
    assert.equal(await time(), '11:05')
    await click('#moreTime')
    await p.keyboard.press('Home')
    await click('.timer-actions button')
    assert.equal(await time(), '1:16')
    await click('#startBtn')
    assert.equal(await p.$eval('#phase', (n) => n.textContent), 'Приготовьтесь')
    await click('#stop')
    for (const [index, duration] of ['1:16', '2:00', '1:04'].entries()) {
      await click('#scenarios button:nth-child(' + (index + 1) + ')')
      assert.equal(await p.$eval('#stop', (n) => n.hidden), true)
      assert.equal(await p.$eval('#startBtn', (n) => n.textContent), 'Старт')
      assert.equal(
        await p.$eval('#practiceBack', (n) => n.innerText),
        '← Назад'
      )
      await click('#practiceBack')
      assert.equal(await time(), duration)
    }
    await click('#menu')
    await shot('menu')
    await click('#back')
    await p.click('#rhythms')
    await p.click('#methods button:last-child')
    await p.evaluate(() =>
      document.querySelectorAll('#panel input').forEach((input, i) => {
        input.value = i % 2 ? 0 : 1
      })
    )
    await click('#panel button')
    await click('#favorite')
    await click('#sections button:nth-child(3)')
    await p.evaluate(() => {
      const cycles = document.querySelector('#panel input')
      cycles.value = 1
      cycles.dispatchEvent(new Event('change'))
      const mode = document.querySelector('#panel select')
      mode.value = 'dark'
      mode.dispatchEvent(new Event('change'))
    })
    await click('#back')
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    assert.equal(await p.$eval('#count', (n) => n.textContent), '0:02')
    await click('#startBtn')
    await p.waitForFunction(() => document.querySelector('#stop').hidden, {
      timeout: 10000
    })
    await shot('result')
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.waitForSelector('#sections button')
    await click('#sections button')
    assert.equal(await p.$$eval('mark', (m) => m.length), 1)
    assert.match(await p.$eval('.day-detail', (n) => n.textContent), /0:02/)
    assert.deepEqual(
      await p.$$eval('.metrics strong', (nodes) =>
        nodes.map((n) => n.textContent)
      ),
      ['1', '0:02', '1']
    )
    await click('.month-nav button:first-child')
    assert.match(
      await p.$eval('.day-detail', (n) => n.textContent),
      /Нет завершённых занятий/
    )
    assert.equal(await p.$eval('.metrics strong', (n) => n.textContent), '0')
    await click('.periods button:first-child')
    assert.equal(await p.$eval('.metrics strong', (n) => n.textContent), '1')
    await click('.calendar mark')
    assert.match(await p.$eval('.day-detail', (n) => n.textContent), /0:02/)
    await shot('stats')
    p.once('dialog', (d) => d.accept())
    await click('#panel > button:last-child')
    await p.waitForFunction(() => !document.querySelector('mark'))
    await click('#back')
    await click('#meditations')
    await click('#album')
    await p.waitForSelector('.album-list button')
    assert.equal((await p.$$('.album-list button')).length, 10)
    assert.equal(await p.$eval('#panel audio', (a) => a.src), '')
    assert.ok(
      await p.$eval('.album-list', (list) => {
        const dialog = list.closest('dialog')
        list.scrollTop = list.scrollHeight
        const visible =
          list.lastElementChild.getBoundingClientRect().bottom <=
          list.getBoundingClientRect().bottom
        list.scrollTop = 0
        return visible && dialog.scrollHeight <= dialog.clientHeight + 1
      })
    )
    await click('.album-list button')
    await p.waitForFunction(
      () => document.querySelector('#panel audio').currentTime > 0
    )
    await p.$eval('#panel audio', (a) => (a.currentTime = a.duration - 0.2))
    await p.waitForFunction(() =>
      document.querySelector('#panel audio').src.endsWith('/02.mp3')
    )
    await click('#back')
    await p.waitForFunction(() => !document.querySelector('#panel audio').src)
    await p.evaluate(() => {
      window.MetrikaEvents ||= {}
    })
    await click('[data-course="bodyScan"]')
    await p.waitForSelector('#male', { visible: true })
    await click('#male')
    await p.waitForSelector('#sound', { visible: true })
    await click('#sound')
    await click('[data-track="rain"]')
    await p.waitForSelector('[data-track="rain"][aria-pressed="true"]')
    await click('#back')
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#recording').currentTime > 0
    )
    assert.ok(lastVoice.endsWith('/body-scan-male.m4a'))
    assert.ok(
      await p.$eval(
        '#recording',
        (a) => a.currentSrc.startsWith('blob:') && a.duration === 837
      )
    )
    await click('#stop')
    await click('#female')
    await p.waitForSelector('#sound', { visible: true })
    await click('#sound')
    await click('[data-track=""]')
    await p.waitForSelector('[data-track=""][aria-pressed="true"]')
    await click('#back')
    assert.equal(await time(), '13:57')
    assert.ok(await p.$eval('#durations', (n) => n.hidden))
    await click('#transcript summary')
    await p.waitForSelector('#transcript p')
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#recording').currentTime > 0
    )
    assert.ok(lastVoice.endsWith('/body-scan-soft.m4a'))
    assert.ok(
      await p.$eval(
        '#recording',
        (a) => a.currentSrc.startsWith('blob:') && a.duration === 837
      )
    )
    await p.select('#speed', '1.25')
    assert.equal(await p.$eval('#recording', (a) => a.playbackRate), 1.25)
    await click('#startBtn')
    const seek = async (seconds) =>
      p.$eval(
        '#seek',
        (slider, value) => {
          slider.value = value
          slider.dispatchEvent(new Event('input'))
          slider.dispatchEvent(new Event('change'))
        },
        seconds
      )
    await seek(4)
    assert.equal(await p.$eval('#pattern', (n) => n.textContent), '')
    await seek(5)
    assert.match(
      await p.$eval('#pattern', (n) => n.textContent),
      /^Пальцы переплели/
    )
    await seek(455)
    assert.equal(await p.$eval('#played', (n) => n.textContent), '7:35')
    assert.equal(await p.$eval('#pattern', (n) => n.textContent), 'Ладони.')
    assert.ok(
      await p.$eval('#recording', (a) => a.paused && a.currentTime === 455)
    )
    await seek(836)
    assert.match(await p.$eval('#pattern', (n) => n.textContent), /потянулись/)
    await click('#startBtn')
    await p.waitForSelector('#seek:disabled', { timeout: 5000 })
    assert.equal(await p.$eval('#played', (n) => n.textContent), '13:57')
    const history = await p.evaluate(() =>
      JSON.parse(
        localStorage.getItem('calmflow.settings.v1')
      ).options.history.find((h) => h.method === 'bodyScan')
    )
    assert.ok(history.ms > 0 && history.ms < 10000 && history.count === 1)
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#recording').currentTime > 0
    )
    assert.ok(await p.$eval('#recording', (a) => a.currentTime < 5))
    await p.select('#speed', '1')
    await click('#stop')
    await click('#withHold')
    await click('#meditations')
    await p.click('[data-course="sleepRain"]')
    assert.equal(await time(), '19:00')
    await click('#transcript summary')
    await p.waitForSelector('#transcript p')
    assert.match(
      await p.$eval('#transcript p:last-child', (n) => n.textContent),
      /Ещё глубже/
    )
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#recording').currentTime > 0
    )
    assert.equal(await p.$eval('#recording', (a) => a.duration), 1140)
    await seek(1139)
    await p.waitForSelector('#seek:disabled', { timeout: 5000 })
    assert.equal(await p.$eval('#played', (n) => n.textContent), '19:00')
    await click('#practiceBack')
    await click('#voiceOnly')
    assert.ok(await p.$eval('#sound', (n) => n.hidden))
    await p.click('#voice')
    assert.ok(await p.$eval('#sound', (n) => !n.hidden))
    assert.equal(await p.$('#sleepVoices [aria-pressed=true]'), null)
    assert.match(await p.$eval('#pattern', (n) => n.textContent), /без озвучки/)
    await p.click('#voiceOnly')
    await click('#transcript summary')
    await p.waitForSelector('#transcript p')
    assert.match(
      await p.$eval('#transcript p', (n) => n.textContent),
      /Устройтесь/
    )
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#recording').currentTime > 0
    )
    assert.ok(lastVoice.endsWith('/sleep-soft.m4a'))
    assert.ok(
      await p.$eval(
        '#recording',
        (a) => a.src.startsWith('blob:') && a.duration === 1140
      )
    )
    await seek(1139)
    await p.waitForSelector('#seek:disabled', { timeout: 5000 })
    await click('#practiceBack')
    await click('#withRain')
    assert.ok(await p.$eval('#sound', (n) => !n.hidden))
    await click('#withHold')
    const statuses = []
    p.on('response', (r) => {
      if (r.url().endsWith('/api/session')) statuses.push(r.status())
    })
    await p.evaluate(() => {
      document.cookie = 'csrfToken=; Max-Age=0; Path=/'
    })
    await click('#sections button:nth-child(4)')
    await p.waitForSelector('#panel a[href*="/c/"]', { timeout: 6000 })
    assert.equal(statuses.length, 2)
    assert.equal(statuses[0], 403)
    assert.ok(
      await p.$eval('#panel a:last-child', (a) =>
        decodeURIComponent(a.href).includes('/s/')
      )
    )
    await click('#back')
    await go('lang=ru&technique=grounding')
    await p.click('#meditations')
    await p.click('[data-course="night"]')
    await go('lang=ru')
    await p.waitForSelector('#meditations[aria-pressed=true]')
    await go('lang=ru&technique=478')
    await p.waitForSelector('#withHold[aria-pressed=true]')
    assert.ok(await p.$eval('#methods', (n) => n.hidden))
    await p.click('#rhythms')
    assert.ok(await p.$eval('#methods', (n) => !n.hidden))
    await p.keyboard.press('Escape')
    assert.ok(await p.$eval('#methods', (n) => n.hidden))
    assert.ok(await p.$eval('#settings', (n) => !n.hidden))
    await go('lang=ru&technique=478&go=1')
    assert.equal(await p.$eval('#startBtn', (b) => b.textContent), 'Старт')
    assert.ok(await p.$eval('#settings', (n) => n.hidden))
    await click('#startBtn')
    await p.waitForFunction(
      () => document.querySelector('#phase').textContent === 'Вдох'
    )
    await shot('breath')
    assert.ok(await p.$eval('.home-link', (a) => a.hidden))
    await click('#practiceBack')
    assert.equal(await p.evaluate(() => window.location.pathname), '/breathing')
    assert.ok(await p.$eval('#settings', (n) => !n.hidden))
    assert.ok(await p.$eval('.home-link', (a) => !a.hidden))
    await click('.home-link')
    await p.waitForFunction(() => window.location.pathname === '/')
    await p.waitForSelector('.breathing-link')
    await click('.breathing-link')
    await p.waitForSelector('#startBtn')
    assert.equal(await p.evaluate(() => document.documentElement.lang), 'ru')
    await p.waitForSelector('#sections button')
    await p.evaluate(() => {
      const offer = new Event('beforeinstallprompt', { cancelable: true })
      offer.prompt = () => {
        window.prompted = true
      }
      window.dispatchEvent(offer)
    })
    await p.waitForSelector('#installPractice', { visible: true })
    await click('#installPractice')
    assert.ok(await p.evaluate(() => window.prompted))
    assert.ok(await p.$eval('#installPractice', (b) => b.hidden))
    if (process.env.SDK_TEST) {
      await p.evaluateOnNewDocument(() => {
        window.closeRequests = 0
        window.homeRequests = 0
        window.TelegramWebviewProxy = {
          postEvent(type) {
            if (type === 'web_app_close') window.closeRequests++
            if (type === 'web_app_add_to_home_screen') window.homeRequests++
            if (type === 'web_app_check_home_screen')
              queueMicrotask(() =>
                window.Telegram.WebView.receiveEvent('home_screen_checked', {
                  status: sessionStorage.getItem('shortcutStatus') || 'missed'
                })
              )
          }
        }
      })
      const init = new URLSearchParams({
        user: JSON.stringify({ id: 42, language_code: 'fr-CA' })
      })
      const hash = new URLSearchParams({
        tgWebAppVersion: '8.0',
        tgWebAppPlatform: 'android',
        tgWebAppData: init.toString()
      })
      await p.setBypassServiceWorker(true)
      await p.setRequestInterception(true)
      let clears = 0
      let saved,
        syncCalls = 0
      p.on('request', (req) => {
        if (req.url().endsWith('/api/practice/history')) {
          syncCalls++
          const body = JSON.parse(req.postData())
          if (body.clear) clears++
          return req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              epoch: clears ? '1' : '0',
              conflict: body.clear,
              others: body.clear
                ? []
                : [{ date: '2025-01-01', method: '478', count: 1, ms: 76000 }]
            })
          })
        }
        if (req.url().endsWith('/api/practice/reminders')) {
          const body = JSON.parse(req.postData())
          if (body.prefs) saved = body.prefs
          return req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ prefs: saved })
          })
        }
        return req.continue()
      })
      await p.goto(base + '/breathing?mini=1#' + hash)
      await p.waitForFunction(
        () =>
          document.documentElement.lang === 'fr' &&
          window.Telegram?.WebApp.BackButton.isVisible,
        { timeout: 30000 }
      )
      await p.waitForSelector('#installPractice', { visible: true })
      assert.equal(await p.evaluate(() => window.homeRequests), 0)
      await click('#installPractice')
      assert.equal(await p.evaluate(() => window.homeRequests), 1)
      await p.evaluate(() =>
        window.Telegram.WebView.receiveEvent('home_screen_added', {})
      )
      assert.ok(await p.$eval('#installPractice', (b) => b.hidden))
      await p.evaluate(() =>
        sessionStorage.setItem('shortcutStatus', 'unknown')
      )
      await click('#sections button:nth-child(3)')
      await p.evaluate(() => {
        const selector = document.querySelectorAll('#panel select')[1]
        selector.value = 'ru'
        selector.dispatchEvent(new Event('change'))
      })
      const russian = () =>
        p.waitForFunction(
          () =>
            document.documentElement.lang === 'ru' &&
            window.Telegram?.WebApp.BackButton.isVisible
        )
      await russian()
      await p.goto(base + '/breathing?mini=1#' + hash)
      await russian()
      assert.ok(await p.$eval('#installPractice', (b) => b.hidden))
      assert.equal(syncCalls, 0)
      await click('#sections button')
      await click('.sync button')
      await p.waitForSelector('.metrics')
      assert.equal(syncCalls, 2)
      const prompts = []
      const prompt = (d) => {
        prompts.push(d.message())
        return prompts.length === 1 ? d.accept() : d.dismiss()
      }
      p.on('dialog', prompt)
      await click('#panel > button:last-child')
      await p.waitForFunction(
        () =>
          document.querySelector('.metrics') &&
          !document.querySelector('.sync button').disabled
      )
      p.off('dialog', prompt)
      assert.equal(clears, 1)
      assert.equal(prompts.length, 2)
      assert.match(prompts[1], /другом устройстве/)
      await click('.periods button:last-child')
      assert.match(await p.$eval('.metrics', (n) => n.textContent), /1:16/)
      await click('.sync button')
      assert.doesNotMatch(await p.$eval('#panel', (n) => n.textContent), /1:16/)
      await click('#back')
      await click('#sections button:nth-child(2)')
      await p.waitForSelector('fieldset input')
      await click('fieldset input')
      assert.deepEqual(
        await p.$$eval('fieldset .schedule select', (nodes) =>
          nodes.map((n) => n.value)
        ),
        ['08', '00', '478', '21', '00', '478']
      )
      await p.select('fieldset .schedule select:nth-child(1)', '23')
      await p.select('fieldset .schedule select:nth-child(3)', '07')
      await shot('reminders')
      await click('#panel > button')
      await p.waitForFunction(() =>
        document.querySelector('[role=status]')?.textContent.includes('✓')
      )
      assert.equal(saved.lang, 'ru')
      assert.equal(saved.slots[0].time, '23:07')
      assert.equal(saved.slots[0].enabled, true)
      assert.equal(saved.slots[1].enabled, false)
      await p.evaluate(() =>
        window.Telegram.WebView.receiveEvent('back_button_pressed')
      )
      assert.equal(await p.$eval('#sheet', (n) => n.open), false)
      await click('#startBtn')
      await p.evaluate(() =>
        window.Telegram.WebView.receiveEvent('visibility_changed', {
          is_visible: false
        })
      )
      await p.waitForFunction(
        () =>
          document.querySelector('#startBtn').textContent ===
          JSON.parse(document.querySelector('#breath-copy').textContent).resume,
        { timeout: 2000 }
      )
      const telegramBack = () =>
        p.evaluate(() =>
          window.Telegram.WebView.receiveEvent('back_button_pressed')
        )
      await telegramBack()
      assert.equal(await p.evaluate(() => window.closeRequests), 0)
      await Promise.all([
        p.waitForNavigation({ waitUntil: 'domcontentloaded' }),
        click('.home-link')
      ])
      assert.equal(await p.evaluate(() => window.location.pathname), '/')
      await p.waitForFunction(
        () => window.Telegram?.WebApp.BackButton.isVisible
      )
      await telegramBack()
      assert.equal(await p.evaluate(() => window.closeRequests), 1)
      await Promise.all([
        p.waitForNavigation({ waitUntil: 'domcontentloaded' }),
        click('.breathing-link')
      ])
      await p.waitForFunction(
        () => window.Telegram?.WebApp.BackButton.isVisible
      )
      await telegramBack()
      assert.equal(await p.evaluate(() => window.closeRequests), 1)
    }
    assert.deepEqual(errors, [])
    console.log('Practice OK', base)
  } finally {
    await browser.close()
  }
}
test().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
