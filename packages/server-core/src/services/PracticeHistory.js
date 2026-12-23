'use strict'
const { randomUUID } = require('node:crypto')
const methods = [
  '478',
  'box',
  'long',
  'equal',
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

function valid({ date, method, count, ms }) {
  return (
    typeof date === 'string' &&
    /^20\d\d-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date) &&
    methods.includes(method) &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= 86400 &&
    Number.isInteger(ms) &&
    ms > 0 &&
    ms <= 172800000
  )
}

class PracticeHistory {
  constructor(db) {
    this.db = db
    db.exec(`CREATE TABLE IF NOT EXISTS practice_epochs(uid INTEGER PRIMARY KEY,epoch TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS practice_days(uid INTEGER,device TEXT, date TEXT,method TEXT,count INTEGER,ms INTEGER,
      PRIMARY KEY(uid,device,date,method)) WITHOUT ROWID;`)
  }

  sync(uid, { device, epoch, entries = [], clear = false }) {
    if (
      typeof device !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(device) ||
      !Array.isArray(entries) ||
      entries.length > 200 ||
      !entries.every(valid) ||
      typeof clear !== 'boolean'
    )
      throw new RangeError()
    const db = this.db
    db.exec('BEGIN IMMEDIATE')
    try {
      let current =
        db.prepare('SELECT epoch FROM practice_epochs WHERE uid=?').get(uid)
          ?.epoch || '0'
      const stale = epoch !== current
      if (!stale && clear) {
        current = randomUUID()
        db.prepare('REPLACE INTO practice_epochs VALUES (?,?)').run(
          uid,
          current
        )
        db.prepare('DELETE FROM practice_days WHERE uid=?').run(uid)
      } else if (!stale && entries.length) {
        const upsert =
          db.prepare(`INSERT INTO practice_days VALUES (?,?,?,?,?,?)
          ON CONFLICT(uid,device,date,method) DO UPDATE SET count=max(count,excluded.count),ms=max(ms,excluded.ms)`)
        for (const h of entries)
          upsert.run(uid, device, h.date, h.method, h.count, h.ms)
        if (
          db
            .prepare('SELECT count(*) AS n FROM practice_days WHERE uid=?')
            .get(uid).n > 50000
        )
          throw new RangeError()
      }
      const others = db
        .prepare(
          `SELECT date,method,sum(count) AS count,sum(ms) AS ms FROM practice_days
        WHERE uid=? AND device<>? GROUP BY date,method`
        )
        .all(uid, device)
      db.exec('COMMIT')
      if (clear && stale) return { epoch: current, others, conflict: true }
      return { epoch: current, others }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}
module.exports = { PracticeHistory }
