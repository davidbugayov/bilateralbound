'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { PracticeReminders } = require('../src/services/PracticeReminders')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-clock-'))
const db = path.join(dir, 'practice.sqlite')
let store = new PracticeReminders(db)
try {
  const now = Date.parse('2026-12-16T05:00:00Z')
  const prefs = {
    lang: 'ru',
    zone: 'Europe/Moscow',
    slots: ['08:00', '20:00'].map((time, i) => ({
      enabled: true,
      time,
      days: [3],
      method: i === 0 ? 'box' : 'belly'
    }))
  }
  const rows = []
  const send = (id, text, opts) => rows.push(opts.reply_markup.inline_keyboard)
  store.tick(send, now)
  assert.equal(rows.length, 0)
  assert.throws(() => store.save(1, { ...prefs, zone: 'bad' }))
  store.save(1, prefs)
  store.tick(send, now)
  store.db.close()
  store = new PracticeReminders(db)
  assert.deepEqual(store.read(1), prefs)
  store.tick(send, now + 15000)
  assert.equal(rows.length, 1)
  assert.match(rows[0][0][0].web_app.url, /technique=box/)
  const nonce = rows[0][1][0].callback_data.split(':')[1]
  assert.equal(store.action(2, nonce, true, now), 0)
  assert.equal(store.action(1, nonce, true, now), 1)
  assert.equal(store.action(1, nonce, true, now), 0)
  store.tick(send, now + 599999)
  assert.equal(rows.length, 1)
  store.tick(send, now + 600000)
  assert.equal(rows.length, 2)
  assert.equal(
    store.action(1, rows[1][1][1].callback_data.split(':')[1], false, now),
    1
  )
  store.tick(send, now + 1200000)
  store.tick(send, now + 43200000)
  store.tick(send, now + 86400000)
  assert.equal(rows.length, 3)
  assert.match(rows[2][0][0].web_app.url, /technique=belly/)
  prefs.slots.forEach((s) => {
    s.enabled = false
  })
  store.save(1, prefs)
  assert.equal(store.read(1), null)
  store.tick(send, now + 604800000)
  assert.equal(rows.length, 3)
} finally {
  store.db.close()
  fs.rmSync(dir, { recursive: true })
}
