'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { rateLimit } = require('express-rate-limit')

module.exports = function registerPracticeAudio(app) {
  const limit = rateLimit({ windowMs: 60000, limit: 60 })
  app.post('/api/practice/audio/:file', limit, async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    const { file } = req.params
    if (!/^[a-z0-9-]+\.(m4a|mp3)$/.test(file)) return res.sendStatus(404)
    const n = req.body?.n
    if (typeof n !== 'string' || !/^[\w-]{342}$/.test(n))
      return res.sendStatus(400)
    let wrapped
    const key = crypto.randomBytes(32)
    try {
      const publicKey = crypto.createPublicKey({
        format: 'jwk',
        key: { kty: 'RSA', n, e: 'AQAB' }
      })
      if (publicKey.asymmetricKeyDetails.modulusLength !== 2048)
        return res.sendStatus(400)
      wrapped = crypto.publicEncrypt(
        {
          key: publicKey,
          oaepHash: 'sha256',
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING
        },
        key
      )
    } catch {
      return res.sendStatus(400)
    }
    try {
      const data = await fs.readFile(
        path.join(__dirname, '../../practice-audio', file)
      )
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(Buffer.from(file))
      res
        .type('application/octet-stream')
        .send(
          Buffer.concat([
            wrapped,
            iv,
            cipher.update(data),
            cipher.final(),
            cipher.getAuthTag()
          ])
        )
    } catch (error) {
      if (error.code === 'ENOENT') return res.sendStatus(404)
      next(error)
    }
  })
}
