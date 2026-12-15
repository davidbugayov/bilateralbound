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
