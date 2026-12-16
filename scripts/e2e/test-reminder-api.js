'use strict'
const { test } = require('node:test')
const { fork } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
test('reminders require Mini App signature and isolate users', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-api-'))
  const token = crypto.randomUUID()
  const stub = path.join(dir, 'stub.cjs')
  fs.writeFileSync(stub, 'global.fetch=async()=>Response.json({ok:true})')
  const child = fork(
    path.resolve(__dirname, '../../packages/server-core/src/index.js'),
    [],
    {
      execArgv: ['--require', stub],
      env: {
        PORT: '31679',
        DATA_DIR: dir,
        NODE_ENV: 'development',
        LOG_LEVEL: 'error',
        STARS_BOT_TOKEN: token,
        WEBHOOK_URL: 'https://emdrbilateral.online',
        WEBHOOK_SECRET: 'fake'
      }
    }
  )
  t.after(async () => {
    if (child.exitCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    fs.rmSync(dir, { recursive: true })
  })
  const base = 'http://127.0.0.1:31679'
  let response
  for (let i = 0; i < 80; i++) {
    await delay(50)
    response = await fetch(base + '/health').catch(() => null)
    if (response?.ok) break
  }
  assert.ok(response?.ok)
  const cookie = response.headers.get('set-cookie').split(';')[0]
  const post = (initData, prefs, history) =>
    fetch(base + '/api/practice/' + (history ? 'history' : 'reminders'), {
      method: 'POST',
      headers: {
        cookie,
        'x-csrf-token': cookie.split('=')[1],
        'content-type': 'application/json'
      },
      body: JSON.stringify({ initData, prefs, userId: 123, ...history })
    })
  const sign = (id) => {
    const params = new URLSearchParams({
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id })
    })
    const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest()
    params.set(
      'hash',
      crypto
        .createHmac('sha256', key)
        .update([...params].map((pair) => pair.join('=')).join('\n'))
        .digest('hex')
    )
    return params.toString()
  }
  assert.equal((await post(sign(1) + 'bad')).status, 401)
  const slots = ['08:00', '21:00'].map((time) => ({
    time,
    enabled: true,
    method: 'equal',
    days: [1]
  }))
  assert.equal(
    (await post(sign(1), { zone: 'UTC', slots, lang: 'ja' })).status,
    200
  )
  assert.deepEqual((await (await post(sign(1))).json()).prefs.slots, slots)
  assert.equal((await (await post(sign(123))).json()).prefs, null)

  const device = crypto.randomUUID(),
    second = crypto.randomUUID()
  const row = { date: '2026-01-02', method: '478', ms: 76000, count: 1 }
  const upload = { device, epoch: '0', entries: [row] }
  const sync = async (body, id = 1) =>
    (await post(sign(id), undefined, body)).json()
  assert.equal((await post('invalid', undefined, upload)).status, 401)
  assert.equal(
    (
      await post(sign(1), undefined, {
        ...upload,
        entries: [{ ...row, date: '2026-02-31' }]
      })
    ).status,
    400
  )
  await sync(upload)
  assert.deepEqual((await sync(upload)).others, [])
  assert.deepEqual((await sync({ device: second })).others, [row])
  assert.deepEqual((await sync({ device: second }, 123)).others, [])
  await sync({ ...upload, device: second })
  assert.deepEqual((await sync({ device: crypto.randomUUID() })).others, [
    { ...row, count: 2, ms: 152000 }
  ])
  const reset = await sync({ device, epoch: '0', clear: true })
  assert.notEqual(reset.epoch, '0')
  assert.deepEqual(await sync(upload), reset)
  assert.deepEqual(await sync({ device: second }), reset)
  await sync({ ...upload, epoch: reset.epoch })
  const stale = await sync({ device: second, epoch: '0', clear: true })
  assert.equal(stale.conflict, true)
  assert.deepEqual(stale.others, [row])
  assert.deepEqual((await sync({ device: second })).others, [row])
})
