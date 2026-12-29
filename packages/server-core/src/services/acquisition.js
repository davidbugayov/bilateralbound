'use strict'
const groupPattern =
  /^[or][AB](chatgpt|perplexity|copilot|gemini|alice|claude|google|yandex|bing|telegram|referral|direct)$/
const validGroup = (value) =>
  typeof value === 'string' && groupPattern.test(value)
function splitInvoice(payload) {
  const match = /^client:([^:]+):([^:]+)$/.exec(payload)
  return match && validGroup(match[2])
    ? { payload: 'client:' + match[1], group: match[2] }
    : { payload }
}
function isSynthetic(req) {
  return (
    req.get('x-bb-test') === '1' ||
    /HeadlessChrome/i.test(req.get('user-agent') || '')
  )
}
module.exports = { isSynthetic, validGroup, splitInvoice }
