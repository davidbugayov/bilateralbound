'use strict'
const assert = require('node:assert/strict')
const { fork } = require('node:child_process')
const fs = require('node:fs')
const { once } = require('node:events')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { test } = require('node:test')

test('a single ledger serves two sites without sharing session state', async (t) => {
  const dir = fs.mkdtempSync('/tmp/bb-sub-')
  const socket = path.join(dir, 'access.sock')
  const children = new Set()
  async function stop(child) {
    if (child.exitCode === null && !child.signalCode) {
      const exit = once(child, 'exit')
      child.kill()
      await exit
    }
    children.delete(child)
  }
  t.after(async () => {
    for (const child of children) await stop(child)
    fs.rmSync(dir, { recursive: true })
  })
  const port = Number(process.env.BB_TEST_PORT || 31671)
  async function launch(primary) {
    const number = primary ? port : port + 1
    const base = 'http://127.0.0.1:' + number
    const child = fork(
      path.resolve(__dirname, '../../packages/server-core/src/index.js'),
      [],
      {
        env: {
          NODE_ENV: 'development',
          PORT: String(number),
          DATA_DIR: path.join(dir, String(number)),
          LOG_LEVEL: 'error',
          ...(primary
            ? { SUBSCRIPTION_SOCKET: socket, SUBSCRIPTION_TEST_MODE: 'true' }
            : { SUBSCRIPTION_AUTHORITY: socket })
        }
      }
    )
    children.add(child)
    for (let i = 0; i < 100; i++) {
      await delay(50)
      if (child.exitCode !== null) throw new Error('Test server exited')
      if ((await fetch(base + '/health').catch(() => null))?.ok) break
    }
    const page = await fetch(base + '/')
    const cookie = page.headers.get('set-cookie').split(';')[0]
    const post = (route, data = {}) =>
      fetch(base + '/api/' + route, {
        method: 'POST',
        headers: {
          cookie,
          'x-csrf-token': cookie.split('=')[1],
          'content-type': 'application/json'
        },
        body: JSON.stringify(data)
      })
    return {
      base,
      post,
      child,
      check: async (id) => (await post('subscription/' + id + '/check')).json()
    }
  }
  let primary = await launch(true)
  const secondary = await launch(false)
  const id = 'demo_sub'
  assert.equal((await secondary.check(id)).active, false)
  const payment = { customId: id, telegramUserId: 23456 }
  assert.equal(
    (await primary.post('subscription/test-activate', payment)).status,
    200
  )
  const grant = await secondary.check(id)
  assert.equal(grant.active, true)
  assert.deepEqual(Object.keys(grant.subscription), ['expiresAt'])
  assert.deepEqual(grant, await primary.check(id))
  assert.equal((await secondary.post('session/other_demo/reserve')).status, 402)
  const result = await secondary.post('session/other_demo/reserve', {
    proofCustomId: id
  })
  assert.equal(
    (await result.json()).viewerUrl,
    secondary.base + '/s/other_demo'
  )
  assert.deepEqual(await primary.check('other_demo'), grant)
  for (const role of ['s', 'c']) {
    const response = await fetch(secondary.base + '/' + role + '/' + id)
    assert.ok(
      response.headers
        .get('set-cookie')
        .includes('sub_active=' + grant.subscription.expiresAt)
    )
    assert.ok(!(await response.text()).includes('paywall-overlay.js'))
  }
  assert.equal(
    (
      await secondary.post('subscription/activate-by-telegram', {
        customId: id
      })
    ).status,
    403
  )
  await stop(primary.child)
  assert.equal(
    (await secondary.post('subscription/' + id + '/check')).status,
    503
  )
  assert.equal((await fetch(secondary.base + '/s/free_demo')).status, 200)
  primary = await launch(true)
  assert.deepEqual(await secondary.check(id), grant)
  assert.ok(
    !fs.existsSync(path.join(dir, String(port + 1), 'subscriptions.json'))
  )
})

test('signed Mini App grants, renewal and expiry are consistent across the socket', async (t) => {
  const crypto = require('node:crypto')
  const {
    localAccess,
    remoteAccess,
    serve
  } = require('../../packages/server-core/src/services/SubscriptionAccess')
  const Service = require('../../packages/server-core/src/services/SubscriptionService')
  const Auth = require('../../packages/server-core/src/services/TelegramAuthService')
  const dir = fs.mkdtempSync('/tmp/bb-check-')
  const logger = { info() {}, debug() {}, warn() {}, error: console.error }
  const ledger = new Service({ dataDir: dir, durationMs: 60000, logger }),
    botToken = crypto.randomUUID()
  const local = localAccess(ledger, new Auth({ botToken, logger })),
    socket = path.join(dir, 'sock')
  const server = serve(socket, local),
    remote = remoteAccess(socket)
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    ledger._saveImmediately()
    fs.rmSync(dir, { recursive: true })
  })
  await once(server, 'listening')
  const user = JSON.stringify({ id: 12548, first_name: 'Test' }),
    auth_date = Math.floor(Date.now() / 1000)
  const key = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest()
  const hash = crypto
    .createHmac('sha256', key)
    .update('auth_date=' + auth_date + '\nuser=' + user)
    .digest('hex')
  const initData = new URLSearchParams({ auth_date, user, hash }).toString()
  const id = 'private_test'
  ledger.activate(12548, crypto.randomUUID(), 75)
  assert.equal(
    await remote.account({ initData: initData + 'x', link: id }),
    null
  )
  assert.equal(
    (await remote.account({ initData, link: id })).status.active,
    true
  )
  const before = local.check({ id })
  ledger.renew(12548)
  const after = await remote.check({ id })
  assert.ok(after.expiresAt > before.expiresAt)
  t.mock.method(Date, 'now', () => after.expiresAt + 10)
  assert.equal(await remote.check({ id }), null)
  assert.equal(local.check({ id }), null)
})
