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
module.exports = { validGroup, splitInvoice }
