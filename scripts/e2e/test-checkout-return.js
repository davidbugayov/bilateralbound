'use strict'

const assert = require('node:assert/strict')
const { get } = require('node:http')
const puppeteer = require('puppeteer')

const baseUrl = 'http://localhost:3000'
const telegramUserId = Date.now()
const clientId = 'checkout_' + telegramUserId

async function main() {
  const localAnalytics = await fetch(baseUrl + '/api/analytics')
  assert.equal(localAnalytics.status, 200)
  const proxiedAnalytics = await fetch(baseUrl + '/api/analytics', {
    headers: { 'X-Forwarded-For': '203.0.113.10' }
  })
  assert.equal(proxiedAnalytics.status, 403)
  const publicHostStatus = await new Promise((resolve, reject) => {
    get(
      baseUrl + '/api/analytics',
      { headers: { Host: 'emdrbilateral.online' } },
      (response) => {
        response.resume()
        resolve(response.statusCode)
      }
    ).on('error', reject)
  })
  assert.equal(publicHostStatus, 403)

  const browser = await puppeteer.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.evaluateOnNewDocument(() => {
      globalThis.open = (url) => {
        globalThis.testTelegramUrl = url
      }
    })
    await page.goto(baseUrl)
    await page.click('#subscribeBtnTop')
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      'customClientId'
    )
    assert.equal(
      await page.evaluate(() => globalThis.testTelegramUrl),
      undefined
    )
    await page.type('#subCustomId', clientId)
    await page.click('#subCheckBtn')
    await page.waitForSelector('#subActivateBtnInline', { visible: true })
    await page.click('#subActivateBtnInline')
    const telegramUrl = new URL(
      await page.evaluate(() => globalThis.testTelegramUrl)
    )
    assert.equal(telegramUrl.hostname, 't.me')
    assert.match(
      telegramUrl.searchParams.get('start'),
      new RegExp('^' + clientId + '__lang_[a-z]{2}_client$')
    )

    const activation = await fetch(
      baseUrl + '/api/subscription/test-activate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegramUserId, customId: clientId })
      }
    )
    assert.equal(
      activation.status,
      200,
      'Run the local server with SUBSCRIPTION_TEST_MODE=true'
    )

    const check = await page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/subscription/' + clientId + '/check'),
      { timeout: 10000 }
    )
    assert.equal(check.status(), 200)
    const status = await check.json()
    assert.equal(status.active, true)
    assert.deepEqual(Object.keys(status.subscription), ['expiresAt'])
    await page.waitForFunction(
      (id) => globalThis.localStorage.getItem('subscriptionProofId') === id,
      { timeout: 5000 },
      clientId
    )
    const clean = await browser.createBrowserContext()
    const fresh = await clean.newPage()
    await fresh.goto(baseUrl + '?client=' + clientId)
    await fresh.waitForFunction(
      (id) => document.getElementById('customClientId').value === id,
      {},
      clientId
    )
    await fresh.click('#generateLinksBtn')
    await fresh.waitForSelector('#generatedLinksContainer', {
      visible: true,
      timeout: 5000
    })
    await clean.close()
    await page.type('#customClientId', clientId)
    await page.click('#generateLinksBtn')
    await page.waitForSelector('#generatedLinksContainer', { visible: true })
    const links = await page.evaluate(() => [
      document.getElementById('generatedViewerUrl').value,
      document.getElementById('generatedControllerUrl').value
    ])
    assert.deepEqual(links, [
      baseUrl + '/s/' + clientId,
      baseUrl + '/c/' + clientId
    ])
    for (const link of links) {
      const response = await page.goto(link)
      assert.equal(response.status(), 200)
      assert.equal(response.headers()['referrer-policy'], 'no-referrer')
      assert.equal(await page.$('script[src*="metrika"]'), null)
    }
    console.log(
      'Checkout polling, subscription status, permanent links and session privacy passed'
    )
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
