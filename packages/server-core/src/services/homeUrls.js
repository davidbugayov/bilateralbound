'use strict'

const { SUPPORTED_LANGUAGES, siteUrl } = require('./bot-translations')

// Only the home page has separate international and regional Russian editions.
const homeUrls = Object.freeze({
  ...Object.fromEntries(
    SUPPORTED_LANGUAGES.map((lang) => [lang, siteUrl(lang)])
  ),
  ru: 'https://emdrbilateral.online/?lang=ru',
  'ru-RU': siteUrl('ru'),
  'x-default': siteUrl('en')
})

module.exports = homeUrls
