'use strict'

const messages = {
  de: require('../../../web-client/public/locales/de/common.json').cookie,
  fr: require('../../../web-client/public/locales/fr/common.json').cookie,
  pt: require('../../../web-client/public/locales/pt/common.json').cookie,
  ja: require('../../../web-client/public/locales/ja/common.json').cookie,
  zh: require('../../../web-client/public/locales/zh/common.json').cookie,
  en: require('../../../web-client/public/locales/en/common.json').cookie,
  ru: require('../../../web-client/public/locales/ru/common.json').cookie,
  es: require('../../../web-client/public/locales/es/common.json').cookie
}

module.exports = function guideAnalytics(lang) {
  const { text, accept, decline } = messages[lang]
  return `<style>
  .cookie-consent{background:#1e293b;color:#f1f5f9;padding:12px 16px;position:sticky;bottom:0}
  .cookie-consent p{color:inherit;margin:0 0 8px;font-size:14px}
  .cookie-consent button{background:#334155;color:white;border:0;border-radius:8px;padding:10px;margin:2px;cursor:pointer}
  .cookie-consent--hidden{display:none}
  </style>
  <script defer src="/js/network/csrf.js"></script>
  <script defer src="/js/analytics/audience.js?v=${require('../../package.json').version}"></script>
  <script defer src="/js/analytics/metrika-events.js?v=${require('../../package.json').version}"></script>
  <script defer src="/js/ui/cookie-consent.js?v=guide1" data-guide-consent data-text="${text.replaceAll('"', '&quot;')}" data-accept="${accept}" data-decline="${decline}"></script>`
}
