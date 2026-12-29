'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer')
const {
  SUPPORTED_LANGUAGES
} = require('../../packages/server-core/src/services/bot-translations')
const base = process.argv[2] || 'http://localhost:3000'

async function run() {
  const browser = await puppeteer.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('bb_cookie_consent', 'declined')
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (payload) => {
          globalThis.sharePayload = payload
        }
      })
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            globalThis.lastCopy = text
          }
        }
      })
    })
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' })
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.click('#createSessionBtn')
    ])
    await page.waitForFunction(
      () => document.getElementById('view')?.value && globalThis.i18n?.isReady
    )
    const link = await page.$eval('#view', (e) => e.value)
    assert.equal(new URL(link).origin, base)
    assert.match(new URL(link).pathname, /^\/s\/[A-Za-z0-9_-]+$/)
    for (const lang of SUPPORTED_LANGUAGES) {
      const strings = require(
        '../../packages/web-client/public/locales/' + lang + '/common.json'
      )
      assert.ok(!strings.links.description.includes('1⭐'))
      await page.evaluate((lang) => globalThis.i18n.changeLanguage(lang), lang)
      for (const width of [320, 1280]) {
        await page.$$eval('.bb-notification-close', (buttons) =>
          buttons.forEach((b) => b.click())
        )
        await page.waitForSelector('.bb-notification', {
          hidden: true,
          timeout: 6500
        })
        await page.setViewport({ width, height: 800 })
        await page.locator('#deskInvite #view').click()
        assert.ok(
          await page.$eval(
            '#view',
            (field) =>
              field.readOnly &&
              field.selectionStart === 0 &&
              field.selectionEnd === field.value.length &&
              field.scrollWidth <= field.clientWidth + 1 &&
              field.scrollHeight <= field.clientHeight + 1
          )
        )
        await page.locator('#copyClientLink').click()
        assert.equal(await page.evaluate(() => globalThis.lastCopy), link)
        assert.ok(await page.$('#copyClientLink.copied'))
        assert.equal(await page.$('#inviteOptions[open]'), null)
        await page.locator('#inviteShare').setTimeout(4000).click()
        assert.deepEqual(await page.evaluate(() => globalThis.sharePayload), {
          text: strings.controller.inviteText,
          url: link
        })
        await page.locator('#inviteQuickQR').setTimeout(4000).click()
        await page.waitForSelector('#inviteDialog[open]', { timeout: 2000 })
        assert.ok(await page.$eval('#inviteCode', (c) => c.width > 100))
        await page.click('#inviteDialog button')
        assert.ok(
          await page.$eval(
            '#inviteMore',
            (b) => b.getBoundingClientRect().right <= globalThis.innerWidth
          )
        )
        await page.locator('#inviteMore').click()
        await page.locator('#inviteQR').setTimeout(4000).click()
        await page.waitForSelector('#inviteDialog[open]', { timeout: 2000 })
        assert.ok(
          await page.$eval(
            '#inviteCode',
            (c) =>
              c.width > 100 &&
              c.getBoundingClientRect().right <= globalThis.innerWidth
          )
        )
        await page.click('#inviteDialog button')
        await page.locator('#copyInvitation').setTimeout(4000).click()
        const expected = strings.controller.inviteText + '\n\n' + link
        assert.equal(await page.evaluate(() => globalThis.lastCopy), expected)
        await page.locator('#inviteLabel').setTimeout(4000).click()
        assert.equal(
          await page.$eval('#inviteMessage', (e) => e.value),
          strings.controller.inviteText
        )
        assert.ok(
          await page.$eval(
            '#copyInvitation',
            (e) =>
              e.offsetWidth > 0 &&
              e.scrollWidth <= e.clientWidth + 1 &&
              e.getBoundingClientRect().right <= globalThis.innerWidth + 1
          )
        )
        await page.locator('#inviteLabel').setTimeout(4000).click()
        await page.locator('#copyLink').setTimeout(4000).click()
        assert.equal(await page.evaluate(() => globalThis.lastCopy), link)
        await page.keyboard.press('Escape')
      }
      console.log(lang, 'invitation and link passed')
    }
    await page.focus('#inviteMore')
    await page.keyboard.press('Space')
    await page.waitForSelector('#inviteOptions[open]', { timeout: 2000 })
    await page.focus('#inviteLabel')
    await page.keyboard.press('Space')
    await page.waitForSelector('#inviteDetails[open]', { timeout: 2000 })
    await page.$eval('#inviteMessage', (node) => {
      node.value = 'Custom invitation'
    })
    await page.keyboard.press('Escape')
    await page.click('#inviteShare')
    assert.deepEqual(await page.evaluate(() => globalThis.sharePayload), {
      text: 'Custom invitation',
      url: link
    })
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { value: undefined })
      navigator.clipboard.writeText = async () => {
        throw new Error('denied')
      }
    })
    await page.locator('#copyClientLink').click()
    await page.waitForSelector('#manualCopy', { visible: true, timeout: 3000 })
    assert.equal(await page.$eval('#manualCopy', (node) => node.value), link)
    await page.keyboard.press('Escape')
    await page.locator('#inviteShare').click()
    await page.waitForSelector('#manualCopy', {
      visible: true,
      timeout: 3000
    })
    assert.equal(
      await page.$eval('#manualCopy', (node) => node.value),
      'Custom invitation\n\n' + link
    )
    assert.ok(
      await page.$eval(
        '#manualCopy',
        (e) => e.selectionStart === 0 && e.selectionEnd === e.value.length
      )
    )
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        globalThis.lastCopy = text
      }
      document.getElementById('view').value = globalThis.location.href
      globalThis.lastCopy = null
      document.getElementById('inviteQR').click()
      document.getElementById('inviteShare').click()
    })
    await page.locator('#copyInvitation').setTimeout(4000).click()
    assert.equal(await page.$eval('#inviteDialog', (d) => d.open), false)
    assert.equal(await page.evaluate(() => globalThis.lastCopy), null)
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
