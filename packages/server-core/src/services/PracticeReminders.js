'use strict'
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const { SUPPORTED_LANGUAGES } = require('./bot-translations')
const methods = [
  '478',
  'box',
  'equal',
  'long',
  'belly',
  'custom',
  'grounding',
  'listening',
  'bodyScan',
  'sleepRain',
  'shavasana',
  'night',
  'shavasanaGuide'
]

function language(code) {
  const lang = String(code).split('-')[0]
  return SUPPORTED_LANGUAGES.includes(lang) ? lang : 'en'
}
function labels(code) {
  return require(
    '../../../web-client/public/locales/' + language(code) + '/common.json'
  ).breathing
}
function validate({ zone, slots, lang }) {
  if (
    typeof zone !== 'string' ||
    zone.length > 64 ||
    !Array.isArray(slots) ||
    slots.length !== 2
  )
    throw new RangeError()
  new Intl.DateTimeFormat('en', { timeZone: zone })
  const times = new Set()
  return {
    zone,
    lang: language(lang),
    slots: slots.map(({ enabled, time, days, method }) => {
      if (
        typeof enabled !== 'boolean' ||
        typeof time !== 'string' ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        !methods.includes(method) ||
        !Array.isArray(days) ||
        days.length > 7 ||
        days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
        (enabled && (!days.length || times.has(time)))
      )
        throw new RangeError()
      if (enabled) times.add(time)
      return {
        enabled,
        time,
        days,
        method: method === 'shavasanaGuide' ? 'shavasana' : method
      }
    })
  }
}
class PracticeReminders {
  constructor(file) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA busy_timeout=3000')
    const version = this.db.prepare('PRAGMA user_version').get().user_version
    if (version > 1) throw new Error('Unsupported reminder schema')
    if (!version)
      this.db.exec(`BEGIN;
 CREATE TABLE schedules(id INTEGER PRIMARY KEY, prefs TEXT NOT NULL);
 CREATE TABLE deliveries(id INTEGER,slot INTEGER,day TEXT,nonce TEXT,due INTEGER,PRIMARY KEY(id,slot));
 PRAGMA user_version=1; COMMIT;`)
  }
  read(id) {
    return JSON.parse(
      this.db.prepare('SELECT prefs FROM schedules WHERE id=?').get(id)
        ?.prefs || 'null'
    )
  }
  setLanguage(id, lang) {
    const prefs = this.read(id)
    if (prefs)
      this.db
        .prepare('UPDATE schedules SET prefs=? WHERE id=?')
        .run(JSON.stringify({ ...prefs, lang }), id)
  }
  save(id, body) {
    const prefs = validate(body)
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare('UPDATE deliveries SET nonce=NULL,due=NULL WHERE id=?')
        .run(id)
      if (prefs.slots.some((s) => s.enabled))
        this.db
          .prepare('INSERT OR REPLACE INTO schedules VALUES(?,?)')
          .run(id, JSON.stringify(prefs))
      else {
        this.db.prepare('DELETE FROM schedules WHERE id=?').run(id)
        this.db.prepare('DELETE FROM deliveries WHERE id=?').run(id)
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return prefs
  }
  action(id, nonce, later, now = Date.now()) {
    return this.db
      .prepare('UPDATE deliveries SET nonce=NULL,due=? WHERE id=? AND nonce=?')
      .run(later ? now + 600000 : null, id, nonce).changes
  }
  tick(send, now = Date.now()) {
    const clocks = new Map()
    for (const { id, prefs } of this.db
      .prepare('SELECT * FROM schedules')
      .all()) {
      const { zone, lang, slots } = JSON.parse(prefs)
      if (!clocks.has(zone))
        clocks.set(
          zone,
          new Intl.DateTimeFormat('sv-SE', {
            timeZone: zone,
            dateStyle: 'short',
            timeStyle: 'short'
          })
            .format(now)
            .split(' ')
        )
      const [day, time] = clocks.get(zone)
      const weekday = new Date(day).getUTCDay()
      slots.forEach(({ enabled, time: at, days, method }, slot) => {
        if (!enabled) return
        if (method === 'shavasanaGuide') method = 'shavasana'
        const prev = this.db
          .prepare('SELECT day,due FROM deliveries WHERE id=? AND slot=?')
          .get(id, slot)
        const regular =
          time === at && days.includes(weekday) && prev?.day !== day
        if (
          !regular &&
          !(prev?.due && prev.due <= now && now - prev.due < 60000)
        )
          return
        const nonce = randomUUID()
        // Claim before sending. Telegram does not support idempotency keys.
        this.db
          .prepare('INSERT OR REPLACE INTO deliveries VALUES(?,?,?,?,NULL)')
          .run(id, slot, regular ? day : prev.day, nonce)
        const l = labels(lang)
        const url =
          'https://emdrbilateral.online/breathing?lang=' +
          lang +
          '&technique=' +
          method +
          '&go=1'
        send(
          id,
          (Object.hasOwn(l.guides, method)
            ? l.meditations
            : '🌬 ' + l.exercises) +
            ' · ' +
            (method === '478' ? '4–7–8' : l[method]),
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: l.start, web_app: { url } }],
                [
                  { text: l.later, callback_data: 'later:' + nonce },
                  { text: l.skip, callback_data: 'skip:' + nonce }
                ]
              ]
            }
          }
        )
      })
    }
  }
}
module.exports = { PracticeReminders, labels, language }
